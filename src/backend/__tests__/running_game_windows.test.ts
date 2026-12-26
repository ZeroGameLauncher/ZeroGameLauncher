import type { Game } from 'common/types/game_manager'
import { getGamePrograms } from '../running_game'

jest.mock('electron', () => ({ app: { getPath: () => '' } }))
jest.mock('../logger', () => ({
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: { Backend: 'Backend' }
}))
const mockSettings = { disableGameTracking: false }
jest.mock('backend/config', () => ({
  GlobalConfig: { get: () => ({ getSettings: () => mockSettings }) }
}))
jest.mock('backend/constants/environment', () => ({
  isWindows: true,
  isLinux: false
}))

const programsOf = async (executable?: string, info = {}) =>
  getGamePrograms({
    getGameInfo: () => ({
      runner: 'sideload',
      install: { executable },
      ...info
    }),
    getSettings: async () => Promise.resolve({})
  } as unknown as Game)

const storeApp = {
  launchUrl: 'Microsoft.OpusPG_8wekyb3d8bbwe!OpusReleaseFinal'
}

it('knows the Store app', async () => {
  await expect(programsOf(undefined, storeApp)).resolves.toEqual({
    storeApp: 'Microsoft.OpusPG_8wekyb3d8bbwe'
  })
})

it('knows the folder that was found for a link', async () => {
  const launchUrl = 'uplay://launch/1/0'
  await expect(
    programsOf(undefined, { launchUrl, folder_name: '/no/game' })
  ).resolves.toEqual({ folder: '/no/game' })
  await expect(programsOf(undefined, { launchUrl })).resolves.toEqual({})
})

it('does not take the folder of a shortcut or document', async () => {
  for (const file of ['/no/Game.lnk', '/no/guide.pdf']) {
    await expect(programsOf(file, { folder_name: '/no' })).resolves.toEqual({})
  }
})

it('follows no game when the user does not want it', async () => {
  mockSettings.disableGameTracking = true
  await expect(programsOf(undefined, storeApp)).resolves.toBeUndefined()
  mockSettings.disableGameTracking = false
})
