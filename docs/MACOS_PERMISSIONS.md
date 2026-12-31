# macOS permissions

Baseline does not require a blanket privacy grant before checking updates.
It reads app metadata in accessible application folders and queries public update
sources. Additional scan folders can need access to the selected location.

## When an update needs approval

- **App Management** allows software to modify or remove other apps. macOS can
  require this when an update tool changes a protected app bundle. Follow the
  macOS notification, or open **System Settings > Privacy & Security > App
  Management**, and review the app identified by macOS. If the notification names
  Baseline, enable Baseline there, then retry the action.
- **Administrator authorization** is separate. Baseline never asks for your Mac
  password. If an installer needs administrator access, use the developer’s
  instructions. Check who provided the installer before approving a change.
- **App Store sign-in** is an account requirement, separate from both permissions
  above. If an optional `mas` update cannot complete, Baseline opens its external
  update route. You can disable **Use mas for App Store updates** to use App Store
  links instead.

A floating guide appears once on first use at the bottom centre of the active display, without changing the dashboard
or opening Settings automatically. Reopen it from **General > Update Tools > Open
guided setup**. Its **Open Settings** button requests the App Management pane using
a best-effort macOS deep link. If a different page opens, use the manual path above.
Move the floating guide by its header if it covers Settings. Its app card is a
drag source when available; it does not point at a detected system control.
The guide follows Baseline’s light/dark appearance and opens Settings only from
its explicit button.

Enable Baseline's existing switch first. If it is absent and the pane accepts
app drops, drag the app icon into its list; otherwise use the + button, if
available, to select the app. Adding an app is not proof that access is enabled.
Use Settings’ app picker as a keyboard alternative. Dragging uses the verified currently running packaged app bundle, including a
separately named preview. The entire app card is the drag source. Its image is derived from the running
app’s shipped icon, with a Retina representation for the native drag. Development
builds retain manual guidance. Do not assume granting a preview verifies access for another installed copy;
retry the intended copy. Keep a regular installation
in Applications so its path remains stable. The guide requests no Accessibility
or Screen Recording access and does not inspect Settings controls.

Baseline cannot read an App Management grant status. Opening System Settings
does not grant permission. A command's permission error can also mean an
unwritable folder or another restriction; it does not establish a particular
privacy denial. You can continue checking other apps without granting access.

macOS associates a grant with the app's code signing identity, rather than
its version. The official Developer ID releases use a stable bundle identifier
and signing team, so normal signed updates should retain the grant. If a grant
was created for an older ad-hoc or local development build, macOS may no longer
recognize it after installing the signed release. Turn on the installed Baseline
in App Management. If the existing entry still fails, remove just that entry,
add the installed Baseline from Applications, enable it, and restart Baseline
before retrying. Do not grant Full Disk Access as a workaround.

Baseline does not ask for Accessibility, Automation, or Full Disk Access for
ordinary update checks. Sparkle appcasts supply update information; Baseline
opens the publisher page or installed app rather than installing those updates
itself. The publisher's updater handles its own authorization.

Local profile statistics use a Baseline-owned Keychain secret. Keychain access
is separate from privacy grants. Official Baseline releases starting with 0.13.0
are Developer ID signed and Apple-notarized. Gatekeeper and organization-managed
policies remain separate from privacy grants; see the [installation instructions](../README.md#install).

## When Homebrew needs another step

Ordinary updates run in Baseline. Before changing a cask, Baseline checks what
Homebrew would install or remove. If the change needs administrator access or
the steps can’t be verified, look for the item in **Next steps** in the app or
menu bar. Choose **Open App** to check for updates there, **Visit Developer
Website** for the developer’s instructions, or **View on Homebrew** for the
package listing. The available option depends on what Baseline can verify.
Batch updates don’t open apps or sites for you.

Installing directly from a developer does not register a Homebrew installation.
For removal, follow the developer’s uninstall instructions. Removing an app
alone can leave services and Homebrew records behind. Choose **Check Again**
to rescan after a change. The app version can change while Homebrew still
lists the old package. Opening a link or an app never counts as an update.

## Tool compatibility

- Baseline uses Homebrew 7.0.7 or later for changes, including metadata updates
  and cleanup. Older or unrecognized versions retain read-only checks using
  local metadata, which can be out of date. Baseline cannot safely use an
  unverified Homebrew installation to update Homebrew itself.
- Baseline sets `HOMEBREW_NO_SUDO=1`, disables automatic metadata updates during
  commands, disconnects input and removes inherited password helpers. Homebrew’s
  launcher filters ordinary environment variables and reads `brew.env`. Baseline
  refuses conflicting settings without editing those files. This is not a sandbox
  for third-party code.
- Baseline checks package names, pins, installed and target versions, and
  available recipe checksums before each change. It skips packages that no
  longer match the request. **Check Again** refreshes the available choices.
- Cask support is conservative. Simple app moves can run directly. Missing or
  ambiguous receipts, Ruby removal hooks, service changes and complex recipes
  can require a separate step. Running a package installer directly would skip
  Homebrew’s recipe and receipt handling. macOS Authorization Services grants
  rights to an authorized operation and supplies no password for Homebrew’s
  `sudo` process.
- With **Use mas for App Store updates** enabled, Baseline can try an unprivileged
  upgrade with recognized mas 1–3 versions. Newer macOS versions may prevent
  these upgrades. For mas 4 or newer, unknown versions or a missing tool,
  Baseline uses the App Store route. The same applies if the mas executable
  changes during the version check. Baseline never runs mas as root.

## Sources

- [Apple Authorization Services](https://developer.apple.com/documentation/security/authorization-services)
- [Apple guidance on elevating privileges](https://developer.apple.com/library/archive/documentation/Security/Conceptual/SecureCodingGuide/Articles/AccessControl.html)
- [Apple guidance on installing and uninstalling apps](https://support.apple.com/guide/mac-help/install-and-uninstall-other-apps-mh35835/mac)
- [Homebrew command settings](https://docs.brew.sh/Manpage)
- [Homebrew no-sudo support](https://github.com/Homebrew/brew/commit/bbfa5f865b7f7053db3a98212ead9ff403a394ab)
- [Homebrew 7.0.7 launcher](https://github.com/Homebrew/brew/blob/7.0.7/bin/brew), [command execution](https://github.com/Homebrew/brew/blob/7.0.7/Library/Homebrew/system_command.rb) and [cask receipts](https://github.com/Homebrew/brew/blob/7.0.7/Library/Homebrew/cask/tab.rb)
- [Apple: Privacy & Security settings](https://support.apple.com/guide/mac-help/change-privacy-security-settings-on-mac-mchl211c911f/mac)
- [Apple: What's new in privacy, WWDC22](https://developer.apple.com/videos/play/wwdc2022/10096/)
- [Apple DTS: File system permissions, TCC and responsible code](https://developer.apple.com/forums/thread/678819)
- [Electron: systemPreferences APIs](https://www.electronjs.org/docs/latest/api/system-preferences)
- [Homebrew: Cask Cookbook](https://docs.brew.sh/Cask-Cookbook)
- [mas 4 documentation](https://github.com/mas-cli/mas/blob/v4.0.0/README.md)
- [Current mas root-privilege requirements](https://github.com/mas-cli/mas#root-privileges)
