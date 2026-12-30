import type { GameStatus } from 'common/types'
import { sendGameStatuses } from '../active_games'
import { backendEvents } from '../backend_events'
import { sendFrontendMessage } from '../ipc'
import { isInterfaceEnded } from '../window_suspend'

jest.mock('../ipc')
jest.mock('../window_suspend')

const send = (status: GameStatus['status'], appName = 'game') =>
  backendEvents.emit('gameStatusUpdate', { appName, runner: 'nile', status })

/** What the interface learns when it starts */
function start() {
  jest.mocked(sendFrontendMessage).mockClear()
  sendGameStatuses()
  return jest
    .mocked(sendFrontendMessage)
    .mock.calls.map(([, status]) => status as GameStatus)
}
const statuses = () =>
  start().map(({ appName, status }) => `${appName} ${status}`)

const setEnded = (isEnded: boolean) =>
  jest.mocked(isInterfaceEnded).mockReturnValue(isEnded)

it('tells what is still going on, every time', () => {
  setEnded(false)
  send('installing')
  send('playing', 'other')
  expect(statuses()).toEqual(['game installing', 'other playing'])
  expect(statuses()).toEqual(['game installing', 'other playing'])
  send('done')
  send('done', 'other')
  expect(statuses()).toEqual([])
})

it.each(['installing', 'updating', 'uninstalling', 'moving'] as const)(
  'tells once that %s ended without the interface',
  (status) => {
    setEnded(false)
    send(status)
    setEnded(true)
    send('done')
    // The queue says it too, without the store
    backendEvents.emit('gameStatusUpdate', { appName: 'game', status: 'done' })
    send('playing', 'other')

    expect(statuses()).toEqual([`game ${status}`, 'game done', 'other playing'])
    send('done', 'other')
    expect(statuses()).toEqual([])
  }
)

it('knows the store even if only the start named it', () => {
  setEnded(true)
  send('installing')
  backendEvents.emit('gameStatusUpdate', { appName: 'game', status: 'error' })
  expect(start().map(({ runner }) => runner)).toEqual(['nile', 'nile'])
})

it.each(['launching', 'playing', 'syncing-saves'] as const)(
  'refreshes nothing after %s',
  (status) => {
    setEnded(true)
    send(status)
    send('done')
    expect(statuses()).toEqual([])
  }
)
