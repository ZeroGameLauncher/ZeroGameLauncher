import { execFile } from 'child_process'
import { app, BrowserWindow } from 'electron'
import { setTimeout as sleep } from 'timers/promises'
import { setFlagsFromString } from 'v8'
import { runInNewContext } from 'vm'

import { showBlackScreen } from './black_screen'
import { isWindows } from './constants/environment'
import { limitTileMemory } from './video_memory'

// The interface is the largest part of Zero's memory use and is not needed
// while nobody looks at it: launches, downloads and save syncs all run in the
// backend. Its process is ended a moment after the window got hidden or
// minimized, and started again when the window comes back.

const SUSPEND_DELAY_MS = 10_000

// Everything else is requested again by the interface when it starts
const keptChannels = new Set([
  'showDialog',
  'installGame',
  'openScreen',
  'refreshLibrary'
])

let window: BrowserWindow | null = null
let timer: NodeJS.Timeout | undefined
let suspended = false
let loading = false
let graphicsEnded: Promise<void> = Promise.resolve()
let keptMessages: { channel: string; args: unknown[] }[] = []

const isHidden = () =>
  !!window &&
  !window.isDestroyed() &&
  (!window.isVisible() || window.isMinimized())

/** It learns nothing until it starts again */
export const isInterfaceEnded = () => suspended

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(suspend, SUSPEND_DELAY_MS)
}

function suspend() {
  if (!window || !isHidden() || suspended) return
  // Do not throw away a login the user is in the middle of
  if (/#\/login/.test(window.webContents.getURL())) return
  suspended = true
  loading = false
  window.webContents.forcefullyCrashRenderer()
  graphicsEnded = endGraphicsProcess()
  releaseBackendMemory()
}

/** Loading the libraries leaves a lot behind that is not cleaned up while idle */
function releaseBackendMemory() {
  setFlagsFromString('--expose-gc')
  const collectGarbage = runInNewContext('gc') as () => void
  setFlagsFromString('--no-expose-gc')
  collectGarbage()
}

/**
 * Video memory belongs to Chromium's graphics process and is only fully given
 * back when that ends. Chromium starts a new one when it has to draw again.
 *
 * It has to end with exit code 0. Anything else, including `process.kill`,
 * counts as a crash, and after a few of those Chromium gives up on hardware
 * acceleration.
 */
async function endGraphicsProcess(): Promise<void> {
  // Elsewhere there is no way to end it that does not count as a crash
  if (!isWindows) return
  // Browser games have their own window and are still drawing
  if (BrowserWindow.getAllWindows().length > 1) return
  const pids = app
    .getAppMetrics()
    .filter(({ type }) => type === 'GPU')
    .map(({ pid }) => pid)
  if (!pids.length) return

  const filter = pids.map((pid) => `ProcessId=${pid}`).join(' OR ')
  const script =
    `Get-CimInstance Win32_Process -Filter '${filter}' | ` +
    'Invoke-CimMethod -MethodName Terminate -Arguments @{ Reason = [uint32]0 }'
  await new Promise<void>((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 8000, windowsHide: true },
      () => resolve()
    )
  })
}

function resume() {
  clearTimeout(timer)
  if (!window || !suspended || loading) return
  loading = true
  // It may come back on another screen
  limitTileMemory(window.getBounds())
  window.webContents.reload()
}

/** Linux minimizes a moment later, and Wayland never tells that it did */
async function putAway(gameWindow: BrowserWindow, toTray: boolean) {
  if (toTray) return gameWindow.hide()
  gameWindow.minimize()
  for (let i = 0; i < 20 && !isHidden(); i++) await sleep(50)
  if (!isHidden()) gameWindow.hide()
}

/**
 * Gives memory back before a game starts, since some games choose their
 * settings from what is free at that moment. Minimizes the window, to the tray
 * if asked, and ends the interface without the usual delay.
 * @returns Function that brings the window back once the game ended
 */
export async function releaseForGame({
  toTray = false,
  isBlack = false
}): Promise<() => void> {
  const gameWindow = window
  if (!gameWindow || gameWindow.isDestroyed()) return () => undefined

  const wasOpen = !isHidden()
  const black = wasOpen && isBlack ? await showBlackScreen() : undefined
  if (wasOpen) await putAway(gameWindow, toTray)
  const wasMinimized = gameWindow.isMinimized()

  if (!suspended && isHidden()) {
    const ended = new Promise<void>((resolve) => {
      gameWindow.webContents.once('render-process-gone', () => resolve())
      setTimeout(resolve, 3000)
    })
    suspend()
    if (suspended) {
      await ended
      await graphicsEnded
      // Lets the driver finish handing the video memory back
      await sleep(500)
    }
  }

  const comeBack = () => {
    if (!wasOpen || gameWindow.isDestroyed()) return
    if (gameWindow.isMinimized()) gameWindow.restore()
    // Not when the user moved it to the tray during the game
    else if (!wasMinimized && !gameWindow.isVisible()) gameWindow.show()
  }
  if (!black) return comeBack
  return () => {
    void black.toFront().then(() => {
      const isLoading = suspended
      comeBack()
      // The interface loads behind it
      if (isLoading && !gameWindow.isDestroyed() && !isHidden()) {
        gameWindow.webContents.once('did-finish-load', black.end)
      } else black.end()
    })
  }
}

export function initWindowSuspend(mainWindow: BrowserWindow) {
  window = mainWindow
  mainWindow.on('hide', schedule)
  mainWindow.on('minimize', schedule)
  mainWindow.on('show', resume)
  mainWindow.on('restore', resume)
}

/**
 * @returns true if the interface is not running and the message was handled
 */
export function holdMessage(channel: string, args: unknown[]): boolean {
  if (!suspended) return false
  const isKept =
    channel === 'refreshLibrary' &&
    keptMessages.some(
      (kept) => kept.channel === channel && kept.args[0] === args[0]
    )
  if (keptChannels.has(channel) && !isKept) keptMessages.push({ channel, args })
  return true
}

/** Has to be called whenever the interface finished starting */
export function onInterfaceReady() {
  suspended = false
  loading = false
  for (const { channel, args } of keptMessages) {
    window?.webContents.send(channel, ...args)
  }
  keptMessages = []
  if (isHidden()) schedule()
}
