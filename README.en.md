# Codex Handoff

[Русский](README.md) · **English** · [Download VSIX](https://github.com/dsm2201/CodexHandoff/releases/latest) · [Report an issue](https://github.com/dsm2201/CodexHandoff/issues)

Open **Refactor · Work PC** on your laptop and continue in the regular Codex sidebar. Commands and edits run on your work PC, where the project, Git checkout and original conversation live. A new chat starts locally on your laptop.

For **Windows 10/11 x64** and **VS Code Desktop 1.96+**. An independent project by [@dsm2201](https://github.com/dsm2201). The integration with OpenAI Codex is experimental. Diagnostics, recovery steps and About are available in English and Russian. The setup wizard is in Russian. The steps below include its button labels.

## Requirements

| Component | Purpose |
| --- | --- |
| [OpenAI Codex](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt) | Install in VS Code and sign in on each PC. |
| Windows OpenSSH | Use the client on the connecting PC and the server on the project PC. Install both on each PC for two-way access. |
| Connectivity | Use a LAN, [Tailscale](https://tailscale.com/download/windows) or another trusted route to SSH. The project PC needs to stay on. |
| [Codex Account Profiles](https://github.com/dsm2201/codex-account-profiles) | Optional separate extension for switching accounts. |

Remote Codex access allows file operations and commands with the remote user's permissions. Only connect your own trusted computers. Keep SSH private. You do not need to expose a port on your internet router.

## Connect your first two computers

1. Download `codex-handoff-<version>.vsix` under **Assets** in the latest stable release. In VS Code, press **Ctrl+Shift+P → Extensions: Install from VSIX…** and select that file. Repeat on the second computer. No separate Node.js installation is required to run Handoff.
2. In a trusted window, click **Handoff → Setup wizard (RU)** in the status bar. Under **Этот ПК** (This PC), enter a short label and address. Advanced settings let you choose default Codex or the profile switcher. Automatic mode uses a configured profile when available.
3. Under **Компьютеры** (Computers), add your second machine. Choose one connection method below. For two-way access repeat the setup on the second PC.
4. Click **Проверить связь** (Check connection). The wizard checks SSH, Codex startup, sign-in and the chat list. An empty history is fine. For existing SSH connections you can test the reverse direction using the first PC's alias as known by the second one.
5. Click **Проверить и применить** (Check and apply). The wizard saves the previous `chatgpt.cliExecutable` and points it at a separate Handoff launcher. Wait for tasks to finish, save files and run **Developer: Reload Window**.
6. In Codex history, open a chat labelled with the second computer's name. Ask for the host name and working directory to verify routing. Your current VS Code Explorer and terminal stay local.

### Existing SSH

Enter the SSH alias or address, username and port. Verify the server fingerprint through system SSH first. Use ssh-agent for a passphrase-protected key. Handoff requires a non-interactive connection and verifies the host key. Skip key creation and managed permissions when using existing SSH.

### Set up SSH with device cards

Managed access needs local administrator accounts, stable IPv4 addresses, standard Windows OpenSSH settings and permission to run local PowerShell scripts. Review existing firewall rules before enabling the SSH server. Windows asks for elevation when installing components or starting the service. The wizard enables automatic service startup and disables the new broad rule on a clean installation. Existing rules remain in place.

1. Prepare OpenSSH on both PCs and select **Создать ключ** (Create key). The dedicated Ed25519 private key is stored without a passphrase at `%USERPROFILE%\.ssh\codex_handoff_v1`. Protect your Windows account.
2. Exchange cards over a trusted channel. Each includes the address, username and two public keys. Choose **Вставить карточку** (Paste card) and compare both fingerprints against the original PC.
3. Choose **Разрешить вход** (Allow access) on the receiving PC. The wizard adds an IP-restricted, no-forwarding entry with a fixed Codex command in `administrators_authorized_keys` and a firewall rule for that IP and port. Revoke the old grant and repeat pairing if keys or IP addresses change.

**Промпт для Codex** (Prompt for Codex) prepares guidance for the selected machine. Review names and addresses before sending. The link only fills a draft after confirmation. Card-based access still requires fingerprint verification.

## Accounts and diagnostics

A single account works without the switcher. For multiple accounts, set up the switcher first and then Handoff. Sign in separately on each PC. Keep sign-in files local. New SSH connections use the selection in `selection.json` or the first enabled profile. A running VS Code window on the same PC can have a different selection. Switching locally does not change all remote sessions.

Select **Handoff → EN → Check all**. The check requests profile information, one chat list entry and usage limits. It sends no model prompt. Codex may refresh your sign-in. For example, **5 / 5** means three local profiles and one new SSH session to each of two other computers. This checks access. Chat locks or later model requests can still fail.

* Select **How to fix** for the target computer and recovery steps. For a local profile click **Sign in again**, choose the profile, confirm the account in your browser and select **Check again**. For a remote problem copy the steps and complete them on the indicated PC.
* If a chat is busy, wait for the response and close the conversation in the other client. If only local chats appear, verify SSH and the launcher path, then reopen history.
* Cached values can become stale. Optional checks run every five minutes for this window. Background checks skip draft connections.

## Updates and removal

**Handoff → About** shows the version, author, links and automatic update setting. By default trusted windows check public GitHub Releases a minute after startup and every 12 hours. Duplicate requests across windows are limited. Turn automatic checks off to use **Check for updates** manually.

Only newer stable releases with a `vX.Y.Z` tag, a VSIX and its matching `.vsix.sig` signature qualify. The embedded public key verifies the signature before VS Code receives the package. Update requests send normal network metadata to GitHub. They contain no chat or account data. Reload your window after active tasks finish. Apply changes to the separately deployed launcher with **Проверить и применить** (Check and apply). Updates leave SSH and the profile switcher alone.

To disable an outgoing connection, disable the computer and apply. To remove an incoming card grant, click **Отозвать вход** (Revoke access) and close existing sessions. Before uninstalling, select **Подключение → Вернуть предыдущую настройку** (Connection → Restore previous setting) and reload. If the launcher path is broken, restore the previous user-level `chatgpt.cliExecutable` or reset it for default Codex. Windows components and the SSH key pair remain installed.

[Build and release](DEVELOPMENT.md) · [Test guide in Russian](TESTING.md) · [Author](https://github.com/dsm2201)
