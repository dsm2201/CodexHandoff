# Build and test

## Publishing a stable release

1. Update the version in `package.json` and both references in `scripts/Preview.ps1`. Update the changelog and test notes. Keep the public key in `lib/release-key.json` unchanged.
2. Run `npm install`, `npm run build` and `npm test` on Windows x64. Building first also exercises the launcher staging path in the router test. Inspect the file list printed by vsce. Keep runtime settings, SSH material and test user data outside the repository and the VSIX.
3. Use `pwsh -NoProfile -File scripts/sign.ps1` from the maintainer's Windows profile. This uses a non-exportable RSA signing key in the Windows current-user key store. Only the public key is part of the repository. The signature covers the extension ID, stable version and SHA-256 digest, each followed by LF.
4. Run `node test/update-smoke.js <older-trusted-vsix>` on a machine with a per-user VS Code installation. The isolated test uses the real install command and signed package with local GitHub fixtures. It does not update the normal profile.
5. Push the reviewed commit and matching `vX.Y.Z` tag to the intended repository. Prepare a GitHub Release as a draft. Attach both `codex-handoff-X.Y.Z.vsix` and `codex-handoff-X.Y.Z.vsix.sig` before publishing as the latest stable release. A commit, draft or prerelease alone does not trigger an install.
6. Check the release from a previous installation in an isolated window. Confirm the new version after reloading. The launcher copied to global storage is updated separately through Check and apply when its code changes.

The private key is tied to the signing Windows account and machine. Plan a transition while that key is still available. If it is lost, users need a trusted manual installation with the new public key. The initialization option in the signing script is for a new independent project with no existing key or pin. Forks must also change the repository and updater URLs before distributing their own builds.

## Local checks

For version 0.5.1 the status bar opens Diagnostics. In an isolated workbench, run `node test/panel.js <temporary-root> open`, then use `en`, `ru`, `report`, `all`, `cancel` or `auto`. Use `wizard` to return to the original setup flow. The tests in health.test.js and panel.test.js use fake RPC replies and simulated VS Code commands to cover revoked sessions, SSH trust, profile mismatch, stale status and safe repair actions.

On Windows x64 use Node.js 24+, npm, Windows PowerShell, OpenSSH and the .NET Framework 4 compiler. Run `npm install` and `npm run build` inside this folder. The output is written to the sibling release folder. The VSIX contains a compiled Windows launcher and the allowlisted files in .vscodeignore. The launcher uses the Node runtime in the local VS Code executable. Only the optional build and test commands require a separate Node.js installation.

* `npm test` exercises validation, prompts, device plan import, SSH argument handling, throwaway keys, a fixture for authorized_keys, RPC routing and rollback. It uses no real SSH authorizations.
* `node test/live.js` requires an existing trusted mesh configuration and the standard per-user VS Code location. Reads the catalog and thread metadata only.
* `node test/directions.js here second third` explicitly tests all six directions through three trusted, already configured SSH aliases. Run only on a network you administer.
* Workbench smoke tests use a unique temporary folder named handoff-isolated-* with dedicated data and extension directories. Install the VSIX into those paths first. `node test/workbench.js <temporary-root> [official-extension-path]` launches a separate debug instance. Run `node test/panel.js <temporary-root> open`, then use state, devices, legacy, prompt, test, reverse (with a trusted local alias), finish or snap. Close it with the close action after testing. No debugger is used by the preview or production extension.

To use the personal preview on this PC, place scripts/Preview.cmd and scripts/Preview.ps1 beside the VSIX. Double-click Preview.cmd. Its VS Code settings are isolated, but it uses the real local Codex installation, existing login and SSH configuration. The preview is not a security sandbox. Any changes to Windows services, access rules or projects are real. No such setup is needed for existing SSH. Leave the normal VS Code profile untouched when running the preview.
