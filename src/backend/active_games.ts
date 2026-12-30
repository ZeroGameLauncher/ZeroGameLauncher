import type { GameStatus, Status } from 'common/types'
import { backendEvents } from './backend_events'
import { sendFrontendMessage } from './ipc'
import { isInterfaceEnded } from './window_suspend'

// The interface starts again whenever a suspended window is shown, and has to
// learn which games are running or being worked on
const activeGames = new Map<string, GameStatus>()
// What ended meanwhile, with the status before it. The interface needs both to
// know that a game was installed, updated or removed.
let endedGames: [before: GameStatus, end: GameStatus][] = []

// They change nothing about the library
const playing = new Set<Status>(['launching', 'playing', 'syncing-saves'])

backendEvents.on('gameStatusUpdate', (status) => {
  const { appName } = status
  if (status.status !== 'done' && status.status !== 'error') {
    activeGames.set(appName, status)
    return
  }
  const before = activeGames.get(appName)
  activeGames.delete(appName)
  if (!before || playing.has(before.status) || !isInterfaceEnded()) return
  endedGames.push([before, { ...status, runner: before.runner }])
})

/** Has to be called whenever the interface finished starting */
export function sendGameStatuses() {
  const statuses = [...endedGames.flat(), ...activeGames.values()]
  endedGames = []
  for (const status of statuses) {
    sendFrontendMessage('gameStatusUpdate', status)
  }
}
