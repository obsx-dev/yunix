param(
  [switch]$Signed
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "== Yunix desktop release build =="
Write-Host "Signed updater artifacts: $Signed"

if ($Signed) {
  if (-not $env:TAURI_SIGNING_PRIVATE_KEY) {
    throw "TAURI_SIGNING_PRIVATE_KEY is required for signed updater artifacts. Do not commit this key."
  }
  # TAURI_SIGNING_PRIVATE_KEY_PASSWORD may be empty if the key has no password.
}

Write-Host "Building desktop frontend..."
npm run build:desktop

Write-Host "Building Tauri Windows installer..."
if ($Signed) {
  npm run tauri:build:release
} else {
  npm run tauri:build
}

$bundleRoot = Join-Path $root "src-tauri\target\release\bundle"
Write-Host ""
Write-Host "Build complete. Check artifacts under:"
Write-Host "  $bundleRoot"
if (Test-Path $bundleRoot) {
  Get-ChildItem $bundleRoot -Recurse -File | Where-Object { $_.Extension -in '.exe','.msi','.nsis','.zip','.sig','.json' -or $_.Name -like '*.nsis.zip*' -or $_.Name -like 'latest.json' } | Select-Object FullName, Length, LastWriteTime | Format-Table -AutoSize
}
