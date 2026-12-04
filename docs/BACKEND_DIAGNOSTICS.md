# On-demand Homebrew diagnostics

On-demand reports are diagnostic observations, not repair actions. A service
count is not proof that an individual package is safe to update or remove.
Unknown producer states remain unknown; do not infer operation outcomes or
copy arbitrary raw tool output into a report. A separate product decision is
needed before adding crash collection or service management. Do not expand
this read-only scope to tap, pin, removal or Brewfile management. Baseline’s
current update policy is in [Self-updates](SELF_UPDATES.md).

The [IPC contract](../src/shared/ipc.ts) and fixture suites
[`homebrewDiagnosticsService`](../ElectronTests/homebrewDiagnosticsService.test.ts)
and [`homebrewServiceDiagnostics`](../ElectronTests/homebrewServiceDiagnostics.test.ts)
are authoritative for request shape, projections and status semantics.

These schema decisions follow Homebrew primary sources:
[macOS config formatter](https://github.com/Homebrew/brew/blob/7.0.4/Library/Homebrew/extend/os/mac/system_config.rb#L55-L57),
[config environment loop](https://github.com/Homebrew/brew/blob/7.0.4/Library/Homebrew/system_config.rb#L158-L180),
[recognized environment keys](https://github.com/Homebrew/brew/blob/7.0.4/Library/Homebrew/env_config.rb#L795-L814),
[service JSON output](https://docs.brew.sh/rubydoc/Homebrew/Cmd/Services/InfoSubcommand.html#run-instance_method)
and [service error precedence](https://docs.brew.sh/rubydoc/Homebrew/Services/FormulaWrapper.html#error%3F-instance_method).
