# Runs the packaged app the way a user would, from a copy that was "moved".
# The parts don't depend on each other and run on different machines:
# move, start, play, launch, stores and update.
param([Parameter(Mandatory)][string]$App, [Parameter(Mandatory)][string]$Part)
$ErrorActionPreference = 'Stop'

# Annotations are readable on the run page without opening the log
function Note($kind, $text) {
  Write-Host "::${kind}::$("$text".Replace('%', '%25').Replace("`r", '').Replace("`n", '%0A'))"
}
trap { Note 'error' "script line $($_.InvocationInfo.ScriptLineNumber): $_"; exit 1 }
if (-not (Test-Path "$App\Zero.exe")) {
  Note 'error' "No Zero.exe in $App. dist has: $((Get-ChildItem dist -ErrorAction Ignore).Name -join ', ')"
  exit 1
}

$root = Join-Path $env:RUNNER_TEMP 'moved here (1)\Zero'
New-Item -ItemType Directory -Force (Split-Path $root) | Out-Null
Copy-Item -Recurse $App $root
$exe = "$root\Zero.exe"
if (@(Get-ChildItem $root).Count -ne 2) { Note 'error' "Not only Zero.exe and zero_files: $((Get-ChildItem $root).Name)"; exit 1 }
$data = "$root\data"

if ($Part -eq 'start') {
  Note 'notice' ('{0:N0} MB unpacked' -f ((Get-ChildItem -Recurse $root | Measure-Object Length -Sum).Sum / 1MB))
  $largest = Get-ChildItem -Recurse -File $root | Sort-Object Length -Descending | Select-Object -First 22 |
    ForEach-Object { '{0,6:N1} MB  {1}' -f ($_.Length / 1MB), $_.FullName.Substring($root.Length + 1) }
  Note 'notice' ("Largest files`n" + ($largest -join "`n"))
}

# A sideloaded .bat, stored with the path of a folder that no longer exists
$game = "$root\Games\my game (test)"
New-Item -ItemType Directory -Force $game, "$data\heroic\sideload_apps", "$data\heroic\store" | Out-Null
# Every start adds a line: interface processes, graphics processes and the
# memory of the latter in MB at that moment
@'
$all = @(Get-CimInstance Win32_Process -Filter "Name='Zero.exe'")
$gpu = @($all | Where-Object { $_.CommandLine -match '--type=gpu-process' })
$size = ($gpu | Measure-Object PrivatePageCount -Sum).Sum / 1MB
'{0} {1} {2:N0} {3}' -f @($all | Where-Object { $_.CommandLine -match '--type=renderer' }).Count, $gpu.Count, $size, ($gpu.ProcessId -join ',')
'@ | Set-Content "$game\count.ps1"
Set-Content "$game\start game.bat" "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0count.ps1`" >>`"%~dp0marker.txt`"`r`nif exist `"%~dp0args.ps1`" powershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0args.ps1`" %*`r`nif exist `"%~dp0long`" ping -n 62 127.0.0.1 >nul"
[IO.File]::WriteAllText("$data\location.txt", 'Q:\old place\Zero')
@{ games = @(@{
  runner = 'sideload'; app_name = 'ci-bat'; title = 'CI bat'
  install = @{ executable = 'Q:\old place\Zero\Games\my game (test)\start game.bat'; platform = 'Windows'; is_dlc = $false }
  art_cover = ''; art_square = ''; is_installed = $true; canRunOffline = $true
}, @{
  runner = 'sideload'; app_name = 'ci-link'; title = 'CI link'; launchUrl = 'zerotest://start'
  install = @{ platform = 'Windows'; is_dlc = $false }
  art_cover = ''; art_square = ''; is_installed = $true; canRunOffline = $true
}, @{
  runner = 'sideload'; app_name = 'ci-exe'; title = 'CI exe'
  install = @{ executable = "$root\Games\base\bin\launch.exe"; platform = 'Windows'; is_dlc = $false }
  art_cover = ''; art_square = ''; is_installed = $true; canRunOffline = $true
}) } | ConvertTo-Json -Depth 5 | Set-Content "$data\heroic\sideload_apps\library.json"
'{"skipVcRuntime": true}' | Set-Content "$data\heroic\store\config.json"
# What happens at a launch is read from the log, which is off by default
if ($Part -eq 'launch') { '{"version":"v0","defaultSettings":{"disableLogs":false}}' | Set-Content "$data\config.json" }

function Fail($text) {
  $running = @(Get-CimInstance Win32_Process -Filter "Name='Zero.exe'").CommandLine -join "`n"
  Note 'error' "$text`nrunning:`n$running`ndata: $((Get-ChildItem $data -ErrorAction Ignore).Name -join ', ')"
  Get-ChildItem -Recurse "$root\tools\logs" -Filter *.log -ErrorAction Ignore | Select-Object -First 5 | ForEach-Object {
    Note 'warning' "$($_.FullName)`n$((Get-Content $_.FullName -Tail 45) -join "`n")"
  }
  Get-Process Zero -ErrorAction Ignore | Stop-Process -Force
  exit 1
}
function WaitFor($seconds, [scriptblock]$condition) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) { if (& $condition) { return $true }; Start-Sleep -Milliseconds 500 }
  return $false
}
function Starts { if (Test-Path "$game\marker.txt") { @(Get-Content "$game\marker.txt").Count } else { 0 } }
function Processes($type) { @(Get-CimInstance Win32_Process -Filter "Name='Zero.exe'" | Where-Object CommandLine -Match "--type=$type") }
function Renderers { @(Processes 'renderer').Count }
function Graphics { Processes 'gpu-process' }
function Stop-Zero {
  Get-Process Zero -ErrorAction Ignore | Stop-Process -Force
  if (-not (WaitFor 20 { -not (Get-Process Zero -ErrorAction Ignore) })) { Fail 'Zero could not be stopped' }
}
function Memory { '{0:N0} MB' -f ((Get-Process Zero | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB) }

if ($Part -eq 'move') {
  # Folders stay whole, and nothing of the text runs as a command
  '$args[0..6] -join "|" | Set-Content "$PSScriptRoot\args.txt"' | Set-Content "$game\args.ps1"
  New-Item -ItemType Directory -Force "$data\heroic\settings\GamesConfig" | Out-Null
  $line = '-dir C:\Games\x "C:\my games\" "" it''s 100% "x\" & echo y >injected.txt & \"z"'
  @{ 'ci-bat' = @{ launcherArgs = $line }; version = 'v0'; explicit = $true } |
    ConvertTo-Json | Set-Content "$data\heroic\settings\GamesConfig\ci-bat.json"

  # 1. Launch without interface: works after a move, then exits by itself.
  $p = Start-Process $exe '--no-gui', '"heroic://launch?appName=ci-bat&runner=sideload"' -PassThru
  if (-not (WaitFor 90 { (Starts) -eq 1 })) { Fail 'the bat file did not start' }
  if (-not $p.WaitForExit(180000)) { Fail 'the app did not exit after the game' }
  Note 'notice' 'ok  bat file starts after the folder moved'
  $passed = Get-Content "$game\args.txt" -ErrorAction Ignore
  if (-not "$passed".StartsWith('-dir|C:\Games\x|C:\my games\||it''s|100%|x"')) { Fail "wrong arguments: $passed" }
  if (Get-ChildItem $root -Recurse -Filter injected.txt) { Fail 'an argument ran as a command' }
  Note 'notice' "ok  arguments arrive as they were typed: $passed"
}

function GraphicsMode { ((Graphics).CommandLine | Select-String '--use-(gl|angle)=\S+' -AllMatches).Matches.Value -join ' ' }

# Runs code inside the interface, like a click would, and returns the result
function Invoke-Interface($code) {
  $page = (Invoke-RestMethod http://127.0.0.1:9333/json) | Where-Object type -EQ 'page' | Select-Object -First 1
  $socket = [Net.WebSockets.ClientWebSocket]::new()
  $none = [Threading.CancellationToken]::None
  $socket.ConnectAsync($page.webSocketDebuggerUrl, $none).Wait()
  $body = @{ id = 1; method = 'Runtime.evaluate'; params = @{ expression = $code } } | ConvertTo-Json -Compress
  $bytes = [ArraySegment[byte]]::new([Text.Encoding]::UTF8.GetBytes($body))
  $socket.SendAsync($bytes, [Net.WebSockets.WebSocketMessageType]::Text, $true, $none).Wait()
  $buffer = [byte[]]::new(65536)
  $answer = $socket.ReceiveAsync([ArraySegment[byte]]::new($buffer), $none)
  if ($answer.Wait(10000)) {
    $text = [Text.Encoding]::UTF8.GetString($buffer, 0, $answer.Result.Count)
    if ($text -match 'exceptionDetails|"error"') { Fail "interface code failed: $text" }
    ($text | ConvertFrom-Json).result.result.value
  }
  $socket.Dispose()
}
# The games are on the screen
function IsReady { try { Invoke-Interface "document.querySelectorAll('.gameCard').length > 0" } catch { $false } }
function WaitForInterface($what, $staysFor = 0) {
  if (-not (WaitFor 60 { (Renderers) -ge 1 })) { Fail "the interface did not start: $what" }
  if (-not (WaitFor 30 { IsReady })) { Fail "the interface shows no games: $what" }
  Start-Sleep $staysFor
  if ((Renderers) -lt 1) { Fail "the interface stopped: $what" }
  $script:modes += "$what [$(GraphicsMode)]"
}
$modes = @()

if ($Part -eq 'stores') {
  # A stand-in for the program of Amazon Games: a download waits with 40 % until
  # mode.txt says how it ends, and has another process like the real one
  $fake = New-Item -ItemType Directory "$root\Games\fake"
  $csc = "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
  Set-Content "$fake\nile.cs" @'
using System; using System.Diagnostics; using System.IO; using System.Linq; using System.Threading;
class P {
  static string here = AppDomain.CurrentDomain.BaseDirectory;
  static string Mode() {
    for (;;) try { return File.ReadAllText(here + "mode.txt").Trim(); } catch (IOException) { Thread.Sleep(50); }
  }
  static int Main(string[] args) {
    if (args[0] == "worker") { Thread.Sleep(180000); return 0; }
    string list = Environment.GetEnvironmentVariable("NILE_CONFIG_PATH") + @"\nile\installed.json";
    string id = "amzn1.ci", games = here + @"..\amazon", folder = games + @"\CI Amazon";
    if (args[0] == "list-updates") { Console.WriteLine("[]"); return 0; }
    if (args.Contains("--info")) { Console.WriteLine("{\"download_size\": 209715200}"); return 0; }
    if (!args.Contains(id)) return 0;
    File.AppendAllText(here + "calls.txt", string.Join(" ", args) + "\r\n");
    if (args[0] == "launch") { Process.Start(Path.GetFullPath(folder + @"\amazon game.exe")).WaitForExit(); return 0; }
    if (args[0] == "uninstall") { Directory.Delete(folder, true); File.WriteAllText(list, "[]"); return 0; }

    Directory.CreateDirectory(folder);
    File.WriteAllText(folder + @"\part.txt", "");
    Process worker = Process.Start(new ProcessStartInfo(here + "nile.exe", "worker") { UseShellExecute = false });
    string mode;
    while ((mode = Mode()) == "wait") {
      Console.Error.WriteLine("INFO [PROGRESS]:\t = Progress: 40.00 80/200, Running for: 00:00:10, ETA: 00:00:20");
      Console.Error.WriteLine("INFO [PROGRESS]:\t = Downloaded: 80.00 MiB, Written: 80.00 MiB");
      Console.Error.WriteLine("INFO [PROGRESS]:\t  + Download\t- 12.50 MiB/s");
      Console.Error.WriteLine("INFO [PROGRESS]:\t  + Disk\t- 30.25 MiB/s");
      Thread.Sleep(500);
    }
    worker.Kill();
    if (mode == "refused") { Console.Error.WriteLine("ERROR [CLI]:\t Not enough space"); return 0; }
    if (mode == "network") { Console.Error.WriteLine("requests.exceptions.ConnectionError: Failed to resolve"); return 1; }
    if (mode == "killed") Process.GetCurrentProcess().Kill();
    File.Copy(here + "amazon game.exe", folder + @"\amazon game.exe", true);
    Directory.CreateDirectory(folder + @"\Redist");
    File.Copy(here + "setup.exe", folder + @"\Redist\setup.exe", true);
    File.WriteAllText(folder + @"\fuel.json", @"{""PostInstall"": [{""Command"": ""Redist\\setup.exe"", ""Args"": [""/quiet"", ""a b""]}]}");
    File.WriteAllText(list, "[{\"id\": \"" + id + "\", \"version\": \"" + args[0] + "\", \"size\": 5, \"path\": \"" + Path.GetFullPath(folder).Replace(@"\", @"\\") + "\"}]");
    return 0;
  }
}
'@
  Set-Content "$fake\setup.cs" 'class P { static void Main(string[] args) { System.IO.File.AppendAllText(System.AppDomain.CurrentDomain.BaseDirectory + "ran.txt", string.Join("|", args) + ";"); } }'
  Set-Content "$fake\game.cs" 'class P { static void Main() { System.Windows.Forms.Application.Run(new System.Windows.Forms.Form()); } }'
  & $csc /nologo "/out:$fake\nile.exe" "$fake\nile.cs"
  & $csc /nologo /target:winexe "/out:$fake\setup.exe" "$fake\setup.cs"
  & $csc /nologo /target:winexe /reference:System.Windows.Forms.dll "/out:$fake\amazon game.exe" "$fake\game.cs"
  foreach ($name in 'nile', 'setup', 'amazon game') { if (-not (Test-Path "$fake\$name.exe")) { Fail "$name.exe was not built" } }
  $games = New-Item -ItemType Directory "$root\Games\amazon"
  $folder = "$games\CI Amazon"
  $config = "$data\heroic\nile_config\nile"
  New-Item -ItemType Directory -Force $config, "$data\heroic\nile_store" | Out-Null
  '[{"product":{"id":"amzn1.ci","title":"CI Amazon","productDetail":{"details":{}}}}]' | Set-Content "$config\library.json"
  '[]' | Set-Content "$config\installed.json"
  '{"user_id":"ci","name":"CI"}' | Set-Content "$config\current_user.json"
  '{"userData":{"user_id":"ci","name":"CI"}}' | Set-Content "$data\heroic\nile_store\config.json"
  @{ version = 'v0'; defaultSettings = @{ altNileBin = "$fake\nile.exe"; disableLogs = $false } } | ConvertTo-Json | Set-Content "$data\config.json"
  $config = "$data\stores\nile_config\nile"
}

if ($Part -notin 'move', 'update') {
  Start-Process $exe '--remote-debugging-port=9333'
  WaitForInterface 'first start' 5
}

if ($Part -eq 'start') {
  # 2. Interface starts
  Note 'notice' "ok  interface runs, memory: $(Memory)"
  $firstMode = GraphicsMode
  $firstGraphics = (Graphics).ProcessId
  Note 'notice' "graphics process $firstGraphics, $('{0:N0}' -f ((Graphics | Measure-Object PrivatePageCount -Sum).Sum / 1MB)) MB, mode: $(if ($firstMode) { $firstMode } else { 'default' })"

  # The login of a store page belongs to the user, unlike the caches of Zero
  Invoke-Interface "document.body.insertAdjacentHTML('beforeend', '<webview partition=`"persist:ci`" src=`"data:text/html,ok`"></webview>')"
  if (-not (WaitFor 20 { Test-Path "$data\browser\Partitions\ci" })) { Fail 'a store page does not use the data folder' }
  Note 'notice' 'ok  store pages keep their logins in the data folder'

  # 3. Minimizing ends the interface, opening the app brings it back
  Invoke-Interface "sessionStorage.setItem('refreshed', 'true'); window.api.minimizeWindow()"
  if (-not (WaitFor 25 { (Renderers) -eq 0 })) { Fail 'the minimized interface kept running' }
  Start-Sleep 3
  Note 'notice' "ok  interface unloaded while minimized, memory: $(Memory)"
  Start-Process $exe
  WaitForInterface 'after minimizing' 12
  if ((Invoke-Interface "sessionStorage.getItem('refreshed')") -ne 'true') { Fail 'the libraries are refreshed again after minimizing' }
  Note 'notice' 'ok  interface comes back after minimizing'

  # Only console mode is in full screen, also when the interface starts again
  # on another page while the window still is
  function IsFull { try { Invoke-Interface 'outerHeight >= screen.height' } catch { $null } }
  Invoke-Interface "location.hash = '#/console'"
  if (-not (WaitFor 20 { (IsFull) -eq $true })) { Fail 'console mode is not in full screen' }
  Invoke-Interface "history.replaceState(null, '', '#/'); setTimeout(() => location.reload(), 200)"
  Start-Sleep 1
  if (-not (WaitFor 20 { (IsFull) -eq $false })) { Fail 'the window stays in full screen outside of console mode' }
  Note 'notice' 'ok  full screen ends with console mode'

  # A page may ask for WebGPU, whose compiler is not included
  Invoke-Interface "(async () => { try { const adapter = await navigator.gpu?.requestAdapter(); window.webgpu = adapter ? (await adapter.requestDevice(), 'works') : 'not available' } catch (error) { window.webgpu = 'refused: ' + error.message } })()"
  $null = WaitFor 20 { Invoke-Interface 'window.webgpu' }
  $answer = Invoke-Interface 'window.webgpu'
  if (-not (IsReady)) { Fail 'the interface did not survive a page that asks for WebGPU' }
  Note 'notice' "ok  interface runs on after a request for WebGPU: $(if ($answer) { $answer } else { 'no answer' })"
}

if ($Part -eq 'play') {
  # 4. Play button: both processes end before the game starts, and return after it
  Set-Content "$game\long" ''
  # The first PowerShell of a new machine can need longer than Zero waits for it
  powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter 'ProcessId=0' | Out-Null"
  $beforeGame = "$((Graphics).ProcessId)"
  $clicked = Get-Date
  Invoke-Interface "window.api.launch({ appName: 'ci-bat', runner: 'sideload' })"
  if (-not (WaitFor 60 { (Starts) -eq 1 })) { Fail 'the play button did not start the game' }
  # Zero gives up on ending the graphics process after 8 seconds
  $waited = [math]::Round(((Get-Date) - $clicked).TotalSeconds, 1)
  $state = @(Get-Content "$game\marker.txt")[0].Trim() -split ' '
  if ($state[0] -ne '0') { Fail "interface processes at game start: $($state[0])" }
  if ($state[3] -and $state[3] -eq $beforeGame) { Fail "the graphics process was not ended before the game, which started after $waited s" }
  Note 'notice' "ok  interface and graphics process ended before the game starts, after $waited s. New graphics processes at that moment: $($state[1]), $($state[2]) MB"
  if (-not (WaitFor 90 { (Renderers) -ge 1 })) { Fail 'the interface did not come back after the game' }
  WaitForInterface 'after the game' 12
  Note 'notice' 'ok  interface comes back after the game'
}

if ($Part -eq 'launch') {
  # The game of the tests below is only a window
  Set-Content "$game\form.cs" 'class P { static void Main() { System.Windows.Forms.Application.Run(new System.Windows.Forms.Form()); } }'
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /target:winexe /reference:System.Windows.Forms.dll "/out:$game\linked game.exe" "$game\form.cs"
  Add-Type -Namespace Test -Name Front -MemberDefinition '[DllImport("user32")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);'
  function CheckFront($what) {
    $isInFront = WaitFor 20 {
      $script:front = 0
      [Test.Front]::GetWindowThreadProcessId([Test.Front]::GetForegroundWindow(), [ref]$script:front) | Out-Null
      $script:front -in (Get-Process 'linked game' -ErrorAction Ignore).Id
    }
    if ($isInFront) { Note 'notice' "ok  in front: $what"; return }
    $text = "$what is not in front, but $((Get-Process -Id $script:front).Name)"
    # The setup of Windows 11 stays in front on the ARM machines
    if ($env:RUNNER_ARCH -eq 'ARM64') { Note 'warning' $text } else { Fail $text }
  }

  # Another window is open behind Zero. A launcher in "bin" starts the game in
  # another folder next to it and ends. The game is shown in front, and stopped.
  $base = "$root\Games\base"
  New-Item -ItemType Directory -Force "$base\bin", "$base\data" | Out-Null
  Copy-Item "$game\linked game.exe" "$base\data\linked game.exe"
  Set-Content "$game\launch.cs" 'class P { static void Main() { System.Diagnostics.Process.Start(System.AppDomain.CurrentDomain.BaseDirectory + @"..\data\linked game.exe"); } }'
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$base\bin\launch.exe" "$game\launch.cs"
  Copy-Item "$game\linked game.exe" "$root\Games\other window.exe"
  Start-Process "$root\Games\other window.exe"
  Start-Sleep 2
  Start-Process $exe
  WaitForInterface 'before a program' 2
  Invoke-Interface "window.api.launch({ appName: 'ci-exe', runner: 'sideload' })"
  if (-not (WaitFor 60 { Get-Process 'linked game' -ErrorAction Ignore })) { Fail 'the program did not start' }
  CheckFront 'a started program'
  Start-Sleep 3
  if ((Renderers) -ne 0) { Fail 'the interface runs next to the program' }
  Start-Process $exe
  WaitForInterface 'while the program runs'
  Invoke-Interface "window.api.kill('ci-exe', 'sideload')"
  if (-not (WaitFor 20 { -not (Get-Process 'linked game' -ErrorAction Ignore) })) { Fail 'the program was not stopped' }
  Start-Sleep 3

  New-Item -Force 'HKCU:\Software\Classes\zerotest\shell\open\command' -Value "`"$game\linked game.exe`"" | Out-Null
  New-ItemProperty 'HKCU:\Software\Classes\zerotest' 'URL Protocol' -Value '' | Out-Null
  # Nothing was entered for it: it counts because the link started it
  Invoke-Interface "window.api.setSetting({ appName: 'default', key: 'blackScreen', value: true })"
  Invoke-Interface "window.api.launch({ appName: 'ci-link', runner: 'sideload' })"
  if (-not (WaitFor 60 { Get-Process 'linked game' -ErrorAction Ignore })) { Fail 'the link did not start anything' }
  CheckFront 'what a link starts'
  if ((Renderers) -ne 0) { Fail 'the interface runs next to what a link started' }
  # One waits for the game, the other one is the black screen
  if ($env:RUNNER_ARCH -ne 'ARM64' -and @(Get-Process zero_game).Count -ne 2) { Fail 'the black screen is not there after Play' }
  Get-Process 'linked game' | Stop-Process
  WaitForInterface 'after what a link started'
  Note 'notice' 'ok  Zero comes back after what a link started'
  Invoke-Interface "window.api.setSetting({ appName: 'default', key: 'blackScreen', value: false })"

  # A launcher that stays open, and notes the folder of its game like Ubisoft
  # Connect. All that the link starts counts, so Zero waits for both.
  $store = New-Item -ItemType Directory "$root\Games\store"
  # It runs another program of the game first, and starts the game a bit later.
  Set-Content "$store\setup.cs" 'class P { static void Main() { System.Threading.Thread.Sleep(2000); } }'
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$game\game setup.exe" "$store\setup.cs"
  Set-Content "$store\store.cs" "class P { static void Main() { System.Diagnostics.Process.Start(@`"$game\game setup.exe`").WaitForExit(); System.Threading.Thread.Sleep(4000); System.Diagnostics.Process.Start(@`"$game\linked game.exe`"); System.Threading.Thread.Sleep(180000); } }"
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$store\store launcher.exe" "$store\store.cs"
  New-Item -Force 'HKCU:\Software\Classes\uplay\shell\open\command' -Value "`"$store\store launcher.exe`"" | Out-Null
  New-ItemProperty 'HKCU:\Software\Classes\uplay' 'URL Protocol' -Value '' | Out-Null
  $installs = 'HKLM:\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\4711'
  New-Item -Force $installs | Out-Null
  New-ItemProperty $installs 'InstallDir' -Value $game.Replace('\', '/') | Out-Null
  Invoke-Interface "window.api.addNewApp({ runner: 'sideload', app_name: 'ci-link', title: 'CI link', launchUrl: 'uplay://launch/4711/0', install: { platform: 'Windows' }, art_cover: '', art_square: '', is_installed: true, canRunOffline: true })"
  Start-Sleep 5
  Invoke-Interface "window.api.launch({ appName: 'ci-link', runner: 'sideload' })"
  if (-not (WaitFor 60 { Get-Process 'linked game' -ErrorAction Ignore })) { Fail 'the launcher did not start the game' }
  if (-not (WaitFor 25 { (Renderers) -eq 0 })) { Fail 'the interface runs next to the game of a launcher' }
  Start-Sleep 5
  if ((Renderers) -ne 0 -or -not (Get-Process zero_game -ErrorAction Ignore)) { Fail 'Zero came back while the game of a launcher ran' }
  Get-Process 'linked game' | Stop-Process
  Start-Sleep 5
  if (-not (Get-Process 'store launcher' -ErrorAction Ignore)) { Fail 'the launcher was closed with its game' }
  if ((Renderers) -ne 0) { Fail 'Zero did not wait for the launcher' }
  Get-Process 'store launcher' | Stop-Process
  WaitForInterface 'after the game and its launcher'
  Note 'notice' 'ok  Zero comes back after the game and its launcher'
  Invoke-Interface "window.api.launch({ appName: 'ci-link', runner: 'sideload' })"
  if (-not (WaitFor 60 { Get-Process 'linked game' -ErrorAction Ignore })) { Fail 'the link did not start the game' }
  CheckFront 'the game of a link'
  if ((Renderers) -ne 0) { Fail 'the interface runs next to the game of the link' }
  Start-Process $exe
  WaitForInterface 'while the game of the link runs'
  Invoke-Interface "window.api.kill('ci-link', 'sideload')"
  if (-not (WaitFor 20 { -not (Get-Process 'linked game' -ErrorAction Ignore) })) { Fail 'the game of the link was not stopped' }
  if (-not (Get-Process 'store launcher' -ErrorAction Ignore)) { Fail 'Stop closed the launcher' }
  Get-Process 'store launcher' | Stop-Process
  Note 'notice' 'ok  the game behind a link is found and stopped'

  # The same game in the list of Ubisoft Connect, without being added. How it can
  # start is in an encrypted file, with a key that Windows protects.
  function Field($id, [byte[]]$content) {
    $size = $content.Length
    $number = @(while ($size -gt 127) { $size -band 127 -bor 128; $size = $size -shr 7 }) + $size
    [byte[]](@($id * 8 + 2) + $number + $content)
  }
  $utf8 = [Text.Encoding]::UTF8
  $connect = "$env:LOCALAPPDATA\Ubisoft Game Launcher"
  New-Item -ItemType Directory -Force "$connect\store", "$connect\cache\configuration" | Out-Null
  $key = [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
  $nonce = [Security.Cryptography.RandomNumberGenerator]::GetBytes(12)
  $info = "root:`n  start_game:`n    online:`n      executables:`n      - shortcut_name:`n        description: Game`n      - shortcut_name:`n        description: Settings`n"
  # 4711 as the number of the game
  $plain = [byte[]](Field 1 (@(8, 231, 36) + (Field 3 $utf8.GetBytes($info))))
  $sealed = [byte[]]::new($plain.Length)
  $tag = [byte[]]::new(16)
  [Security.Cryptography.AesGcm]::new($key, 16).Encrypt($nonce, $plain, $sealed, $tag)
  $header = @(8, 1) + (Field 2 (@(8, 1) + (Field 2 $utf8.GetBytes('ci')) + (Field 3 $nonce) + (Field 4 $tag)))
  [IO.File]::WriteAllBytes("$connect\cache\configuration\configurations.vdat", [byte[]](Field 1 ((Field 1 $header) + (Field 2 $sealed))))
  [IO.File]::WriteAllBytes("$connect\store\ci.bin", [byte[]][Security.Cryptography.ProtectedData]::Protect($key, $null, 'CurrentUser'))
  Invoke-Interface "window.api.refreshLibrary(['ubisoft'])"
  $found = "$root\tools\store_cache\ubisoft_library.json"
  if (-not (WaitFor 30 { (Test-Path $found) -and (Select-String -Quiet 'ubisoft_4711' $found) })) { Fail 'the game of Ubisoft Connect was not found' }
  if (-not (Select-String -Quiet '"Settings"' $found)) { Fail 'the ways to start the game of Ubisoft Connect were not found' }
  Invoke-Interface "window.api.launch({ appName: 'ubisoft_4711', runner: 'ubisoft' })"
  if (-not (WaitFor 60 { Get-Process 'linked game' -ErrorAction Ignore })) { Fail 'Ubisoft Connect did not start the game' }
  Get-Process 'linked game' | Stop-Process
  Get-Process 'store launcher' | Stop-Process
  WaitForInterface 'after the game of Ubisoft Connect'
  # If it is open already, the link only tells it to start the game and ends
  Set-Content "$store\ask.cs" "class P { static void Main(string[] links) { System.IO.File.WriteAllText(@`"$store\asked`", links[0]); } }"
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$store\ask.exe" "$store\ask.cs"
  New-Item -Force 'HKCU:\Software\Classes\uplay\shell\open\command' -Value "`"$store\ask.exe`" `"%1`"" | Out-Null
  Invoke-Interface "window.api.launch({ appName: 'ubisoft_4711', runner: 'ubisoft', launchArguments: { name: 'Settings', parameters: '1' } })"
  if (-not (WaitFor 60 { (Test-Path "$store\asked") -and (Get-Content "$store\asked") })) { Fail 'the link of Ubisoft Connect was not opened' }
  if ((Get-Content "$store\asked") -ne 'uplay://launch/4711/1') { Fail "the link of Ubisoft Connect was $(Get-Content "$store\asked")" }
  Start-Sleep 5
  if ((Renderers) -ne 0) { Fail 'Zero came back before the game of Ubisoft Connect ran' }
  Start-Process "$game\linked game.exe"
  Start-Sleep 5
  if ((Renderers) -ne 0) { Fail 'Zero came back while the game of Ubisoft Connect ran' }
  Get-Process 'linked game' | Stop-Process
  WaitForInterface 'after the game of an open Ubisoft Connect'
  Note 'notice' 'ok  Zero comes back after a game of Ubisoft Connect'

  # A stand-in for the EA app: a link asks it for the game, which comes later
  Set-Content "$store\ea.cs" "class P { static void Main() { System.Threading.Thread.Sleep(4000); System.Diagnostics.Process.Start(@`"$game\linked game.exe`"); } }"
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$store\ea.exe" "$store\ea.cs"
  New-Item -Force 'HKCU:\Software\Classes\origin2\shell\open\command' -Value "`"$store\ea.exe`"" | Out-Null
  New-ItemProperty 'HKCU:\Software\Classes\origin2' 'URL Protocol' -Value '' | Out-Null
  New-Item -ItemType Directory -Force "$game\__Installer" | Out-Null
  '<DiPManifest><contentIDs><contentID>4711</contentID></contentIDs></DiPManifest>' | Set-Content "$game\__Installer\installerdata.xml"
  # Its list of games, encrypted like the real one
  $list = New-Item -ItemType Directory -Force "$env:ProgramData\EA Desktop\530c11479fe252fc5aabc24935b9776d4900eb3ba58fdc271e0d6229413ad40e"
  $aes = [Security.Cryptography.Aes]::Create()
  $aes.Key = [Convert]::FromHexString('8f4c9090ff0980b2ffe1db0afe1654422fe1ac7e0afa6aad5315e52e051a3d1b')
  $json = @{ installInfos = @(@{ baseInstallPath = "$game\"; dlcSubPath = '' }) } | ConvertTo-Json -Depth 4
  $body = $aes.EncryptCbc([Text.Encoding]::UTF8.GetBytes($json), [Convert]::FromHexString('84efc4b836119c20419398c3f3f2bcef'))
  [IO.File]::WriteAllBytes("$list\IS", [byte[]]::new(64) + $body)
  Invoke-Interface "window.api.refreshLibrary(['ea'])"
  $found = "$root\tools\store_cache\ea_library.json"
  if (-not (WaitFor 30 { (Test-Path $found) -and (Select-String -Quiet 'ea_4711' $found) })) { Fail 'the game of the EA app was not found' }
  Invoke-Interface "window.api.launch({ appName: 'ea_4711', runner: 'ea' })"
  if (-not (WaitFor 60 { Get-Process 'linked game' -ErrorAction Ignore })) { Fail 'the EA app did not start the game' }
  Start-Sleep 5
  if ((Renderers) -ne 0 -or -not (Get-Process zero_game -ErrorAction Ignore)) { Fail 'Zero came back while the game of the EA app ran' }
  Get-Process 'linked game' | Stop-Process
  WaitForInterface 'after the game of the EA app'
  Note 'notice' 'ok  Zero comes back after a game of the EA app'

  # 5. Launch link that hides the window
  Start-Process $exe '"heroic://launch?appName=ci-bat&runner=sideload&gui=false"'
  if (-not (WaitFor 60 { (Starts) -eq 1 })) { Fail 'the launch link did not start the game' }
  if (-not (WaitFor 25 { (Renderers) -eq 0 })) { Fail 'the hidden interface kept running' }
  Note 'notice' 'ok  launch link'
  Start-Process $exe
  WaitForInterface 'after the launch link'

  # 6. More launches than the number of crashes Chromium normally accepts. The
  # last one waits first.
  foreach ($start in 2..7) {
    if ($start -eq 7) { Invoke-Interface "window.api.setSetting({ appName: 'ci-bat', key: 'launchDelay', value: 5 })" }
    Invoke-Interface "window.api.launch({ appName: 'ci-bat', runner: 'sideload' })"
    if (-not (WaitFor 60 { (Starts) -eq $start })) { Fail "launch $start did not start the game" }
    WaitForInterface "after launch $start"
  }
  # The interface is back right after a game
  Invoke-Interface "window.api.launch({ appName: 'ci-exe', runner: 'sideload' })"
  if (-not (WaitFor 60 { Get-Process 'linked game' -ErrorAction Ignore })) { Fail 'the game to measure did not start' }
  if (-not (WaitFor 25 { (Renderers) -eq 0 })) { Fail 'the interface runs next to the game to measure' }
  Start-Sleep 5
  $helpers = @(Get-Process zero_game | ForEach-Object { '{0:N1} MB, {1:N2} s of processor time' -f ($_.PrivateMemorySize64 / 1MB), $_.CPU })
  Note 'notice' "helpers while a game runs:`n$($helpers -join "`n")"
  if (Get-Process zero_game | Where-Object PrivateMemorySize64 -GT 10MB) { Fail "a helper needs too much memory: $helpers" }
  Get-Process 'linked game' | Stop-Process
  $over = Get-Date
  WaitForInterface 'after the game to measure'
  Note 'notice' "ok  Zero was back $('{0:N1}' -f ((Get-Date) - $over).TotalSeconds) s after a game"

  # A stand-in for Steam: asked for a game, it runs a setup from the folder of
  # the game first, and says which game runs like Steam does. The helper has to
  # stay from the start of the launcher to the end of the game.
  $steam = New-Item -ItemType Directory "$root\Games\steam"
  Set-Content "$steam\steam.cs" @'
using System; using System.Diagnostics; using System.IO; using System.Threading;
class P {
  static void Runs(int game) { Microsoft.Win32.Registry.SetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "RunningAppID", game); }
  static void Main(string[] args) {
    string folder = AppDomain.CurrentDomain.BaseDirectory, game = folder + @"..\my game (test)\";
    if (args.Length > 0) { File.WriteAllText(folder + (args[0] == "-shutdown" ? "quit" : "asked"), ""); return; }
    for (;;) {
      while (!File.Exists(folder + "asked")) Thread.Sleep(200);
      Thread.Sleep(5000);
      File.Delete(folder + "asked");
      Process setup = Process.Start(game + "setup.exe");
      Thread.Sleep(2000);
      setup.Kill();
      Thread.Sleep(2000);
      Runs(4711);
      Process.Start(game + "linked game.exe").WaitForExit();
      Thread.Sleep(3000);
      Runs(0);
    }
  }
}
'@
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$steam\steam.exe" "$steam\steam.cs"
  Set-Content "$steam\settings.bat" "@start `"`" `"$steam\steam.exe`" %1 %2"
  function StartHelper($mode, $arguments) {
    $env:ZERO_GAME_MODE = $mode
    $env:ZERO_GAME_FOLDER = (Get-Item "$game").FullName + '\'
    if (-not $env:ZERO_GAME_PROGRAM) {
      $env:ZERO_GAME_STEAM = "$steam\steam.exe"
      $env:ZERO_GAME_STEAM_ID = '4711'
    }
    $env:ZERO_GAME_SINCE = "$((Get-Date).ToFileTimeUtc())"
    $options = @{ PassThru = $true; RedirectStandardOutput = "$steam\out.txt"; RedirectStandardError = "$steam\error.txt" }
    if ($arguments) { $options.ArgumentList = $arguments }
    $started = Start-Process "$root\zero_files\zero_game.exe" @options
    Get-ChildItem env:ZERO_GAME_* | Remove-Item
    $started
  }
  function CheckHelper($helper, $what) {
    if (-not (WaitFor 30 { $helper.HasExited -or (Get-Process 'linked game' -ErrorAction Ignore) }) -or $helper.HasExited) { Fail "the helper ended before the game: $what" }
    $cpu = $helper.TotalProcessorTime.TotalSeconds
    Start-Sleep 5
    $helper.Refresh()
    if ($helper.HasExited) { Fail "the helper ended during the game: $what" }
    $used = '{0:N1} MB, {1:N3} s of processor time until the game, {2:N3} s in 5 s of it' -f ($helper.PrivateMemorySize64 / 1MB), $cpu, ($helper.TotalProcessorTime.TotalSeconds - $cpu)
    Get-Process 'linked game' | Stop-Process
    $over = Get-Date
    if (-not $helper.WaitForExit(5000)) { Fail "the helper did not end after the game: $what" }
    $seconds = '{0:N2}' -f ((Get-Date) - $over).TotalSeconds
    $closer = StartHelper 'close'
    Start-Sleep -Milliseconds 700
    if ($closer.HasExited) { Fail "Steam was closed before it was done with the game: $what" }
    if (-not $closer.WaitForExit(5000) -or -not (WaitFor 10 { Test-Path "$steam\quit" })) { Fail "Steam was not asked to quit: $what" }
    Remove-Item "$steam\quit"
    Note 'notice' "ok  ${what}: ended $seconds s after the game, $used"
  }
  Copy-Item "$game\linked game.exe" "$game\setup.exe"
  New-Item -Force 'HKCU:\Software\Valve\Steam' | Out-Null

  # Commands of stores must not open a window
  Set-Content "$steam\console.cs" 'class P { [System.Runtime.InteropServices.DllImport("kernel32")] static extern System.IntPtr GetConsoleWindow(); static void Main() { System.Console.Write("window " + GetConsoleWindow()); } }'
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo "/out:$steam\console.exe" "$steam\console.cs"
  (StartHelper 'run' "`"$steam\console.exe`"").WaitForExit()
  if ((Get-Content -Raw "$steam\out.txt") -ne 'window 0') { Fail "a command opens a window: $(Get-Content -Raw "$steam\out.txt")" }
  Note 'notice' 'ok  commands open no window'

  # A script can leave the start of a game to Windows, then its name is needed
  function StartScript($code) {
    $env:ZERO_GAME_PROGRAM = 'linked game.exe'
    StartHelper 'run' "cmd.exe /c exit $code"
  }
  if (-not (StartScript 1).WaitForExit(5000)) { Fail 'the helper waits for a game although its script failed' }
  $helper = StartScript 0
  Start-Sleep 3
  if ($helper.HasExited) { Fail 'the helper did not wait for the game of a script' }
  Start-Process "$game\linked game.exe"
  Start-Sleep 3
  if ($helper.HasExited) { Fail 'the helper ended during the game of a script' }
  Get-Process 'linked game' | Stop-Process
  if (-not $helper.WaitForExit(5000)) { Fail 'the helper did not end after the game of a script' }

  # What a script starts itself counts from any folder
  Copy-Item "$game\linked game.exe" "$root\Games\far game.exe"
  $far = "cmd.exe /d /s /c `"start `"`" `"$root\Games\far game.exe`"`""
  $helper = StartHelper 'script' $far
  if (-not (WaitFor 15 { Get-Process 'far game' -ErrorAction Ignore })) { Fail 'the script did not start its game' }
  Start-Sleep 3
  if ($helper.HasExited) { Fail 'the helper does not wait for what a script started' }
  Get-Process 'far game' | Stop-Process
  if (-not $helper.WaitForExit(5000)) { Fail 'the helper stays after what a script started' }
  Note 'notice' 'ok  the game of a script is waited for'

  # Without tracking nothing stays next to the game
  $helper = StartHelper 'start' 'cmd.exe /c exit 3'
  $isReported = $helper.WaitForExit(5000) -and $helper.ExitCode -eq 3
  $helper = StartHelper 'start' $far
  $hasEnded = $helper.WaitForExit(20000)
  # The setup of Windows 11 stays in front on the ARM machines
  if ($env:RUNNER_ARCH -ne 'ARM64') {
    if (-not $isReported) { Fail 'a failed start is not reported' }
    if (-not $hasEnded) { Fail 'the helper stays although the game is not tracked' }
  }
  if (-not $hasEnded) { $helper.Kill() }
  if (-not (WaitFor 10 { Get-Process 'far game' -ErrorAction Ignore })) { Fail 'the game does not run without tracking' }
  Get-Process 'far game' | Stop-Process
  Note 'notice' 'ok  a game can run without being tracked'

  # The black screen: above all until a window opens, then behind it
  # The setup of Windows 11 stays above everything on the ARM machines
  if ($env:RUNNER_ARCH -ne 'ARM64') {
    Add-Type -Namespace Test -Name Cover -MemberDefinition '[DllImport("user32")] public static extern IntPtr WindowFromPoint(long point); [DllImport("user32")] public static extern int GetWindowLongW(IntPtr window, int index); [DllImport("user32")] public static extern IntPtr PostMessageW(IntPtr window, uint message, IntPtr first, IntPtr second);'
    function StartCover {
      $info = [Diagnostics.ProcessStartInfo]::new("$root\zero_files\zero_game.exe")
      $info.UseShellExecute = $false
      $info.RedirectStandardInput = $info.RedirectStandardOutput = $true
      $info.Environment['ZERO_GAME_MODE'] = 'cover'
      $started = [Diagnostics.Process]::Start($info)
      if (-not $started.StandardOutput.ReadLineAsync().Wait(10000)) { Fail 'the black screen did not open' }
      $script:window = [Test.Cover]::WindowFromPoint((300L -shl 32) + 300)
      $id = 0
      [Test.Front]::GetWindowThreadProcessId($window, [ref]$id) | Out-Null
      if ($id -ne $started.Id) { Fail "the black screen is behind $((Get-Process -Id $id).Name)" }
      $started
    }
    function IsOnTop { ([Test.Cover]::GetWindowLongW($window, -20) -band 8) -ne 0 }
    $cover = StartCover
    Note 'notice' "ok  black screen, $('{0:N1} MB, {1:N2} s of processor time' -f ($cover.PrivateMemorySize64 / 1MB), $cover.TotalProcessorTime.TotalSeconds)"
    $shown = Start-Process "$game\linked game.exe" -PassThru
    if (-not (WaitFor 15 { -not (IsOnTop) })) { Fail 'the black screen hides the game' }
    if ($cover.HasExited) { Fail 'the black screen ended when the game opened' }
    $shown | Stop-Process
    $isBack = WaitFor 5 { IsOnTop }
    Note $(if ($isBack) { 'notice' } else { 'warning' }) "black screen after the game: above all $isBack, ended $($cover.HasExited)"
    if (-not $cover.HasExited) {
      $cover.StandardInput.Write('f'); $cover.StandardInput.Flush()
      if (-not (WaitFor 5 { IsOnTop })) { Fail 'the black screen does not cover the return of Zero' }
      $cover.StandardInput.Close()
      if (-not $cover.WaitForExit(5000)) { Fail 'the black screen stays without Zero' }
    }
    $cover = StartCover
    [Test.Cover]::PostMessageW($window, 0x100, 27, 0) | Out-Null
    if (-not $cover.WaitForExit(5000)) { Fail 'Esc does not close the black screen' }
    Note 'notice' 'ok  the black screen makes room for a game and can be closed'
  }

  $open = Start-Process "$steam\steam.exe" -PassThru
  CheckHelper (StartHelper 'run' "cmd.exe /c `"`"$steam\settings.bat`" -applaunch 4711`"") 'settings that ask an open Steam'

  $helper = StartHelper 'watch'
  Start-Process "$steam\steam.exe" '-applaunch 4711'
  CheckHelper $helper 'a game that Steam starts'

  $helper = StartHelper 'run' "cmd.exe /c `"`"$steam\settings.bat`" steam://store/4711`""
  if (-not $helper.WaitForExit(7000)) { Fail 'the helper waits although no game was asked for' }
  if (-not (WaitFor 30 { Get-Process 'linked game' -ErrorAction Ignore })) { Fail 'the stand-in for Steam did not start the game' }
  Get-Process 'linked game' | Stop-Process
  Start-Sleep 5

  $helper = StartHelper 'run' "cmd.exe /c `"`"$steam\settings.bat`" -applaunch 4711`""
  Start-Sleep 4
  if ($helper.HasExited) { Fail 'the helper did not wait for the game' }
  $open | Stop-Process
  if (-not $helper.WaitForExit(5000)) { Fail 'the helper still waits after Steam was closed' }
  Remove-Item "$steam\asked"

  # Then the settings start Steam themselves
  Set-Content "$steam\settings.bat" "@start `"`" `"$steam\steam.exe`"`r`n@start `"`" `"$steam\steam.exe`" %1 %2"
  CheckHelper (StartHelper 'run' "cmd.exe /c `"`"$steam\settings.bat`" -applaunch 4711`"") 'settings that open Steam'
  Get-Process steam -ErrorAction Ignore | Where-Object Path -Like "$steam\*" | Stop-Process
  Remove-Item -Recurse 'HKCU:\Software\Valve'
  Note 'notice' 'ok  no waiting without a game to come'

  if (-not (Select-String -Path "$root\tools\logs\zero.log" -Pattern 'Waiting 5 s before the game starts' -Quiet)) { Fail 'the launch delay was not used' }
  Note 'notice' 'ok  launch delay'
  if (-not (WaitFor 20 { @(Graphics).Count -ge 1 })) { Fail 'no graphics process after many launches' }
  $accel = @(Select-String -Path "$root\tools\logs\zero.log" -Pattern 'Hardware acceleration:.*' | ForEach-Object { $_.Matches[0].Value })
  $history = "$($modes -join "`n")`nlog:`n$($accel -join "`n")"
  # Chromium gives up on acceleration once this counter gets too high. The mode
  # itself says nothing here, since the build machine has no graphics card.
  $crashes = ((Graphics).CommandLine | Select-String '--gpu-recent-crash-count=(\d+)').Matches[0].Groups[1].Value
  if ($crashes -ne '0') { Fail "Chromium counted $crashes graphics crashes`n$history" }
  if (@($accel | Sort-Object -Unique).Count -ne 1) { Fail "hardware acceleration changed while running`n$history" }
  Note 'notice' "ok  no graphics crashes counted after 7 launches`n$history"
}

if ($Part -eq 'stores') {
  # What a call of the interface answers
  function Ask($call) {
    Invoke-Interface "window.ci = undefined; $call.then((value) => { window.ci = JSON.stringify(value ?? null) }); 0" | Out-Null
    if (-not (WaitFor 30 { Invoke-Interface 'window.ci' })) { Fail "no answer: $call" }
    Invoke-Interface 'window.ci' | ConvertFrom-Json
  }
  function Amazon { Ask "window.api.getGameInfo('amzn1.ci', 'nile')" }
  function Queue { Ask 'window.api.getDMQueueInformation().then(({ elements, finished, state }) => ({ waiting: elements.length, state, last: finished.at(-1)?.status }))' }
  # The stand-in may be reading it at that moment
  function Mode($mode) {
    $isWritten = WaitFor 10 { try { [IO.File]::WriteAllText("$fake\mode.txt", $mode); $true } catch [IO.IOException] { $false } }
    if (-not $isWritten) { Fail 'the stand-in of the store could not be told what to do' }
  }
  function Fakes { @(Get-Process nile -ErrorAction Ignore).Count }
  # One for each download that runs
  function Downloads { @(Get-CimInstance Win32_Process -Filter "Name='nile.exe'" | Where-Object CommandLine -Like '*worker').Count }
  function StartInstall($what) {
    Mode 'wait'
    $path = "$games".Replace('\', '\\')
    Invoke-Interface "window.api.getGameInfo('amzn1.ci', 'nile').then((gameInfo) => window.api.install({ appName: 'amzn1.ci', runner: 'nile', path: '$path', platformToInstall: 'Windows', gameInfo })); 0" | Out-Null
    if (-not (WaitFor 60 { (Downloads) -eq 1 })) { Fail "the download did not start: $what" }
  }
  function CheckNotInstalled($what, $status) {
    if (-not (WaitFor 30 { (Queue).waiting -eq 0 })) { Fail "the download stays in the list: $what" }
    $last = (Queue).last
    if ($status -and $last -ne $status) { Fail "the download ended with '$last': $what" }
    if ((Amazon).is_installed) { Fail "the game counts as installed: $what" }
    if (-not (WaitFor 10 { (Fakes) -eq 0 })) { Fail "the download still runs: $what" }
    Note 'notice' "ok  not installed: $what"
  }

  if ((Amazon).title -ne 'CI Amazon' -or (Amazon).is_installed) { Fail 'the game of Amazon was not found' }

  # Downloads that fail
  foreach ($mode in 'refused', 'network', 'killed') {
    StartInstall $mode
    Mode $mode
    CheckNotInstalled $mode 'error'
  }

  # Cancel ends all processes and removes what was downloaded
  StartInstall 'canceled'
  Invoke-Interface 'window.api.cancelDownload(true); 0' | Out-Null
  CheckNotInstalled 'canceled'
  if (-not (WaitFor 20 { -not (Test-Path $folder) })) { Fail 'the files of a canceled download were not removed' }

  # Pause ends them too, and the download goes on later
  Invoke-Interface 'window.api.onProgressUpdate((_, { progress }) => { window.percent = progress.percent }); 0' | Out-Null
  StartInstall 'paused'
  if (-not (WaitFor 10 { (Invoke-Interface 'window.percent') -eq 40 })) { Fail 'the progress of a download was not shown' }
  Invoke-Interface 'window.api.pauseCurrentDownload(); 0' | Out-Null
  if (-not (WaitFor 20 { (Fakes) -eq 0 })) { Fail 'a paused download still runs' }
  $queue = Queue
  if ($queue.state -ne 'paused' -or $queue.waiting -ne 1) { Fail "wrong state after a pause: $queue" }
  Invoke-Interface 'window.api.resumeCurrentDownload(); 0' | Out-Null
  if (-not (WaitFor 30 { (Downloads) -eq 1 })) { Fail 'a paused download did not go on' }
  Note 'notice' 'ok  a download can be paused'

  # Zero ends in the middle of it, like after a power cut. Next time it goes on.
  Stop-Zero
  Get-Process nile -ErrorAction Ignore | Stop-Process -Force
  Start-Process $exe '--remote-debugging-port=9333'
  WaitForInterface 'after the end in a download'
  if (-not (WaitFor 30 { (Downloads) -eq 1 })) { Fail 'the download did not go on after a restart' }
  Note 'notice' 'ok  a download goes on after a restart'

  # It also ends well without the interface
  Invoke-Interface 'window.api.minimizeWindow(); 0' | Out-Null
  if (-not (WaitFor 25 { (Renderers) -eq 0 })) { Fail 'the minimized interface kept running during a download' }
  Start-Sleep 3
  Note 'notice' "ok  memory while minimized with a download: $(Memory)"
  if ((Downloads) -ne 1) { Fail 'the download ended with the interface' }
  Mode 'ok'
  # The setup of the game has to run once, with its arguments
  if (-not (WaitFor 60 { Test-Path "$folder\Redist\ran.txt" })) { Fail 'the setup of the game did not run' }
  Start-Process $exe
  WaitForInterface 'after a download without it'
  # It was not there when the download ended, and has to show it anyway
  if (-not (WaitFor 30 { (Amazon).is_installed })) { Fail 'a game installed without the interface is shown as not installed' }
  if (-not (WaitFor 30 { (Queue).waiting -eq 0 })) { Fail 'the finished download stays in the list' }
  if ((Queue).last -ne 'done') { Fail "the download ended with '$((Queue).last)'" }
  $info = Amazon
  if (-not $info.is_installed -or $info.install.version -ne 'install' -or $info.install.install_path -ne (Get-Item $folder).FullName) { Fail "wrong after the install: $($info.install | ConvertTo-Json -Compress)" }
  $ran = Get-Content -Raw "$folder\Redist\ran.txt"
  if ($ran.Trim() -ne '/quiet|a b;') { Fail "the setup of the game ran with: $ran" }
  Note 'notice' 'ok  installed, with the setup of the game'

  # An update that fails keeps the game, the next one works
  foreach ($mode in 'network', 'ok') {
    Mode $mode
    Invoke-Interface "window.api.getGameInfo('amzn1.ci', 'nile').then((gameInfo) => window.api.updateGame({ appName: 'amzn1.ci', runner: 'nile', gameInfo })); 0" | Out-Null
    $expected = if ($mode -eq 'ok') { 'done' } else { 'error' }
    if (-not (WaitFor 40 { $now = Queue; $now.waiting -eq 0 -and $now.last -eq $expected })) { Fail "the update did not end with '$expected': $(Queue)" }
    if (-not (Amazon).is_installed) { Fail "the game is gone after an update: $mode" }
  }
  if ((Get-Content -Raw "$config\installed.json") -notmatch '"version": "update"') { Fail 'the update did not run' }
  Note 'notice' 'ok  updated'

  # Play, once until the game ends and once until Stop
  foreach ($end in 'closed', 'stopped') {
    Invoke-Interface "window.api.launch({ appName: 'amzn1.ci', runner: 'nile' }); 0" | Out-Null
    if (-not (WaitFor 60 { Get-Process 'amazon game' -ErrorAction Ignore })) { Fail "the game of Amazon did not start: $end" }
    if (-not (WaitFor 25 { (Renderers) -eq 0 })) { Fail 'the interface runs next to the game of Amazon' }
    if ($end -eq 'closed') { Get-Process 'amazon game' | Stop-Process }
    else {
      Start-Process $exe
      WaitForInterface 'while the game of Amazon runs'
      Invoke-Interface "window.api.kill('amzn1.ci', 'nile'); 0" | Out-Null
      if (-not (WaitFor 20 { -not (Get-Process 'amazon game', nile -ErrorAction Ignore) })) { Fail 'the game of Amazon was not stopped' }
    }
    WaitForInterface "after the game of Amazon was $end" 3
  }
  Note 'notice' 'ok  the game of Amazon starts and can be stopped'

  Invoke-Interface "window.api.uninstall('amzn1.ci', 'nile', false, false); 0" | Out-Null
  if (-not (WaitFor 30 { -not (Test-Path $folder) -and -not (Amazon).is_installed })) { Fail 'the game of Amazon was not uninstalled' }
  $commands = (Get-Content "$fake\calls.txt" | ForEach-Object { ($_ -split ' ')[0] }) -join ' '
  $expected = 'install ' * 7 + 'update update launch launch uninstall'
  if ($commands -ne $expected) { Fail "the program of the store was asked for: $commands" }
  Note 'notice' 'ok  uninstalled'
}

Stop-Zero

if ($Part -eq 'update') {
  # 7. The icon from the settings ends up in Zero.exe, which still works
  $before = (Get-FileHash $exe).Hash
  $settings = "$data\config.json"
  $config = if (Test-Path $settings) { Get-Content -Raw $settings | ConvertFrom-Json -AsHashtable } else { @{ version = 'v0'; defaultSettings = @{} } }
  $config.defaultSettings.iconColor = '#2f7fe0'
  $config | ConvertTo-Json -Depth 20 | Set-Content $settings
  # With arguments Zero.exe keeps running, and has to change anyway
  Start-Process $exe '--remote-debugging-port=9333'
  if (-not (WaitFor 60 { (Get-FileHash $exe -ErrorAction Ignore).Hash -notin $before, $null })) { Fail 'Zero.exe did not get the icon from the settings' }
  Stop-Zero
  Start-Process $exe
  if (-not (WaitFor 60 { (Renderers) -ge 1 })) { Fail 'Zero.exe does not start with another icon' }
  Stop-Zero
  Note 'notice' 'ok  Zero.exe takes the icon from the settings and still starts'

  # 8. A downloaded version is put in place, but not while Zero runs
  $ready = "$root\zero_update\ready"
  Start-Process $exe
  if (-not (WaitFor 60 { (Renderers) -ge 1 })) { Fail 'Zero does not start before the update' }
  # Earlier versions left the second one behind
  New-Item -ItemType Directory -Force $ready, "$data\update\old" | Out-Null
  Copy-Item -Recurse "$App\*" $ready
  Set-Content "$ready\zero_files\updated.txt" ''
  Start-Process $exe
  Start-Sleep 5
  if ((Test-Path "$root\zero_files\updated.txt") -or -not (Test-Path "$ready\zero_files\updated.txt")) { Fail 'the update did not wait for Zero to end' }
  Start-Process $exe '--update'
  Start-Sleep 2
  Get-Process Zero | Where-Object Path -Like '*\zero_files\*' | Stop-Process -Force
  if (-not (WaitFor 30 { (Test-Path "$root\zero_files\updated.txt") -and -not (Test-Path $ready) })) { Fail 'the update was not put in place' }
  if (-not (WaitFor 60 { (Renderers) -ge 1 })) { Fail 'Zero does not start after the update' }
  if (-not (Test-Path $settings)) { Fail 'the update lost the settings' }
  if (-not (WaitFor 20 { -not (@("$root\zero_update", "$data\update", "$root\zero_files\Zero.exe.old") | Where-Object { Test-Path $_ }) })) { Fail 'the old version was not removed' }
  Stop-Zero
  Note 'notice' 'ok  an update waits for Zero to end, replaces the program and keeps the data'
}

if ($Part -eq 'start') {
  # 9. The popup for the data of an installed Heroic
  $heroic = "$env:APPDATA\heroic"
  $library = "$data\stores\sideload_apps\library.json"
  New-Item -ItemType Directory -Force "$heroic\store", "$heroic\sideload_apps" | Out-Null
  '{"skipVcRuntime": true}' | Set-Content "$heroic\store\config.json"
  @{ games = @(@{
    runner = 'sideload'; app_name = 'ci-imported'; title = 'CI imported'
    install = @{ executable = "$heroic\tools\a.bat"; platform = 'Windows'; is_dlc = $false }
    art_cover = ''; art_square = ''; is_installed = $true; canRunOffline = $true
  }) } | ConvertTo-Json -Depth 5 | Set-Content "$heroic\sideload_apps\library.json"
  function PopupButtons { try { Invoke-Interface "document.querySelectorAll('.heroicImport__folder button').length" } catch { 0 } }
  Start-Process $exe '--remote-debugging-port=9333'
  WaitForInterface 'before the import'
  if (-not (WaitFor 20 { (PopupButtons) -eq 2 })) { Fail 'there is no question about the data of Heroic' }
  Invoke-Interface "document.querySelector('.heroicImport__folder button').click()"
  if (-not (WaitFor 60 { (Test-Path $library) -and (Get-Content -Raw $library) -match 'ci-imported' })) { Fail 'the data of Heroic was not imported' }
  WaitForInterface 'after the import'
  if (-not (WaitFor 20 { (PopupButtons) -eq 1 })) { Fail 'nothing says that the import is done' }
  $imported = (Get-Content -Raw $library | ConvertFrom-Json).games[0].install.executable
  if ($imported -ne "$root\tools\a.bat") { Fail "wrong path after the import: $imported" }
  if (-not (Test-Path "$heroic\store\config.json")) { Fail 'the import changed Heroic' }
  Stop-Zero
  Remove-Item -Recurse -Force $heroic
  Note 'notice' 'ok  the popup imports the data of Heroic'
}

# 10. Nothing written outside the folder
$leaks = @("$env:APPDATA\heroic", "$env:APPDATA\Heroic Games Launcher", "$env:LOCALAPPDATA\Heroic", "$env:APPDATA\Zero*", "$env:LOCALAPPDATA\Zero*",
  "$env:USERPROFILE\Games\Heroic", 'HKCU:\Software\Classes\heroic') | Where-Object { Test-Path $_ }
if ($leaks) { Get-ChildItem -Recurse $leaks -ErrorAction Ignore | Select-Object -First 20 | Out-String | Write-Host; Fail "written outside the app folder: $leaks" }
if (Test-Path "$data\heroic") { Fail 'the old folder was not sorted' }
if (-not (Test-Path "$data\stores\sideload_apps\library.json") -or -not (Test-Path "$data\settings\config.json")) { Fail 'the old data is not at its new place' }
foreach ($file in 'location.txt', 'icon.ico') { if (Test-Path "$data\$file") { Fail "$file is still in data" } }
foreach ($file in 'settings\location.txt', 'icons\zero_launcher.ico') { if (-not (Test-Path "$data\$file")) { Fail "$file is missing" } }
if ($Part -ne 'move' -and -not (Test-Path "$data\settings\interface.json")) { Fail 'the settings of the interface are not kept' }
if (-not (Test-Path "$root\data.backup-*\heroic\store\config.json")) { Fail 'there is no copy of the old data' }
$caches = Get-ChildItem $data, "$data\browser" -Directory -ErrorAction Ignore | Where-Object Name -CMatch 'Cache$'
if ($caches) { Fail "caches in data: $($caches.FullName -join ', ')" }
Note 'notice' "data: $((Get-ChildItem $data).Name -join ', ')`ndata\browser: $((Get-ChildItem "$data\browser" -ErrorAction Ignore).Name -join ', ')`ntools: $((Get-ChildItem "$root\tools" -ErrorAction Ignore).Name -join ', ')`ntools\electron: $((Get-ChildItem "$root\tools\electron" -ErrorAction Ignore).Name -join ', ')"
if (Test-Path "$root\zero_files\data") { Fail 'data was written into zero_files' }
Note 'notice' 'ok  nothing written outside the app folder'
exit 0
