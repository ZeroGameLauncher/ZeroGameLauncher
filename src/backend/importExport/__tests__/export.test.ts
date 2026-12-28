import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import AdmZip from 'adm-zip'

jest.mock('electron-store')
jest.mock('backend/logger', () => ({
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  logError: jest.fn(),
  logDebug: jest.fn(),
  LogPrefix: { ImportExport: 'ImportExport' }
}))
jest.mock('backend/config', () => ({
  GlobalConfig: {
    get: () => ({
      getSettings: () => ({ customThemesPath: '' })
    })
  }
}))

const tmpRoot = mkdtempSync(join(tmpdir(), 'zero-export-test-'))
const appFolder = join(tmpRoot, 'heroic')
const userData = join(tmpRoot, 'userData')

jest.mock('backend/constants/paths', () => ({
  appFolder,
  storesPath: appFolder,
  userDataPath: userData,
  configPath: join(appFolder, 'config.json'),
  gamesConfigPath: join(appFolder, 'GamesConfig'),
  fixesPath: join(appFolder, 'fixes'),
  toolsPath: join(appFolder, 'tools')
}))

jest.mock('backend/constants/environment', () => ({}))

jest.mock('electron', () => ({
  app: {
    getPath: () => userData,
    getVersion: () => '9.9.9-test'
  }
}))

const mockCategories = { Favorites: ['game1', 'side1'], RPGs: ['gog1'] }
const mockTimestamps = {
  game1: {
    firstPlayed: '2026-01-01T00:00:00.000Z',
    lastPlayed: '2026-04-01T00:00:00.000Z',
    totalPlayed: 123
  },
  namespace: {
    game2: { totalPlayed: 15 },
    game3: { firstPlayed: '2026-01-01' }
  }
}
jest.mock('backend/constants/key_value_stores', () => ({
  configStore: { get: () => mockCategories },
  tsStore: { raw_store: mockTimestamps }
}))

// Import after mocks so paths.ts picks them up
import { exportBackup } from '../export'
import { BACKUP_PATHS } from '../constants'
import { libraryStore as itchioLibrary } from 'backend/storeManagers/itchio/electronStores'

const write = (path: string, data: unknown = {}) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data, null, 2))
}

describe('exportBackup', () => {
  beforeAll(() => {
    write(join(appFolder, 'config.json'), { version: 'v0' })
    write(join(appFolder, 'GamesConfig', 'game1.json'), {
      game1: { winePrefix: '/custom' }
    })
    write(join(appFolder, 'GamesConfig', 'game2.json'))
    write(join(userData, 'settings', 'fixes', 'game1-epic.json'))
    const legendary = join(appFolder, 'legendaryConfig', 'legendary')
    write(join(legendary, 'user.json'))
    write(join(legendary, 'installed.json'), { game1: {}, game2: {} })
    write(join(legendary, 'metadata', 'game1.json'))
    write(itchioLibrary.path, {
      library: [{ is_installed: true }, { is_installed: false }]
    })
    write(join(appFolder, 'sideload_apps', 'library.json'), {
      games: [{}, {}, {}]
    })
    write(join(userData, 'stores', 'zoom_store', '.zoom.token'))
    write(join(userData, 'settings', 'wine-downloader-info.json'), {
      'wine-releases': [{ isInstalled: true }, { isInstalled: false }]
    })
  })

  afterAll(() => {
    rmSync(tmpRoot, { recursive: true, force: true })
  })

  it('writes a zip with verbatim file copies and a manifest', async () => {
    const outputPath = join(tmpRoot, 'backup.zip')
    const result = await exportBackup({
      outputPath,
      stages: [
        'globalSettings',
        'perGameSettings',
        'credentials',
        'libraryCache',
        'sideloadLibrary',
        'categories',
        'wineMetadata',
        'playtime'
      ]
    })
    expect(result).toMatchObject({ success: true, path: outputPath })

    const zip = new AdmZip(outputPath)
    const read = (name: string) => zip.getEntry(name)!.getData().toString()
    const { credentials, libraryCache, perGameSettings } = BACKUP_PATHS
    expect(
      zip
        .getEntries()
        .map(({ entryName }) => entryName)
        .sort()
    ).toEqual(
      [
        BACKUP_PATHS.manifest,
        BACKUP_PATHS.globalSettings.config,
        `${BACKUP_PATHS.globalSettings.fixesDir}game1-epic.json`,
        `${perGameSettings.dir}game1.json`,
        `${perGameSettings.dir}game2.json`,
        credentials.legendaryUser,
        credentials.zoomToken,
        libraryCache.legendaryInstalled,
        `${libraryCache.legendaryMetadataDir}game1.json`,
        libraryCache.itchioLibrary,
        BACKUP_PATHS.sideloadLibrary.library,
        BACKUP_PATHS.categories.file,
        BACKUP_PATHS.wineMetadata.store,
        BACKUP_PATHS.playtime.file
      ].sort()
    )

    expect(read(`${perGameSettings.dir}game1.json`)).toBe(
      readFileSync(join(appFolder, 'GamesConfig', 'game1.json'), 'utf-8')
    )
    expect(JSON.parse(read(BACKUP_PATHS.playtime.file))).toEqual(mockTimestamps)
    expect(JSON.parse(read(BACKUP_PATHS.categories.file))).toEqual(
      mockCategories
    )
    expect(JSON.parse(read(BACKUP_PATHS.manifest))).toMatchObject({
      formatVersion: 1,
      heroicVersion: '9.9.9-test',
      counts: {
        perGameSettings: 2,
        installedGames: { legendary: 2, itchio: 1, sideload: 3 },
        credentials: {
          legendary: true,
          nile: false,
          gog: false,
          zoom: false,
          itchio: false
        },
        fixesIncluded: true,
        themesIncluded: false,
        wineVersions: 1,
        sideloadGames: 3,
        categories: 2,
        playtimeGames: 3
      }
    })
  })

  it('skips stages that are not selected', async () => {
    const outputPath = join(tmpRoot, 'partial.zip')
    const { success } = await exportBackup({
      outputPath,
      stages: ['sideloadLibrary']
    })

    expect(success).toBe(true)
    const entries = new AdmZip(outputPath).getEntries()
    expect(entries).toHaveLength(2)
    expect(entries.map(({ entryName }) => entryName)).toEqual(
      expect.arrayContaining([
        BACKUP_PATHS.sideloadLibrary.library,
        BACKUP_PATHS.manifest
      ])
    )
  })
})
