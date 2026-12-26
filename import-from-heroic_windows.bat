<# :
@echo off
rem Copies your data from an installed Heroic into this Zero folder. Heroic itself is only read.
title Import from Heroic
set "HERE=%~dp0"
set "SELF=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-Expression (Get-Content -Raw -LiteralPath $env:SELF)"
set "RESULT=%ERRORLEVEL%"
echo.
pause
exit /b %RESULT%
#>
$ErrorActionPreference = 'Stop'
$backup = $null
try {
  $src  = Join-Path $env:APPDATA 'heroic'
  # This file is in zero_files, the data is next to that folder
  $root = $env:HERE.TrimEnd('\')
  if ((Split-Path -Leaf $root) -eq 'zero_files') { $root = Split-Path $root }
  $data = Join-Path $root 'data'
  $dst  = Join-Path $data 'heroic'

  Write-Host ''
  Write-Host 'IMPORT FROM HEROIC' -ForegroundColor Cyan
  Write-Host 'Copies your logins, settings, library and playtime from Heroic to Zero.'
  Write-Host ''
  Write-Host "  From Heroic:  $src"
  Write-Host "  To Zero:      $dst"
  Write-Host ''
  Write-Host 'Heroic is only read. It keeps its data and keeps working.'
  Write-Host ''

  if (-not (Test-Path -LiteralPath (Join-Path $root 'Zero.exe'))) { throw "Zero.exe is not in $root. Put this file back in the zero_files folder and run it again." }
  if (-not (Test-Path -LiteralPath $src)) { throw "No Heroic data found in $src. Heroic was never started by this Windows user." }
  $running = Get-Process Heroic, Zero -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($running) { throw "$($running.Name) is still running. Quit it from the icon next to the clock, then run this file again." }

  New-Item -ItemType Directory -Force $data | Out-Null
  if (Test-Path -LiteralPath $dst) {
    $name = 'heroic.backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
    Rename-Item -LiteralPath $dst -NewName $name
    $backup = Join-Path $data $name
  }

  Write-Host '[1/2] Copying your Heroic data. This can take a few minutes...'
  $log = robocopy $src $dst /E /XJ /R:1 /W:1 /NFL /NDL /NJH /NJS /NP /XD Cache 'Code Cache' GPUCache DawnGraphiteCache DawnWebGPUCache Crashpad /XF lockfile
  if ($LASTEXITCODE -ge 8) { throw "Some files could not be copied (robocopy code $LASTEXITCODE).`n$($log -join "`n")" }

  # Paths inside the settings still point at the Heroic folder
  Write-Host '[2/2] Pointing the copied settings at the Zero folder...'
  $old = $src.Replace('\', '\\') + '\\'
  $new = $dst.Replace('\', '\\') + '\\'
  Get-ChildItem -LiteralPath $dst -Recurse -File -Filter *.json | ForEach-Object {
    $text = [IO.File]::ReadAllText($_.FullName)
    $fixed = $text.Replace($old, $new)
    if ($fixed -cne $text) { [IO.File]::WriteAllText($_.FullName, $fixed) }
  }

  $count = @(Get-ChildItem -LiteralPath $dst -Recurse -File -Force).Count
  Write-Host ''
  Write-Host "DONE. $count files copied from Heroic to Zero." -ForegroundColor Green
  Write-Host 'Start Zero.exe. You do not need to run this file again.' -ForegroundColor Green
  if (Test-Path -LiteralPath (Join-Path $data 'settings')) {
    Write-Host ''
    Write-Host 'Zero already had data. Its next start replaces it, and keeps the old data in'
    Write-Host "a folder named data.backup next to $data"
  }
  if ($backup) {
    Write-Host ''
    Write-Host 'Zero already had data. It was replaced, and the old data was kept in:'
    Write-Host "  $backup"
  }
  exit 0
} catch {
  Write-Host ''
  Write-Host 'THE IMPORT DID NOT FINISH' -ForegroundColor Red
  Write-Host "$_" -ForegroundColor Red
  Write-Host 'Nothing in Heroic was changed.'
  if ($backup) { Write-Host "The data Zero had before is in $backup" }
  exit 1
}
