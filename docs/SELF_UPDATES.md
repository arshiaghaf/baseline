# Baseline self-updates

The toolbar shortcut, tray **Check for Updates**, and Settings > Diagnostics
**Check for updates** use the same main-process check. The toolbar never opens an
old snapshot URL directly. Sparkle's signed information-only checks run at startup,
hourly, on wake, and when reopening Baseline after five minutes, as well as during
app scans. They only update the toolbar badge; they do not show a prompt or download
an archive. An explicit check cancels any active information check and opens
Sparkle's standard user interface, without the release notes panel. Signed release
notes remain available on GitHub and to older updater versions. A later-started
check supersedes an earlier response. Failed interactive checks offer retry or
the release page.

## Distribution and trust

Normal builds embed the approved public key in `native/self-updater/publisher.json`
and include unmodified upstream Sparkle 2.11.1. Sparkle's standard native update
window owns download progress, verification, installation and relaunch. Baseline
does not implement archive extraction or application replacement. Installing
dependencies, running tests and building never create keys or publish releases.

The fixed appcast URL is:

`https://github.com/arshiaghaf/baseline/releases/latest/download/appcast.xml`

Sparkle requires authenticated archives before extraction and authenticated feeds
and release notes. Signed-feed verification has no expiration fallback. The helper
refuses package installers and non-HTTPS downloads. Automatic downloads,
installations and profiling are disabled. A manual check starts the native flow;
the availability badge never authorizes installation or uses a separate release API.

Existing installations must install the first updater-enabled build manually.
Their old binary cannot acquire an updater or its trust key remotely. The first
updater-enabled release must publish its ZIP and signed `appcast.xml`; that feed
endpoint is unavailable until the separately authorized release publication.

Developer and CI candidate builds use ad-hoc signing for bundle integrity.
The public distribution workflow for releases after 0.12.0 uses a Developer ID
Application certificate and Apple notarization, with stapled app and DMG
tickets. Sparkle's separate Ed25519 signatures authenticate the archive, feed
and notes against the pinned publisher key. Keep that key unchanged across
the distribution-signing transition. The first transition requires an
isolated update test before publication; macOS launch and App Management
permissions and managed-device restrictions remain authoritative. No quarantine
removal or security-setting changes are performed.

Only canonical `/Applications/Baseline.app` and `~/Applications/Baseline.app`
locations are candidates. Development and isolated profiles are excluded.
A supported app can use Sparkle whether it came from the direct download or
Homebrew. A cask receipt, unrelated installed casks and unavailable Homebrew
metadata never decide Sparkle eligibility. Homebrew remains an independent,
external way to install or upgrade Baseline. Baseline does not modify Homebrew
receipts when Sparkle updates the app. If you use Homebrew later, its own cask
version and upgrade behavior apply; avoid starting both installers concurrently.
Baseline excludes its own app and identified cask from its general update
operations: the dedicated in-app self-update action uses Sparkle only.

The helper derives its host from its embedded location. IPC and arguments cannot
supply another app, download URL or trust key. Before permitting installation,
Baseline rejects active operations, fences new work, drains producers and saves
through its existing durable quit path. Only then does its private pipe allow
Sparkle to proceed, and Baseline quits. The helper rechecks the exact on-disk
host at that acknowledgement and cancels if another installer has changed it.
Sparkle also independently refuses downgrades. A refused save or changed host
explicitly cancels the staged installation through Sparkle's public Skip choice
before helper exit.
The helper does not independently time out a live parent's durable save; it waits
for acknowledgement, explicit refusal or parent EOF.
Sparkle can install an already staged, authenticated update after the host crashes
or exits; the helper does not provide a crash-atomic persistence guarantee.
Baseline's normal quit path still saves durably. If the helper exits after quit
preparation, Baseline still quits safely; reopening and retrying may be necessary.
No custom rollback, privileged installer or relaunch command is added.

## Maintainer signing: local Keychain only

The approved publisher key lives in the maintainer Mac's login Keychain under
Sparkle's `https://sparkle-project.org` service and the account recorded in
`native/self-updater/publisher.json`. Only the public key belongs in source and
builds. The private key must never enter source, application bundles, logs, shell
arguments, CI secrets or pull-request jobs. The selected setup has no exported
backup: losing that Keychain can require a new manually installed trusted build.
Key rotation or compromise requires a separate recovery decision.

Prepare the pinned framework with `npm run prepare:sparkle`. Its SHA-256 is pinned
in `native/self-updater/upstream.json`. Packaging verifies the archive again and
extracts a fresh copy instead of trusting mutable cache files. The upstream license
is included. Normal packaging uses the tracked approved public key. An explicit
`BASELINE_ENABLE_SIGNED_UPDATES=0` build omits the helper and retains manual updates.
An enabled build with a missing or malformed key fails closed. Public-key overrides
are available for isolated fixtures; production signing refuses them.

Use a dedicated checkout with only one release preparer at a time. The local
workflow shares build and staging paths within that checkout.

For an explicitly authorized release, follow [Maintainer release workflow](RELEASING.md).
Use `npm run release -- stage <stable-version> <release-workflow-run-id>`
with a clean tagged checkout, working local Developer ID certificate and
notarytool Keychain profile, authenticated GitHub CLI, and the approved local
Sparkle key. The tag workflow produces a verified unsigned CI candidate,
not a public release. The local release coordinator verifies main CI, the
tag workflow, artifact provenance and embedded configuration. It re-signs
and notarizes the extracted candidate, builds a notarized DMG, and archives
the exact stapled application from that mounted DMG for Sparkle. It
authenticates the ZIP, appcast and notes and stages the complete release set
without replacing prior output. None of the signing keys or credentials
move to CI.

`scripts/prepare-signed-updates.sh <stable-version>` without a CI run remains
a local-only ad-hoc preparation mode. It cannot produce the complete
notarized set or pass the coordinator's publication gates.

Upload all signed assets to a draft before publishing as latest; the
coordinator verifies downloaded public bytes and the Homebrew tap.
Do not overwrite shipped assets. Keep increasing release-derived
`CFBundleVersion` values, Apple Silicon archives and macOS 15 minimum
metadata. Start with full archives; delta updates and additional channels
remain outside this implementation.

Public GitHub releases and ordinary public-repository runners can keep
hosting costs low. Apple Developer ID and notarization require a valid
developer membership and certificate; Sparkle authentication alone does not.

## Validation

Unit tests use public fixtures and fake transports. Native guard tests compile the
real helper and invoke configuration-validation/disabled modes without accessing
Keychain or launching a GUI. Prepare Sparkle before these checks:

```sh
npm run prepare:sparkle
npm test -- ElectronTests/selfUpdaterNative.test.ts
```

The opt-in lifecycle suite creates temporary apps with unique bundle IDs,
disposable Ed25519 keys, private profiles, a loopback feed and a headless user
driver. It runs the actual updater controller and upstream installer, including
feed/archive authentication, save acknowledgement and relaunch. No Keychain key or
installed Baseline data is used. Loopback transport and automated UI choices are
compiled only for fixtures; production uses HTTPS and Sparkle's standard UI.
Owned processes are confirmed stopped before fixture and per-identity Sparkle cache
removal. Persistence cases exercise the real store and durable save.

```sh
npm run build
BASELINE_SELF_UPDATE_FIXTURE_TESTS=1 npm test -- ElectronTests/selfUpdateLifecycle.test.ts
```

Run lifecycle tests only in an authorized desktop lane. They cover valid updates,
tampered feeds/archives, wrong archive keys, failed saves, a 31-second save drain,
authenticated archives after redirects, staged cancellation and actual standard
window download cancellation. Real release hosting, quarantine/App Management
prompts, denied installation locations and a complete interactive update still
need release-level testing. CI's macOS matrix checks bundle
integrity and compatibility; a passing fixture does not establish notarization.

## Redirect transport boundary

The helper validates the fixed HTTPS feed and the signed enclosure's initial HTTPS
URL. Pinned Sparkle 2.11.1 uses the system's default `NSURLSession` downloader and
does not implement a custom redirect or authentication-challenge delegate. The
helper adds no App Transport Security exceptions or certificate-trust bypass.
Redirect transport follows macOS policy; this integration does not independently
pin every redirect destination or prove rejection of every HTTPS-to-HTTP chain.
The archive and feed authentication requirements remain in force after redirects.
Replay or transport denial is a separate availability concern; signatures alone do
not establish that a server supplied its newest release. Loopback redirect fixtures
verify authentication of the final bytes, not a production TLS downgrade scenario.

Sources: [Sparkle setup](https://sparkle-project.org/documentation/),
[security settings](https://sparkle-project.org/documentation/customization/),
[programmatic API](https://sparkle-project.org/documentation/programmatic-setup/),
[pinned downloader](https://github.com/sparkle-project/Sparkle/blob/2.11.1/Downloader/SPUDownloader.m),
[Apple transport security](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity),
[upstream release](https://github.com/sparkle-project/Sparkle/releases/tag/2.11.1).
