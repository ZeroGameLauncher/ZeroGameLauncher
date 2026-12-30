import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { dirname, join } from 'path'
import type { GameSettings } from 'common/types'
import type { GOGCloudSavesLocation } from 'common/types/gog'
import { getSavePathFingerprint } from 'common/utils'
import { getWinePath } from '../launcher'
import { legendaryInstalled } from '../storeManagers/legendary/constants'
import { setGameSetting } from '../game_config'
import {
  cancelSavePathsDetection,
  detectAndPersistSavePaths,
  getDefaultSavePath,
  refreshSavePathsIfConfigurationChanged
} from '../save_sync'

jest.mock('../logger')
jest.mock('../storeManagers/legendary/constants', () => ({
  legendaryInstalled: `${process.env.TMPDIR ?? '/tmp'}/zero-saves-${process.pid}/installed.json`
}))
jest.mock('../launcher', () => ({
  getWinePath: jest.fn(),
  setupWineEnvVars: () => ({}),
  verifyWinePrefix: jest.fn()
}))
jest.mock('../game_config', () => ({ setGameSetting: jest.fn() }))
jest.mock('../storeManagers/legendary/user', () => ({
  LegendaryUser: { getUserInfo: () => ({ account_id: 'me' }) }
}))

let folder: string
let settings: Partial<GameSettings>
let mockIsNative: boolean
let mockInfo: Record<string, unknown>
let mockSaveInfo: () => Promise<unknown>
let mockLegendaryOutput: string
let commands: string[]

const mockGame = {
  getSettings: async () => Promise.resolve(settings),
  getGameInfo: () => mockInfo,
  isNative: () => mockIsNative
}
const mockManager = {
  getGame: () => mockGame,
  getGameInfo: () => mockInfo,
  getSaveSyncLocation: async () => mockSaveInfo(),
  readInfoFile: () => ({ clientId: 'client' }),
  refreshInstalled: () => undefined,
  runRunnerCommand: async (parts: string[]) => {
    commands.push(parts.join(' '))
    return Promise.resolve({ stdout: '', stderr: mockLegendaryOutput })
  }
}
jest.mock('backend/storeManagers', () => ({
  get libraryManagerMap() {
    return { gog: mockManager, legendary: mockManager }
  }
}))

const offer = (...locations: [string, string][]) => {
  mockSaveInfo = async () =>
    Promise.resolve({
      enabled: true,
      locations: locations.map(([name, location]) => ({ name, location }))
    })
}
/** What was written into the settings of the game */
const written = () =>
  Object.fromEntries(
    jest.mocked(setGameSetting).mock.calls.map(([, key, value]) => [key, value])
  )
const fingerprint = () =>
  getSavePathFingerprint(mockInfo as never, settings as never)

const addSave = (...path: string[]) => {
  mkdirSync(join(folder, ...path), { recursive: true })
  writeFileSync(join(folder, ...path, 'a.sav'), path.join('/'))
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'zero-saves-'))
  commands = []
  mockIsNative = false
  mockLegendaryOutput = ''
  settings = { winePrefix: join(folder, 'prefix') }
  mockInfo = {
    install: { install_path: join(folder, 'game'), platform: 'windows' }
  }
  jest
    .mocked(getWinePath)
    .mockImplementation(async ({ path }) =>
      Promise.resolve(join(folder, 'wine', path.replace(/[%\\]/g, '_')))
    )
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe('gog', () => {
  const detect = async () => detectAndPersistSavePaths('game', 'gog')

  it('finds the folders through Wine and saves them', async () => {
    offer(['a', '<?DOCUMENTS?>/Game'], ['b', '<?INSTALL?>/saves'])
    expect(await detect()).toMatchObject({ updated: true })
    expect(written()).toEqual({
      gogSaves: [
        {
          name: 'a',
          location: join(folder, 'wine', '_USERPROFILE__Documents/Game')
        },
        { name: 'b', location: join(folder, 'wine', folder, 'game/saves') }
      ],
      savesPathFingerprint: fingerprint(),
      savePathIsCustom: false
    })
  })

  it('takes the usual folder if the game names none', async () => {
    offer()
    const { paths } = await detect()
    expect((paths as GOGCloudSavesLocation[])[0].name).toBe('__default')
    expect(getWinePath).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '%LocalAppData%/GOG.com/Galaxy/Applications/client/Storage/Shared/Files'
      })
    )
  })

  it.each([
    ['INSTALL', 'GAME'],
    ['SAVED_GAMES', '%USERPROFILE%/Saved Games'],
    ['APPLICATION_DATA_LOCAL', '%LOCALAPPDATA%'],
    ['APPLICATION_DATA_LOCAL_LOW', '%APPDATA%\\..\\LocalLow'],
    ['APPLICATION_DATA_ROAMING', '%APPDATA%'],
    ['DOCUMENTS', '%USERPROFILE%\\Documents']
  ])('knows the folder %s', async (variable, path) => {
    offer(['a', `<?${variable}?>/x`])
    await detect()
    expect(getWinePath).toHaveBeenCalledWith({
      path: `${path.replace('GAME', join(folder, 'game'))}/x`,
      gameSettings: settings
    })
  })

  it('looks into the prefix itself if Wine does not answer', async () => {
    jest.mocked(getWinePath).mockResolvedValue('')
    const user = join(folder, 'prefix', 'drive_c', 'users', 'steamuser')
    mkdirSync(join(user, 'Saved Games'), { recursive: true })
    offer(['a', '<?SAVED_GAMES?>/Game'])
    expect((await detect()).paths).toEqual([
      { name: 'a', location: join(user, 'Saved Games', 'Game') }
    ])
  })

  it('needs no Wine for a native game', async () => {
    mockIsNative = true
    mockInfo['install'] = { install_path: folder, platform: 'linux' }
    offer(['a', '$HOME/zero-does-not-exist/../saves'])
    expect((await detect()).paths).toEqual([
      { name: 'a', location: join(homedir(), 'saves') }
    ])
    expect(getWinePath).not.toHaveBeenCalled()
  })

  it.each<[string, () => void]>([
    [
      'without a connection',
      () => {
        mockSaveInfo = async () => Promise.reject(new Error('offline'))
      }
    ],
    ['with a new variable', () => offer(['a', '<?MOON?>/saves'])],
    [
      'if Wine does not work',
      () => {
        offer(['a', '<?DOCUMENTS?>'])
        jest.mocked(getWinePath).mockResolvedValue('')
      }
    ],
    [
      'without the installed game',
      () => {
        mockInfo['install'] = {}
      }
    ]
  ])('keeps what is set %s', async (_name, prepare) => {
    settings.gogSaves = [{ name: 'a', location: '/mine' }]
    prepare()
    expect(await detect()).toEqual({
      paths: settings.gogSaves,
      updated: false
    })
    expect(setGameSetting).not.toHaveBeenCalled()
  })

  it('asks for the default without changing what is set', async () => {
    offer(['a', '<?DOCUMENTS?>'], ['b', '<?SAVED_GAMES?>'])
    const mine = { name: 'a', location: '/mine' }
    expect(await getDefaultSavePath('game', 'gog', [mine])).toEqual([
      mine,
      {
        name: 'b',
        location: join(folder, 'wine', '_USERPROFILE_', 'Saved Games')
      }
    ])
    expect(setGameSetting).not.toHaveBeenCalled()
  })

  it('takes the saves along into the new folder', async () => {
    addSave('old')
    settings.gogSaves = [{ name: 'a', location: join(folder, 'old') }]
    offer(['a', 'new'])
    await detect()
    const read = (name: string) =>
      readFileSync(join(folder, name, 'a.sav'), 'utf-8')
    expect(read('wine/new')).toBe('old')
    expect(read('old')).toBe('old')
  })

  it('changes nothing after a cancel', async () => {
    mockSaveInfo = async () => {
      cancelSavePathsDetection('game', 'gog')
      return Promise.resolve({
        enabled: true,
        locations: [{ name: 'a', location: 'new' }]
      })
    }
    expect(await detect()).toMatchObject({ updated: false, cancelled: true })
    expect(setGameSetting).not.toHaveBeenCalled()
    offer(['a', 'new'])
    expect(await detect()).toMatchObject({ updated: true })
  })
})

describe('legendary', () => {
  const detect = async () => detectAndPersistSavePaths('game', 'legendary')

  it('finds the folder itself', async () => {
    mockIsNative = true
    mockInfo['save_folder'] = '{InstallDir}/Saves/{EpicID}'
    expect(await detect()).toEqual({
      paths: join(folder, 'game', 'Saves', 'me'),
      updated: true
    })
    expect(commands).toEqual([])
    expect(written()).toMatchObject({
      savesPath: join(folder, 'game', 'Saves', 'me')
    })
  })

  it('asks legendary if it can not', async () => {
    mockLegendaryOutput = '[cli] INFO: Computed save path: "/saves"'
    expect(await detect()).toEqual({ paths: '/saves', updated: true })
    expect(commands).toEqual([
      'sync-saves game --skip-upload --skip-download --accept-path'
    ])
  })

  it('forgets the folder legendary remembers, for a new answer', async () => {
    mkdirSync(dirname(legendaryInstalled), { recursive: true })
    writeFileSync(
      legendaryInstalled,
      JSON.stringify({ game: { save_path: '/old', title: 'Game' } })
    )
    mockInfo['save_path'] = '/old'
    mockLegendaryOutput = '[cli] INFO: Computed save path: "/new"'
    expect((await detect()).paths).toBe('/new')
    expect(JSON.parse(readFileSync(legendaryInstalled, 'utf-8'))).toEqual({
      game: { save_path: null, title: 'Game' }
    })
    rmSync(dirname(legendaryInstalled), { recursive: true })
  })

  it.each([
    '[cli] INFO: Computed save path: "/saves/{userdir}"\n[cli] WARNING: Path contains unprocessed variables, please enter',
    '[cli] INFO: Got 0 remote save game(s)'
  ])('keeps what is set if both fail: %s', async (output) => {
    mockLegendaryOutput = output
    settings.savesPath = '/mine'
    expect(await detect()).toEqual({ paths: '', updated: false })
    expect(setGameSetting).not.toHaveBeenCalled()
  })
})

describe('before a sync', () => {
  const refresh = async () =>
    refreshSavePathsIfConfigurationChanged('game', 'gog')
  const mine = [{ name: 'a', location: '/mine' }]

  beforeEach(() => offer(['a', 'new']))

  it('does nothing if nothing changed', async () => {
    settings.gogSaves = mine
    settings.savesPathFingerprint = fingerprint()
    expect(await refresh()).toBe(false)
    expect(setGameSetting).not.toHaveBeenCalled()
  })

  it('takes over the folders of older versions', async () => {
    settings.gogSaves = mine
    expect(await refresh()).toBe(false)
    expect(written()).toEqual({
      savesPathFingerprint: fingerprint(),
      savePathIsCustom: true
    })
  })

  it('finds folders which are missing', async () => {
    expect(await refresh()).toBe(true)
    expect(written()).toMatchObject({ savePathIsCustom: false })
    expect(written()['gogSaves']).toHaveLength(1)
  })

  it('finds them again for another prefix, but not chosen ones', async () => {
    settings.gogSaves = mine
    settings.savesPathFingerprint = 'other'
    expect(await refresh()).toBe(true)

    jest.mocked(setGameSetting).mockClear()
    settings.savePathIsCustom = true
    expect(await refresh()).toBe(false)
    expect(written()).toEqual({ savesPathFingerprint: fingerprint() })
  })

  it('knows no folders of other stores', async () => {
    expect(await refreshSavePathsIfConfigurationChanged('game', 'nile')).toBe(
      false
    )
    expect(await detectAndPersistSavePaths('game', 'nile')).toEqual({
      paths: '',
      updated: false
    })
    expect(await getDefaultSavePath('game', 'nile', [])).toBe('')
  })
})
