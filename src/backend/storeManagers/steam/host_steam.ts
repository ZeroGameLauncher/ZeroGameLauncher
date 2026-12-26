import { ChildProcess, spawn } from 'child_process'
import { existsSync } from 'graceful-fs'
import { join } from 'path'
import { backendEvents } from 'backend/backend_events'
import { logInfo, logWarning, LogPrefix } from 'backend/logger'
import { isSteamRunning } from 'backend/shortcuts/nonesteamgame/steamProcess'
import { windowsHelper } from 'backend/running_game'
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
/** Waits until Steam is done with the last game */
let closing: ChildProcess | undefined

const steamId = () => readSteamValue('pid', '\\ActiveProcess')
const isClosing = () =>
  !!closingId && isSteamRunning('') && steamId() === closingId

export const steamProgram = () =>
  join(readSteamValue('SteamPath') ?? '', 'steam.exe')

/** `-silent` starts it without a window */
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

/**
 * Steam still has work to do after a game, and says when it is done with it. The
 * helper waits for that, also when Zero quits before.
 */
function closeAfter(appId: string) {
  isOurs = false
  if (!isSteamRunning('')) return
  closingId = steamId()
  const child = spawn(windowsHelper, {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      ZERO_GAME_MODE: 'close',
      ZERO_GAME_STEAM: steamProgram(),
      ZERO_GAME_STEAM_ID: appId
    }
  })
  closing = child
  child.on('error', (error) => {
    logWarning(['Could not close Steam:', error], LogPrefix.Steam)
    closingId = closing = undefined
  })
  child.on('exit', (code) => {
    // Another one waits by now
    if (closing !== child) return
    closing = undefined
    if (code === 0) {
      logInfo('Closing Steam, no game needs it anymore', LogPrefix.Steam)
    } else closingId = undefined
  })
  child.unref()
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
 * It stays when nothing tells that the game is over.
 * Says whether Steam is signed in.
 */
export async function openSteamFor(
  appId: string,
  signal: AbortSignal,
  isTracked: boolean
) {
  if (!isListening) listen()
  games.add(appId)
  if (closing) {
    // Steam was not asked to quit yet
    closing.kill()
    closingId = closing = undefined
    isOurs = isTracked
  }
  // It can only start again once it is gone
  for (let i = 0; i < SIGN_IN_SECONDS && !signal.aborted && isClosing(); i++) {
    await wait(1000)
  }
  if (!isSteamRunning('')) {
    if (!callSteam('-silent')) return false
    isOurs = isTracked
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
