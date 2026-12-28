# Maintainer release workflow

A stable release is one approved commit, one verified CI candidate, one
Developer ID signed and notarized app, and one set of published assets. The
release workflow never receives a signing key. Use this process only for an
explicitly authorized release; a tooling PR, local build, or rehearsal is not
release authorization.

## 1. Plan and approve

On the maintainer Mac, use a clean checkout of `main`. Fetch tags and
fast-forward; preserve unrelated work. Install the pinned Node version from
`.node-version`, run `npm ci`, and authenticate GitHub CLI as the repository
maintainer.

```sh
npm run release -- plan
```

This read-only command verifies the last published stable tag and current
remote main, reconciles the package version and previous changelog, and prints
the exact commit range and next calendar release version. Inspect the actual
commits and associated merged PRs in that range (including direct commits and
reverts). Do not infer inclusion from PR numbers or dates. Write user-facing
notes only for material changes; omit routine dependency-bot maintenance.
Future versions use `YYYY.MDD.N`: the local date when preparing the release in
America/Toronto (numeric month × 100 + day, without leading zeroes), followed
by the release sequence for that date (1–99). For example, the next release
on December 28, 2026, after the historic v0.13.3 display title would be
`2026.1228.2`. The next day starts at `2026.1229.1`. The numeric Sparkle
build is 1,000,000 + (whole UTC days from 2026-01-01 × 100) + sequence,
which increases across the legacy-to-calendar transition and every future
release. The finalized changelog date must match the version. Once the
version is prepared, signing and publication may finish after midnight
without rebuilding, provided the exact staged assets and chronological sequence
are still valid.
Preview builds with an explicit build-number override disable the stable update
feed; publishing rejects overrides.

Ask the maintainer to approve the exact version and notes. Stop if there are
no material outcomes or the source or tag is ambiguous.

Prepend a section to `CHANGELOG.md`:

```markdown
## <version> — YYYY-MM-DD

### Highlights

- **User-facing outcome.** Concrete detail. ([#PR](https://github.com/arshiaghaf/baseline/pull/PR))

### Added

- Specific added behavior.

### Fixed

- Specific corrected behavior.
```

Use the maintainer's local date and actual PR/commit links. Keep notes direct,
accurate and free of implementation-only noise. Include only applicable
sections. The exact same extracted notes will be used in GitHub and Sparkle.
After approval, update package and lockfile versions without creating a tag:

```sh
npm version <version> --no-git-tag-version --ignore-scripts
node scripts/release-notes.mjs <version>
```

Inspect the diff; only the intended changelog and version fields should change.
For the fastest release, wait for the current code commit's full main CI
matrix to finish before pushing the release metadata commit. Pushing early
can cancel that run, requiring the release commit to run the full matrix again.
Commit them with `chore: prepare <version> release` and normal push to main.
Run the normal validation suite and wait for the exact release commit's main
CI run. A single-parent main push containing only changelog changes, or a
changelog and synchronized package/lockfile root version bump, may use the
lightweight CI-scope job. It checks the actual tree diff and requires every
full-matrix job in the exact successful main-push attempt of its code
ancestor. Intervening Markdown-only commits may be walked back (at most 32)
using independently validated tree diffs, never lightweight job success as
code evidence. A Markdown correction after a version bump can be validated
before tagging; two untested version bumps cannot inherit the same proof.
Uncertain evidence runs the full matrix. The release coordinator
replays the proof independently before staging or publishing. Never reuse
unrelated green checks or force-push. Create and push
the exact annotated `v<version>` tag only after approval and CI. The tag
workflow builds the unsigned release candidate and uploads it to Actions; it
does not create a public release.

## 2. Prepare the distribution locally

Use the exact tagged commit and successful release-candidate workflow run ID.
The maintainer needs an available Developer ID Application certificate and a
working `notarytool` Keychain profile. Staging verifies the certificate and tests
the profile with Apple’s [read-only history check](https://developer.apple.com/documentation/technotes/tn3147-migrating-to-the-latest-notarization-tool)
before downloading the CI artifact or signing. If that check fails, test
`xcrun notarytool history --keychain-profile <profile>` in the same session.
If a credential is missing, stop; the maintainer can provision it through
Apple and `notarytool store-credentials` without exposing secrets. Keep the
existing Sparkle publisher key in Keychain and do not export or rotate it.
Official releases must keep the same Developer ID team and designated code
requirement as v0.13.0 so macOS can recognize them as the same app for privacy
grants. The release lane verifies both before notarization and when archiving
and extracting the public Sparkle ZIP. Certificate renewal within the same team
is supported; a team transfer requires explicit migration planning.

```sh
export BASELINE_SIGNING_IDENTITY='Developer ID Application: <name> (<team ID>)'
export BASELINE_NOTARY_PROFILE='<existing Keychain profile name>'
npm run release -- stage <version> <successful-tag-run-id>
```

The stage command checks exact main CI, tag identity and tag run; verifies
the GitHub artifact digest, enclosed checksum and disk image; copies the app
and re-signs it locally with the shared hardened-runtime policy. It submits an
app ZIP to Apple, requires acceptance, staples and assesses the app, packages
a signed DMG, submits the DMG to Apple, staples and assesses it, then mounts it
read-only. Sparkle's ZIP is archived from that exact stapled app and checked
after extraction, then the ZIP, release notes and feed are signed by the
existing Sparkle key. Nothing is published by this stage.

The stage directory `dist/signed-updates-<version>/` contains the five
distribution assets plus local provenance:

- `Baseline-<version>.dmg` and `Baseline-<version>.dmg.sha256`
- `Baseline-<version>-arm64.zip`
- `Baseline-<version>-arm64.md`
- `appcast.xml`
- `provenance.json` (local only; not uploaded)

The draft step also uploads `Baseline.dmg` as a byte-identical copy of the
verified versioned DMG. The public verification checks the digest at the
[permanent download URL](https://github.com/arshiaghaf/baseline/releases/latest/download/Baseline.dmg).
The alias does not change the Sparkle feed or the Homebrew cask.

Historical releases through 0.12.0 retain their original unsigned DMG
filename and are never rewritten. Unsigned CI and local builds remain useful
for validation, not the public delivery lane. A successful prepared directory
is never overwritten; reuse it. If a preparation fails, diagnose the named
stage, inspect Apple rejection logs if applicable, and do not fall back to
unsigned distribution. A Git common-directory lock prevents concurrent
coordinator invocations. After a crash, verify no release preparer is still
running before removing an abandoned empty lock; never delete another
process's active directory.

Before publishing the first Developer ID release, test an isolated existing
ad-hoc installation updating to a Developer ID signed app with an unchanged
disposable Sparkle publisher key:

```sh
npm run build
BASELINE_SELF_UPDATE_FIXTURE_TESTS=1 \
BASELINE_SELF_UPDATE_DEVELOPER_ID="$BASELINE_SIGNING_IDENTITY" \
npm test -- ElectronTests/selfUpdateLifecycle.test.ts -t "transitions an ad-hoc"
```

Use an authorized desktop lane. This tests the signature transition with an
isolated profile and does not submit the fixture to Apple. Also assess and test
the notarized distribution candidate before publication. Verify startup, no user-data loss, and the correct update
route for direct and Homebrew-managed copies. Do not promise an in-place
transition if the test reveals macOS privacy or signing-identity prompts.
Starting with 0.13.1, supported direct and Homebrew installations use the same
Sparkle updater inside Baseline. Homebrew remains an external update option;
verify that the tap declares the app as self-updating once this patch is public.

## 3. Draft, verify, publish and update Homebrew

```sh
npm run release -- draft <version>
npm run release -- publish <version> v<version>
npm run release -- tap <version>
# Wait for the exact dispatched tap workflow to succeed.
npm run release -- verify <version>
```

The draft command verifies notarization and Sparkle signatures, checks
changelog equality, validates CI provenance, and uploads only missing files;
existing uploads must match local size and SHA-256 digest exactly. The
publish command requires the explicit approved tag twice, verifies the
complete draft and marks it latest. It then verifies public unauthenticated
downloads, including the fixed latest appcast URL, against the prepared
bytes. Never overwrite or move a shipped release. A failed public verification
after publication is an incident, not authorization to republish or clobber
assets.

The tap and final verify commands recheck current release metadata and small
public feed/notes/checksum files. They reuse the local receipt for the large
DMG/ZIP only when the exact release identity, asset IDs, digests and commit
still match; otherwise they download and verify the full set again.
The tap command skips a matching cask and
dispatches the existing tap workflow with a unique request ID. That workflow
checks the latest stable tag and DMG/checksum before updating the URL, version
and SHA-256. Verify the exact run's conclusion and then run the final verify
command, which independently checks all published assets and the live cask.
If a release is already published after an interruption, resume at tap/verify;
do not create another draft or tag.

The tap updater's notarized-filename support landed before 0.13.0. The
coordinator still verifies this contract before publishing every release;
withhold publication if any required check fails.
Never install or replace the maintainer's app as a side effect of publishing;
installation is a distinct authorized step. Preserve approved artifacts until
verification is complete and then clean only task-created artifacts/worktrees.

## References

- [Apple distribution signing](https://developer.apple.com/documentation/xcode/creating-distribution-signed-code-for-the-mac/)
- [Apple notarization workflow](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow/)
- [Sparkle publishing](https://sparkle-project.org/documentation/publishing/)
- [GitHub release drafts and immutable releases](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)
