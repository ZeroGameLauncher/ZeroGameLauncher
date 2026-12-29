jest.mock('electron-store')
jest.mock('backend/logger')

const mockIsOnline = jest.fn<boolean, []>()
const mockRunOnceWhenOnline = jest.fn()
jest.mock('backend/online_monitor', () => ({
  isOnline: () => mockIsOnline(),
  onConnectivityChange: () => undefined,
  runOnceWhenOnline: (callback: () => unknown) =>
    mockRunOnceWhenOnline(callback)
}))

import { libraryManagerMap } from 'backend/storeManagers'
import { configStore, playtimeSyncQueue } from '../electronStores'

const library = libraryManagerMap['gog']
const start = new Date('2026-01-02T03:00:00.000Z')
const session = {
  session_date: start.getTime() / 1000,
  time: 60,
  appName: '1'
}
const play = async (minutes = 60) =>
  library
    .getGame('1')
    .updateGOGPlaytime(start, new Date(start.getTime() + minutes * 60_000))
const queue = () => playtimeSyncQueue.get('user-1', [])

beforeEach(() => {
  mockIsOnline.mockReturnValue(true)
  playtimeSyncQueue.delete('user-1')
  configStore.set('userData', { username: 'Player', user_id: 'user-1' })
})

it('keeps a session which ended offline', async () => {
  mockIsOnline.mockReturnValue(false)
  const post = jest.spyOn(library, 'postPlaytimeSession')

  await play()

  expect(post).not.toHaveBeenCalled()
  expect(queue()).toEqual([session])
  expect(mockRunOnceWhenOnline).toHaveBeenCalledTimes(1)
})

it.each([
  ['nothing GOG accepted', true, []],
  ['what GOG did not accept', false, [session]]
])('keeps %s', async (_name, accepted, expected) => {
  jest.spyOn(library, 'postPlaytimeSession').mockResolvedValue(accepted)
  await play()
  expect(queue()).toEqual(expected)
})

it('leaves out less than a minute', async () => {
  mockIsOnline.mockReturnValue(false)
  await play(0.5)
  expect(queue()).toEqual([])
})
