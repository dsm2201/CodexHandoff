# Run in Windows PowerShell or pwsh as the release maintainer.
[CmdletBinding()]
param([switch]$Initialize, [string]$Package)
$ErrorActionPreference = 'Stop'
$base = Split-Path -Parent $PSScriptRoot
$pin = Join-Path $base 'lib\release-key.json'
$name = 'dsm2201.CodexHandoff.Signing.1'
$provider = [Security.Cryptography.CngProvider]::MicrosoftSoftwareKeyStorageProvider
if ($Initialize) {
    if ((Test-Path -LiteralPath $pin) -or [Security.Cryptography.CngKey]::Exists($name,$provider)) {throw 'Key or pin already exists'}
    $options = [Security.Cryptography.CngKeyCreationParameters]::new()
    $options.Provider = $provider
    $options.KeyUsage = [Security.Cryptography.CngKeyUsages]::Signing
    $options.ExportPolicy = [Security.Cryptography.CngExportPolicies]::None
    $options.Parameters.Add([Security.Cryptography.CngProperty]::new('Length',[BitConverter]::GetBytes(3072),[Security.Cryptography.CngPropertyOptions]::None))
    $key = [Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::Rsa,$name,$options)
} else {
    $key = [Security.Cryptography.CngKey]::Open($name,$provider)
}
$rsa = [Security.Cryptography.RSACng]::new($key)
function Format-Base64Url([byte[]]$bytes) {
    [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
}
try {
    $pub = $rsa.ExportParameters($false)
    $info = [ordered]@{ kty='RSA'; n=Format-Base64Url $pub.Modulus; e=Format-Base64Url $pub.Exponent }
    $json = ConvertTo-Json -InputObject $info -Compress
    if ($Initialize) {
        [IO.File]::WriteAllText($pin,$json,[Text.Encoding]::ASCII)
        Write-Output 'Created non-exportable signing key for current Windows user and public release pin.'
        return
    }
    $known = Get-Content -LiteralPath $pin -Raw | ConvertFrom-Json
    if ($info.n -cne $known.n -or $info.e -cne $known.e) {throw 'Unexpected signing key'}
    $version = (Get-Content -LiteralPath (Join-Path $base 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
    if ($version -notmatch '^\d+\.\d+\.\d+$') {throw 'Expected a stable version'}
    $file = "codex-handoff-$version.vsix"
    if (!$Package) {$Package = Join-Path (Split-Path -Parent $base) "release\$file"}
    $path = (Resolve-Path -LiteralPath $Package).Path
    if ((Split-Path -Leaf $path) -cne $file) {throw 'Unexpected filename'}
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $stream = [IO.File]::OpenRead($path)
    try {
        $digest = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash.ToLowerInvariant()
        $stream.Position = 0
        $zip = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Read,$true)
        try {
            foreach ($part in @('extension/package.json','extension/lib/release-key.json')) {
                $read = [IO.StreamReader]::new($zip.GetEntry($part).Open())
                try {$obj = $read.ReadToEnd() | ConvertFrom-Json} finally {$read.Dispose()}
                if ($part -eq 'extension/package.json') {
                    if ($obj.name -cne 'codex-handoff' -or $obj.publisher -cne 'dsm2201' -or $obj.version -cne $version) {throw 'Unexpected extension'}
                } elseif ($obj.n -cne $known.n -or $obj.e -cne $known.e) {throw 'Wrong public key'}
            }
        }finally{$zip.Dispose()}
        $message = "dsm2201.codex-handoff" + [char]10 + $version + [char]10 + $digest + [char]10
        $signature = $rsa.SignData([Text.Encoding]::ASCII.GetBytes($message), [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
        [IO.File]::WriteAllBytes($path+'.sig',$signature)
        Write-Output "$file sha256 $digest"
    }finally{$stream.Dispose()}
}finally{$rsa.Dispose();$key.Dispose()}
