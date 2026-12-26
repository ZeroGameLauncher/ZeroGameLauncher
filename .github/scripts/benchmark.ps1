# Measures the packaged app with a large made up library.
param([Parameter(Mandatory)][string]$App, [Parameter(Mandatory)][string]$Name, [int]$Games = 1500)
$ErrorActionPreference = 'Stop'
trap { Write-Host "::error::benchmark ${Name}, line $($_.InvocationInfo.ScriptLineNumber): $_"; exit 1 }

$root = Join-Path $env:RUNNER_TEMP 'benchmark\Zero'
New-Item -ItemType Directory -Force (Split-Path $root) | Out-Null
Copy-Item -Recurse $App $root
$data = "$root\data"
New-Item -ItemType Directory -Force "$data\stores\sideload_apps", "$data\settings", "$root\covers" | Out-Null

# Every game gets its own address, so that each cover is decoded separately
Add-Type -AssemblyName System.Drawing
$random = [Random]::new(1)
foreach ($n in 0..49) {
  $image = [Drawing.Bitmap]::new(600, 900)
  $canvas = [Drawing.Graphics]::FromImage($image)
  foreach ($i in 0..150) {
    $brush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb($random.Next(256), $random.Next(256), $random.Next(256)))
    $canvas.FillEllipse($brush, $random.Next(-100, 600), $random.Next(-100, 900), $random.Next(20, 300), $random.Next(20, 300))
    $brush.Dispose()
  }
  $image.Save("$root\covers\$n.jpg", [Drawing.Imaging.ImageFormat]::Jpeg)
  $canvas.Dispose(); $image.Dispose()
}
$covers = ([Uri]"$root\covers").AbsoluteUri
$library = foreach ($n in 1..$Games) {
  $cover = "$covers/$($n % 50).jpg?game=$n"
  @{
    runner = 'sideload'; app_name = "game-$n"; title = "Game number $n"
    install = @{ executable = "$root\Zero.exe"; platform = 'Windows'; is_dlc = $false }
    art_cover = $cover; art_square = $cover; is_installed = $true; canRunOffline = $true
  }
}
@{ games = @($library) } | ConvertTo-Json -Depth 5 -Compress | Set-Content "$data\stores\sideload_apps\library.json"
'{"skipVcRuntime": true}' | Set-Content "$data\settings\config.json"

function Evaluate($code) {
  try {
    $page = (Invoke-RestMethod http://127.0.0.1:9334/json) | Where-Object type -EQ 'page' | Select-Object -First 1
    if (-not $page) { return $null }
    $socket = [Net.WebSockets.ClientWebSocket]::new()
    $none = [Threading.CancellationToken]::None
    $socket.ConnectAsync($page.webSocketDebuggerUrl, $none).Wait()
    $body = @{ id = 1; method = 'Runtime.evaluate'; params = @{ expression = $code; awaitPromise = $true; returnByValue = $true } } | ConvertTo-Json -Compress
    $socket.SendAsync([ArraySegment[byte]]::new([Text.Encoding]::UTF8.GetBytes($body)), [Net.WebSockets.WebSocketMessageType]::Text, $true, $none).Wait()
    $buffer = [byte[]]::new(65536)
    $answer = $socket.ReceiveAsync([ArraySegment[byte]]::new($buffer), $none)
    if (-not $answer.Wait(60000)) { return $null }
    $socket.Dispose()
    return ([Text.Encoding]::UTF8.GetString($buffer, 0, $answer.Result.Count) | ConvertFrom-Json).result.result.value
  } catch { return $null }
}
function Usage {
  $all = @(Get-CimInstance Win32_Process -Filter "Name='Zero.exe'")
  $size = { param($match) (($all | Where-Object { $_.CommandLine -match $match } | Measure-Object PrivatePageCount -Sum).Sum / 1MB) }
  $total = ($all | Measure-Object PrivatePageCount -Sum).Sum / 1MB
  $cpu = (Get-Process Zero | Measure-Object CPU -Sum).Sum
  'total {0:N0} MB, interface {1:N0} MB, graphics {2:N0} MB, CPU used so far {3:N1} s' -f $total, (& $size '--type=renderer'), (& $size '--type=gpu-process'), $cpu
}
$count = "JSON.stringify({ fullCards: document.querySelectorAll('.gameCard > a').length, elements: document.querySelectorAll('*').length, heapMB: Math.round(performance.memory.usedJSHeapSize / 1e6) })"

$clock = [Diagnostics.Stopwatch]::StartNew()
Start-Process "$root\Zero.exe" '--remote-debugging-port=9334'
while ($clock.Elapsed.TotalSeconds -lt 60 -and -not (Evaluate "document.querySelectorAll('.gameCard > a').length")) { Start-Sleep -Milliseconds 100 }
$lines = @("first cards after {0:N1} s" -f $clock.Elapsed.TotalSeconds)
Start-Sleep 15
$lines += "started:  $(Usage)", "          $(Evaluate $count)"
$scroll = "(async () => { const start = performance.now(); for (let y = 0; y < document.body.scrollHeight; y += 700) { document.body.scrollTo(0, y); await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 60))) } return Math.round(performance.now() - start) })()"
$lines += "scrolled through $Games games in $(Evaluate $scroll) ms"
Start-Sleep 5
$lines += "scrolled: $(Usage)", "          $(Evaluate $count)"
$null = Evaluate 'window.api.minimizeWindow()'
Start-Sleep 20
$lines += "minimized: $(Usage)"
Get-Process Zero | Stop-Process -Force
Write-Host "::notice::benchmark ${Name}, $Games games%0A$($lines -join '%0A')"
