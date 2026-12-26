import { spawn } from 'child_process'
import { existsSync } from 'graceful-fs'
import { join, normalize } from 'path'
import { app } from 'electron'
import { backendEvents } from 'backend/backend_events'
import { logInfo, logWarning, LogPrefix } from 'backend/logger'
import { isSteamRunning } from 'backend/shortcuts/nonesteamgame/steamProcess'
import { readSteamValue } from './aurelia'

/** A cold start from a slow disk takes its time */
const SIGN_IN_SECONDS = 120
/** Steam may sync saves, update the game or ask something before it starts */
const START_SECONDS = 300
/** A start that was cancelled can't be taken back, the game still appears */
const CANCEL_SECONDS = 30
/** Time for Steam to notice that the game ended and to sync its saves */
const CLOSE_DELAY_MS = 30_000

const wait = async (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms))

const games = new Set<string>()
let isOurs = false
let isListening = false
let timer: NodeJS.Timeout | undefined

function stopTimer() {
  clearTimeout(timer)
  timer = undefined
}

const steamProgram = () => join(readSteamValue('SteamPath') ?? '', 'steam.exe')

/** `-silent` starts it without a window, `-shutdown` is what its menu does */
function callSteam(...args: string[]) {
  const program = steamProgram()
  if (!existsSync(program)) {
    logWarning(`Steam is not at ${program}`, LogPrefix.Steam)
    return false
  }
  spawn(program, args, { detached: true, stdio: 'ignore' })
    .on('error', (error) =>
      logWarning([`Could not run ${program}:`, error], LogPrefix.Steam)
    )
    .unref()
  return true
}

function closeSteam() {
  stopTimer()
  isOurs = false
  if (!isSteamRunning('')) return
  logInfo('Closing Steam, no game needs it anymore', LogPrefix.Steam)
  callSteam('-shutdown')
}

function closeWhenFree() {
  timer = setTimeout(() => {
    // Also set by games which were not started from here
    if (Number(readSteamValue('RunningAppID'))) closeWhenFree()
    else closeSteam()
  }, CLOSE_DELAY_MS)
}

function listen() {
  isListening = true
  // Sent when the saves are uploaded
  backendEvents.on('gameStatusUpdate', ({ appName, status }) => {
    if (status !== 'done' && status !== 'error') return
    if (games.delete(appName) && !games.size && isOurs) closeWhenFree()
  })
  // Zero started for one game quits right after it, Steam still needs its time
  app.on('quit', () => {
    if (!timer) return
    stopTimer()
    spawn(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Start-Sleep ${CLOSE_DELAY_MS / 1000}; & $env:ZERO_STEAM -shutdown`
      ],
      {
        env: { ...process.env, ZERO_STEAM: steamProgram() },
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      }
    )
      .on('error', () => undefined)
      .unref()
  })
}

/**
 * Starts Steam for this game, and closes it after the game if it was not open.
 * Says whether Steam is signed in.
 */
export async function openSteamFor(appId: string, signal: AbortSignal) {
  if (!isListening) listen()
  // Without a game in between, someone else may have opened it since
  if (!timer && !games.size) isOurs = false
  stopTimer()
  games.add(appId)
  if (!isSteamRunning('')) {
    if (!callSteam('-silent')) return false
    isOurs = true
  }
  for (let i = 0; i < SIGN_IN_SECONDS && !signal.aborted; i++) {
    const user = Number(readSteamValue('ActiveUser', '\\ActiveProcess'))
    if (user && isSteamRunning('')) return true
    await wait(1000)
  }
  // It may show its login window, which has to stay
  if (!signal.aborted) isOurs = false
  return false
}

const isPlaying = (appId: string) =>
  Number(readSteamValue('RunningAppID')) === Number(appId) ||
  Number(readSteamValue('Running', `\\Apps\\${appId}`)) === 1

/** Steam can't be asked to end a game, so its programs are ended. */
function endPrograms(folder: string) {
  spawn(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      'Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($env:ZERO_FOLDER, "OrdinalIgnoreCase") } | ForEach-Object { taskkill /F /T /PID $_.ProcessId }'
    ],
    {
      env: { ...process.env, ZERO_FOLDER: join(normalize(folder), '/') },
      stdio: 'ignore',
      windowsHide: true
    }
  ).on('error', (error) =>
    logWarning(['Could not end the game:', error], LogPrefix.Steam)
  )
}

interface SteamGameStart {
  appId: string
  args: string[]
  /** Where the game is installed */
  folder: string
  /** Ends the game */
  signal: AbortSignal
  onStart: () => void
}

/**
 * Lets Steam start a game, which also syncs its saves, and waits for its end.
 * Says whether the game started.
 */
export async function playInSteam(game: SteamGameStart): Promise<boolean> {
  const { appId, args, folder, signal, onStart } = game
  if (!callSteam('-applaunch', appId, ...args)) return false
  let isStarted = false
  for (let i = 0; i < START_SECONDS && !isStarted && !signal.aborted; i++) {
    await wait(1000)
    isStarted = isPlaying(appId)
  }
  if (isStarted && !signal.aborted) {
    onStart()
    while (!signal.aborted && isPlaying(appId)) await wait(3000)
  }
  if (signal.aborted) {
    for (let i = 0; i < CANCEL_SECONDS && !isStarted; i++) {
      isStarted = isPlaying(appId)
      await wait(1000)
    }
    endPrograms(folder)
    return true
  }
  if (!isStarted) {
    logWarning(`Steam did not start the game ${appId}`, LogPrefix.Steam)
    // It may be asking something
    isOurs = false
  }
  return isStarted
}
