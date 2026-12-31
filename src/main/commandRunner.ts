// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { spawn } from "node:child_process";
import { access, realpath, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { basename, join } from "node:path";
import type { HomebrewConfigurationReason } from "../shared/domain";
import {
  checkHomebrewConfiguration,
  homebrewConfigurationBlockedMessage,
  type HomebrewRevalidation
} from "./homebrewConfiguration";
import {
  planPackages,
  supportsNoSudo,
  type PackagePlan,
  type ApprovedPackage
} from "./homebrewMutationPolicy";
import { OperationOutputTail } from "./operationOutputTail";
import { CommandCapture, CommandOutputStream } from "./commandOutput";
import { terminateCommandGroup } from "./commandProcessGroup";
import { CommandPreflight, PreflightInterrupted } from "./commandPreflight";
import { CommandCleanup } from "./commandCleanup";
import { masCleanupUnconfirmedMessage } from "./commandSafetyNotices";
import {
  homebrewEnvironment,
  withoutAskpass,
  homebrewReadCommand,
  commandReadTimeoutMs,
  commandCompleteCaptureBytes,
  commandTailCaptureBytes
} from "./commandEnvironment";
import {
  brewExecutableCandidates,
  isValidHomebrewToken,
  masExecutableCandidates,
  resolvedExecutablePath
} from "../shared/security";

// A failed group signal is an uncertainty boundary shared by direct inventory
// callers and operation wrappers. Only restarting the process clears quarantine.
let homebrewCleanupUnconfirmed = false;
let masCleanupUnconfirmed = false;

/** Also covers direct inventory callers that do not retain CommandResult.failure. */
export function homebrewCleanupIsUnconfirmed(): boolean {
  return homebrewCleanupUnconfirmed;
}

export type CommandResult = {
  success: boolean;
  appStoreHandoff?: boolean;
  /** Read-only admission stopped before this mutation. Never set from error text. */
  homebrewAction?: "unsupported-brew" | PackagePlan[];
  /** Only these packages were omitted from an otherwise admitted group. */
  deferredPackages?: PackagePlan[];
  /** Independent of cleanup failure; never infer cancellation from exit status. */
  cancelled?: boolean;
  status: number | null;
  output: string;
  /** Sanitized ephemeral support tail; never derived from truncated raw capture. */
  outputTail?: string;
  stdout?: string;
  stderr?: string;
  signal?: NodeJS.Signals | null;
  failure?: CommandFailure;
  outputTruncated?: boolean;
};

export type CommandFailure = {
  kind:
    | "spawn"
    | "signal"
    | "cancelled"
    | "timeout"
    | "output-limit"
    | "callback"
    | "cleanup"
    | "configuration-blocked";
  message: string;
  code?: string;
  configurationReason?: HomebrewConfigurationReason;
};

export type CommandOptions = {
  approvedPackages?: ApprovedPackage[];
  collectOutputTail?: boolean;
  signal?: AbortSignal;
  /** Zero disables the deadline. Generic commands have no default deadline. */
  timeoutMs?: number;
  /** Overlay inherited environment; Homebrew applies its interaction policy last. */
  env?: NodeJS.ProcessEnv;
  maxOutputBytes?: number;
  /** Complete capture fails closed on overflow. Tail capture never interrupts work. */
  capture?: "complete" | "tail";
  terminationGraceMs?: number;
  /** Total TERM/KILL/verification budget; uncertainty returns a cleanup failure. */
  cleanupTimeoutMs?: number;
};

export function commandWasCancelled(result: CommandResult): boolean {
  return result.cancelled === true || result.failure?.kind === "cancelled";
}

export async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function resolvedBrewExecutablePath(): Promise<string | undefined> {
  const executable = async (path: string) => isExecutable(path);
  for (const candidate of brewExecutableCandidates()) {
    if (await executable(candidate)) {
      return resolvedExecutablePath([candidate], () => true);
    }
  }
  return undefined;
}

export async function resolvedMasExecutablePath(): Promise<string | undefined> {
  const executable = async (path: string) => isExecutable(path);
  for (const candidate of masExecutableCandidates()) {
    if (await executable(candidate)) {
      return resolvedExecutablePath([candidate], () => true);
    }
  }
  return undefined;
}

export async function runCommand(
  executablePath: string,
  args: string[],
  onOutputLine: (line: string) => void = () => undefined,
  options: CommandOptions = {}
): Promise<CommandResult> {
  return executeCommand(executablePath, args, onOutputLine, options);
}

async function executeCommand(
  executablePath: string,
  args: string[],
  onOutputLine: (line: string) => void = () => undefined,
  options: CommandOptions = {},
  onCleanupFailure?: () => void,
  cleanupBudget = new CommandCleanup(options.cleanupTimeoutMs ?? 3_000)
): Promise<CommandResult> {
  const empty = { success: false, status: null, output: "", stdout: "", stderr: "" };
  if (options.signal?.aborted) {
    return {
      ...empty,
      cancelled: true,
      failure: { kind: "cancelled", message: "Command cancelled before launch." }
    };
  }
  const tail = options.capture === "tail";
  const maxBytes =
    options.maxOutputBytes ?? (tail ? commandTailCaptureBytes : commandCompleteCaptureBytes);
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    (options.timeoutMs !== undefined &&
      (!Number.isFinite(options.timeoutMs) ||
        options.timeoutMs < 0 ||
        options.timeoutMs > 2_147_483_647)) ||
    (options.terminationGraceMs !== undefined &&
      (!Number.isFinite(options.terminationGraceMs) || options.terminationGraceMs < 0)) ||
    (options.cleanupTimeoutMs !== undefined &&
      (!Number.isFinite(options.cleanupTimeoutMs) || options.cleanupTimeoutMs < 1))
  ) {
    throw new RangeError("Invalid command capture limit or deadline.");
  }
  return new Promise((resolve, reject) => {
    const supportTail = options.collectOutputTail ? new OperationOutputTail() : undefined;
    const output = new CommandCapture(maxBytes, tail);
    const stdout = new CommandCapture(maxBytes, tail);
    const stderr = new CommandCapture(maxBytes, tail);
    let failure: CommandFailure | undefined;
    let cancellationRequested = false;
    let cleanup: Promise<void> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const child = spawn(executablePath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
      env: withoutAskpass({ ...process.env, ...options.env })
    });
    let settled = false;
    const finish = async (status: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      if (signal && !failure)
        failure = { kind: "signal", message: `Command terminated by ${signal}.` };
      const cancelled = cancellationRequested || failure?.kind === "cancelled";
      const invalidCapture = !tail && (output.truncated || failure?.kind === "cleanup");
      resolve({
        success: status === 0 && !failure && !cancelled,
        ...(cancelled ? { cancelled: true } : {}),
        status: failure?.kind === "spawn" ? null : status,
        signal,
        failure,
        outputTail: supportTail?.text(),
        outputTruncated: output.truncated,
        stdout: invalidCapture ? "" : stdout.text(),
        stderr: stderr.text(),
        output: invalidCapture ? "" : output.text()
      });
    };
    // Exit does not imply close: another process can still hold a pipe open.
    // Drain buffered output under the same cleanup budget as group teardown.
    const streamsClosed = new Promise<void>((done) => {
      child.once("close", () => done());
    });
    const clean = () => {
      cleanup ??= (async () => {
        const deadline = cleanupBudget.deadline;
        await cleanupBudget.wait(
          terminateCommandGroup(
            child,
            options.terminationGraceMs ?? 1_000,
            Math.max(1, deadline - performance.now())
          )
        );
        await cleanupBudget.wait(streamsClosed);
      })().catch((error: NodeJS.ErrnoException) => {
        onCleanupFailure?.();
        failure = {
          kind: "cleanup",
          code: error.code,
          message:
            "Could not confirm command cleanup. Check for and stop any remaining processes before retrying."
        };
        // Cleanup uncertainty must settle even while an unkillable child owns
        // open pipes. Release only our handles, never claim the process exited.
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        void finish(null, null);
      });
      return cleanup;
    };
    const stop = (reason: CommandFailure) => {
      failure ??= reason;
      void clean();
    };
    const onAbort = () => {
      cancellationRequested = true;
      stop({ kind: "cancelled", message: "Command cancelled." });
    };
    const onLine = (line: string) => {
      if (failure) return;
      try {
        onOutputLine(line);
      } catch {
        stop({ kind: "callback", message: "Command output callback failed." });
      }
    };
    const stream = (capture: CommandCapture) =>
      new CommandOutputStream((text) => {
        capture.append(text);
        output.append(text);
        if (!tail && output.truncated) {
          stop({ kind: "output-limit", message: `Command output exceeded ${maxBytes} bytes.` });
        }
      }, onLine);
    const stdoutStream = stream(stdout);
    const stderrStream = stream(stderr);
    child.stdout.on("data", (chunk: Buffer) => {
      supportTail?.write("stdout", chunk);
      stdoutStream.write(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      supportTail?.write("stderr", chunk);
      stderrStream.write(chunk);
    });
    child.stdout.on("end", () => {
      supportTail?.end("stdout");
      stdoutStream.end();
    });
    child.stderr.on("end", () => {
      supportTail?.end("stderr");
      stderrStream.end();
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      // Never expose args, environment, or the error's potentially private path.
      failure ??= {
        kind: "spawn",
        code: error.code,
        message: `Could not launch ${basename(executablePath)} (${error.code ?? "unknown error"}).`
      };
    });
    child.on("exit", () => {
      void clean();
    });
    child.on("close", (status, signal) => {
      clean()
        .then(() => finish(status, signal))
        .catch(reject);
    });
    options.signal?.addEventListener("abort", onAbort, { once: true });
    if (options.signal?.aborted) onAbort();
    if (options.timeoutMs)
      timer = setTimeout(
        () =>
          stop({
            kind: "timeout",
            message: `Command exceeded its ${options.timeoutMs} ms deadline.`
          }),
        options.timeoutMs
      );
  });
}

export async function runBrewCommand(
  args: string[],
  onOutputLine?: (line: string) => void,
  options: CommandOptions = {}
): Promise<CommandResult> {
  if (homebrewCleanupUnconfirmed) return quarantinedHomebrew();
  const read = homebrewReadCommand(args);
  const cleanupBudget = new CommandCleanup(options.cleanupTimeoutMs ?? 3_000);
  const preflight = new CommandPreflight(
    options.timeoutMs ?? (read ? commandReadTimeoutMs : 0),
    options.signal
  );
  try {
    const executable = await preflight.run(resolvedBrewExecutablePath);
    if (homebrewCleanupUnconfirmed) return quarantinedHomebrew();
    if (!executable) return missingExecutable("Homebrew");
    const commandOptions: CommandOptions = {
      collectOutputTail: !read,
      timeoutMs: read ? commandReadTimeoutMs : 0,
      capture: read ? "complete" : "tail",
      ...options,
      env: homebrewEnvironment(executable, { ...process.env, ...options.env })
    };
    const configuration = await preflight.run(() =>
      checkHomebrewConfiguration(executable, commandOptions.env!, preflight.cancellationSignal)
    );
    const blocked = (configurationReason: HomebrewConfigurationReason): CommandResult => ({
      success: false,
      status: null,
      output: "",
      stdout: "",
      stderr: "",
      failure: {
        kind: "configuration-blocked",
        message: homebrewConfigurationBlockedMessage,
        configurationReason
      }
    });
    if (!configuration.supported) return blocked(configuration.detail);
    const revalidate = async (): Promise<HomebrewRevalidation> =>
      typeof configuration.revalidateDetailed === "function"
        ? configuration.revalidateDetailed()
        : (await configuration.revalidate())
          ? { valid: true }
          : { valid: false, detail: { kind: "changed" } };
    const check = async () => {
      const state = await preflight.run(revalidate);
      if (!state.valid) return blocked(state.detail);
      if (homebrewCleanupUnconfirmed) return quarantinedHomebrew();
    };
    // Probe the very same executable and configuration as the mutation. A
    // running probe owns the reservation through group cleanup, even on abort.
    const probe = async (argv: string[]) => {
      const denied = await check();
      if (denied) return denied;
      const result = await executeCommand(
        executable,
        argv,
        undefined,
        {
          ...commandOptions,
          signal: preflight.cancellationSignal,
          capture: "complete",
          collectOutputTail: false,
          timeoutMs: Math.min(preflight.remainingMs() || commandReadTimeoutMs, commandReadTimeoutMs)
        },
        () => {
          homebrewCleanupUnconfirmed = true;
        }
      );
      if (result.failure?.kind !== "cleanup") preflight.remainingMs();
      return result;
    };
    let argv = args;
    let deferredPackages: PackagePlan[] | undefined;
    if (!read) {
      const stopped = { success: false, status: null, output: "", stdout: "", stderr: "" };
      const version = await probe(["--version"]);
      if (version.failure) return { ...version, output: "", stdout: "" };
      if (!version.success || !supportsNoSudo(version.stdout ?? ""))
        return { ...stopped, homebrewAction: "unsupported-brew" };
      const [operation, flag] = args;
      if (operation === "install" || operation === "upgrade" || operation === "uninstall") {
        const cask = flag === "--cask";
        const tokens = args.slice(
          cask ? (operation === "upgrade" && args[2] === "--greedy" ? 3 : 2) : 1
        );
        if (!tokens.length || !tokens.every(isValidHomebrewToken)) return stopped;
        const kind = cask ? "--cask" : "--formula";
        const approved = options.approvedPackages ?? [];
        const inspect = (subset: string[], stdout: string, evidence?: Map<string, string>) =>
          preflight.run(() =>
            planPackages(
              cask,
              approved,
              operation,
              subset,
              stdout,
              join(configuration.prefix, "Caskroom"),
              evidence
            )
          );
        const readInfo = (subset: string[]) => probe(["info", "--json=v2", kind, ...subset]);
        const info = await readInfo(tokens);
        let plans: PackagePlan[] = [];
        if (info.success) plans = await inspect(tokens, info.stdout ?? "");
        else if (info.failure || tokens.length === 1) return { ...info, output: "", stdout: "" };
        else {
          // Only retry reads. One missing recipe can fail an entire info request.
          const evidence = new Map<string, string>();
          for (const token of tokens) {
            const single = await readInfo([token]);
            if (single.failure) return { ...single, output: "", stdout: "" };
            plans.push(
              ...(await inspect([token], single.success ? (single.stdout ?? "") : "", evidence))
            );
          }
          // Earlier single reads can become stale while probing siblings. Do
          // one bounded final read together. A failed final read grants nothing.
          const subset = plans.filter((plan) => !plan.reason).map((plan) => plan.token);
          if (subset.length) {
            const final = await readInfo(subset);
            if (final.failure) return { ...final, output: "", stdout: "" };
            const fresh = await inspect(
              subset,
              final.success ? (final.stdout ?? "") : "",
              evidence
            );
            plans = [...plans.filter((plan) => plan.reason), ...fresh];
          }
        }
        const deferred = plans.filter((plan) => plan.reason);
        if (deferred.length === plans.length) return { ...stopped, homebrewAction: plans };
        if (deferred.length) deferredPackages = deferred;
        argv = [
          ...(cask ? args.slice(0, args.length - tokens.length) : [operation, kind]),
          ...plans.filter((plan) => !plan.reason).map((plan) => plan.token)
        ];
      } else if (args.length !== 1 || (operation !== "cleanup" && operation !== "update"))
        return stopped;
    }
    const denied = await check();
    if (denied) return denied;
    commandOptions.timeoutMs = preflight.remainingMs();
    preflight.dispose();
    const result = await executeCommand(
      executable,
      argv,
      onOutputLine,
      commandOptions,
      () => {
        homebrewCleanupUnconfirmed = true;
      },
      cleanupBudget
    );
    return deferredPackages ? { ...result, deferredPackages } : result;
  } catch (error) {
    if (error instanceof PreflightInterrupted) return error.result();
    throw error;
  } finally {
    preflight.dispose();
  }
}

async function masIdentity(file: string) {
  try {
    const path = await realpath(file);
    const info = await stat(path, { bigint: true });
    if (info.isFile())
      return { path, key: [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join(":") };
  } catch {
    // A disappearing installation must not inherit a previous version decision.
  }
  return undefined;
}

export async function runMasCommand(
  args: string[],
  options: CommandOptions = {}
): Promise<CommandResult> {
  if (masCleanupUnconfirmed) return blockedMasCommand();
  const executable = await resolvedMasExecutablePath();
  if (masCleanupUnconfirmed) return blockedMasCommand();
  const handoff = { success: false, status: null, output: "", appStoreHandoff: true };
  if (!executable) return args[0] === "upgrade" ? handoff : missingExecutable("mas");
  let launch = executable;
  if (args.length !== 1 || args[0] !== "version") {
    // mas 4+ requests root itself. Never launch that path, even with cached sudo.
    const identity = await masIdentity(executable);
    if (!identity) return handoff;
    launch = identity.path;
    const version = await executeCommand(
      launch,
      ["version"],
      undefined,
      {
        ...options,
        timeoutMs: options.timeoutMs || commandReadTimeoutMs,
        capture: "complete"
      },
      () => {
        masCleanupUnconfirmed = true;
      }
    );
    if (version.failure?.kind === "cleanup" || commandWasCancelled(version)) return version;
    if (masCleanupUnconfirmed) return blockedMasCommand();
    if (
      !version.success ||
      !/^[1-3]\.\d+\.\d+$/u.test(version.stdout?.trim() ?? "") ||
      args.length !== 2 ||
      args[0] !== "upgrade" ||
      !/^[1-9]\d*$/u.test(args[1]!)
    )
      return handoff;
    const current = await masIdentity(executable);
    if (masCleanupUnconfirmed) return blockedMasCommand();
    if (current?.path !== launch || current.key !== identity.key) return handoff;
  }
  return executeCommand(
    launch,
    args,
    undefined,
    {
      collectOutputTail: args[0] === "upgrade",
      timeoutMs: args[0] === "version" ? commandReadTimeoutMs : 0,
      capture: args[0] === "version" ? "complete" : "tail",
      ...options
    },
    () => {
      masCleanupUnconfirmed = true;
    }
  );
}

function blockedMasCommand(): CommandResult {
  return {
    success: false,
    status: null,
    output: "",
    failure: { kind: "cleanup", message: masCleanupUnconfirmedMessage }
  };
}

function missingExecutable(name: string): CommandResult {
  return {
    success: false,
    status: null,
    output: "",
    stdout: "",
    stderr: "",
    failure: { kind: "spawn", code: "ENOENT", message: `${name} executable was not found.` }
  };
}

function quarantinedHomebrew(): CommandResult {
  return {
    success: false,
    status: null,
    output: "",
    stdout: "",
    stderr: "",
    failure: {
      kind: "cleanup",
      message:
        "Homebrew commands are blocked because earlier process cleanup was not confirmed. Check for and stop any remaining Homebrew processes before restarting Baseline and retrying."
    }
  };
}
