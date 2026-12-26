import { spawn } from 'child_process'
import { join } from 'path'
import { app } from 'electron'
import { backendEvents } from 'backend/backend_events'
import { logInfo, logWarning, LogPrefix } from 'backend/logger'
import { isSteamRunning } from 'backend/shortcuts/nonesteamgame/steamProcess'
import { readSteamValue } from './aurelia'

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

/** The way Steam closes from its own menu. */
function closeSteam() {
  stopTimer()
  isOurs = false
  const folder = readSteamValue('SteamPath')
  if (!folder || !isSteamRunning(folder)) return
  logInfo('Closing Steam, no game needs it anymore', LogPrefix.Steam)
  spawn(join(folder, 'steam.exe'), ['-shutdown'], {
    detached: true,
    stdio: 'ignore'
  })
    .on('error', (error) =>
      logWarning(['Could not close Steam:', error], LogPrefix.Steam)
    )
    .unref()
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

/** Steam gets started for this game, and closed after it if it was not open. */
export function keepSteamFor(appId: string) {
  if (!isListening) listen()
  stopTimer()
  if (!isSteamRunning('')) isOurs = true
  games.add(appId)
}
