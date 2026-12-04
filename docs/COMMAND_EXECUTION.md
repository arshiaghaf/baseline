# Command cleanup and operator recovery

A failure to confirm cleanup quarantines Homebrew operations. Restarting
Baseline clears the local latch, not an operating-system process. Inspect and
stop any remaining Homebrew processes before restarting and retrying.
Do not infer that a command completed or that a mutation left the original
inventory unchanged.

The runner owns foreground descendants in its process group, not separately
detached daemons. Its environment overlay is for compatibility, not a sandbox:
inherited proxy, certificate and Homebrew configuration still apply.

The executable contracts are [runner fixtures](../ElectronTests/commandRunner.test.ts),
[Homebrew policy fixtures](../ElectronTests/commandRunnerHomebrew.test.ts) and
[quarantine tests](../ElectronTests/commandQuarantineIntegration.test.ts).
