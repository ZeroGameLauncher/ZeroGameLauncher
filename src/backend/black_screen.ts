import { spawn } from 'child_process'
import { logWarning, LogPrefix } from './logger'
import { windowsHelper } from './running_game'

/**
 * A black screen between Zero and a game, on Windows. The small helper shows
 * it, so the interface can end meanwhile. It also ends when Zero does.
 * @returns Once everything is black, undefined if it could not be shown
 */
export async function showBlackScreen() {
  const child = spawn(windowsHelper, {
    env: { ...process.env, ZERO_GAME_MODE: 'cover' },
    stdio: ['pipe', 'pipe', 'ignore']
  })
  let isOver = false
  const ended = new Promise<void>((resolve) => {
    const end = () => {
      isOver = true
      resolve()
    }
    child.on('close', end)
    child.on('error', (error) => {
      logWarning(['Could not show the black screen:', error], LogPrefix.Backend)
      end()
    })
  })
  // The user can close it at any time
  child.stdin.on('error', () => undefined)

  const answer = async () =>
    Promise.race([
      ended,
      new Promise<void>((resolve) => child.stdout.once('data', () => resolve()))
    ])
  await answer()
  if (isOver) return

  return {
    toFront: async () => {
      if (isOver) return
      child.stdin.write('f')
      await answer()
    },
    end: () => {
      child.stdin.end()
    }
  }
}
