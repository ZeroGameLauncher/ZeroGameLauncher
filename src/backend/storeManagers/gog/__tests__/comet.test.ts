jest.mock('electron-store')
jest.mock('backend/logger')
jest.mock('backend/online_monitor', () => ({
  isOnline: () => true,
  onConnectivityChange: () => undefined,
  runOnceWhenOnline: jest.fn()
}))
const mockSpawn = jest.fn()
jest.mock('child_process', () => ({
  ...jest.requireActual<typeof import('child_process')>('child_process'),
  spawn: (...args: unknown[]) => mockSpawn(...args) as unknown
}))

import { EventEmitter } from 'events'
import { mkdirSync, rmSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import { getRunnerLogWriter } from 'backend/logger'
import { libraryManagerMap } from 'backend/storeManagers'
import { gogdlAuthConfig } from '../constants'
import { configStore } from '../electronStores'
import { GOGUser } from '../user'

const now = () => Date.now() / 1000
const write = (token: string, loginTime: number) => {
  mkdirSync(dirname(gogdlAuthConfig), { recursive: true })
  writeFileSync(
    gogdlAuthConfig,
    JSON.stringify({
      other: { access_token: 'of a game' },
      '46899977096215655': {
        access_token: token,
        refresh_token: 'refresh',
        user_id: '42',
        loginTime,
        expires_in: 3600
      }
    })
  )
}
const start = async () =>
  (
    libraryManagerMap['gog'].getGame('1') as unknown as {
      startComet: () => Promise<unknown>
    }
  ).startComet()

beforeEach(() => {
  configStore.set('userData', { username: 'Player', user_id: '42' })
  const stream = () => Object.assign(new EventEmitter(), { setEncoding() {} })
  mockSpawn
    .mockReset()
    .mockReturnValue(
      Object.assign(new EventEmitter(), { stdout: stream(), stderr: stream() })
    )
  jest.mocked(getRunnerLogWriter).mockReturnValue({} as never)
})
afterAll(() => rmSync(gogdlAuthConfig, { force: true }))

const login = (token: string) => [
  ...['--access-token', token, '--refresh-token', 'refresh'],
  ...['--user-id', '42', '--username', 'Player', '--quit']
]

it('signs Comet in with the account of Zero', async () => {
  const renew = jest.spyOn(GOGUser, 'getCredentials')
  write('valid', now() - 60)
  await start()
  expect(mockSpawn.mock.calls[0][1]).toEqual(login('valid'))
  expect(renew).not.toHaveBeenCalled()
})

it('renews an old token first', async () => {
  jest.spyOn(GOGUser, 'getCredentials').mockImplementation(async () => {
    write('new', now())
    return undefined
  })
  write('old', now() - 4000)
  await start()
  expect(mockSpawn.mock.calls[0][1]).toEqual(login('new'))
})
