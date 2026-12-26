import { spawn, spawnSync } from 'child_process'
import { basename } from 'path'
import { logInfo, logWarning, LogPrefix } from 'backend/logger'

// What Zero starts is often not the game itself: links, scripts, Store apps and
// launchers hand over to a program which Zero did not start and can't wait for.
// Such a game is the new program whose window is in front.

// These can take their time to start the game
const STORES = [
  'steam|steamwebhelper|upc|UbisoftConnect|UbisoftGameLauncher|UplayWebCore',
  'EADesktop|EALauncher|EALaunchHelper|Origin|Battle\\.net|EpicGamesLauncher',
  'EpicWebHelper|GalaxyClient|GalaxyClient Helper|RiotClientServices',
  'RiotClientUx|SocialClubHelper|XboxPcApp'
].join('|')

// Can be in front while a game starts or after it, but are never the game
const NOT_GAMES = `${STORES}|Zero|WindowsTerminal|OpenConsole|chrome|msedge|firefox|brave|opera|vivaldi|Discord`

// Prints the id of the program it waits for, and 0 once that has ended.
// Programs which end within a minute may have started the real game. Without a
// store that would do so within seconds, and the player wants Zero back.
const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -Namespace Zero -Name Front -MemberDefinition '
  [DllImport("user32")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string type, string title);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
  public static uint Id() {
    IntPtr window = GetForegroundWindow();
    if (window == IntPtr.Zero) return 0;
    // Windows draws the frame of Store apps, the app is a window inside of it
    IntPtr app = FindWindowEx(window, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
    uint id;
    GetWindowThreadProcessId(app == IntPtr.Zero ? window : app, out id);
    return id;
  }
'
$since = [DateTime]$env:ZERO_SINCE
function Get-New($filter) {
  Get-CimInstance Win32_Process -Filter $filter | Where-Object {
    $_.CreationDate -gt $since -and $_.Name -notmatch '^(${NOT_GAMES})\\.exe$' -and $_.ExecutablePath -notlike "$env:windir\\*"
  } | Select-Object -First 1
}
function Get-Game {
  if ($env:ZERO_PROGRAM) { Get-CimInstance Win32_Process | Where-Object Name -EQ $env:ZERO_PROGRAM | Select-Object -First 1 }
  else { Get-New "ProcessId=$([Zero.Front]::Id())" }
}
function Get-Deadline($seconds) {
  if (-not $env:ZERO_READY -and (Get-Process | Where-Object Name -match '^(${STORES})$')) { $seconds = [Math]::Max($seconds, 45) }
  (Get-Date).AddSeconds($seconds)
}
$deadline = Get-Deadline ([int]$env:ZERO_SECONDS)
while ((Get-Date) -lt $deadline) {
  $game = Get-Game
  if (-not $game) { Start-Sleep 1; continue }
  $found = Get-Date
  while ($game) {
    $id = $game.ProcessId
    [Console]::WriteLine("$id $($game.Name)")
    while (Get-Process -Id $id) { Start-Sleep 2 }
    $game = Get-New "ParentProcessId=$id"
  }
  [Console]::WriteLine('0')
  if ((Get-Date) -gt $found.AddMinutes(1)) { break }
  $deadline = Get-Deadline 10
}`

interface Options {
  /** Only programs started after this can be the game */
  since: Date
  /** How long to look for the game, longer if a store is open */
  seconds: number
  /** The store that starts the game is ready, so it won't take longer */
  isStoreReady?: boolean
  /** Name of the program, for games which are not found by themselves */
  program?: string
  /** Ends the game */
  signal: AbortSignal
}

/**
 * Finds the running game and waits until it ends. Windows only.
 * @returns When the game ended, or undefined if none was found
 */
export async function followGame({
  since,
  seconds,
  isStoreReady,
  program = '',
  signal
}: Options): Promise<Date | undefined> {
  return new Promise((resolve) => {
    let id = 0
    let ended: Date | undefined

    const name = basename(program.trim()).replace(/\.exe$/i, '')
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', SCRIPT],
      {
        env: {
          ...process.env,
          ZERO_SINCE: since.toISOString(),
          ZERO_SECONDS: `${seconds}`,
          ZERO_READY: isStoreReady ? '1' : '',
          ZERO_PROGRAM: name && `${name}.exe`
        },
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true
      }
    )

    child.stdout.setEncoding('utf-8')
    child.stdout.on('data', (output: string) => {
      const line = output.trim().split(/\r?\n/).at(-1) ?? ''
      id = parseInt(line) || 0
      if (id) logInfo(`Waiting for the game: ${line}`, LogPrefix.Backend)
      else ended = new Date()
    })

    const stop = () => {
      if (id) spawnSync('taskkill', ['/F', '/T', '/PID', `${id}`])
      child.kill()
    }
    signal.addEventListener('abort', stop)

    child.on('error', (error) => {
      logWarning(['Could not look for the game:', error], LogPrefix.Backend)
      resolve(undefined)
    })
    child.on('close', () => {
      signal.removeEventListener('abort', stop)
      resolve(id ? new Date() : ended)
    })
  })
}
