# Construit dist/Onda-Setup-<version>.exe :
#   installateur WPF + archive zip de dist/win-unpacked + longueur (Int64) + "ONDAPAK1"
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$pkg = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$version = $pkg.version
$unpacked = Join-Path $root 'dist\win-unpacked'
if (-not (Test-Path (Join-Path $unpacked 'Onda.exe'))) { throw "dist\win-unpacked\Onda.exe introuvable : lancez d'abord npm run dist:app" }

Write-Host "Installateur Onda $version"
dotnet build (Join-Path $PSScriptRoot 'OndaSetup.csproj') -c Release -nologo -v q "-p:Version=$version"
if ($LASTEXITCODE -ne 0) { throw 'Echec de la compilation de l''installateur' }
$stub = Join-Path $PSScriptRoot 'bin\Release\net48\OndaSetup.exe'

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = Join-Path $root 'dist\payload.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }
[System.IO.Compression.ZipFile]::CreateFromDirectory($unpacked, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

$out = Join-Path $root "dist\Onda-Setup-$version.exe"
$fs = [System.IO.File]::Create($out)
try {
    $s = [System.IO.File]::OpenRead($stub); $s.CopyTo($fs); $s.Dispose()
    $z = [System.IO.File]::OpenRead($zip); $len = $z.Length; $z.CopyTo($fs); $z.Dispose()
    $tail = [BitConverter]::GetBytes([long]$len)
    $fs.Write($tail, 0, 8)
    $magic = [System.Text.Encoding]::ASCII.GetBytes('ONDAPAK1')
    $fs.Write($magic, 0, 8)
} finally { $fs.Dispose() }
Remove-Item $zip -Force

$mb = [math]::Round((Get-Item $out).Length / 1MB, 1)
Write-Host "OK : $out ($mb Mo)"
