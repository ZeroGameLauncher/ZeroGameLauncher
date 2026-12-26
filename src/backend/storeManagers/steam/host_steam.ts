import { spawn } from 'child_process'
import { existsSync } from 'graceful-fs'
import { join } from 'path'
import { backendEvents } from 'backend/backend_events'
import { logInfo, logWarning, LogPrefix } from 'backend/logger'
import { isSteamRunning } from 'backend/shortcuts/nonesteamgame/steamProcess'
import { readSteamValue } from './aurelia'

/** A cold start from a slow disk takes its time */
const SIGN_IN_SECONDS = 120

const wait = async (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms))

const games = new Set<string>()
let isOurs = false
let isListening = false
/** The Steam that was asked to quit, a later one has another number */
let closingId: string | undefined

const steamId = () => readSteamValue('pid', '\\ActiveProcess')
const isClosing = () =>
  !!closingId && isSteamRunning('') && steamId() === closingId

export const steamProgram = () =>
  join(readSteamValue('SteamPath') ?? '', 'steam.exe')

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

/** Steam finishes syncing the saves before it quits */
function closeAfter(appId: string) {
  // It may not have noticed the end yet. Another game was not started by Zero.
  const running = Number(readSteamValue('RunningAppID'))
  isOurs = false
  if ((running && running !== Number(appId)) || !isSteamRunning('')) return
  logInfo('Closing Steam, no game needs it anymore', LogPrefix.Steam)
  if (callSteam('-shutdown')) closingId = steamId()
}

function listen() {
  isListening = true
  backendEvents.on('gameStatusUpdate', ({ appName, status }) => {
    if (status !== 'done' && status !== 'error') return
    if (games.delete(appName) && !games.size && isOurs) closeAfter(appName)
  })
}

/**
 * Starts Steam for this game, and closes it after the game if it was not open.
 * Says whether Steam is signed in.
 */
export async function openSteamFor(appId: string, signal: AbortSignal) {
  if (!isListening) listen()
  games.add(appId)
  // It can only start again once it is gone
  for (let i = 0; i < SIGN_IN_SECONDS && !signal.aborted && isClosing(); i++) {
    await wait(1000)
  }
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

/** Lets Steam start a game, which also syncs its saves */
export const playInSteam = (appId: string, args: string[]) =>
  callSteam('-applaunch', appId, ...args)
