import { hostname } from 'os'

const mockStored: { gogRedists?: unknown } = {}
const mockEnvironment = { isWindows: true }
const mockQueue: { params: { runner: string; appName: string } }[] = []
const mockRun = jest.fn()

jest.mock('backend/constants/key_value_stores', () => ({
  configStore: {
    get_nodefault: () => mockStored.gogRedists,
    set: (key: 'gogRedists', value: unknown) => (mockStored[key] = value)
  }
}))
jest.mock('backend/constants/environment', () => mockEnvironment)
jest.mock('backend/constants/paths', () => ({ gamesConfigPath: '/tmp' }))
jest.mock('../constants', () => ({
  gogdlConfigPath: '/nonexistent',
  gogRedistPath: '/redist'
}))
jest.mock('backend/downloadmanager/downloadqueue', () => ({
  getQueueInformation: () => ({ elements: mockQueue })
}))
jest.mock('backend/config', () => ({
  GlobalConfig: { get: () => ({ getSettings: () => ({}) }) }
}))
jest.mock('backend/logger', () => ({
  logInfo: jest.fn(),
  logError: jest.fn(),
  LogPrefix: {}
}))
jest.mock('../../../logger/log_writer', () => jest.fn())
jest.mock('../user', () => ({ GOGUser: {} }))
jest.mock('backend/online_monitor', () => ({}))
jest.mock('backend/utils', () => ({}))
jest.mock('../..', () => ({
  libraryManagerMap: {
    gog: {
      runRunnerCommand: async (command: string[]) =>
        Promise.resolve(mockRun(command) ?? {})
    }
  }
}))

import { isRedistNeeded, rememberRedist, removeUsedRedists } from '../redist'

beforeEach(() => {
  delete mockStored.gogRedists
  mockEnvironment.isWindows = true
  mockQueue.length = 0
  mockRun.mockReset()
})

it('needs an installer once for every version', () => {
  expect(isRedistNeeded('DirectX')).toBe(true)
  rememberRedist('DirectX', 'v1')
  rememberRedist('MSVC2022', 'v1')
  expect(isRedistNeeded('DirectX')).toBe(false)
  expect(isRedistNeeded('DirectX', 'v1')).toBe(false)
  expect(isRedistNeeded('DirectX', 'v2')).toBe(true)
})

it('needs them again on another computer', () => {
  rememberRedist('DirectX', 'v1')
  mockStored.gogRedists = {
    ...(mockStored.gogRedists as object),
    computer: `${hostname()}-2`
  }
  expect(isRedistNeeded('DirectX', 'v1')).toBe(true)
})

it('needs them for every Wine prefix', () => {
  rememberRedist('DirectX', 'v1')
  mockEnvironment.isWindows = false
  expect(isRedistNeeded('DirectX', 'v1')).toBe(true)
})

it('deletes them unless another game waits for them', async () => {
  mockQueue.push({ params: { runner: 'gog', appName: 'next' } })
  await removeUsedRedists('game')
  expect(mockRun).not.toHaveBeenCalled()

  mockQueue[0].params.appName = 'game'
  await removeUsedRedists('game')
  expect(mockRun.mock.calls[0][0].slice(0, 3)).toEqual([
    'redist',
    '--ids',
    'ISI'
  ])
})
