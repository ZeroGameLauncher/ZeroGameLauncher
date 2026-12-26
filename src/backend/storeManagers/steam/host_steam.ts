import { spawn } from 'child_process'
import { existsSync } from 'graceful-fs'
import { join } from 'path'
import { app } from 'electron'
import { backendEvents } from 'backend/backend_events'
import { logInfo, logWarning, LogPrefix } from 'backend/logger'
import { isSteamRunning } from 'backend/shortcuts/nonesteamgame/steamProcess'
import { readSteamValue } from './aurelia'

/** A cold start from a slow disk takes its time */
const SIGN_IN_SECONDS = 120
/** Time for Steam to notice that the game ended and to sync its saves */
const CLOSE_DELAY_MS = 15_000

const games = new Set<string>()
let isOurs = false
let isListening = false
let timer: NodeJS.Timeout | undefined

function stopTimer() {
  clearTimeout(timer)
  timer = undefined
}

/** Without a window to start, and the way of its own menu to close */
function callSteam(argument: '-silent' | '-shutdown') {
  const program = join(readSteamValue('SteamPath') ?? '', 'steam.exe')
  if (!existsSync(program)) {
    logWarning(`Steam is not at ${program}`, LogPrefix.Steam)
    return false
  }
  spawn(program, [argument], { detached: true, stdio: 'ignore' })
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
  // Zero started for one game quits right after it
  app.on('quit', () => {
    if (timer) closeSteam()
  })
}

/**
 * Starts Steam for this game, and closes it after the game if it was not open.
 * Says whether Steam is signed in.
 */
export async function openSteamFor(appId: string, signal: AbortSignal) {
  if (!isListening) listen()
  stopTimer()
  games.add(appId)
  if (!isSteamRunning('')) {
    if (!callSteam('-silent')) return false
    isOurs = true
  }
  for (let i = 0; i < SIGN_IN_SECONDS && !signal.aborted; i++) {
    const user = Number(readSteamValue('ActiveUser', '\\ActiveProcess'))
    if (user && isSteamRunning('')) return true
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  // It may show its login window, which has to stay
  if (!signal.aborted) isOurs = false
  return false
}
