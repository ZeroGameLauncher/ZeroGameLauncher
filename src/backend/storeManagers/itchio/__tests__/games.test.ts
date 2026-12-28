import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'

import ItchioGame from '../games'

type Cave = { id: string; folder: string }
type Params = { caveId?: string; path?: string }

const appName = 'itchio-7'
const mockGame: Record<string, unknown> & { install?: object } = {}
const mockCalls: string[] = []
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
    on: () => () => undefined
  })
}))
jest.mock('../library', () => ({
  butlerdPlatformKey: () => 'windows',
  gameIdFromAppName: () => 7,
  getGameInfo: () => mockGame,
  installState: (_: string, installed: boolean) => {
    mockGame['is_installed'] = installed
  }
}))
jest.mock('../screenshots', () => ({}))
jest.mock('backend/ipc', () => ({ sendFrontendMessage: () => true }))
jest.mock('backend/main_window', () => ({}))
jest.mock('backend/utils', () => ({ sendProgressUpdate: () => undefined }))
jest.mock('backend/shortcuts/shortcuts', () => ({
  addShortcuts: async () => undefined,
  removeShortcuts: async () => undefined
}))
jest.mock('backend/shortcuts/nonesteamgame/nonesteamgame', () => ({
  removeNonSteamGame: async () => true
}))
jest.mock('backend/storeManagers/storeManagerCommon/games', () => ({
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
