# Windows PowerShell 5.1. Only called following a local modal confirmation.
param([Parameter(Mandatory=$true)][string]$Request)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
    $q = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Request)) | ConvertFrom-Json
    $admin = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($q.action -in @('server','client')) {
        if (!$admin) {exit 11}
        $feature = if ($q.action -eq 'server') {'OpenSSH.Server~~~~0.0.1.0'} else {'OpenSSH.Client~~~~0.0.1.0'}
        $installed = (Get-WindowsCapability -Online -Name $feature).State -eq 'Installed'
        if (!$installed) {
            $before = Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue
            $res = Add-WindowsCapability -Online -Name $feature
            if ($q.action -eq 'server' -and !$before) {
                # New installs must start with no generic inbound rule.
                $generic = Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue
                if ($generic) { $generic | Disable-NetFirewallRule | Out-Null }
            }
            if ($res.RestartNeeded) { exit 12 }
        }
        if ($q.action -eq 'server') {
            Set-Service -Name sshd -StartupType Automatic
            Start-Service -Name sshd
        }
        exit 0
    }
    if ($q.action -notin @('allow','revoke')) {exit 13}
    if ($q.machine -ne $env:COMPUTERNAME -or $q.login -ne $env:USERNAME) {exit 14}
    if (!$admin) {exit 11}
    if ($q.tag -notmatch '^[a-f0-9]{32}$') {exit 15}
    $name = 'CodexHandoff-' + $q.tag
    $tag = ' handoff-' + $q.tag
    # Default Windows OpenSSH admin group file. Do not edit sshd_config.
    $dir = Join-Path $env:ProgramData 'ssh'
    $file = Join-Path $dir 'administrators_authorized_keys'
    if (!(Test-Path -LiteralPath $dir)) {exit 16}
    if ((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {exit 16}
    $utf = [Text.UTF8Encoding]::new($false,$true)
    $prev = ''
    $exists = Test-Path -LiteralPath $file
    if ($exists) {
        if ((Get-Item -LiteralPath $file -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {exit 16}
        $prev = [IO.File]::ReadAllText($file,$utf)
    }
    $next = [Regex]::Replace($prev, '(?m)^from="[0-9.]+"[^\r\n]*' + $tag + '\r?(\n|$)', '')
    $rule = Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue
    if ($q.action -eq 'allow') {
        if ($q.ip -notmatch '^[0-9.]+$' -or ([ipaddress]$q.ip).AddressFamily -ne 'InterNetwork') {exit 15}
        if ($q.command -cnotmatch '^powershell\.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand [a-zA-Z0-9+/=]+$') {exit 15}
        if ($q.key -cnotmatch '^ssh-ed25519 [a-zA-Z0-9+/]{68}$' -or [int]$q.port -lt 1 -or [int]$q.port -gt 65535) {exit 15}
        if ($next.Contains($q.key)) {exit 17}
        $row = 'from="' + $q.ip + '",restrict,command="' + $q.command + '" ' + $q.key + $tag
        if ($row.Length -ge 7900) {exit 15}
        if ($next.Length -and !$next.EndsWith([Environment]::NewLine) -and !$next.EndsWith([char]10)) {$next += [Environment]::NewLine}
        $next += $row + [Environment]::NewLine
        if (!$exists) {
            $stream = [IO.File]::Open($file,'CreateNew','Write','None')
            $stream.Close()
            & "$env:SystemRoot\System32\icacls.exe" $file '/inheritance:r' '/grant:r' '*S-1-5-32-544:F' '*S-1-5-18:F' | Out-Null
            if ($LASTEXITCODE) {exit 18}
        }
    }
    if ($next -cne $prev) {
        if ([IO.File]::ReadAllText($file,$utf) -cne $prev) {exit 19}
        [IO.File]::WriteAllText($file,$next,$utf)
    }
    try {
        if ($rule) { $rule | Remove-NetFirewallRule }
        if ($q.action -eq 'allow') {
            New-NetFirewallRule -Name $name -DisplayName ('Codex Handoff ' + $q.ip) -Direction Inbound -Protocol TCP -LocalPort ([int]$q.port) -RemoteAddress $q.ip -Action Allow -Service sshd | Out-Null
        }
    } catch {
        if ($q.action -eq 'allow' -and [IO.File]::ReadAllText($file,$utf) -ceq $next) {[IO.File]::WriteAllText($file,$prev,$utf)}
        throw
    }
    exit 0
} catch {
    Write-Error -ErrorAction Continue $_.Exception.Message
    exit 20
}