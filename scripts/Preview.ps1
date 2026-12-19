# Local preview of the installed Codex extension. Does not edit the normal VS Code settings.
$ErrorActionPreference = 'Stop'
try {
    $package = Join-Path $PSScriptRoot 'codex-handoff-0.5.1.vsix'
    $cli = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\bin\code.cmd'
    if (!(Test-Path -LiteralPath $cli)) { $cli = Join-Path $env:ProgramFiles 'Microsoft VS Code\bin\code.cmd' }
    if (!(Test-Path -LiteralPath $cli)) { $cli = (Get-Command code.cmd -ErrorAction Stop).Source }
    $editor = [IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $cli) '..\Code.exe'))
    $preview = Join-Path $env:LOCALAPPDATA 'CodexHandoff\WizardPreview'
    $userData = Join-Path $preview 'editor'
    $extDir = Join-Path $preview 'extensions'
    $profile = Join-Path $userData 'User'
    $ui = Join-Path $profile 'settings.json'
    $codex = Get-ChildItem (Join-Path $env:USERPROFILE '.vscode\extensions') -Directory -Filter 'openai.chatgpt-*' | Where-Object {Test-Path (Join-Path $_.FullName 'bin\windows-x86_64\codex.exe')} | Sort-Object {[version](($_.Name -split '-')[1])} -Descending | Select-Object -First 1
    if (!$codex) {throw 'Install OpenAI Codex for Windows x64 in regular VS Code first.'}
    if (!(Test-Path -LiteralPath $package)) {throw 'VSIX missing. Keep Preview.ps1 and the VSIX in the same folder.'}
    New-Item -ItemType Directory -Force -Path $profile,$extDir | Out-Null
    if (!(Test-Path -LiteralPath $ui)) {
        $settings = [ordered]@{
            'window.title' = 'Codex Handoff | Preview'
            'window.restoreWindows' = 'none'
            'extensions.autoUpdate' = 'off'
            'extensions.autoCheckUpdates' = $false
            'workbench.startupEditor' = 'none'
            'update.mode' = 'none'
            'chatgpt.localeOverride' = 'ru-RU'
            'telemetry.telemetryLevel' = 'off'
            'codexHandoff.openOnStartup' = $true
        }
        [IO.File]::WriteAllText($ui,($settings|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
    }
    Remove-Item Env:\VSCODE_IPC_HOOK_CLI -ErrorAction SilentlyContinue
    Remove-Item Env:\ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
    $stamp = Join-Path $preview 'vsix.sha256'
    $hash = (Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash
    if (!(Test-Path -LiteralPath $stamp) -or [IO.File]::ReadAllText($stamp) -ne $hash -or !(Test-Path -LiteralPath (Join-Path $extDir 'dsm2201.codex-handoff-0.5.1\extension.js'))) {
        & $cli --user-data-dir $userData --extensions-dir $extDir --install-extension $package --force
        if ($LASTEXITCODE) {throw 'Could not install preview VSIX.'}
        [IO.File]::WriteAllText($stamp,$hash)
    }
    if ($env:HANDOFF_PREPARE_ONLY -ne '1') {
        $arguments = '--user-data-dir "' + $userData + '" --extensions-dir "' + $extDir + '" --extensionDevelopmentPath="' + $codex.FullName + '" --skip-welcome --skip-release-notes --disable-updates --reuse-window'
        Start-Process -FilePath $editor -ArgumentList $arguments -WindowStyle Normal
    }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
