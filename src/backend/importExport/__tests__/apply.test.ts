import AdmZip from 'adm-zip'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const tmpRoot = mkdtempSync(join(tmpdir(), 'zero-apply-test-'))
const appFolder = join(tmpRoot, 'heroic')
const userData = join(tmpRoot, 'userData')

jest.mock('electron-store')
jest.mock('backend/logger', () => ({
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  logError: jest.fn(),
  logDebug: jest.fn(),
  LogPrefix: { ImportExport: 'ImportExport' }
}))
jest.mock('backend/ipc', () => ({
  addHandler: jest.fn(),
  sendFrontendMessage: jest.fn()
}))
jest.mock('backend/constants/paths', () => ({
  appFolder,
  storesPath: appFolder,
  userDataPath: userData,
  configPath: join(appFolder, 'config.json'),
  gamesConfigPath: join(appFolder, 'GamesConfig'),
  fixesPath: join(appFolder, 'fixes'),
  toolsPath: join(appFolder, 'tools')
}))
jest.mock('backend/constants/environment', () => ({ isSnap: false }))
jest.mock('electron', () => ({
  app: {
    getPath: () => userData,
    getVersion: () => '9.9.9-test',
    relaunch: jest.fn(),
    exit: jest.fn()
  }
}))
jest.mock('backend/config', () => ({
  GlobalConfig: {
    get: () => ({ getSettings: () => ({ customThemesPath: '' }) })
  }
}))
jest.mock('backend/storeManagers/legendary/user', () => ({
  LegendaryUser: { getUserInfo: jest.fn() }
}))
jest.mock('backend/storeManagers/nile/user', () => ({
  NileUser: { getUserData: jest.fn().mockResolvedValue(undefined) }
}))

const mockWineStore = {
  get: jest.fn().mockReturnValue([]),
  set: jest.fn(),
  delete: jest.fn(),
  get_nodefault: jest.fn()
}
jest.mock('backend/wine/manager', () => ({
  wineDownloaderInfoStore: mockWineStore,
  updateWineVersionInfos: jest.fn().mockResolvedValue([]),
  installWineVersion: jest.fn().mockResolvedValue('success'),
  removeWineVersion: jest.fn().mockResolvedValue(true)
}))

const backupFile = (source: string, destInZip: string) => ({
  source: () => source,
  destInZip
})
const emptyBackupPaths = { credentials: [], libraryCache: [] }
const mockLegendaryLibrary = {
  getGameInfo: jest.fn(),
  refresh: jest.fn(),
  getBackupPaths: () => ({
    credentials: [
      backupFile(
        join(appFolder, 'legendaryConfig', 'legendary', 'user.json'),
        'credentials/legendary/user.json'
      )
    ],
    libraryCache: [],
    installedGames: {
      ...backupFile(
        join(appFolder, 'legendaryConfig', 'legendary', 'installed.json'),
        'libraryCache/legendary/installed.json'
      ),
      countGames: () => 0
    }
  })
}
jest.mock('backend/storeManagers', () => ({
  libraryManagerMap: {
    legendary: mockLegendaryLibrary,
    gog: { getBackupPaths: () => emptyBackupPaths },
    nile: { getBackupPaths: () => emptyBackupPaths },
    zoom: { getBackupPaths: () => emptyBackupPaths },
    sideload: { getBackupPaths: () => emptyBackupPaths }
  }
}))
const mockAddToQueue = jest.fn<Promise<void>, [DMQueueElement]>()
jest.mock('backend/downloadmanager/downloadqueue', () => ({
  addToQueue: mockAddToQueue
}))

const mockRollbackStore = {
  get_nodefault: jest.fn(),
  set: jest.fn(),
  delete: jest.fn()
}
const mockConfigStore = {
  get: jest.fn(),
  set: jest.fn(),
  delete: jest.fn()
}
const mockTsStore = {
  raw_store: {} as Record<string, unknown>,
  replace(data: Record<string, unknown>) {
    mockTsStore.raw_store = data
  }
}
jest.mock('backend/constants/key_value_stores', () => ({
  importExportRollbackStore: mockRollbackStore,
  configStore: mockConfigStore,
  tsStore: mockTsStore
}))

import type { DMQueueElement } from 'common/types'

import type { BackupApplyOptions } from 'common/types/importExport'
import { applyBackup, rollbackLastImport } from '../apply'
import { BACKUP_FORMAT_VERSION, BACKUP_PATHS } from '../constants'
import { libraryStore as itchioLibraryStore } from 'backend/storeManagers/itchio/electronStores'

const addJson = (zip: AdmZip, path: string, data: unknown) => {
  zip.addFile(path, Buffer.from(JSON.stringify(data, null, 2), 'utf-8'))
}

const manifest = {
  formatVersion: BACKUP_FORMAT_VERSION,
  createdAt: '2026-04-24T10:00:00.000Z',
  heroicVersion: '9.9.9',
  platform: 'linux' as const,
  stages: ['perGameSettings', 'libraryCache'] as const,
  counts: {
    perGameSettings: 1,
    installedGames: { legendary: 1 },
    credentials: { legendary: false, gog: false, nile: false, zoom: false },
    fixesIncluded: false,
    themesIncluded: false,
    wineVersions: 0,
    sideloadGames: 0
  }
}

/** Imports a backup with these files */
const importFiles = async (
  files: Record<string, unknown>,
  options: Pick<BackupApplyOptions, 'stages'> & Partial<BackupApplyOptions>
) => {
  const zip = new AdmZip()
  addJson(zip, BACKUP_PATHS.manifest, { ...manifest, stages: options.stages })
  for (const [path, data] of Object.entries(files)) addJson(zip, path, data)
  const sourcePath = join(tmpRoot, 'backup.zip')
  zip.writeZip(sourcePath)

  return applyBackup({
    sourcePath,
    overwriteGlobalSettings: false,
    includedAppNames: [],
    includedCredentials: {},
    perGameOverrides: [],
    includedWineVersions: [],
    ...options
  })
}

const readJson = (...path: string[]) =>
  JSON.parse(readFileSync(join(...path), 'utf-8'))

const gameFile = (name: string) =>
  `${BACKUP_PATHS.perGameSettings.dir}${name}.json`

describe('applyBackup', () => {
  beforeAll(() => {
    mkdirSync(join(appFolder, 'GamesConfig'), { recursive: true })
    mkdirSync(userData, { recursive: true })
  })
  afterAll(() => {
    rmSync(tmpRoot, { recursive: true, force: true })
  })

  it.each([
    [
      'changes only the prefix of the game settings',
      { prefixPath: '/new/prefix' },
      { winePrefix: '/new/prefix', autoInstallDxvk: true }
    ],
    [
      'useDefaultPrefix removes only the prefix',
      { useDefaultPrefix: true },
      { autoInstallDxvk: true }
    ]
  ])('%s', async (_name, override, settings) => {
    const rest = { version: 'v0.1', explicit: ['winePrefix'] }
    const result = await importFiles(
      {
        [gameFile('game1')]: {
          game1: { winePrefix: '/original/prefix', autoInstallDxvk: true },
          ...rest
        }
      },
      {
        stages: ['perGameSettings'],
        includedAppNames: ['game1'],
        perGameOverrides: [{ appName: 'game1', ...override }]
      }
    )

    expect(result.ok).toBe(true)
    expect(readJson(appFolder, 'GamesConfig', 'game1.json')).toEqual({
      game1: settings,
      ...rest
    })
  })

  it('queues the Epic games to download again and keeps the others', async () => {
    const gameInfo = { app_name: 'queueMe', title: 'Queue Me' }
    mockLegendaryLibrary.getGameInfo.mockReturnValue(gameInfo)

    const keepMe = { app_name: 'keepMe', install_path: '/games/keep' }
    const result = await importFiles(
      {
        [BACKUP_PATHS.libraryCache.legendaryInstalled]: {
          keepMe,
          queueMe: {
            app_name: 'queueMe',
            install_path: '/games/queue',
            platform: 'Windows'
          }
        }
      },
      {
        stages: ['libraryCache'],
        perGameOverrides: [{ appName: 'queueMe', installAfterImport: true }]
      }
    )

    expect(result.ok).toBe(true)
    expect(result.gamesQueuedForDownload).toEqual(['queueMe'])
    expect(
      readJson(appFolder, 'legendaryConfig', 'legendary', 'installed.json')
    ).toEqual({ keepMe })

    expect(mockAddToQueue).toHaveBeenCalledTimes(1)
    const element = mockAddToQueue.mock.calls[0][0]
    expect(element.type).toBe('install')
    expect(element.params).toMatchObject({
      appName: 'queueMe',
      runner: 'legendary',
      platformToInstall: 'Windows'
    })
    expect(element.params.gameInfo).toBe(gameInfo)
  })

  it('records a rollback snapshot', async () => {
    const settings = { game3: {}, version: 'v0.1' }
    writeFileSync(
      join(appFolder, 'GamesConfig', 'game3.json'),
      JSON.stringify(settings)
    )

    const result = await importFiles(
      { [gameFile('game3')]: settings },
      { stages: ['perGameSettings'], includedAppNames: ['game3'] }
    )

    expect(result.ok).toBe(true)
    expect(mockRollbackStore.set).toHaveBeenCalledWith(
      'lastSnapshot',
      expect.objectContaining({ archivePath: expect.any(String) })
    )
  })

  it('applies custom categories, dropping malformed entries', async () => {
    mockConfigStore.get.mockReturnValue({})
    const result = await importFiles(
      {
        [BACKUP_PATHS.categories.file]: {
          Favorites: ['game1', 42, 'game2'],
          Broken: 'not-an-array'
        }
      },
      { stages: ['categories'] }
    )

    expect(result.ok).toBe(true)
    expect(mockConfigStore.set).toHaveBeenCalledWith('games.customCategories', {
      Favorites: ['game1', 'game2']
    })
  })

  describe('playtime', () => {
    const importPlaytime = (data?: unknown) =>
      importFiles(data ? { [BACKUP_PATHS.playtime.file]: data } : {}, {
        stages: ['playtime']
      })

    const imported = {
      game1: {
        firstPlayed: '2020-01-01',
        lastPlayed: '2021-01-01',
        totalPlayed: 120
      },
      game2: { totalPlayed: 45 },
      namespace: { imported: { totalPlayed: 20 } }
    }
    const previous = {
      game1: { firstPlayed: '2022-01-01', totalPlayed: 10 },
      localOnly: { lastPlayed: '2023-01-01', totalPlayed: 15 },
      namespace: { existing: { totalPlayed: 30 } }
    }

    it.each([
      [
        'other games',
        previous,
        {
          ...previous,
          ...imported,
          namespace: { ...previous.namespace, ...imported.namespace }
        }
      ],
      ['an empty store', {}, imported]
    ])('is merged into %s and rolled back', async (_name, before, after) => {
      mockTsStore.raw_store = before

      expect((await importPlaytime(imported)).ok).toBe(true)
      expect(mockTsStore.raw_store).toEqual(after)

      mockRollbackStore.get_nodefault.mockReturnValue(
        mockRollbackStore.set.mock.calls[0][1]
      )
      expect((await rollbackLastImport()).ok).toBe(true)
      expect(mockTsStore.raw_store).toEqual(before)
    })

    it.each([
      ['missing', undefined, true],
      ['invalid', { game: { totalPlayed: 'not a number' } }, false]
    ])('stays the same when it is %s', async (_name, data, ok) => {
      mockTsStore.raw_store = previous
      expect((await importPlaytime(data)).ok).toBe(ok)
      expect(mockTsStore.raw_store).toEqual(previous)
    })
  })

  it('keeps installed itch.io games and queues missing installs', async () => {
    const installed = (id: number, path: string) => ({
      app_name: `itchio-${id}`,
      title: `Itch ${id}`,
      is_installed: true,
      folder_name: path,
      caveId: `cave-${id}`,
      install: {
        install_path: path,
        executable: `${path}/game.exe`,
        platform: 'windows'
      }
    })
    const __timestamp = { library: '2026-01-01' }

    const result = await importFiles(
      {
        [BACKUP_PATHS.libraryCache.itchioLibrary]: {
          library: [
            installed(1, '/old'),
            installed(2, '/gone'),
            { app_name: 'itchio-3', title: 'Itch 3', is_installed: false }
          ],
          __timestamp
        }
      },
      {
        stages: ['libraryCache'],
        perGameOverrides: [{ appName: 'itchio-2', installAfterImport: true }]
      }
    )

    expect(result.ok).toBe(true)
    expect(result.gamesQueuedForDownload).toEqual(['itchio-2'])

    const written = readJson(itchioLibraryStore.path)
    const [kept, queued, untouched] = written.library
    expect(kept.install).toMatchObject({ install_path: '/old' })
    expect(queued.is_installed).toBe(false)
    expect(queued.install).toBeUndefined()
    expect(queued.caveId).toBeUndefined()
    expect(untouched.is_installed).toBe(false)
    expect(written.__timestamp).toEqual(__timestamp)
  })

  it('writes nothing outside of its folders (zip-slip)', async () => {
    const result = await importFiles(
      {
        [`${BACKUP_PATHS.globalSettings.fixesDir}../../evil-fix.json`]: {},
        [`${BACKUP_PATHS.perGameSettings.dir}../evil-game.json`]: {}
      },
      {
        stages: ['globalSettings', 'perGameSettings'],
        overwriteGlobalSettings: true
      }
    )

    expect(result.ok).toBe(true)
    for (const folder of [appFolder, tmpRoot]) {
      expect(existsSync(join(folder, 'evil-fix.json'))).toBe(false)
      expect(existsSync(join(folder, 'evil-game.json'))).toBe(false)
    }
  })
})
