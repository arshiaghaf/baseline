<p align="center">
  <img src="docs/images/baseline-icon.png" width="96" alt="Baseline icon">
</p>

<h1 align="center">Baseline</h1>

[![Release](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fapi.github.com%2Frepos%2Farshiaghaf%2Fbaseline%2Freleases%2Flatest&query=%24.tag_name&label=release&color=0a0a0c&style=flat-square)](https://github.com/arshiaghaf/baseline/releases/latest)
&nbsp;
[![Minimum macOS version: 15+](https://img.shields.io/badge/macOS-15.0%2B-0a0a0c?style=flat-square)](https://github.com/arshiaghaf/baseline/releases/latest)
&nbsp;
[![Homebrew tap: arshiaghaf/tap/baseline](https://img.shields.io/badge/brew-arshiaghaf%2Ftap%2Fbaseline-6f5f4a?style=flat-square)](https://github.com/arshiaghaf/homebrew-tap)
&nbsp;
[![License: GPL-3.0-only](https://img.shields.io/badge/license-GPL--3.0--only-6e5aff?style=flat-square)](https://github.com/arshiaghaf/baseline/blob/main/LICENSE)

## Install

Requires Apple Silicon and macOS 15 or later. Starting with 0.13.0, official releases are signed with an Apple Developer ID certificate and notarized by Apple.

### Homebrew

```bash
brew install --cask arshiaghaf/tap/baseline
```

### GitHub Releases (DMG)

[Download Baseline (.dmg)](https://github.com/arshiaghaf/baseline/releases/latest/download/Baseline.dmg), open it, and drag Baseline into Applications. See [GitHub Releases](https://github.com/arshiaghaf/baseline/releases) for version history and checksums.

Starting with 0.13.1, use **Check for Updates** in Baseline for native Sparkle
updates regardless of installation method. Homebrew users can also update
externally with `brew upgrade --cask arshiaghaf/tap/baseline`.

## Baseline

Baseline is a macOS app for managing and updating installed Mac apps and Homebrew packages from one place.

It supports App Store apps, direct downloads, Sparkle-enabled apps, and Homebrew casks and formulae.

You can check for app updates, run Homebrew upgrades, search and install Homebrew packages, ignore specific items so they no longer appear as available updates, and open update pages for apps that require manual action.

![Baseline full app window showing app and Homebrew updates](docs/images/baseline-main-window.png)

## What Baseline Does

Baseline scans installed apps from system, user, and custom app directories, then checks public update sources for newer versions. It shows available updates, recently updated items, ignored items, and Homebrew discovery results without requiring a backend service or private APIs.

Baseline never asks for your Mac password. It checks whether Homebrew can make a change without administrator access. When another step is needed, Baseline can help you open the app, the developer’s website, or the Homebrew listing. [Learn how permissions and package records work](docs/MACOS_PERMISSIONS.md).

## Command line

The bundled `baseline` command supports update checks, installed-app and package
listings, exact-target update plans, controlled Homebrew updates, and explicit
app handoffs. It offers versioned JSON and operation IDs for scripts and agents,
using the same backend as the app. See the [CLI guide](docs/CLI.md) for setup,
commands, exit codes and retry behavior.

## Features

- Detects updates from App Store lookup, Sparkle and DevMate appcasts, and Homebrew metadata
- Catches up on overdue checks when your Mac wakes or unlocks if Auto refresh is on
- Provides unified update views for Mac apps, Homebrew casks, and Homebrew formulae
- Shows recently updated items so you can see what was updated and when
- Lets you ignore specific apps or Homebrew items so they stay out of the main update list
- Supports uninstalling Homebrew-managed casks and formulae from item actions
- Supports Homebrew search from the main window and menu bar tray to discover installable casks and formulae
- Lets you search installed apps and filter available updates
- Lets you hide the Dock icon in Settings > Appearance while keeping menu-bar access, with right-click actions for Refresh, Open Baseline, Settings, Check for Updates (Baseline itself), and Quit
- Provides external fallback links when local CLI tooling is unavailable

![Baseline Ignored tab showing app and Homebrew item actions](docs/images/baseline-ignored-updates.png)

![Baseline main window Homebrew search showing installable casks](docs/images/baseline-homebrew-search.png)

![Baseline menu bar tray showing app and Homebrew updates](docs/images/baseline-menu-bar.png)

## Limitations

- Update detection is best-effort and depends on public update sources exposed by installed apps, Apple lookup endpoints, and Homebrew metadata.
- Homebrew changes require Homebrew 7.0.7 or newer. If a change can’t run in Baseline, it offers a separate next step when a trusted destination is available.
- **Settings → General → App Store region** selects the catalogue for update checks (United States by default). Changing it starts a fresh check. It does not change your Apple Account or the store used for purchases and installation.
- App Store updates open the App Store when the optional `mas` tool is unavailable, needs administrator access, or has an unknown version.

## Privacy and Security

Baseline uses public update sources and local tooling. It does not require private Apple frameworks, a backend service, or an API key.

The app may query public services such as Apple lookup endpoints, Sparkle or appcast URLs declared by installed apps, and Homebrew metadata endpoints. Homebrew and `mas` actions run locally when you choose those update paths.

See [macOS permissions](docs/MACOS_PERMISSIONS.md) for conditional update approvals, administrator authorization, and recovery guidance.

Report suspected security issues using the process in [SECURITY.md](SECURITY.md).

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), follow the pull request template, and run the validation commands before opening a PR.

Developer documentation:

- [Continuous Integration](docs/CI.md)
- [Validation](docs/VALIDATION.md)

## License

Baseline is licensed under `GPL-3.0-only`. See [LICENSE](LICENSE) for the full
GNU General Public License v3.0 text.

Copyright (C) 2026-2027 Arshia Ghaf.

Distributed modified versions must remain licensed under the GPL and include
the corresponding source code, license text, copyright notices, and other notices
required by the license.
