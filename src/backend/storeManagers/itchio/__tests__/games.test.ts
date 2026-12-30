import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'

import { addShortcuts } from 'backend/shortcuts/shortcuts'
import { sendProgressUpdate } from 'backend/utils'
import {
  callAbortController,
  endJob,
  startJob
} from 'backend/utils/aborthandler'
import ItchioGame from '../games'
import { getStrictInstallInfo } from '../library'
import type { InstallArgs } from 'common/types'

type Cave = { id: string; folder: string }
type Params = { caveId?: string; path?: string }

const appName = 'itchio-7'
const mockGame: Record<string, unknown> & { install?: object } = {}
const mockCalls: string[] = []
let mockOnProgress: ((progress: object) => void) | undefined
let mockCaves: Cave[] = []
let mockLocations: string[] = []
let mockScanWorks = true

const mockDescribe = ({ id, folder }: Cave) => ({
  id,
  upload: { id: 1, size: 5, platforms: { windows: '386' } },
  installInfo: { installFolder: folder, installedSize: 5 }
})

/** What butler does with its database and the files */
const mockButler: Record<string, (params: Params) => unknown> = {
  'Fetch.Cave': ({ caveId }) => ({
    cave: mockDescribe(mockCaves.find(({ id }) => id === caveId)!)
  }),
  'Fetch.Caves': () => ({ items: mockCaves.map(mockDescribe) }),
  'Install.Locations.List': () => ({ installLocations: [] }),
  'Install.Locations.Add': ({ path }) => {
    mockLocations.push(path!)
    return { installLocation: { id: path, path } }
  },
  'Install.Locations.Scan': () => {
    if (!mockScanWorks) throw new Error('offline')
    for (const path of mockLocations) {
      mockCaves.push({ id: 'new', folder: join(path, 'game-7') })
    }
    return {}
  },
  'Install.Queue': ({ caveId }) => ({ id: 'queued', caveId }),
  'Install.Perform': () => ({}),
  'Uninstall.Perform': ({ caveId }) => {
    const cave = mockCaves.find(({ id }) => id === caveId)!
    rmSync(cave.folder, { recursive: true, force: true })
    mockCaves = mockCaves.filter(({ id }) => id !== caveId)
    return {}
  }
}

jest.mock('../butlerd', () => ({
  keepButler: async (job: () => Promise<unknown>) => job(),
  getClient: () => ({
    call: async (method: string, params: Params = {}) => {
      mockCalls.push(`${method} ${params.caveId ?? ''}`.trim())
      return mockButler[method](params)
    },
    on: (method: string, handler: (progress: object) => void) => {
      if (method === 'Progress') mockOnProgress = handler
      return () => (mockOnProgress = undefined)
    }
  })
}))
jest.mock('../library', () => ({
  butlerdPlatformKey: () => 'windows',
  gameIdFromAppName: () => 7,
  getGameInfo: () => mockGame,
  getStrictInstallInfo: jest.fn(),
  installState: (_: string, installed: boolean) => {
    mockGame['is_installed'] = installed
  }
}))
jest.mock('../screenshots', () => ({}))
jest.mock('backend/ipc', () => ({ sendFrontendMessage: () => true }))
jest.mock('backend/main_window', () => ({}))
jest.mock('backend/utils', () => ({
  sendProgressUpdate: jest.fn(),
  getPathDiskSize: async () => 5
}))
jest.mock('backend/shortcuts/shortcuts', () => ({
  addShortcuts: jest.fn(),
  removeShortcuts: async () => undefined
}))
jest.mock('backend/shortcuts/nonesteamgame/nonesteamgame', () => ({
  removeNonSteamGame: async () => true
}))
jest.mock('backend/storeManagers/storeManagerCommon/games', () => ({
  missingGameInfo: () => ({}),
  execFailure: (error: string) => ({ stdout: '', stderr: error, error }),
  isNativePlatform: () => true
}))
jest.mock('backend/logger', () => ({
  createGameLogWriter: async () => ({
    logInfo: async () => undefined,
    close: async () => undefined
  }),
  logInfo: () => undefined,
  logWarning: () => undefined,
  logError: () => undefined,
  LogPrefix: {}
}))

describe('itch.io games after a move', () => {
  let root: string
  const folderIn = (name: string) => join(root, name, 'Game', 'game-7')

  function addFiles(folder: string) {
    mkdirSync(join(folder, '.itch'), { recursive: true })
    writeFileSync(join(folder, '.itch', 'receipt.json.gz'), '')
    writeFileSync(join(folder, 'game.exe'), '')
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zero-itchio-'))
    mockCalls.length = 0
    mockLocations = []
    mockScanWorks = true
    mockCaves = [{ id: 'old', folder: folderIn('before') }]
    addFiles(folderIn('now'))
    Object.assign(mockGame, {
      app_name: appName,
      title: 'Game',
      is_installed: true,
      caveId: 'old',
      install: { install_path: folderIn('now'), platform: 'windows' }
    })
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('updates the game where it is now', async () => {
    expect(await new ItchioGame(appName).update()).toEqual({ status: 'done' })

    expect(mockLocations).toEqual([dirname(folderIn('now'))])
    expect(mockCaves).toEqual([{ id: 'new', folder: folderIn('now') }])
    expect(mockCalls).toContain('Install.Queue new')
    expect(mockGame).toMatchObject({
      caveId: 'new',
      install: { install_path: folderIn('now') }
    })
  })

  it('leaves the files of another copy of Zero alone', async () => {
    addFiles(folderIn('before'))

    const { error } = await new ItchioGame(appName).uninstall()

    expect(error).toBeUndefined()
    expect(existsSync(folderIn('now'))).toBe(false)
    expect(existsSync(join(folderIn('before'), 'game.exe'))).toBe(true)
    expect(mockGame['is_installed']).toBe(false)
  })

  it('changes nothing if butler does not find the game', async () => {
    mockScanWorks = false
    addFiles(folderIn('before'))

    const game = new ItchioGame(appName)
    expect((await game.uninstall()).error).toContain('could not find')
    expect((await game.update()).status).toBe('error')

    expect(existsSync(join(folderIn('before'), 'game.exe'))).toBe(true)
    expect(existsSync(join(folderIn('now'), 'game.exe'))).toBe(true)
    expect(mockGame).toMatchObject({ is_installed: true, caveId: 'old' })
  })

  it('needs no scan if the game was not moved', async () => {
    mockCaves = [{ id: 'old', folder: folderIn('now') }]

    expect(await new ItchioGame(appName).update()).toEqual({ status: 'done' })

    expect(mockCalls).toContain('Install.Queue old')
    expect(mockLocations).toEqual([])
  })
})

describe('itch.io downloads', () => {
  let root: string
  const wrapper = () => join(root, 'Game')
  const folder = () => join(wrapper(), 'game-7')
  const before = { ...mockButler }
  const args = () =>
    ({ path: root, platformToInstall: 'Windows' }) as InstallArgs
  const game = new ItchioGame(appName)

  /** butler has the files ready and knows the cave */
  const perform = () => {
    mkdirSync(folder(), { recursive: true })
    writeFileSync(join(folder(), 'game.exe'), '')
    mockCaves = [{ id: 'cave', folder: folder() }]
    return {}
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zero-itchio-'))
    mockCalls.length = 0
    mockCaves = []
    mockLocations = []
    mockScanWorks = true
    for (const key of Object.keys(mockGame)) delete mockGame[key]
    Object.assign(mockGame, {
      app_name: appName,
      title: 'Game',
      is_installed: false,
      install: {}
    })
    jest.mocked(getStrictInstallInfo).mockResolvedValue({
      game: { id: 7 },
      upload: { id: 1, size: 5, platforms: { windows: '386' } },
      manifest: { disk_size: 5, download_size: 5 }
    } as never)
    Object.assign(mockButler, {
      'Install.Queue': () => ({
        id: 'queued',
        caveId: 'cave',
        installFolder: folder(),
        stagingFolder: join(root, 'staging')
      }),
      'Install.Perform': perform,
      'Install.Cancel': () => ({ didCancel: true })
    })
  })
  afterEach(() => {
    Object.assign(mockButler, before)
    rmSync(root, { recursive: true, force: true })
  })

  it('installs into a folder with the name of the game', async () => {
    mockButler['Install.Perform'] = () => {
      mockOnProgress!({ progress: 0.5, eta: 61, bps: 3 * 1024 ** 2 })
      return perform()
    }

    expect(await game.install(args())).toEqual({ status: 'done' })

    expect(mockLocations).toEqual([wrapper()])
    expect(mockGame).toMatchObject({
      is_installed: true,
      caveId: 'cave',
      install: {
        install_path: folder(),
        platform: 'windows',
        executable: join(folder(), 'game.exe')
      }
    })
    expect(addShortcuts).toHaveBeenCalledTimes(1)
    expect(sendProgressUpdate).toHaveBeenCalledWith({
      appName,
      runner: 'itchio',
      status: 'installing',
      progress: {
        percent: 50,
        bytes: undefined,
        eta: '00:01:01',
        downSpeed: 3
      }
    })
    expect(mockOnProgress).toBeUndefined()
  })

  it.each(['Install.Queue', 'Install.Perform'])(
    'reports an error of %s and leaves nothing behind',
    async (method) => {
      mockButler[method] = () => {
        throw new Error('no space left on device')
      }
      expect(await game.install(args())).toEqual({
        status: 'error',
        error: 'no space left on device'
      })
      expect(mockGame['is_installed']).toBe(false)
      expect(existsSync(wrapper())).toBe(false)
      expect(addShortcuts).not.toHaveBeenCalled()
    }
  )

  it('needs an upload for the system', async () => {
    jest.mocked(getStrictInstallInfo).mockResolvedValue(undefined)
    expect((await game.install(args())).error).toMatch(/no Windows upload/)
    expect(mockCalls).toEqual([])
  })

  it('cancels a running download', async () => {
    let end: (error: Error) => void
    mockButler['Install.Perform'] = async () =>
      new Promise((_, reject) => {
        end = reject
        callAbortController(appName)
      })
    mockButler['Install.Cancel'] = () => {
      end(new Error('butlerd error 499: operation cancelled'))
      return {}
    }
    expect(await game.install(args())).toEqual({ status: 'abort' })
    expect(mockCalls).toContain('Install.Cancel')
    expect(mockGame['is_installed']).toBe(false)
    expect(existsSync(wrapper())).toBe(false)
  })

  it('downloads nothing when it was canceled before', async () => {
    startJob(appName)
    mockButler['Install.Locations.List'] = () => {
      callAbortController(appName)
      return { installLocations: [] }
    }
    const result = await game.install(args())
    endJob(appName)

    expect(result).toEqual({ status: 'abort' })
    expect(mockCalls).not.toContain('Install.Queue')
    expect(existsSync(wrapper())).toBe(false)
  })

  it.each([
    ['update', async () => game.update()],
    ['repair', async () => game.repair()]
  ])('a failed %s keeps the game', async (_name, run) => {
    perform()
    const install = { install_path: folder(), platform: 'windows' }
    Object.assign(mockGame, { is_installed: true, caveId: 'cave', install })
    mockButler['Install.Perform'] = () => {
      throw new Error('offline')
    }
    expect((await run()).error).toBe('offline')
    expect(mockGame).toMatchObject({ is_installed: true, install })
  })

  it('takes the files butler has already', async () => {
    perform()
    expect(await game.install(args())).toEqual({ status: 'done' })
    expect(mockCalls).not.toContain('Install.Queue')
    expect(mockGame).toMatchObject({
      is_installed: true,
      install: { install_path: folder() }
    })
  })

  it('downloads again if the files of butler are gone', async () => {
    mockCaves = [{ id: 'stale', folder: join(root, 'gone') }]
    expect(await game.install(args())).toEqual({ status: 'done' })
    expect(mockCalls).toContain('Uninstall.Perform stale')
    expect(mockCalls).toContain('Install.Queue')
  })

  it('takes another folder if there is one with the name', async () => {
    mkdirSync(wrapper())
    writeFileSync(join(wrapper(), 'save'), '')
    await game.install(args())
    expect(mockLocations).toEqual([`${wrapper()} (2)`])
  })

  describe('import', () => {
    const imported = () => join(root, 'mine', 'game-7')
    const run = async () => game.importGame(imported(), 'Windows')
    const addGame = () => {
      mkdirSync(join(imported(), '.itch'), { recursive: true })
      writeFileSync(join(imported(), 'game.exe'), '')
    }

    it('needs the folder', async () => {
      expect((await run()).error).toMatch(/Path does not exist/)
      expect(mockGame['is_installed']).toBe(false)
    })

    it('works without butler and connection', async () => {
      addGame()
      jest.mocked(getStrictInstallInfo).mockRejectedValue(new Error('offline'))
      expect((await run()).error).toBeUndefined()
      expect(mockCalls).toEqual([])
      expect(mockGame).toMatchObject({
        is_installed: true,
        install: {
          install_path: imported(),
          executable: join(imported(), 'game.exe')
        }
      })
      expect(mockGame['caveId']).toBeUndefined()
      expect(addShortcuts).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['found', 'new'],
      ['not found', undefined]
    ])('of a folder of the itch app which is %s', async (_name, caveId) => {
      addGame()
      writeFileSync(join(imported(), '.itch', 'receipt.json.gz'), '')
      mockScanWorks = !!caveId
      expect((await run()).error).toBeUndefined()
      expect(mockLocations).toEqual([join(root, 'mine')])
      expect(mockGame).toMatchObject({
        is_installed: true,
        install: { install_path: imported() }
      })
      expect(mockGame['caveId']).toBe(caveId)
    })
  })
})
