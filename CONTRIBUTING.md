# Contributing to Baseline

Use an Apple Silicon Mac running macOS 15 or later for packaging and desktop
validation. Select the Node version in [`.node-version`](.node-version), then run
`npm ci` and `npm start`.

Keep changes easy to review. Add regression tests for changed behavior and
update user-facing instructions when the workflow changes.

Use [CI](.github/workflows/ci.yml) for the automated validation steps and
[Validation](docs/VALIDATION.md) for manual and release checks. In the PR,
distinguish verified results from checks you could not run. Changes that cross
an update, local process, or data boundary need an explicit review of that
boundary and what remains unverifiable in a synthetic fixture.

Baseline is a standalone Mac app. Adding a hosted backend, private Apple
frameworks or bundled credentials requires a separate product decision. If
Baseline cannot establish a safe direct operation, offer the external update
action rather than guessing.
