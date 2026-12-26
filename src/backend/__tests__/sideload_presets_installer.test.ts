import { existsSync } from 'graceful-fs'

import { GameConfig } from 'backend/game_config'
import { runWineCommand } from 'backend/launcher'
import { runPresetInstaller } from 'backend/storeManagers/sideload/presets'

import type { GameSettings } from 'common/types'

jest.mock('graceful-fs', (): typeof import('graceful-fs') => ({
  ...jest.requireActual<typeof import('graceful-fs')>('graceful-fs'),
  existsSync: jest.fn()
}))
jest.mock('backend/launcher', () => ({ runWineCommand: jest.fn() }))
jest.mock('backend/game_config', () => ({ GameConfig: { get: jest.fn() } }))
jest.mock('backend/logger', () => ({
  createGameLogWriter: jest.fn(() =>
    Promise.resolve({ writeString: jest.fn() })
  ),
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: { Sideload: 'Sideload' }
}))
jest.mock('backend/ipc', () => ({ sendFrontendMessage: jest.fn() }))
jest.mock('backend/utils', () => ({
  downloadFile: jest.fn(),
  startWindowsProcess: jest.fn()
}))
jest.mock('backend/constants/environment', () => ({ isWindows: false }))
jest.mock('backend/constants/paths', () => ({
  gamesConfigPath: '/tmp/zero/gamesConfig',
  publicDir: '/tmp/zero/public',
  storesPath: '/tmp/zero/stores',
  toolsPath: '/tmp/zero/tools',
  userDataPath: '/tmp/zero/userData'
}))

const runWineCommandMock = jest.mocked(runWineCommand)
// eslint-disable-next-line @typescript-eslint/unbound-method
const gameConfigMock = jest.mocked(GameConfig.get)
const existsSyncMock = jest.mocked(existsSync)

const gameSettings = {
  winePrefix: '/prefixes/preset-battlenet',
  wineVersion: { bin: '/wine/bin/wine' }
} as unknown as GameSettings

describe('runPresetInstaller', () => {
  beforeEach(() => {
    existsSyncMock.mockReturnValue(true)
    gameConfigMock.mockReturnValue({
      config: gameSettings
    } as unknown as ReturnType<typeof GameConfig.get>)
  })

  it.each([
    [0, { status: 'done' }],
    [1, { status: 'error', error: 'installer-exit-1' }]
  ])('reports how an installer exiting with %d went', async (code, result) => {
    runWineCommandMock.mockResolvedValue({ stdout: '', stderr: '', code })
    await expect(runPresetInstaller('battlenet')).resolves.toEqual(result)
  })
})
