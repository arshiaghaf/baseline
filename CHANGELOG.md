# Changelog

## 2026.1231.1 — 2026-12-31

### Highlights

- Removed the administrator password prompt and native askpass helper. Baseline no longer collects Mac passwords or forwards them to subprocesses. Verified unprivileged Homebrew operations stay in-app; privileged or unsupported operations are deferred to graphical next steps. ([#473](https://github.com/arshiaghaf/baseline/pull/473))

### Added

- A Next steps section in the main window and menu bar for deferred installs, updates, and removals, with verified links to the app, developer website, or Homebrew listing. ([#473](https://github.com/arshiaghaf/baseline/pull/473))
- Homebrew preflight validation for package identity, pins, installed and target versions, and recipe checksums. Homebrew 7.0.7+ is required for mutations; older or unrecognized versions remain read-only. ([#473](https://github.com/arshiaghaf/baseline/pull/473))
- Cask recipe and receipt verification, distinguishing installed app versions from Homebrew receipt versions. ([#473](https://github.com/arshiaghaf/baseline/pull/473))

### Fixed

- Homebrew commands run without sudo or interactive input, with inherited askpass variables removed. Conflicting environment settings and unsupported installer artifacts are deferred rather than overridden. ([#473](https://github.com/arshiaghaf/baseline/pull/473))
- App Store updates use unprivileged mas where supported, otherwise route to the App Store. ([#473](https://github.com/arshiaghaf/baseline/pull/473))
- Graphical handoffs are revalidated against current metadata and app identity, and no longer count as successful updates without verified version or receipt changes. ([#473](https://github.com/arshiaghaf/baseline/pull/473))
- Batch updates continue with independent casks when formula updates are deferred. Approved targets are rechecked before execution. ([#473](https://github.com/arshiaghaf/baseline/pull/473))
- Deferred CLI operations return `requires-user-action` (exit code 3), without the obsolete administrator prompt state. ([#473](https://github.com/arshiaghaf/baseline/pull/473))
- Fixed a race where delayed macOS focus-loss events could cancel a pending menu-bar reopening. ([#477](https://github.com/arshiaghaf/baseline/pull/477))
- Simplified the native Sparkle update alert by hiding embedded release notes. The published changelog and signed feed remain available. ([#478](https://github.com/arshiaghaf/baseline/pull/478))

## 0.13.3 — 2026-12-28

### Highlights

- **A menu bar panel that fits its contents.** It opens at the right height for the available content and grows when needed, keeping controls and release notes reachable without shifting unnecessarily. ([#470](https://github.com/arshiaghaf/baseline/pull/470))
- **Faster update checks and a more responsive app.** Installed app scans make better use of parallel reads, and large Homebrew inventories, search results and CLI responses require less repeated work. ([#469](https://github.com/arshiaghaf/baseline/pull/469))

### Added

- The menu bar panel adapts to its display and content, keeps its existing appearance, and respects Reduce Motion during refresh feedback. ([#470](https://github.com/arshiaghaf/baseline/pull/470))
- A permanent direct download link always points to the current notarized Baseline release. ([#465](https://github.com/arshiaghaf/baseline/pull/465))

### Fixed

- Menu bar search retains keyboard focus, long version labels and confirmation text stay readable, and quickly closing and reopening the panel no longer leaves stale layout or search state. The panel can recover from a renderer crash without restarting Baseline. ([#470](https://github.com/arshiaghaf/baseline/pull/470))
- Search now finds installed Homebrew casks by linked app names and bundle identifiers, preserves keyboard focus and text composition, and Settings resets its scroll position when changing sections. ([#469](https://github.com/arshiaghaf/baseline/pull/469))
- Improved the accuracy of Homebrew update results, including dependency changes, partial failures and already-current packages. App Store updates no longer retry when the previous updater process may still be running. ([#469](https://github.com/arshiaghaf/baseline/pull/469))
- Update checks handle slow or temporarily unavailable sources more reliably, respect publisher retry windows, and preserve saved inventory and history during recovery. ([#469](https://github.com/arshiaghaf/baseline/pull/469))

## 0.13.2 — 2026-12-23

### Fixed

- Updated Electron and Sparkle to address security vulnerabilities. ([#464](https://github.com/arshiaghaf/baseline/pull/464))
- Improved App Management permission continuity across Baseline updates, with clearer recovery guidance if macOS blocks an update. ([#463](https://github.com/arshiaghaf/baseline/pull/463))

## 0.13.1 — 2026-12-22

### Fixed

- Baseline updates now work whether the app was installed through Homebrew or downloaded directly. Stale Homebrew receipts no longer block updates.
- Update checks use Sparkle directly, with its native update window and protection against replacing a newer installation.

## 0.13.0 — 2026-12-22

### Highlights

- **Check for updates much faster.** Baseline scans installed apps more efficiently, keeps search responsive, and overlaps independent update checks without skipping sources. ([#384](https://github.com/arshiaghaf/baseline/pull/384)), ([#450](https://github.com/arshiaghaf/baseline/pull/450)), ([#451](https://github.com/arshiaghaf/baseline/pull/451)), ([#452](https://github.com/arshiaghaf/baseline/pull/452))
- **Come back to current updates.** When automatic refresh is enabled, Baseline catches up on checks that became overdue while your Mac was asleep or locked. ([#434](https://github.com/arshiaghaf/baseline/pull/434))
- **Get started with a guided introduction.** A new welcome explains how update checks, update routes and preferences work; you can replay it from Settings. ([#387](https://github.com/arshiaghaf/baseline/pull/387))
- **Check the App Store catalogue for your region.** Choose an App Store region in General settings without changing your Apple Account or purchase storefront. ([#443](https://github.com/arshiaghaf/baseline/pull/443))
- **Install a Developer ID signed and Apple-notarized Baseline.** The downloadable DMG and native Sparkle update now carry the same notarized application. Eligible direct installations update from Baseline; Homebrew-managed installations continue to update through Homebrew. ([#397](https://github.com/arshiaghaf/baseline/pull/397)), ([#398](https://github.com/arshiaghaf/baseline/pull/398)), ([#458](https://github.com/arshiaghaf/baseline/pull/458))

### Added

- A three-chapter welcome explains update sources, user-controlled updates and local preferences. New profiles see it on first launch; existing users can replay it in Settings > General > Welcome. Reduce Motion is respected, keyboard navigation and focus are supported, and optional App Management guidance opens only on request. ([#387](https://github.com/arshiaghaf/baseline/pull/387))
- Settings > General > App Store region selects the Apple storefront used for app update checks. Changing it starts a fresh check and excludes stale results from the previous storefront without reading your location or Apple Account. Existing installations default to the United States. ([#443](https://github.com/arshiaghaf/baseline/pull/443))
- App discovery caches verified bundle metadata, processes apps in bounded batches and preserves the original discovery order and identity rules. In a synthetic 1,000-bundle test on Apple Silicon, median warm bundle discovery dropped from 2,162 ms to 112 ms; cold discovery dropped from 1,796 ms to 809 ms. These timings measure bundle discovery, not the complete online refresh. ([#450](https://github.com/arshiaghaf/baseline/pull/450))
- Refreshes overlap independent App Store and Sparkle requests with Homebrew work, reuse verified unchanged catalogue data and reduce inventory publishing overhead. Required checks, source precedence, pacing, cancellation and saving remain intact. In a controlled 100-app fixture, the follow-up Sparkle overlap reduced median warm complete refresh from 1.966 s to 1.681 s; live network results vary. ([#384](https://github.com/arshiaghaf/baseline/pull/384)), ([#450](https://github.com/arshiaghaf/baseline/pull/450)), ([#451](https://github.com/arshiaghaf/baseline/pull/451)), ([#452](https://github.com/arshiaghaf/baseline/pull/452))
- Search updates avoid repeatedly copying and publishing the full desktop inventory, and app/package targets are reused during progress updates. CLI list operations use per-request inventory indexes while retaining exact target identities, ordering, pins and ignored state. ([#385](https://github.com/arshiaghaf/baseline/pull/385)), ([#421](https://github.com/arshiaghaf/baseline/pull/421)), ([#450](https://github.com/arshiaghaf/baseline/pull/450))
- The command line includes command-specific help, clearer target-check status and timestamps, scan coverage, safe failure classifications, recovery guidance, literal `--` and `--option=value` support. The existing JSON output contract remains compatible. ([#391](https://github.com/arshiaghaf/baseline/pull/391))
- Public distribution uses Apple Developer ID signing with hardened runtime and secure timestamps, notarization and stapled tickets for the app and DMG. The existing Sparkle publisher key is retained; update archives, notes and feed are independently authenticated. ([#397](https://github.com/arshiaghaf/baseline/pull/397)), ([#449](https://github.com/arshiaghaf/baseline/pull/449)), ([#458](https://github.com/arshiaghaf/baseline/pull/458))

### Fixed

- The app catches up on overdue automatic checks after sleep or screen unlock, combining overlapping wake and delayed timer events into a single check. Recent manual refreshes and disabled automatic refresh are respected; offline checks remain retryable. ([#434](https://github.com/arshiaghaf/baseline/pull/434))
- An initial Homebrew or App Store helper probe failure no longer blocks unrelated app discovery or automatic refresh for the session. Background refresh failures are observed and can recover on subsequent checks; a superseded refresh now reports the actual winning result rather than incorrectly succeeding. ([#389](https://github.com/arshiaghaf/baseline/pull/389)), ([#437](https://github.com/arshiaghaf/baseline/pull/437)), ([#442](https://github.com/arshiaghaf/baseline/pull/442))
- Temporary snapshot read errors no longer replace current preferences or history with older data or defaults. Baseline retries transient reads and stops safely if saved data remains unreadable, preserving it for reopening once access is restored. ([#427](https://github.com/arshiaghaf/baseline/pull/427))
- Preserve app identity, history and Ignore state when previously linked app paths become distinct or an app becomes temporarily unavailable. Ambiguous duplicate identities cannot authorize an incorrect app action or create false completion history. ([#389](https://github.com/arshiaghaf/baseline/pull/389))
- When Homebrew membership cannot be refreshed, cached inventory remains visible without authorizing stale update or uninstall actions. Verified formula actions remain available during cask-only failures, and fresh evidence restores valid actions. Explicit already-installed Discover results no longer create false installation history. ([#388](https://github.com/arshiaghaf/baseline/pull/388))
- Discover matches localized search terms including non-Latin characters and attached marks. Installed core formulae are excluded under both their historic rack token and verified renamed token, without hiding unrelated casks and formulae. ([#438](https://github.com/arshiaghaf/baseline/pull/438)), ([#440](https://github.com/arshiaghaf/baseline/pull/440))
- Search text and matching results stay synchronized between the main window and menu bar. Delayed snapshots no longer overwrite more recent drafts, interrupt composition, or show results for obsolete queries. Release-note previews retain keyboard focus and cancellation behavior. ([#390](https://github.com/arshiaghaf/baseline/pull/390)), ([#421](https://github.com/arshiaghaf/baseline/pull/421))
- Report issue, Search and install/uninstall dialogs retain their own focus and dismissal behavior. Rapid section-collapse changes from independent windows no longer overwrite each other. ([#390](https://github.com/arshiaghaf/baseline/pull/390))
- The initial dashboard, tray and Settings wait for actual state and present retry controls on failed loads. Interrupted snapshot updates recover without replacing valid state with editable defaults or stale failures. ([#430](https://github.com/arshiaghaf/baseline/pull/430))
- Failed Settings switch, theme and refresh-interval saves show accessible retryable feedback; newer edits are not overwritten by delayed acknowledgements. Duplicate saves are avoided, and retry persists the current selection. ([#390](https://github.com/arshiaghaf/baseline/pull/390)), ([#432](https://github.com/arshiaghaf/baseline/pull/432))
- Adding or removing scan folders only changes the visible list once the settings write succeeds. Failed edits remain retryable, duplicate actions are suppressed and remove buttons identify their folder for accessibility. A later refresh failure is reported separately from a successful folder change. ([#436](https://github.com/arshiaghaf/baseline/pull/436)), ([#439](https://github.com/arshiaghaf/baseline/pull/439))
- Diagnostics reports copy failures and successful retries accurately and offers a retry if version information cannot be read instead of indefinitely displaying Loading. ([#435](https://github.com/arshiaghaf/baseline/pull/435))
- Invalid or truncated Sparkle feeds are treated as temporary failures rather than cached as successful checks or incomplete release-note results. Valid empty feeds and existing item-selection rules remain supported. ([#425](https://github.com/arshiaghaf/baseline/pull/425))
- Large timestamp-style build numbers are compared without rounding away differences; version comparison preserves existing prerelease and promotion rules. ([#429](https://github.com/arshiaghaf/baseline/pull/429))
- Baseline uses Sparkle's native update flow as the primary in-app update action, with an explicit manual fallback when native updating is unavailable or fails. Duplicate download dialogs and recovery actions after quit are avoided. ([#398](https://github.com/arshiaghaf/baseline/pull/398))
- A lingering command output stream can no longer block subsequent refreshes or operations indefinitely after its foreground process exits. Incomplete output is discarded on the cleanup deadline and uncertain Homebrew work stays quarantined. ([#433](https://github.com/arshiaghaf/baseline/pull/433))
- CLI status reads return immediately during active work, and invalid combinations of dry-run and apply flags are rejected explicitly rather than silently ignored. Use the operation wait command when waiting is intended. ([#428](https://github.com/arshiaghaf/baseline/pull/428))
- CLI update and check requests are bound to the backend session that was actually probed; a changed or quitting backend refuses work before dispatch. After upgrading an older running app, restart it before using the new CLI. ([#441](https://github.com/arshiaghaf/baseline/pull/441))
- CLI multi-package updates report targets that disappear after reconciliation as blocked without launching commands for them. Oversized requests are rejected before submission with guidance to split the batch. Verified earlier successes remain intact. ([#446](https://github.com/arshiaghaf/baseline/pull/446)), ([#447](https://github.com/arshiaghaf/baseline/pull/447))
- CLI updates preserve verified successes when subsequent Homebrew maintenance fails, distinguish partial failure from successful installation, and keep observing accepted work when an output pipe closes rather than returning false success. ([#391](https://github.com/arshiaghaf/baseline/pull/391))

## 0.12.0 — 2026-11-02

### Highlights

- **Read what changes before updating.** Open publisher release notes beside an update's version, where notes are available for that selected release. ([#374](https://github.com/arshiaghaf/baseline/pull/374)), ([#375](https://github.com/arshiaghaf/baseline/pull/375))
- **See your Homebrew version changes.** `Installed` shows saved before-and-after versions and when the update happened, including in search results. ([#371](https://github.com/arshiaghaf/baseline/pull/371))
- **Keep credit for completed Homebrew updates.** A later maintenance error no longer makes an already completed update appear to have failed. ([#372](https://github.com/arshiaghaf/baseline/pull/372))
- **Count confirmed App Store updates.** Update totals and completed status now require an observed version or build increase. ([#373](https://github.com/arshiaghaf/baseline/pull/373))

### Added

- Installed Homebrew cards and search results show saved version transitions and relative update times when package kind and current version match. Missing, stale, or unreported `latest` pairs retain the installed version; equal versions show `Version unchanged`, pinned updates retain their target, and long pairs wrap. Existing 14-day/40-item history retention is unchanged. ([#371](https://github.com/arshiaghaf/baseline/pull/371))
- Release-note previews open after a 600 ms name/version hover or immediately from the accessible `Release notes` button, with scrolling in full, compact, and search layouts. Keyboard focus stays within the owning search palette, Escape closes notes first, and dismissal, navigation, or changed targets cancel pending reads and ignore stale results. Known unsupported or empty sources omit the control; remote coverage resolves lazily, confirmed missing notes hide it until the source changes, and transient errors remain retryable. ([#375](https://github.com/arshiaghaf/baseline/pull/375))
- Notes resolve only for the selected target release, preserving Sparkle inline formats and App Store summaries, with official Homebrew packages mapped to explicit upstream GitHub releases and exact tags. Missing or ambiguous sources remain unavailable; package recipe history and a rollup of intervening releases are not substituted. Credentialless main-process fetching validates public HTTPS, DNS, and redirects, bounds time, bytes, and caches, and renders inert text through htmlparser2. Typed requests reject stale targets and scope cancellation to the requesting window; no publisher source-link footer is added. ([#374](https://github.com/arshiaghaf/baseline/pull/374)), ([#375](https://github.com/arshiaghaf/baseline/pull/375))
- A documented isolated Electron preview uses labelled sample inventory, real public notes by default, a dedicated profile, and disabled app/package mutations, without changing installed software or ordinary settings. ([#375](https://github.com/arshiaghaf/baseline/pull/375))
- Contributor setup, CI, release builds, and the signed-update workflow example share the Node 24.22.2 version pinned in `.node-version`. ([455c1fb](https://github.com/arshiaghaf/baseline/commit/455c1fbea25392b02c194e7ecbcefec9df3e04b9))

### Fixed

- Explicit formula/cask installation completion survives a later single or one-entry queued Homebrew command failure, retaining completed history and pending Updated state while reporting the later failure separately as maintenance evidence. Commands without installation evidence retain package-failure behavior; same-version rebuilds remain supported, and history-save or refresh failures still reconcile installed packages and release operation locks. ([#372](https://github.com/arshiaghaf/baseline/pull/372))
- Successful App Store helper commands require an observed installed version or build increase before recording completion statistics or Updated state. Unchanged, missing, replaced, or unreadable apps retain an unconfirmed-result notice without automatic retry or handoff. Operations remain active through reconciliation and history saving, preserving build-only updates, failure/readiness fallback, concurrent-action deduplication, quit fencing, and visible confirmed-history save failures. ([#373](https://github.com/arshiaghaf/baseline/pull/373))
- Migration and recovery history fixtures use current timestamps so their assertions do not expire outside the existing retention window. ([#380](https://github.com/arshiaghaf/baseline/pull/380))
- The windowless CLI smoke fixture waits for Electron readiness before accessing native window APIs, avoiding incomplete startup exports. ([#380](https://github.com/arshiaghaf/baseline/pull/380))
- Native updater cancellation fixtures wait for the archive request before cancelling, preventing an early cancel from producing a false download failure. Readiness errors and timeouts remain explicit, with no-install, no-relaunch, unchanged-version, and request-order assertions preserved. ([#383](https://github.com/arshiaghaf/baseline/pull/383))

## 0.11.0 — 2026-10-28

### Highlights

- **Update Baseline without leaving the app.** After one manual installation of 0.11.0, existing 0.10.0 users can use the native update window for future updates on eligible direct installations. ([#367](https://github.com/arshiaghaf/baseline/pull/367))
- **Use Baseline from the command line.** The bundled `baseline` command shares the app's checks and protections, with update plans, controlled Homebrew updates, diagnostics, and JSON output. ([#369](https://github.com/arshiaghaf/baseline/pull/369))
- **Get updates suited to your Mac.** App update checks respect release channels and macOS compatibility while keeping valid download options available. ([#354](https://github.com/arshiaghaf/baseline/pull/354))
- **Keep update totals accurate.** Homebrew actions that leave software unchanged no longer count as completed updates. ([#360](https://github.com/arshiaghaf/baseline/pull/360))
- **Keep the menu bar window on screen.** It fits smaller work areas and readjusts when display geometry changes. ([#368](https://github.com/arshiaghaf/baseline/pull/368))

### Added

- Eligible direct installations use upstream Sparkle's native download, authenticated archive verification, installation, and relaunch flow with a pinned publisher key and fixed HTTPS feed. Existing 0.10.0 clients must manually install 0.11.0 once to enable future in-app updates; ad-hoc bundle signing does not provide Developer ID signing or notarization, and macOS permission checks remain authoritative. ([#367](https://github.com/arshiaghaf/baseline/pull/367))
- Baseline availability checks run independently of app scans at startup, hourly, on wake, and on activation after inactivity. Toolbar, tray, and Settings actions use fresh checks with shared request ordering so superseded results cannot replace a newer result or manual destination. ([#367](https://github.com/arshiaghaf/baseline/pull/367)), ([#357](https://github.com/arshiaghaf/baseline/pull/357))
- Publisher signing preparation uses the existing local Keychain key for signed update archives and feeds, with pinned upstream framework preparation and authenticated disposable lifecycle fixtures; no private key is exported to builds or CI. ([#367](https://github.com/arshiaghaf/baseline/pull/367))
- The bundled `baseline` CLI uses the existing Electron runtime and shared backend through bounded, owner-checked local IPC. It supports status, installed-target lists, inspection, forced checks, dry-run plans, controlled exact-target Homebrew updates, diagnostics, versioned JSON, and operation IDs, with documented setup, exit codes, and capability limits. ([#369](https://github.com/arshiaghaf/baseline/pull/369))
- CLI updates require explicit confirmation, recent session checks, complete app discovery, current installed identity, and verifiable version increases while respecting pins, ignores, quarantine, locks, GUI work, and self-update ownership. Casks require interactive consent; app updates return `requires-user-action` handoffs. Package installation/removal, global cleanup, direct App Store helper updates, and third-party native Sparkle installation remain outside the CLI. ([#369](https://github.com/arshiaghaf/baseline/pull/369))
- CLI sessions can start without a window and later activate the GUI. Interruptions stop observation while accepted work continues; retry deduplication retains 128 operations within the current app session, with restart or eviction leaving outcomes unknown. Moving the app requires recreating its optional PATH symlink, and older running copies must be quit before using a CLI-enabled build. ([#369](https://github.com/arshiaghaf/baseline/pull/369))

### Fixed

- Native self-update eligibility checks fresh installed-cask evidence and resolved app paths under the Homebrew reservation, then rechecks before quit. Canonical direct installs remain eligible when Homebrew manages other apps; managed, incomplete, changing, or ambiguous ownership retains the manual route. ([#367](https://github.com/arshiaghaf/baseline/pull/367))
- Native update installation waits for the real durable-save barrier and cancels staged installation after a save refusal instead of racing an independent helper timeout. A staged authenticated update can still finish after a host crash. ([#367](https://github.com/arshiaghaf/baseline/pull/367))
- Homebrew app routes and startup uninstall controls require matching canonical installed target paths. Contradictory saved links cannot override fresh evidence, unavailable copies retain ambiguity evidence, and distinct apps in the same cask keep their valid routes. Saved app IDs and Ignore preferences remain compatible. ([#359](https://github.com/arshiaghaf/baseline/pull/359))
- `version :latest` casks retain Homebrew's greedy outdated result while displaying the app's numeric marketing version and keeping raw package-version evidence separately; obsolete numeric package updates remain suppressed after an app self-update. ([#359](https://github.com/arshiaghaf/baseline/pull/359))
- Explicit up-to-date, already-installed, skipped-upgrade, and unchanged-download outcomes no longer add history, lifetime totals, or pending Updated state across single, queued, bulk, and app-routed Homebrew updates. Genuine same-version installation completions and mixed-batch successes remain recorded, with inventory reconciliation preserved after history-save failures. ([#360](https://github.com/arshiaghaf/baseline/pull/360))
- Sparkle release eligibility is filtered before version ranking using explicit channel opt-in, inclusive macOS limits, and platform metadata. Unknown host versions and malformed or blank constraints cannot authorize a constrained release; compatible fallbacks and shared feed reuse remain intact. ([#354](https://github.com/arshiaghaf/baseline/pull/354))
- Same-version Sparkle enclosure ties prefer a usable download so invalid sibling URLs cannot hide it through shared release notes, while newer notes-only releases retain their existing handoff behavior. ([#354](https://github.com/arshiaghaf/baseline/pull/354))
- Ignored apps remain searchable through explicitly linked installed Homebrew token, name, or version matches, with Unignore available in main and compact Search while update sections continue to suppress ignored updates. ([#358](https://github.com/arshiaghaf/baseline/pull/358))
- Recently updated labels and Profile day counts use local calendar dates across midnight and daylight-saving transitions, preserving invalid-date fallbacks and future-date clamping. ([#358](https://github.com/arshiaghaf/baseline/pull/358))
- Required app metadata failures are isolated to the unreadable entry so healthy siblings continue scanning and only the affected entry retains prior evidence. Directory enumeration failures retain root-wide handling, and caller cancellation still stops scanning. ([#355](https://github.com/arshiaghaf/baseline/pull/355))
- Scanning recognizes mixed-case app package suffixes in directories, aliases, and wrapped iOS apps, plus Safari extension metadata, while keeping nested helpers inside their containing app and consistently removing suffixes from fallback names. ([#355](https://github.com/arshiaghaf/baseline/pull/355))
- Failed Open actions and app-opening update fallbacks show bounded visible error feedback for rejected launches and nonempty operating-system failure results. Successful retries clear only the matching notice without exposing raw OS details or removing unrelated errors. ([#355](https://github.com/arshiaghaf/baseline/pull/355))
- Outstanding source-search and metadata freshness intent carries into replacement refreshes, including folder changes and cleanup reconciliation; completed requests no longer strengthen later scans. ([#357](https://github.com/arshiaghaf/baseline/pull/357))
- Activation is registered before startup tool probes finish, and rejected probes cannot make the main window unreachable. ([#357](https://github.com/arshiaghaf/baseline/pull/357))
- Unrelated or unchanged preference saves preserve automatic-refresh deadlines; only enablement or normalized interval changes reset the timer. ([#357](https://github.com/arshiaghaf/baseline/pull/357))
- The main window starts at 1042 × 759 logical points while retaining native resizing and the existing minimum size, without adding geometry persistence or changing fullscreen policy. ([#368](https://github.com/arshiaghaf/baseline/pull/368))
- Dashboard and Settings content, headings, and notices share an 840px cap beside the unchanged sidebar, retaining three columns down to a 720px container and existing narrow-window behavior, typography, and controls. ([#368](https://github.com/arshiaghaf/baseline/pull/368))
- The compact menu bar window fits all work-area edges, shrinks on small displays, refits after display changes, and restores its preferred 440 × 560 size when space returns. ([#368](https://github.com/arshiaghaf/baseline/pull/368))
- Vulnerable deepmerge is removed from Electron download logging through a scoped serializer override while preserving proxy behavior and TLS option forwarding. ([#370](https://github.com/arshiaghaf/baseline/pull/370))
- Updated tar handling bounds compressed archive expansion and long-path member-selection recursion. ([#370](https://github.com/arshiaghaf/baseline/pull/370))
- Updated IPv6 parsing prevents adversarial zone strings from stalling build tooling. ([#370](https://github.com/arshiaghaf/baseline/pull/370))
- DMG generation uses a patched image-size parser through a script-free compatibility adapter, rejecting malformed ICNS and invalid dimensions while preserving both packaging paths and layout without broader Forge or signing API upgrades. ([#370](https://github.com/arshiaghaf/baseline/pull/370))

## 0.10.0 — 2026-10-25

### Highlights

- **Apple Silicon is now required.** This release supports M1 or later Macs running macOS 15 or later; Intel builds are discontinued, while existing installations and historical downloads remain intact. ([#348](https://github.com/arshiaghaf/baseline/pull/348))
- **Navigate menus and controls with the keyboard.** Menu-bar controls and Search action menus retain usable focus as results move, disappear, or become unavailable. ([#361](https://github.com/arshiaghaf/baseline/pull/361))
- **Find Baseline by its new icon.** The redesigned app icon includes light, dark, and tinted appearances on supported macOS versions, with a matching fallback for macOS 15. ([#353](https://github.com/arshiaghaf/baseline/pull/353))
- **See more of your desktop through Baseline.** Main-window, setup-guide, and menu-bar backgrounds use refined transparency in light and dark appearances. ([#349](https://github.com/arshiaghaf/baseline/pull/349)), ([#350](https://github.com/arshiaghaf/baseline/pull/350))
- **Read cached check times in your local time.** Homebrew catalogue warnings use your device's timezone and date format. ([#362](https://github.com/arshiaghaf/baseline/pull/362))

### Added

- Maintainer documentation makes native Finder appearance review optional while retaining automated DMG integrity, read-only mount, Applications-link, metadata, artwork, and bundled-signature checks. ([#344](https://github.com/arshiaghaf/baseline/pull/344))
- Typed linting rejects floating and misused promises across source and test TypeScript, retaining deliberate fire-and-forget calls with internal error handling. ([#346](https://github.com/arshiaghaf/baseline/pull/346))
- Standalone no-emit type checks use pinned tsrs 0.18.0-ts7.1.0-dev.20260929 with the existing tsconfig. TypeScript 6 remains for typed ESLint and compiler consumers; unsupported hosts fail clearly, and checker errors never trigger fallback. ([#347](https://github.com/arshiaghaf/baseline/pull/347)), ([#348](https://github.com/arshiaghaf/baseline/pull/348))
- Application packages, native helpers, and disk images target Apple Silicon only, with arm64 app, framework, and helper checks across the three supported macOS CI runners. README and release requirements state Apple Silicon and macOS 15 or later; historical assets and user data remain untouched. ([#348](https://github.com/arshiaghaf/baseline/pull/348))
- Main-window and App Management guide tints share 15% opacity in light appearance and 20% in dark appearance, preserving native vibrancy, colors, layout, and settings. ([#349](https://github.com/arshiaghaf/baseline/pull/349)), ([#350](https://github.com/arshiaghaf/baseline/pull/350))
- Menu-bar popup tints use 5% opacity in light appearance and 15% in dark appearance without changing popup layout or native materials. ([#349](https://github.com/arshiaghaf/baseline/pull/349)), ([#350](https://github.com/arshiaghaf/baseline/pull/350))
- Electron test failure reports preserve body and cleanup errors together, with bounded, fixture-secret-redacted process, window, quit-event, and shutdown-phase diagnostics retained in separate focused and full-suite CI logs. ([#351](https://github.com/arshiaghaf/baseline/pull/351))
- The composed application icon ships native light, dark, and tinted catalog entries on macOS 26 or later, synchronized 16–1024-pixel ICNS fallbacks for macOS 15, matching DMG artwork, package checks, and regeneration documentation. ([#353](https://github.com/arshiaghaf/baseline/pull/353))
- Row action menus support initial focus, arrow keys, Home/End, Escape, and focus return. Floating Search menus participate in the owning row's logical Tab and Shift+Tab order, dismissing when focus leaves their trigger/menu scope. ([#361](https://github.com/arshiaghaf/baseline/pull/361))

### Fixed

- Native Electron test files run with one worker to avoid competing for desktop focus, preserving real visibility assertions, timeouts, retries, and unit-test parallelism. ([#345](https://github.com/arshiaghaf/baseline/pull/345))
- Clipboard IPC calls await write completion and propagate rejection. ([#346](https://github.com/arshiaghaf/baseline/pull/346))
- Command completion retains cleanup ordering and propagates unexpected close-listener rejection. ([#346](https://github.com/arshiaghaf/baseline/pull/346))
- Self-update checks on unsupported architectures return an unavailable result and installation guidance instead of offering future releases. Already-shipped clients cannot receive this guard; no last-compatible Intel release is claimed. ([#348](https://github.com/arshiaghaf/baseline/pull/348))
- Electron test cleanup explicitly requests quit and preserves unexpected invocation errors, requiring confirmed child exit after shutdown disconnections. Diagnostic listeners avoid unavailable BrowserWindow methods and tolerate closed stderr without interrupting quit; the five-second deadline and exit assertions remain intact. ([#351](https://github.com/arshiaghaf/baseline/pull/351)), ([#352](https://github.com/arshiaghaf/baseline/pull/352))
- Compact toolbar and row actions restore keyboard tab stops while pointer activation clears stale button focus and keeps menu targets mounted through click dispatch. ([#361](https://github.com/arshiaghaf/baseline/pull/361))
- Keyboard focus recovers to a stable control in the active Search or dashboard after rows move, disappear, or become disabled, waiting for modal cleanup and preserving focus deliberately moved elsewhere. ([#361](https://github.com/arshiaghaf/baseline/pull/361))
- The formula-rename history test fixture stays recent relative to execution so its retention assertions do not expire with the calendar; production history policy is unchanged. ([#361](https://github.com/arshiaghaf/baseline/pull/361))
- Cached Homebrew catalogue warnings format dates in the device's local timezone and locale, select the oldest valid stale check, and omit missing or invalid timestamps while preserving unavailable-catalogue fallback and warning wording. ([#362](https://github.com/arshiaghaf/baseline/pull/362))

## 0.9.0 — 2026-10-21

### Highlights

- **Get help setting up app updates.** A dismissible `App Management` guide explains when macOS approval is needed and helps you add Baseline in System Settings. ([#341](https://github.com/arshiaghaf/baseline/pull/341))
- **Read and navigate more comfortably.** Dashboard cards adapt to available space, with larger text and centered content in the main window and `Settings`. ([#334](https://github.com/arshiaghaf/baseline/pull/334)), ([#335](https://github.com/arshiaghaf/baseline/pull/335))
- **Keep search results visible while installing.** Homebrew searches stay open so you can follow progress and see whether an installation succeeded or failed. ([#343](https://github.com/arshiaghaf/baseline/pull/343))
- **Know what an update button will do.** Buttons distinguish downloading an installer, visiting a website, opening a link, and opening the installed app. ([#342](https://github.com/arshiaghaf/baseline/pull/342))
- **Install Baseline with clearer guidance.** The disk image has a redesigned drag-to-Applications layout with larger targets and Retina artwork. ([#340](https://github.com/arshiaghaf/baseline/pull/340))

### Added

- The menu bar context menu offers `Open Baseline` to open or focus the main window, groups related commands, and keeps navigation available during refresh; Settings and README describe the action. ([#333](https://github.com/arshiaghaf/baseline/pull/333))
- Dashboard cards use available content width to switch between one, two, and three columns, including Ignored, while compact Search stays in one column. ([#334](https://github.com/arshiaghaf/baseline/pull/334))
- Dashboard and Settings content are centered within an 860 CSS px cap, with larger app names, versions, navigation, headings, source labels, and warning text; long truncated names remain available in tooltips. ([#335](https://github.com/arshiaghaf/baseline/pull/335))
- Dashboard and Settings workspaces sit in an inset floating panel with rounded corners beside the translucent sidebar. ([#336](https://github.com/arshiaghaf/baseline/pull/336))
- Forge and unsigned release disk images share a 660 × 440-point drag-to-Applications layout, 112-point targets, concise instructions, and 1×/2× artwork, with documented artwork regeneration. Existing filenames, volume titles, compression, and ad-hoc app signing are preserved. ([#340](https://github.com/arshiaghaf/baseline/pull/340))
- Packaging CI checks disk images through read-only mounts, verifies the Applications link and bundled signatures across the macOS matrix. ([#340](https://github.com/arshiaghaf/baseline/pull/340))
- A dismissible first-use `App Management` guide follows the app theme in a movable, content-fitted panel, opens System Settings only on request, and preserves the caller's view when dismissed. ([#341](https://github.com/arshiaghaf/baseline/pull/341))
- The guide's entire app card can drag the verified running packaged bundle into System Settings, including separately named previews, with manual navigation and app-picker alternatives. Navigation and dragging never imply permission was granted. ([#341](https://github.com/arshiaghaf/baseline/pull/341))
- Settings and public documentation explain conditional App Management approval separately from administrator authorization and App Store sign-in, including optional `mas` limitations and permissions unnecessary for ordinary checks. ([#341](https://github.com/arshiaghaf/baseline/pull/341))

### Fixed

- Generated release notes preserve Highlights alongside Added and Fixed, including Markdown links and subsection order, while retaining support for older entries. ([#332](https://github.com/arshiaghaf/baseline/pull/332))
- Confirmation dialogs retain keyboard focus, support Escape, restore Search focus on cancellation, and keep compact Search open behind the dialog. ([#334](https://github.com/arshiaghaf/baseline/pull/334))
- Update-failure notices wrap long unbroken app names instead of overflowing narrow views. ([#334](https://github.com/arshiaghaf/baseline/pull/334))
- Refresh and failure notices and Settings headings align with scrollable content even when scrollbars reserve width; compact tray layout and Profile tooltips remain usable. ([#334](https://github.com/arshiaghaf/baseline/pull/334)), ([#335](https://github.com/arshiaghaf/baseline/pull/335))
- Electron is updated from 44.7.2 to 44.9.2 to ship the updated security runtime on the existing major line. ([#337](https://github.com/arshiaghaf/baseline/pull/337))
- External update buttons reflect provider-declared download intent, including extensionless and redirect URLs, instead of claiming to open an app-specific updater. Legacy or unknown HTTPS targets use `Open link` until refreshed metadata proves download intent; explicit web actions use `Visit website`, and missing or unsafe routes use `Open app`. HTTPS validation, source precedence, persistence compatibility, and app fallback remain intact. ([#342](https://github.com/arshiaghaf/baseline/pull/342))
- Unsigned disk-image creation maps Intel's `x86_64` architecture to Forge's `x64` output directory. ([#340](https://github.com/arshiaghaf/baseline/pull/340))
- Homebrew search results remain visible through installation progress, completion, and failure in the main window and menu bar. Clicks inside nonempty menu-bar results keep Search open; empty queries, explicit closure, and uninstall dismissal retain their existing behavior. ([#343](https://github.com/arshiaghaf/baseline/pull/343))

## 0.8.0 — 2026-10-18

### Highlights

- **Update password-protected apps without Terminal.** Apps updated through Homebrew that need your Mac password can now update directly in Baseline. ([#309](https://github.com/arshiaghaf/baseline/pull/309))
- **See available updates sooner.** App results can appear while other refresh checks are still running. ([#328](https://github.com/arshiaghaf/baseline/pull/328))
- **Review support details before sharing.** A preview shows the failure details before you open a GitHub issue. ([#287](https://github.com/arshiaghaf/baseline/pull/287))
- **Keep longer-term activity totals.** `Profile` totals and rankings remain available beyond the latest 1,000 detailed events. ([#320](https://github.com/arshiaghaf/baseline/pull/320))
- **Understand incomplete update checks.** The menu bar and update panels distinguish failed or unfinished checks from a completed healthy refresh. ([#329](https://github.com/arshiaghaf/baseline/pull/329)), ([#330](https://github.com/arshiaghaf/baseline/pull/330))

### Added

- Read-only, on-demand Homebrew diagnostics report safe configuration, Doctor categories, and service counts without exposing raw transcripts. ([#281](https://github.com/arshiaghaf/baseline/pull/281)), ([#285](https://github.com/arshiaghaf/baseline/pull/285))
- Verified installed-package context exposes observed install intent and dependency counts without granting removal authority. ([#282](https://github.com/arshiaghaf/baseline/pull/282)), ([#285](https://github.com/arshiaghaf/baseline/pull/285))
- Failed operations offer a selectable, copyable, bounded and redacted output tail. ([#287](https://github.com/arshiaghaf/baseline/pull/287))
- An explicit issue preview shows exactly which support details will be opened on GitHub. ([#287](https://github.com/arshiaghaf/baseline/pull/287))
- Contributor visual comparisons cover full-window and tray layouts against retained original screenshots. ([#288](https://github.com/arshiaghaf/baseline/pull/288))
- Contributor bridge tests protect call-time forwarding, arguments, subscriptions, and errors. ([#301](https://github.com/arshiaghaf/baseline/pull/301))
- Validated cask installs, updates, and removals can request the Mac administrator password through Baseline's app-provided masked native dialog, with answers sent directly to sudo. ([#304](https://github.com/arshiaghaf/baseline/pull/304)), ([#308](https://github.com/arshiaghaf/baseline/pull/308)), ([#309](https://github.com/arshiaghaf/baseline/pull/309))
- Affected rows show `Waiting for admin password`, pause progress, and can return focus to the correlated prompt. ([#309](https://github.com/arshiaghaf/baseline/pull/309))
- `Search sources again` in `Refresh options` explicitly refreshes alternative update-source discovery. ([#313](https://github.com/arshiaghaf/baseline/pull/313)), ([#330](https://github.com/arshiaghaf/baseline/pull/330))
- A compact toolbar control opens source-check coverage, affected-app details, last successful checks, and retry guidance. ([#330](https://github.com/arshiaghaf/baseline/pull/330))
- Apps serviced by the operating system show `Managed by macOS` and stay outside ordinary update checks and Homebrew app associations. ([#331](https://github.com/arshiaghaf/baseline/pull/331))

### Fixed

- Command output handles split UTF-8, carriage-return progress, and final unterminated lines correctly. ([#284](https://github.com/arshiaghaf/baseline/pull/284))
- Bounded command capture and read deadlines prevent oversized or stuck responses from becoming accepted partial metadata. ([#284](https://github.com/arshiaghaf/baseline/pull/284))
- Unconfirmed command-process cleanup blocks further Homebrew work and revokes stale targets instead of risking overlapping operations. ([#284](https://github.com/arshiaghaf/baseline/pull/284))
- Validated Homebrew catalogue caches persist across launches while honoring expiry, explicit refreshes, and upstream caching rules. ([#283](https://github.com/arshiaghaf/baseline/pull/283))
- Discovery ranks formula and cask relevance together so exact matches are not hidden by weaker results. ([#283](https://github.com/arshiaghaf/baseline/pull/283))
- Oversized or malformed Homebrew catalogue entries are bounded without discarding healthy entries. ([#283](https://github.com/arshiaghaf/baseline/pull/283))
- Installed Homebrew inventory avoids a redundant metadata subprocess while retaining independent per-kind recovery. ([#282](https://github.com/arshiaghaf/baseline/pull/282))
- Failed and interrupted installations reconcile actual inventory while retaining original failure and save-error information. ([#285](https://github.com/arshiaghaf/baseline/pull/285))
- Installation documentation explains macOS first launch and accurately distinguishes ad-hoc signing from Developer ID signing and notarization. ([#286](https://github.com/arshiaghaf/baseline/pull/286))
- CI and release builds initialize Electron before parallel tests to prevent competing binary extractions. ([#304](https://github.com/arshiaghaf/baseline/pull/304))
- Cancelled cask operations reconcile inventory quietly and preserve confirmed partial completions. ([#305](https://github.com/arshiaghaf/baseline/pull/305)), ([#309](https://github.com/arshiaghaf/baseline/pull/309))
- Conflicting Homebrew configuration is distinguished from a missing installation, blocks unsafe commands, and requires reconciled inventory before recovery. ([#306](https://github.com/arshiaghaf/baseline/pull/306)), ([#309](https://github.com/arshiaghaf/baseline/pull/309))
- Valid linked brew.env files and launcher-ignored records no longer block supported Homebrew configuration. ([#310](https://github.com/arshiaghaf/baseline/pull/310))
- Blocked configuration offers a redacted reason and a working `Check for updates` recovery action. ([#310](https://github.com/arshiaghaf/baseline/pull/310))
- Platform-aware App Store lookups confirm omitted grouped results and preserve valid identities without product IDs. ([#313](https://github.com/arshiaghaf/baseline/pull/313))
- Known update sources retain independent discovery evidence, avoiding repeated broad searches without suppressing fresh unresolved-app checks. ([#313](https://github.com/arshiaghaf/baseline/pull/313))
- Raw Homebrew command output no longer crosses into the renderer or fallback uninstall notices. ([#318](https://github.com/arshiaghaf/baseline/pull/318))
- Unowned Homebrew siblings no longer hide eligible installed-cask updates. ([#317](https://github.com/arshiaghaf/baseline/pull/317))
- Sparkle releases lacking a safe download or release-notes route no longer hide eligible releases. ([#317](https://github.com/arshiaghaf/baseline/pull/317))
- Profile totals and rankings survive the latest 1,000 detailed events; older retained history is honestly labeled as a known minimum. ([#320](https://github.com/arshiaghaf/baseline/pull/320))
- Clock changes no longer distort request pacing, metadata expiry, or Retry-After delays. ([#322](https://github.com/arshiaghaf/baseline/pull/322))
- Completed updates reconcile inventory even when saving local history fails, without retrying package mutations. ([#319](https://github.com/arshiaghaf/baseline/pull/319))
- A confirmed missing mas helper uses the safe fallback while inconclusive probes and genuine command failures remain visible. ([#319](https://github.com/arshiaghaf/baseline/pull/319))
- Quit drains accepted state changes and saves durably; failed saves restore normal admission and required refresh strength. ([#321](https://github.com/arshiaghaf/baseline/pull/321))
- Unchanged snapshots no longer trigger redundant cloning and broadcasts while preserving progress and persistence ordering. ([#323](https://github.com/arshiaghaf/baseline/pull/323))
- All backend IPC requests authenticate trusted sender frames and validate arguments before actions or preference writes. ([#324](https://github.com/arshiaghaf/baseline/pull/324))
- Proven app aliases preserve saved identity and Ignore state across overlapping folders and recovery. ([#326](https://github.com/arshiaghaf/baseline/pull/326))
- Slow scan and metadata reads have time limits, and obsolete read work cancels promptly. ([#326](https://github.com/arshiaghaf/baseline/pull/326))
- Timed-out icons no longer discard readable app records or stop later apps from scanning. ([#326](https://github.com/arshiaghaf/baseline/pull/326))
- Slow Keychain reads stop waiting without authorizing a replacement history-signing secret. ([#326](https://github.com/arshiaghaf/baseline/pull/326))
- Unavailable or damaged history cannot regain authentication through new activity, normalization, or legacy fallback. ([#320](https://github.com/arshiaghaf/baseline/pull/320)), ([#325](https://github.com/arshiaghaf/baseline/pull/325))
- Damaged snapshot fields no longer discard healthy settings, ignored items, scan directories, or package continuity. ([#325](https://github.com/arshiaghaf/baseline/pull/325))
- Malformed cached remote versions cannot expose update actions. ([#325](https://github.com/arshiaghaf/baseline/pull/325))
- Apps sharing a Sparkle feed reuse its download and XML decode within a refresh while retaining per-app eligibility and freshness. ([#327](https://github.com/arshiaghaf/baseline/pull/327))
- Recently Updated comparison evidence survives streamed results, supersession, failed refreshes, preference saves, and relaunches. ([#322](https://github.com/arshiaghaf/baseline/pull/322)), ([#328](https://github.com/arshiaghaf/baseline/pull/328))
- Ready app update results appear while unrelated formula metadata and self-update checks continue. ([#328](https://github.com/arshiaghaf/baseline/pull/328))
- The tray checkmark requires a completed healthy refresh and remains withheld after failed or unresolved checks. ([#329](https://github.com/arshiaghaf/baseline/pull/329))
- Homebrew empty states distinguish incomplete checks, hidden app updates, ignored items, and pinned packages instead of falsely claiming everything is current. ([#329](https://github.com/arshiaghaf/baseline/pull/329))
- The recorded-history caveat uses the accessible Stats information control and no longer disrupts Profile metric spacing. ([#330](https://github.com/arshiaghaf/baseline/pull/330))
- Unavailable scan entries retain known apps without preserving unrelated deleted siblings. ([#326](https://github.com/arshiaghaf/baseline/pull/326)), ([#331](https://github.com/arshiaghaf/baseline/pull/331))

## 0.7.1 — 2026-10-16

### Highlights

- **Retry failed tool checks.** Homebrew and App Store helper checks finish after failures, preserve successful results, and allow another attempt. ([#275](https://github.com/arshiaghaf/baseline/pull/275))
- **Avoid duplicate Homebrew checks.** Overlapping refreshes share package reads instead of starting the same work twice. ([#274](https://github.com/arshiaghaf/baseline/pull/274))
- **Keep queued Homebrew work moving.** A failed lock notification no longer leaves pending operations stuck. ([#274](https://github.com/arshiaghaf/baseline/pull/274))
- **Quit without delayed status changes.** Accepted shutdown cancels pending failure and progress updates. ([#276](https://github.com/arshiaghaf/baseline/pull/276))

### Added

- Contributor regression tests now cover profile-history integrity, duplicate events, and recovery from failed saves. ([#269](https://github.com/arshiaghaf/baseline/pull/269))
- Contributor regression tests now protect Homebrew reservation ownership and release ordering. ([#270](https://github.com/arshiaghaf/baseline/pull/270))
- Contributor regression tests now cover queued Homebrew identity checks and update progress ordering. ([#271](https://github.com/arshiaghaf/baseline/pull/271))
- Contributor regression tests now cover superseded refreshes and recovery from failed update lookups. ([#268](https://github.com/arshiaghaf/baseline/pull/268)), ([#273](https://github.com/arshiaghaf/baseline/pull/273))

### Fixed

- Contributor Homebrew maintenance tests now handle delayed saves without timing out or leaving unfinished work. ([#265](https://github.com/arshiaghaf/baseline/pull/265))
- Overlapping refreshes now share Homebrew inventory reads instead of running metadata checks concurrently. ([#274](https://github.com/arshiaghaf/baseline/pull/274))
- Failed Homebrew lock notifications no longer leave operations locked or prevent queued work from continuing. ([#274](https://github.com/arshiaghaf/baseline/pull/274))
- Failed Homebrew or mas checks now finish, preserve successful results, and allow retry. ([#275](https://github.com/arshiaghaf/baseline/pull/275))
- Overlapping tool checks now share probes instead of starting duplicate checks. ([#275](https://github.com/arshiaghaf/baseline/pull/275))
- Quitting Baseline now cancels delayed failure and progress updates once shutdown is accepted. ([#276](https://github.com/arshiaghaf/baseline/pull/276))

## 0.7.0 — 2026-10-10

### Highlights

- **Clean up Homebrew from `Settings`.** `Clean up Homebrew` explains its installation-wide effects and asks for confirmation. ([#256](https://github.com/arshiaghaf/baseline/pull/256))
- **Choose whether Baseline appears in the Dock.** `Show Dock icon` includes safeguards that keep an app entry point available. ([#259](https://github.com/arshiaghaf/baseline/pull/259))
- **Use shortcuts from the menu bar.** Right-click the icon to refresh, open `Settings`, check for Baseline updates, or quit. ([#259](https://github.com/arshiaghaf/baseline/pull/259))
- **Keep pinned packages out of updates.** Pinned Homebrew packages are labeled and excluded from updates and queues. ([#255](https://github.com/arshiaghaf/baseline/pull/255))

### Added

- General > Update Tools now offers a confirmed `Clean up Homebrew` action with an explanation of its installation-wide effects. ([#256](https://github.com/arshiaghaf/baseline/pull/256))
- Settings now includes `Show Dock icon`, with safeguards that keep an entry point available. ([#259](https://github.com/arshiaghaf/baseline/pull/259))
- The menu-bar icon now offers right-click actions for Refresh, Settings, Check for Updates, and Quit. ([#259](https://github.com/arshiaghaf/baseline/pull/259))
- The compact popover now stays in the current full-screen Space. ([#259](https://github.com/arshiaghaf/baseline/pull/259))

### Fixed

- Removed a vulnerable formatter from Electron download tooling while preserving proxy connections, TLS trust, and credentials. ([#253](https://github.com/arshiaghaf/baseline/pull/253))
- Baseline's own updates now stay on its dedicated update route instead of appearing among ordinary app or Homebrew updates. ([#254](https://github.com/arshiaghaf/baseline/pull/254))
- Homebrew actions now use verified installed package identities and avoid collisions between taps. ([#254](https://github.com/arshiaghaf/baseline/pull/254)), ([#255](https://github.com/arshiaghaf/baseline/pull/255))
- Saved package state now survives proven Homebrew package renames. ([#254](https://github.com/arshiaghaf/baseline/pull/254)), ([#255](https://github.com/arshiaghaf/baseline/pull/255))
- Pinned Homebrew packages are now labeled and excluded from updates and queues. ([#255](https://github.com/arshiaghaf/baseline/pull/255))
- Ordinary Homebrew updates and installs now follow Homebrew's native cleanup policy without extra global cleanup or dependency-removal commands. ([#256](https://github.com/arshiaghaf/baseline/pull/256))
- Explicit Homebrew cleanup now safely reconciles inventory and pending refreshes before allowing queued updates to continue. ([#256](https://github.com/arshiaghaf/baseline/pull/256))
- Contributor regression tests now better cover package ownership, pins, and lifecycle behavior. ([#257](https://github.com/arshiaghaf/baseline/pull/257))
- Asynchronous cleanup tests now finish their work before removing fixtures. ([#260](https://github.com/arshiaghaf/baseline/pull/260))

## 0.6.3 — 2026-10-09

### Highlights

- **Keep settings and history through save failures.** Concurrent changes save safely, and a valid backup can recover a corrupt primary file. ([#245](https://github.com/arshiaghaf/baseline/pull/245))
- **Keep failure details until they are resolved.** Update and install errors remain available after refresh or relaunch until retried or dismissed. ([#248](https://github.com/arshiaghaf/baseline/pull/248))
- **Get more accurate version checks.** Sparkle checks avoid false updates while retaining valid build-only updates. ([#245](https://github.com/arshiaghaf/baseline/pull/245)), ([#252](https://github.com/arshiaghaf/baseline/pull/252))
- **Follow refresh progress more easily.** Refreshes reuse cached information and keep progress feedback responsive. ([#248](https://github.com/arshiaghaf/baseline/pull/248))
- **Avoid a macOS launch crash.** The bundled Electron update fixes a startup crash on macOS. ([#246](https://github.com/arshiaghaf/baseline/pull/246))

### Added

- Contributor checks now cover macOS 27 on Apple Silicon. ([#247](https://github.com/arshiaghaf/baseline/pull/247))
- Update and install failure details now remain available after refresh or relaunch until retried or dismissed. ([#248](https://github.com/arshiaghaf/baseline/pull/248))

### Fixed

- Settings and history now save safely during concurrent changes and recover from a valid backup when the primary file is corrupt. ([#245](https://github.com/arshiaghaf/baseline/pull/245))
- Failed Homebrew inventory reads no longer remove installed items or their update routes. ([#245](https://github.com/arshiaghaf/baseline/pull/245))
- Install queues recover when saving history fails. ([#245](https://github.com/arshiaghaf/baseline/pull/245))
- Updated Electron to fix a macOS launch crash. ([#246](https://github.com/arshiaghaf/baseline/pull/246))
- Contributor Electron smoke tests use isolated history-integrity providers instead of the host Keychain. ([#246](https://github.com/arshiaghaf/baseline/pull/246))
- Refreshes reuse unchanged icons and cached metadata, cancel obsolete lookups, and keep progress updates responsive. ([#248](https://github.com/arshiaghaf/baseline/pull/248))
- Packaged apps now have ad-hoc resource seals and must pass strict recursive signature verification. ([#251](https://github.com/arshiaghaf/baseline/pull/251))
- Sparkle updates now compare marketing versions and builds consistently, avoid false updates from matching build annotations, and retain valid build-only updates after relaunch or temporary lookup failures. ([#245](https://github.com/arshiaghaf/baseline/pull/245)), ([#252](https://github.com/arshiaghaf/baseline/pull/252))

## 0.6.2 — 2026-10-04

### Highlights

- **macOS 15 or later is now required.** The supported minimum is reflected in the app and installation documentation. ([#236](https://github.com/arshiaghaf/baseline/pull/236))
- **Patched tools prepare release downloads.** Archive-extraction tooling addresses known security advisories. ([#242](https://github.com/arshiaghaf/baseline/pull/242)), ([#243](https://github.com/arshiaghaf/baseline/pull/243))

### Added

- Baseline now requires macOS 15 or later. ([#236](https://github.com/arshiaghaf/baseline/pull/236))

### Fixed

- Updated archive extraction dependencies to address security advisories and preserve safe extraction behavior in development tooling. ([#242](https://github.com/arshiaghaf/baseline/pull/242)), ([#243](https://github.com/arshiaghaf/baseline/pull/243))

## 0.6.1 — 2026-09-27

### Highlights

- **Contributor checks use fewer resources.** Large update-list tests reduce memory and search work without dropping size-limit coverage. ([#233](https://github.com/arshiaghaf/baseline/pull/233))

### Fixed

- Formula index boundary tests now reduce fixture allocation and search work while preserving coverage above the cask byte limit. ([#233](https://github.com/arshiaghaf/baseline/pull/233))

## 0.6.0 — 2026-07-23

### Highlights

- **See updates that change only a build number.** Homebrew app updates with unchanged marketing versions remain available and appear in `Recently Updated` after installation. ([#186](https://github.com/arshiaghaf/baseline/pull/186))
- **Read long version changes without broken cards.** Update cards contain long version text and show the complete value on hover. ([#187](https://github.com/arshiaghaf/baseline/pull/187))

### Fixed

- Long app and Homebrew version changes now stay within update cards while preserving the full old-to-new value on hover. ([#187](https://github.com/arshiaghaf/baseline/pull/187))
- Homebrew cask updates that change only build metadata now remain visible, can be installed, and appear in Recently Updated after completion. ([#186](https://github.com/arshiaghaf/baseline/pull/186))

## 0.5.2 — 2026-06-28

### Highlights

- **Keep apps on the right update route.** Apps installed outside Homebrew no longer get sent through unrelated Homebrew updates. ([#181](https://github.com/arshiaghaf/baseline/pull/181))

### Fixed

- App updates now use Homebrew only when the installed cask actually owns the app, preventing direct-download or self-updating apps from being routed through unrelated cask catalog matches. ([#181](https://github.com/arshiaghaf/baseline/pull/181))

## 0.5.1 — 2026-06-26

### Highlights

- **Check the right versions for Mac apps.** Native Mac App Store apps with iPad compatibility information no longer pick up iOS versions. ([#180](https://github.com/arshiaghaf/baseline/pull/180))

### Fixed

- Native Mac App Store apps with UIKit compatibility metadata now stay on the Mac update path instead of accepting iOS catalog versions. ([#180](https://github.com/arshiaghaf/baseline/pull/180))

## 0.5.0 — 2026-06-26

### Highlights

- **Follow Homebrew progress more smoothly.** Progress rings advance through each stage using reported command progress. ([#179](https://github.com/arshiaghaf/baseline/pull/179))
- **Understand your `Profile` totals.** Toolbar guidance explains privacy, counting, and the source mix. ([#177](https://github.com/arshiaghaf/baseline/pull/177))
- **Find updates for Safari web extensions.** Compatible extension apps can use App Store fallback results without changing ordinary Mac app checks. ([#176](https://github.com/arshiaghaf/baseline/pull/176))
- **Clear cached downloads after successful work.** Homebrew updates and Discover installs treat cleanup failures as notices rather than failed installations. ([#178](https://github.com/arshiaghaf/baseline/pull/178))

### Added

- Profile stats now surface privacy and counting guidance in toolbar controls, with clearer source-mix percentages and cleaner Profile layout. ([#177](https://github.com/arshiaghaf/baseline/pull/177))
- Homebrew progress rings now advance smoothly through each stage while keeping Homebrew output as the source of truth. ([#179](https://github.com/arshiaghaf/baseline/pull/179))

### Fixed

- Safari web extension apps can now use App Store software fallback results without allowing ordinary Mac App Store apps to pick up iOS-style versions. ([#176](https://github.com/arshiaghaf/baseline/pull/176))
- Homebrew updates and Discover installs now clean up cached downloads after successful runs while treating cleanup failures as non-blocking notices. ([#178](https://github.com/arshiaghaf/baseline/pull/178))

## 0.4.0 — 2026-06-22

### Highlights

- **Search from a focused overlay.** The main window offers keyboard shortcuts and compact action results in a command palette. ([#147](https://github.com/arshiaghaf/baseline/pull/147))
- **Keep available updates during temporary failures.** A brief lookup failure no longer removes an App Store or Sparkle update for an unchanged app. ([#152](https://github.com/arshiaghaf/baseline/pull/152))
- **Queue updates while Homebrew is busy.** `Update Brews` can queue eligible visible updates behind current work. ([#157](https://github.com/arshiaghaf/baseline/pull/157))
- **Keep the app list in sync with scan folders.** Adding or removing a scan folder refreshes the visible app list immediately. ([#159](https://github.com/arshiaghaf/baseline/pull/159))

### Added

- Search now opens as a command-palette overlay in the main window, with keyboard shortcuts, focus restoration, and compact action results across apps, Homebrew, Discover, installed, and ignored items. ([#147](https://github.com/arshiaghaf/baseline/pull/147))

### Fixed

- Sparkle appcast checks now block IPv6 hosts that hide loopback or private IPv4 addresses while still allowing public IPv6 feeds. ([#151](https://github.com/arshiaghaf/baseline/pull/151))
- Available App Store and Sparkle updates no longer disappear during temporary lookup failures when the installed app has not changed. ([#152](https://github.com/arshiaghaf/baseline/pull/152))
- Mac-capable UIKit App Store apps now stay on the Mac App Store update path, including mixed iPad/Mac metadata. ([#153](https://github.com/arshiaghaf/baseline/pull/153))
- Development tooling now uses the patched `tar` version for GHSA-vmf3-w455-68vh / CVE-2026-53655. ([#154](https://github.com/arshiaghaf/baseline/pull/154))
- Homebrew cask updates now use greedy upgrades where needed, matching Baseline's outdated detection while leaving formula updates unchanged. ([#156](https://github.com/arshiaghaf/baseline/pull/156))
- `Update Brews` can now queue eligible visible updates while Homebrew is already busy. ([#157](https://github.com/arshiaghaf/baseline/pull/157))
- Apps in added or removed scan folders now refresh immediately so the visible app list stays in sync. ([#159](https://github.com/arshiaghaf/baseline/pull/159))

## 0.3.1 — 2026-06-14

### Highlights

- **Release downloads have consistent build numbers.** Stable downloads carry a build number derived from their release version. ([#143](https://github.com/arshiaghaf/baseline/pull/143))

### Fixed

- Release artifacts now use version-derived build numbers for stable releases while preserving explicit rebuild overrides and development fallbacks. ([#143](https://github.com/arshiaghaf/baseline/pull/143))

## 0.3.0 — 2026-06-13

### Highlights

- **See your local update and install activity.** The `Profile` tab shows totals, source mix, and top apps and tools using signed local history. ([#138](https://github.com/arshiaghaf/baseline/pull/138))
- **Find apps reached through aliases.** Valid app links are scanned without showing duplicate copies of the same installation. ([#128](https://github.com/arshiaghaf/baseline/pull/128))
- **Queue app updates while Homebrew is busy.** App update clicks can wait behind current work instead of starting overlapping commands. ([#126](https://github.com/arshiaghaf/baseline/pull/126))
- **See more consistent app and activity icons.** App, Homebrew, and `Profile` icons have more consistent depth and alignment. ([#141](https://github.com/arshiaghaf/baseline/pull/141))

### Added

- Settings now include a private local Profile stats tab with update and install totals, source mix, top apps/tools, signed local history, and Keychain integrity checks. ([#138](https://github.com/arshiaghaf/baseline/pull/138))
- App, Homebrew, and Profile stats icon treatments now use more consistent depth, alignment, and source-specific styling. ([#141](https://github.com/arshiaghaf/baseline/pull/141))

### Fixed

- Symlinked `.app` entries are now scanned when they resolve to directories, with canonical-path deduplication to avoid duplicate app rows. ([#128](https://github.com/arshiaghaf/baseline/pull/128))
- Homebrew commands now run through a shared lock so installs, refreshes, updates, uninstalls, and tool checks do not overlap; app update clicks can queue while Homebrew is busy. ([#126](https://github.com/arshiaghaf/baseline/pull/126))

## 0.2.0 — 2026-06-07

### Highlights

- **Check iPhone and iPad apps installed on Mac.** Supported App Store apps use the lookup path appropriate to their installed platform. ([#121](https://github.com/arshiaghaf/baseline/pull/121)), ([#122](https://github.com/arshiaghaf/baseline/pull/122))
- **Keep newer refresh results.** Older checks that finish late no longer replace the results of a newer refresh. ([#111](https://github.com/arshiaghaf/baseline/pull/111))
- **See genuine updates in your recent history.** `Recently Updated` requires an installed version or supported build number to advance. ([#109](https://github.com/arshiaghaf/baseline/pull/109)), ([#114](https://github.com/arshiaghaf/baseline/pull/114))
- **Retry failed Discover installs.** Failed Homebrew installs return to an actionable state for another attempt. ([#110](https://github.com/arshiaghaf/baseline/pull/110))
- **Avoid actions for unavailable tools.** Discover and App Store helper controls reflect whether their supporting tools are available. ([#124](https://github.com/arshiaghaf/baseline/pull/124)), ([#132](https://github.com/arshiaghaf/baseline/pull/132))

### Added

- Release automation now publishes changelog-derived release notes and can dispatch the Homebrew cask update workflow after the GitHub Release is available. ([#119](https://github.com/arshiaghaf/baseline/pull/119)), ([#120](https://github.com/arshiaghaf/baseline/pull/120))
- Baseline now supports iOS and iPad App Store apps that run on Mac, using local App Store evidence and UIKit idiom metadata to choose the correct App Store lookup path. ([#121](https://github.com/arshiaghaf/baseline/pull/121)), ([#122](https://github.com/arshiaghaf/baseline/pull/122))

### Fixed

- `Update Brews` excludes hidden app-backed casks, including ignored app-backed casks in search scopes. ([#113](https://github.com/arshiaghaf/baseline/pull/113))
- Reused Electron windows no longer accumulate duplicate setup listeners. ([#112](https://github.com/arshiaghaf/baseline/pull/112))
- Main-window and Settings navigation stay synchronized through the preload bridge. ([#112](https://github.com/arshiaghaf/baseline/pull/112))
- Failed Discover installs clear stale failure state when retried and return to a retryable state after the transient failure delay. ([#110](https://github.com/arshiaghaf/baseline/pull/110))
- Recently Updated entries now require real installed-version progress, including Sparkle build-version advances when the marketing version is unchanged. ([#109](https://github.com/arshiaghaf/baseline/pull/109)), ([#114](https://github.com/arshiaghaf/baseline/pull/114))
- Overlapping refreshes no longer allow stale scan or lookup results to overwrite newer snapshot state. ([#111](https://github.com/arshiaghaf/baseline/pull/111))
- Homebrew inventory reads are skipped after the executable is confirmed unavailable, without presenting a failed inventory notice. ([#123](https://github.com/arshiaghaf/baseline/pull/123))
- Discover install controls disable when Homebrew is unavailable, including a main-process guard against stale install requests. ([#124](https://github.com/arshiaghaf/baseline/pull/124))
- Homebrew-backed app rows use validated external fallback pages unless installed inventory proves ownership; unmanaged `brew upgrade --cask` fallback is removed, and saved rows can derive a canonical fallback URL. ([#125](https://github.com/arshiaghaf/baseline/pull/125))
- Sparkle-origin apps now require installed Homebrew cask ownership before using Homebrew fallback updates, while unowned cask rows remain visible. ([#131](https://github.com/arshiaghaf/baseline/pull/131))
- The App Store `mas` preference retains its saved value but stays disabled until the helper becomes available. ([#132](https://github.com/arshiaghaf/baseline/pull/132))
- Refresh interval edits now commit reliably after typing. ([#127](https://github.com/arshiaghaf/baseline/pull/127))

## 0.1.0 — 2026-05-31

### Highlights

- **Use Baseline in a window or from the menu bar.** The rebuilt Mac app keeps both views and checks public App Store, Sparkle, and Homebrew update sources. ([#19](https://github.com/arshiaghaf/baseline/pull/19))
- **Search consistently across the app.** Search works across the main sections, and choosing a section dismisses it without losing your query. ([#70](https://github.com/arshiaghaf/baseline/pull/70))
- **Keep ignored items together.** Ignored Mac apps and Homebrew items appear in one sidebar view. ([#45](https://github.com/arshiaghaf/baseline/pull/45))
- **Choose your appearance.** `Settings` can follow the system or use light or dark mode. ([#65](https://github.com/arshiaghaf/baseline/pull/65))
- **Find new Baseline releases from the toolbar.** A shortcut appears in the main window when a newer release is available. ([#115](https://github.com/arshiaghaf/baseline/pull/115))

### Added

- README screenshots and feature placement were updated for Search, Apps, Homebrew, ignored items, optional `mas`/`brew` behavior, and fallback behavior when CLI tooling is unavailable. ([#8](https://github.com/arshiaghaf/baseline/pull/8)), ([#9](https://github.com/arshiaghaf/baseline/pull/9)), ([#13](https://github.com/arshiaghaf/baseline/pull/13))
- Settings now include a local diagnostics report for support and troubleshooting, including report counts, source summaries, and optional tool status. ([#10](https://github.com/arshiaghaf/baseline/pull/10))
- Preview validation tooling now builds, tests, packages, installs, smoke-launches Baseline, and prepares unsigned release notes with checksums. ([#12](https://github.com/arshiaghaf/baseline/pull/12))
- GitHub Actions CI validates pull requests and pushes to main. ([#18](https://github.com/arshiaghaf/baseline/pull/18))
- Tag-driven unsigned DMG release infrastructure generates checksum sidecars, with public CI and release documentation. ([#18](https://github.com/arshiaghaf/baseline/pull/18))
- Baseline migrated from the legacy Swift/Tuist app to Electron, Vite, React, TypeScript, and Tailwind while preserving the macOS full window, compact menu bar tray window, and public update detection through App Store lookup, Sparkle/DevMate appcasts, and Homebrew metadata. ([#19](https://github.com/arshiaghaf/baseline/pull/19))
- Public contributor/support documentation now reflects the Electron stack, and stale Xcode/Tuist generated artifact ignore rules were removed. ([#21](https://github.com/arshiaghaf/baseline/pull/21))
- The legacy Swift/Tuist source was removed from `main`; the previous implementation is archived at branch `legacy/swift` and tag `swift-final`. ([#19](https://github.com/arshiaghaf/baseline/pull/19)), ([#21](https://github.com/arshiaghaf/baseline/pull/21))
- Sidebar iconography, spacing, installed-section grouping, toolbar icon styling, and count badges were polished. ([#31](https://github.com/arshiaghaf/baseline/pull/31))
- GitHub issue auto-labeling now classifies core labels, UI/theme reports, and explicit existing label matches. ([#37](https://github.com/arshiaghaf/baseline/pull/37))
- The All sidebar tab now uses the `Server` icon. ([#38](https://github.com/arshiaghaf/baseline/pull/38))
- Full-window update, Recently Updated, and Ignored surfaces were redesigned as responsive card grids while the compact menu bar view stays list-based. ([#39](https://github.com/arshiaghaf/baseline/pull/39))
- Minimal renderer scrollbar styling was added for light and dark themes. ([#41](https://github.com/arshiaghaf/baseline/pull/41))
- Homebrew presentation metadata now distinguishes formulae, app casks, CLI casks, package casks, and generic casks without changing command semantics. ([#44](https://github.com/arshiaghaf/baseline/pull/44))
- GPL-3.0-only licensing and copyright ownership are clearer across source, docs, SPDX headers, and the native macOS About panel. ([#56](https://github.com/arshiaghaf/baseline/pull/56))
- Ignored macOS apps and ignored Homebrew items appear together in an Ignored sidebar tab. ([#45](https://github.com/arshiaghaf/baseline/pull/45))
- Installed app and Homebrew sections use card layouts while search results remain row-based. ([#45](https://github.com/arshiaghaf/baseline/pull/45))
- Settings now include a persisted toggle for showing or hiding the menu bar icon, with tray lifecycle behavior that destroys the compact popover while hidden. ([#58](https://github.com/arshiaghaf/baseline/pull/58))
- README positioning and screenshots describe the current full-window and menu bar app, with installation guidance, limitations, and first-release infrastructure documentation. ([#57](https://github.com/arshiaghaf/baseline/pull/57)), ([#61](https://github.com/arshiaghaf/baseline/pull/61)), ([#64](https://github.com/arshiaghaf/baseline/pull/64))
- Appearance settings now support System Default, Light Mode, and Dark Mode through Electron `nativeTheme`. ([#65](https://github.com/arshiaghaf/baseline/pull/65))
- The Baseline Icon Composer source, generated `.icns`, and refreshed app icon artwork are included in packaged apps. ([#66](https://github.com/arshiaghaf/baseline/pull/66)), ([#67](https://github.com/arshiaghaf/baseline/pull/67))
- The packaged macOS bundle identifier is `com.arshiaghaf.baseline`. ([#68](https://github.com/arshiaghaf/baseline/pull/68))
- Installed app and installed Homebrew search matches now render as cards while Discover results keep the existing row layout. ([#69](https://github.com/arshiaghaf/baseline/pull/69))
- Release preparation accepts exact unversioned or semver-versioned Unreleased headings and rejects malformed matches. ([#74](https://github.com/arshiaghaf/baseline/pull/74)), ([#76](https://github.com/arshiaghaf/baseline/pull/76))
- Scheduled and manual unsigned preview validation builds, mounts, installs, and smoke-launches the DMG. ([#78](https://github.com/arshiaghaf/baseline/pull/78))
- The GPL-3.0-only badge uses a static value to avoid invalid dynamic license metadata, following the earlier badge-cache refresh. ([#77](https://github.com/arshiaghaf/baseline/pull/77)), ([#80](https://github.com/arshiaghaf/baseline/pull/80))
- The app icon source and packaged `.icns` artwork were refreshed, with contributor smoke-test shutdown stabilized. ([#79](https://github.com/arshiaghaf/baseline/pull/79))
- Release validation runs broader macOS CI coverage, production dependency audits, and deterministic Electron smoke tests with graceful app shutdown. ([#78](https://github.com/arshiaghaf/baseline/pull/78)), ([#81](https://github.com/arshiaghaf/baseline/pull/81))
- README copy, structure, badges, screenshots, installation notes, and project status explain the app and its supported sources more clearly. ([#85](https://github.com/arshiaghaf/baseline/pull/85))
- Version and build metadata now flow through shared app metadata, macOS `CFBundleVersion`, Settings, About, diagnostics, release preparation, and Electron smoke coverage. ([#86](https://github.com/arshiaghaf/baseline/pull/86))
- Settings now use a dedicated in-app sidebar with General, Appearance, and Diagnostics sections, including grouped Update Tools, refresh, scan-directory, and version details. ([#87](https://github.com/arshiaghaf/baseline/pull/87))
- App card typography now matches Settings row scale, including title, source, version, and detail spacing. ([#95](https://github.com/arshiaghaf/baseline/pull/95))
- Action menus and update buttons use consistent text sizing, and action popovers are fully opaque. ([#95](https://github.com/arshiaghaf/baseline/pull/95))
- Settings panel borders and row separators are softer. ([#95](https://github.com/arshiaghaf/baseline/pull/95))
- Baseline now checks GitHub Releases for app updates and shows a main-window toolbar shortcut when a newer release is available. ([#115](https://github.com/arshiaghaf/baseline/pull/115))

### Fixed

- Cached update results are preserved when lightweight refresh lookups fail transiently. ([#16](https://github.com/arshiaghaf/baseline/pull/16))
- Homebrew placeholder icons now use explicit light/dark appearance, appearance-aware cache keys, and compact menu icon rendering that follows the SwiftUI color scheme. ([#17](https://github.com/arshiaghaf/baseline/pull/17))
- Configured app directories are scanned recursively without descending into discovered `.app` bundles. ([#20](https://github.com/arshiaghaf/baseline/pull/20))
- Settings can refresh tool readiness through a typed IPC/preload API. ([#20](https://github.com/arshiaghaf/baseline/pull/20))
- Successful Homebrew single-item retries and maintenance cycles now clear affected failure markers. ([#24](https://github.com/arshiaghaf/baseline/pull/24))
- Compact menu bar window positioning now aligns to the tray item, clamps to the display work area, and shows as a focused popover. ([#25](https://github.com/arshiaghaf/baseline/pull/25))
- Toolbar search collapse now handles outside clicks, ignores inside-control clicks, preserves active search text until cleared, and lets adjacent toolbar actions fire. ([#27](https://github.com/arshiaghaf/baseline/pull/27)), ([#28](https://github.com/arshiaghaf/baseline/pull/28))
- The compact menu bar dashboard no longer preselects Search on first tray open. ([#29](https://github.com/arshiaghaf/baseline/pull/29))
- Recently Updated now de-duplicates cask-backed app rows while preserving standalone Homebrew recent rows. ([#30](https://github.com/arshiaghaf/baseline/pull/30))
- Self-updated Homebrew cask state now reconciles installed casks with scanned app bundle versions only when cask metadata proves the app match. ([#32](https://github.com/arshiaghaf/baseline/pull/32))
- Sparkle appcast URL policy now rejects IPv4-mapped loopback/private hosts and unspecified hosts such as `0.0.0.0` and `::`. ([#35](https://github.com/arshiaghaf/baseline/pull/35))
- `fast-xml-parser` and the lockfile were updated to clear the production dependency audit finding for the transitive XML builder package. ([#36](https://github.com/arshiaghaf/baseline/pull/36))
- Homebrew recently updated retention tests now use an injected cutoff clock for deterministic results. ([#42](https://github.com/arshiaghaf/baseline/pull/42))
- Homebrew cask/app linking now persists explicit app links, avoids CLI/binary target false matches, suppresses duplicate app-backed cask rows, and prunes stale recently updated records. ([#43](https://github.com/arshiaghaf/baseline/pull/43))
- Ignored item action menus stay fully saturated while ignored card and row content remains visually muted. ([#59](https://github.com/arshiaghaf/baseline/pull/59))
- Sidebar update badges keep the All, Apps, and Homebrew counts stable while search filtering is active. ([#60](https://github.com/arshiaghaf/baseline/pull/60))
- Toolbar search now works consistently across Apps, Homebrew, Installed, Ignored, and Discovery; selecting a sidebar tab or Settings exits active search while preserving the query for next use. ([#70](https://github.com/arshiaghaf/baseline/pull/70))
- Bundle icon extraction now preserves app icons when `sips` produces grayscale-only PNG output from ICNS conversion. ([#82](https://github.com/arshiaghaf/baseline/pull/82))
- App rows/cards that update through matched Homebrew casks now show cask progress, completion, and failure states, including a brief successful state before refresh moves the item to Recently Updated. ([#91](https://github.com/arshiaghaf/baseline/pull/91))
- Batch Homebrew updates now target only non-ignored, valid outdated tokens instead of letting a broad `brew upgrade` affect ignored items. ([#92](https://github.com/arshiaghaf/baseline/pull/92))
- Sidebar update badges are hidden when their count is zero. ([#93](https://github.com/arshiaghaf/baseline/pull/93))
- Failed Homebrew update indicators now clear for retries and fall back to a retryable Update state after a short delay. ([#83](https://github.com/arshiaghaf/baseline/pull/83))
- Homebrew outdated and inventory JSON parsing now reads valid JSON from stdout even when Homebrew emits warnings on stderr after wake or concurrent package-manager activity. ([#88](https://github.com/arshiaghaf/baseline/pull/88))
