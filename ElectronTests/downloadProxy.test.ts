// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const fromElectron = createRequire(require.resolve("electron"));
const downloader = fromElectron.resolve("@electron/get");

function runProbe(source: string, initialize: boolean) {
  const child = spawnSync(process.execPath, ["-e", source, downloader], {
    encoding: "utf8",
    timeout: 10000,
    env: {
      ...process.env,
      NODE_USE_ENV_PROXY: "",
      ELECTRON_GET_USE_PROXY: initialize ? "1" : "",
      ELECTRON_GET_NO_PROGRESS: "1",
      HTTP_PROXY: "http://[::1]:12345",
      http_proxy: "http://[::1]:12345",
      HTTPS_PROXY: "http://127.0.0.1:12345",
      https_proxy: "http://127.0.0.1:12345",
      NO_PROXY: "localhost",
      no_proxy: "localhost"
    }
  });
  expect(child.error).toBeUndefined();
  expect(child.status, child.stderr).toBe(0);
}

describe("Electron download proxy dependencies", () => {
  it.each([false, true])(
    "installs an environment proxy dispatcher only when requested=%s",
    (initialize) => {
      runProbe(
        `
        const assert = require('node:assert/strict');
        const { createRequire } = require('node:module');
        const { pathToFileURL } = require('node:url');
        const { EnvHttpProxyAgent, getGlobalDispatcher } = createRequire(process.argv[1])('undici');
        (async () => {
          const original = getGlobalDispatcher();
          const { initializeProxy } = await import(pathToFileURL(process.argv[1]));
          if (!process.env.ELECTRON_GET_USE_PROXY) {
            assert.equal(getGlobalDispatcher(), original);
            initializeProxy();
          }
          assert.ok(getGlobalDispatcher() instanceof EnvHttpProxyAgent);
        })().catch(error => { console.error(error); process.exitCode = 1; });
      `,
        initialize
      );
    }
  );

  it("forwards the caller's HTTPS fetch dispatcher and verifies the downloaded bytes", () => {
    runProbe(
      `
        const assert = require('node:assert/strict');
        const { createHash } = require('node:crypto');
        const fs = require('node:fs/promises');
        const os = require('node:os');
        const path = require('node:path');
        const { createRequire } = require('node:module');
        const { pathToFileURL } = require('node:url');
        let verified = false;
        process.on('beforeExit', () => assert.ok(verified, 'download probe must finish'));
        const { MockAgent, setGlobalDispatcher } = createRequire(process.argv[1])('undici');
        (async () => {
          const fixture = 'fixture download';
          const root = await fs.mkdtemp(path.join(os.tmpdir(), 'baseline-download-proxy-'));
          const dispatcher = new MockAgent();
          const fallback = new MockAgent();
          dispatcher.disableNetConnect();
          fallback.disableNetConnect();
          setGlobalDispatcher(fallback);
          dispatcher.get('https://example.test')
            .intercept({ path: '/fixture.txt', method: 'GET' }).reply(200, fixture);
          try {
            const { downloadArtifact } = await import(pathToFileURL(process.argv[1]));
            const result = await downloadArtifact({
              version: '45.0.0',
              artifactName: 'fixture.txt',
              isGeneric: true,
              cacheRoot: path.join(root, 'cache'),
              tempDirectory: root,
              mirrorOptions: { resolveAssetURL: () => 'https://example.test/fixture.txt' },
              checksums: { 'fixture.txt': createHash('sha256').update(fixture).digest('hex') },
              downloadOptions: { dispatcher, quiet: true }
            });
            assert.equal(await fs.readFile(result, 'utf8'), fixture);
            dispatcher.assertNoPendingInterceptors();
            verified = true;
          } finally {
            await Promise.all([dispatcher.close(), fallback.close()]);
            await fs.rm(root, { recursive: true, force: true });
          }
        })().catch(error => { console.error(error); process.exitCode = 1; });
      `,
      false
    );
  });
});
