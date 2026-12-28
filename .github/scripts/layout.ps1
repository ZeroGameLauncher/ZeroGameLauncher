# Turns the packaged app into what people unzip: Zero.exe and zero_files.
param([Parameter(Mandatory)][string]$App, [Parameter(Mandatory)][string]$To)
$ErrorActionPreference = 'Stop'

New-Item -ItemType Directory $To | Out-Null
Move-Item $App "$To/zero_files"

# Chromium loads it only for WebGPU, which Zero does not use. Electron left it
# out itself until October 2025 (its pull requests 41120 and 48342).
Remove-Item "$To/zero_files/dxcompiler.dll"

# -sdel removes the original
7z a -mx=9 -sdel "$To/zero_files/LICENSES.chromium.7z" "$To/zero_files/LICENSES.chromium.html" | Out-Null
if ($LASTEXITCODE) { Write-Host '::error::The licences were not compressed'; exit 1 }

# The same source gives the same file, so an update of Zero does not change it.
# winget refuses to update or remove programs whose files have changed.
$csc = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -find '**\Roslyn\csc.exe' | Select-Object -First 1
& $csc /nologo /target:winexe /optimize /deterministic /win32icon:public\program.ico /reference:System.Windows.Forms.dll "/out:$To\Zero.exe" meta\starter.cs
if ($LASTEXITCODE) { Write-Host '::error::The starter did not compile'; exit 1 }
# In C, since it stays open during a game and .NET would need far more memory
$tools = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -find 'VC\Auxiliary\Build\vcvarsall.bat' | Select-Object -First 1
$target = if ($env:RUNNER_ARCH -eq 'ARM64') { 'arm64' } else { 'x64' }
$output = (Resolve-Path "$To/zero_files").Path
Set-Content "$env:RUNNER_TEMP\game.bat" "@call `"$tools`" $target`r`n@cl /nologo /O1 /MT /W3 /utf-8 /Brepro `"/Fo$env:RUNNER_TEMP\game.obj`" `"/Fe$output\zero_game.exe`" meta\game.c user32.lib gdi32.lib advapi32.lib crypt32.lib /link /subsystem:windows /Brepro"
& "$env:RUNNER_TEMP\game.bat"
if ($LASTEXITCODE) { Write-Host '::error::The helper for games did not compile'; exit 1 }
