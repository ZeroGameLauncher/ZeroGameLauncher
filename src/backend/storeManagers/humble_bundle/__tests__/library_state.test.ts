jest.mock('backend/logger', () => ({
  LogPrefix: { HumbleBundle: 'HumbleBundle' },
  logError: jest.fn(),
  logInfo: jest.fn(),
  logWarning: jest.fn()
}))
jest.mock('backend/ipc', () => ({ sendFrontendMessage: jest.fn() }))
jest.mock('backend/utils', () => ({ getFileSize: jest.fn(() => '0 MiB') }))
jest.mock('backend/steamgrid', () => ({ findCover: jest.fn() }))
jest.mock('../api', () => ({
  fetchItemDownloads: jest.fn(),
  fetchLibraryItems: jest.fn()
}))
jest.mock('../electronStores', () => ({
  configStore: { get: jest.fn(), get_nodefault: jest.fn(), set: jest.fn() },
  gridImageCache: { get: jest.fn(), set: jest.fn() },
  installedStore: { get: jest.fn(), set: jest.fn() },
  itemsCache: { get: jest.fn(), set: jest.fn() },
  libraryStore: { set: jest.fn() }
}))

import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from 'graceful-fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import {
  changeInstallPath,
  getDownloadForApp,
  getInstalled,
  persistInstalled,
  refreshItem,
  refreshLibrary
} from '../library_state'
import { fetchItemDownloads, fetchLibraryItems } from '../api'
import { itemsCache } from '../electronStores'
import type { HumbleLibraryItem } from 'common/types/humble_bundle'

const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0])

function writeFile(path: string, contents: Buffer | string, mode = 0o644) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, contents)
  chmodSync(path, mode)
}

function seedInstalled(installPath: string, executable: string) {
  persistInstalled({
    app_name: '140',
    install_path: installPath,
    platform: 'linux',
    executable,
    md5: 'abc',
    version: 'abc',
    install_size: 1
  })
}

describe('humble move', () => {
  let root: string
  let oldInstall: string
  let newInstall: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zero-humble-move-'))
    oldInstall = join(root, 'old', '140')
    newInstall = join(root, 'new', '140')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  test('re-detects the launcher after moving the install folder', () => {
    const oldLauncher = join(oldInstall, 'linux', '140Linux_Data', 'level5')
    seedInstalled(oldInstall, oldLauncher)

    writeFile(join(newInstall, 'linux', '140Linux.x86_64'), ELF, 0o644)
    writeFile(
      join(newInstall, 'linux', '140Linux_Data', 'level5'),
      Buffer.alloc(600_000),
      0o755
    )

    changeInstallPath('140', newInstall)

    expect(getInstalled('140')?.install_path).toBe(newInstall)
    expect(getInstalled('140')?.executable).toBe(
      join(newInstall, 'linux', '140Linux.x86_64')
    )
  })

  test('keeps the relative launcher when detection cannot find one', () => {
    const oldLauncher = join(oldInstall, 'custom-launcher')
    seedInstalled(oldInstall, oldLauncher)
    writeFile(join(newInstall, 'custom-launcher'), 'not a launcher')

    changeInstallPath('140', newInstall)

    expect(getInstalled('140')?.executable).toBe(
      join(newInstall, 'custom-launcher')
    )
  })
})

describe('humble refresh', () => {
  const HOUR = 60 * 60_000
  const files = (md5: string) => [
    {
      key: 'game',
      platform: 'windows',
      downloadStruct: [
        { name: 'game.zip', fileSize: 1, md5, url: { web: `${md5}.zip` } }
      ]
    }
  ]
  const owned = (contentId: string): HumbleLibraryItem => ({
    id: `id-${contentId}`,
    contentId,
    title: `New ${contentId}`,
    type: 'download_drm_free',
    deliveryMethods: ['download'],
    downloads: []
  })
  const known = (contentId: string, age: number): HumbleLibraryItem => ({
    ...owned(contentId),
    title: `Old ${contentId}`,
    downloads: files('old'),
    loadedAt: Date.now() - age
  })
  let cached: HumbleLibraryItem[]

  beforeEach(() => {
    cached = []
    jest.mocked(itemsCache.get).mockImplementation(() => cached)
    jest.mocked(itemsCache.set).mockImplementation((_key, items) => {
      cached = items
    })
    jest.mocked(fetchItemDownloads).mockResolvedValue(files('new'))
  })

  const md5Of = (appName: string) =>
    getDownloadForApp(appName, 'windows')?.struct.md5

  test('only loads new, old and installed games again', async () => {
    seedInstalled('/games/installed', '')
    cached = [
      known('fresh', HOUR),
      known('old', 7 * HOUR),
      known('140', HOUR),
      { ...known('before', 0), loadedAt: undefined }
    ]
    const ids = ['fresh', 'old', '140', 'before', 'added']
    jest.mocked(fetchLibraryItems).mockResolvedValue(ids.map(owned))

    await refreshLibrary()

    expect(jest.mocked(fetchItemDownloads).mock.calls.flat()).toEqual([
      'id-old',
      'id-140',
      'id-before',
      'id-added'
    ])
    expect(ids.map(md5Of)).toEqual(['old', 'new', 'new', 'new', 'new'])
    expect(cached.map(({ title }) => title)).toEqual(
      ids.map((id) => `New ${id}`)
    )
  })

  test('keeps what is known when a page fails, and tries it next time', async () => {
    const old = known('old', 7 * HOUR)
    cached = [old]
    jest.mocked(fetchLibraryItems).mockResolvedValue([owned('old')])
    jest.mocked(fetchItemDownloads).mockRejectedValue(new Error('offline'))

    await refreshLibrary()

    expect(cached).toEqual([old])
    expect(md5Of('old')).toBe('old')
  })

  test('reads the files of a game again before its installation', async () => {
    cached = [known('fresh', HOUR), known('other', HOUR)]
    jest
      .mocked(fetchLibraryItems)
      .mockResolvedValue([owned('fresh'), owned('other')])
    await refreshLibrary()

    await refreshItem(cached[0])

    expect(fetchItemDownloads).toHaveBeenCalledTimes(1)
    expect([md5Of('fresh'), md5Of('other')]).toEqual(['new', 'old'])
    expect(cached.map(({ downloads }) => downloads)).toEqual([
      files('new'),
      files('old')
    ])
  })
})
