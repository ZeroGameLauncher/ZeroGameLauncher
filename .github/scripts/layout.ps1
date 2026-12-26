# Turns the packaged app into what people unzip: Zero.exe and zero_files.
param([Parameter(Mandatory)][string]$App, [Parameter(Mandatory)][string]$To)
$ErrorActionPreference = 'Stop'

New-Item -ItemType Directory $To | Out-Null
Move-Item $App "$To/zero_files"

# -sdel removes the original
7z a -mx=9 -sdel "$To/zero_files/LICENSES.chromium.7z" "$To/zero_files/LICENSES.chromium.html" | Out-Null
if ($LASTEXITCODE) { Write-Host '::error::The licences were not compressed'; exit 1 }

# The same source gives the same file, so an update of Zero does not change it.
# winget refuses to update or remove programs whose files have changed.
$csc = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -find '**\Roslyn\csc.exe' | Select-Object -First 1
& $csc /nologo /target:winexe /optimize /deterministic /win32icon:public\program.ico /reference:System.Windows.Forms.dll "/out:$To\Zero.exe" meta\starter.cs
if ($LASTEXITCODE) { Write-Host '::error::The starter did not compile'; exit 1 }
& $csc /nologo /target:winexe /optimize /deterministic "/out:$To\zero_files\zero_game.exe" meta\game.cs
if ($LASTEXITCODE) { Write-Host '::error::The helper for games did not compile'; exit 1 }
