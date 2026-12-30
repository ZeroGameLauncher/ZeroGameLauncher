import { findCover } from 'backend/steamgrid'
import { mapLimit } from 'backend/utils/with_timeout'
import { InstallInfo, GameInfo, InstallPlatform } from 'common/types'
import {
  HumbleDownloadFile,
  HumbleDownloadVariant,
  HumbleInstalledInfo,
  HumbleInstallPlatform,
  HumbleLibraryItem
} from 'common/types/humble_bundle'
import { logError, logInfo, LogPrefix, logWarning } from 'backend/logger'
import { sendFrontendMessage } from 'backend/ipc'
import { getFileSize } from 'backend/utils'
import { isLinux, isMac } from 'backend/constants/environment'
import { existsSync } from 'graceful-fs'
import { isAbsolute, join, relative } from 'path'
import { fetchItemDownloads, fetchLibraryItems } from './api'
import { findGameExecutable, isNativeLinuxExecutable } from './executable'
import {
  configStore,
  gridImageCache,
  installedStore,
  itemsCache,
  libraryStore
} from './electronStores'

const library = new Map<string, GameInfo>()
const installedGames = new Map<string, HumbleInstalledInfo>()
const libraryItems = new Map<string, HumbleLibraryItem>()
const artworkAttempts = new Set<string>()

/** How long the downloads of a game that is not installed are reused */
const DOWNLOADS_LIFESPAN_MS = 6 * 60 * 60_000

const PLATFORMS: Record<string, HumbleInstallPlatform | undefined> = {
  windows: 'windows',
  mac: 'osx',
  osx: 'osx',
  linux: 'linux'
}

const findVariant = (
  { downloads }: HumbleLibraryItem,
  platform: HumbleInstallPlatform
) =>
  downloads.find(
    (variant) => PLATFORMS[variant.platform?.toLowerCase() ?? ''] === platform
  )

function defaultPlatform(item: HumbleLibraryItem): HumbleInstallPlatform {
  if (isMac && findVariant(item, 'osx')) return 'osx'
  if (isLinux && findVariant(item, 'linux')) return 'linux'
  return 'windows'
}

const isInstallable = (item: HumbleLibraryItem) =>
  !!(findVariant(item, 'windows') ?? findVariant(item, defaultPlatform(item)))

const STRUCT_PRIORITY: Record<HumbleInstallPlatform, string[]> = {
  windows: ['.zip', '.exe', '.msi'],
  osx: ['.dmg', '.pkg', '.mpkg', '.zip'],
  linux: [
    '.tar.gz',
    '.tar.xz',
    '.tar.bz2',
    '.tar',
    '.zip',
    '.sh',
    '.appimage',
    '.deb',
    '.rpm'
  ]
}

function pickStruct(
  { downloadStruct = [] }: HumbleDownloadVariant,
  platform: HumbleInstallPlatform
): HumbleDownloadFile | undefined {
  const nameOf = ({ url, name }: HumbleDownloadFile) =>
    (url?.web || name || '').toLowerCase()
  for (const extension of STRUCT_PRIORITY[platform]) {
    const struct = downloadStruct.find((file) =>
      nameOf(file).endsWith(extension)
    )
    if (struct) return struct
  }
  return downloadStruct[0]
}

/** The download for a platform, or for the one of this computer */
function pickVariant(item: HumbleLibraryItem, platform: HumbleInstallPlatform) {
  for (const candidate of [platform, defaultPlatform(item)]) {
    const variant = findVariant(item, candidate)
    if (!variant) continue
    const struct = pickStruct(variant, candidate)
    return struct && { variant, struct }
  }
  return
}

function buildGameInfo(appName: string): GameInfo | undefined {
  const item = libraryItems.get(appName)
  const installed = installedGames.get(appName)
  if (!item || !pickVariant(item, installed?.platform ?? defaultPlatform(item)))
    return

  const description = item.subTitle || item.title
  const artwork = gridImageCache.get(appName) ?? ''

  return {
    runner: 'humble-bundle',
    app_name: item.contentId,
    store_url: `https://www.humblebundle.com/store?search=${encodeURIComponent(item.title)}`,
    art_cover: artwork,
    art_square: artwork,
    art_background: artwork,
    folder_name: item.contentId,
    install: installed
      ? {
          platform: installed.platform,
          executable: installed.executable,
          install_path: installed.install_path,
          install_size: getFileSize(installed.install_size),
          version: installed.version,
          is_dlc: false,
          appName,
          installedDLCs: []
        }
      : { is_dlc: false },
    is_installed: Boolean(installed),
    is_mac_native: isMac && !!findVariant(item, 'osx'),
    is_linux_native: isLinux && !!findVariant(item, 'linux'),
    canRunOffline: true,
    title: item.title,
    description,
    extra: {
      about: {
        description,
        shortDescription: description
      },
      reqs: [],
      genres: []
    }
  }
}

const saveInstalled = () =>
  installedStore.set('installed', [...installedGames.values()])

function persistLibrary() {
  libraryStore.set('games', Array.from(library.values()))
}

function rebuildLibrary() {
  library.clear()
  for (const appName of libraryItems.keys()) {
    const info = buildGameInfo(appName)
    if (info) library.set(appName, info)
  }
  persistLibrary()
}

function loadItems(items: HumbleLibraryItem[]) {
  libraryItems.clear()
  for (const item of items) {
    if (isInstallable(item)) libraryItems.set(item.contentId, item)
  }
  rebuildLibrary()
}

function isInstalledExecutableUsable(installed: HumbleInstalledInfo): boolean {
  if (!installed.executable || !existsSync(installed.executable)) {
    return false
  }
  if (installed.platform === 'linux') {
    return isNativeLinuxExecutable(installed.executable)
  }
  return true
}

function repairInstalledExecutables() {
  let changed = false

  for (const installed of installedGames.values()) {
    if (
      isInstalledExecutableUsable(installed) ||
      !existsSync(installed.install_path)
    ) {
      continue
    }

    const item = libraryItems.get(installed.app_name)
    const executable = findGameExecutable(
      installed.install_path,
      item?.title,
      installed.platform
    )
    if (executable && executable !== installed.executable) {
      installed.executable = executable
      changed = true
    }
  }

  if (changed) {
    saveInstalled()
    rebuildLibrary()
  }
}

export function loadState() {
  installedGames.clear()
  const installed = installedStore.get('installed', [])
  // They were kept somewhere else before
  const legacy = configStore.get_nodefault('installed')
  const useLegacy = !installed.length && !!legacy?.length
  for (const item of useLegacy ? legacy : installed) {
    installedGames.set(item.app_name, item)
  }
  if (useLegacy) {
    saveInstalled()
    configStore.delete('installed')
  }

  const cached = itemsCache.get('items')
  if (cached) loadItems(cached)

  repairInstalledExecutables()

  logInfo(
    ['Loaded', `${library.size}`, 'Humble games from cache'],
    LogPrefix.HumbleBundle
  )
}

async function loadDownloads(item: HumbleLibraryItem) {
  const downloads = await fetchItemDownloads(item.id)
  return { ...item, downloads, loadedAt: Date.now() }
}

/** Reads the downloads of one game again, as its files may have changed */
export async function refreshItem(item: HumbleLibraryItem): Promise<void> {
  try {
    const fresh = await loadDownloads(item)
    if (!isInstallable(fresh)) return
    libraryItems.set(item.contentId, fresh)
    const cached = itemsCache.get('items') ?? []
    itemsCache.set(
      'items',
      cached.map((other) =>
        other.contentId === item.contentId ? fresh : other
      )
    )
  } catch (error) {
    logWarning(
      [`Could not load Humble downloads for ${item.title}:`, error],
      LogPrefix.HumbleBundle
    )
  }
}

export async function refreshLibrary(): Promise<void> {
  const items = await fetchLibraryItems()
  const known = new Map(
    itemsCache.get('items')?.map((item) => [item.contentId, item])
  )
  logInfo(
    ['Found', `${items.length}`, 'Humble DRM-free items'],
    LogPrefix.HumbleBundle
  )

  const loaded = await mapLimit(items, 4, async (item) => {
    const old = known.get(item.contentId)
    if (
      old?.loadedAt &&
      Date.now() - old.loadedAt < DOWNLOADS_LIFESPAN_MS &&
      !installedGames.has(item.contentId)
    ) {
      return { ...item, downloads: old.downloads, loadedAt: old.loadedAt }
    }
    try {
      const fresh = await loadDownloads(item)
      return fresh.downloads.length ? fresh : undefined
    } catch (error) {
      logWarning(
        [`Could not load Humble downloads for ${item.title}:`, error],
        LogPrefix.HumbleBundle
      )
      return old
    }
  })
  const detailed = loaded.filter((item) => item !== undefined)

  itemsCache.set('items', detailed)
  loadItems(detailed)
  logInfo(
    ['Loaded', `${library.size}`, 'installable Humble games'],
    LogPrefix.HumbleBundle
  )
  void enrichArtwork()
}

export function getGameInfo(appName: string): GameInfo | undefined {
  return library.get(appName) ?? buildGameInfo(appName)
}

export function getLibraryItem(appName: string): HumbleLibraryItem | undefined {
  return libraryItems.get(appName)
}

export function getInstalled(appName: string): HumbleInstalledInfo | undefined {
  return installedGames.get(appName)
}

export function persistInstalled(info: HumbleInstalledInfo) {
  installedGames.set(info.app_name, info)
  saveInstalled()
}

export function removeInstalled(appName: string) {
  installedGames.delete(appName)
  saveInstalled()
}

export function updateLibraryEntry(appName: string) {
  const info = buildGameInfo(appName)
  if (info) library.set(appName, info)
  persistLibrary()
}

export function changeInstallPath(appName: string, newPath: string) {
  const installed = installedGames.get(appName)
  if (!installed) {
    logWarning(
      `Cannot change install path: no record of ${appName}`,
      LogPrefix.HumbleBundle
    )
    return
  }

  const previousInstallPath = installed.install_path
  installed.install_path = newPath

  const item = libraryItems.get(appName)
  const executable = findGameExecutable(
    newPath,
    item?.title,
    installed.platform
  )
  if (executable) {
    installed.executable = executable
  } else if (installed.executable) {
    // Detection can fail for an unusual layout; keep the same relative
    // launcher instead of leaving the executable pointing at the old folder.
    const relativeExecutable = relative(
      previousInstallPath,
      installed.executable
    )
    if (
      relativeExecutable &&
      !relativeExecutable.startsWith('..') &&
      !isAbsolute(relativeExecutable)
    ) {
      installed.executable = join(newPath, relativeExecutable)
    }
  }

  persistInstalled(installed)
  updateLibraryEntry(appName)
}

export function listUpdateableGames(): string[] {
  return [...installedGames.values()]
    .filter(({ app_name, platform, md5 }) => {
      const newest = getDownloadForApp(app_name, platform)?.struct.md5
      return newest && newest !== md5
    })
    .map(({ app_name }) => app_name)
}

export function getInstallInfo(
  appName: string,
  installPlatform?: InstallPlatform | HumbleInstallPlatform
): InstallInfo | undefined {
  const download = getDownloadForApp(appName, toHumblePlatform(installPlatform))
  if (!download) return
  const size = download.struct.fileSize || 0

  return {
    game: { owned_dlc: [] },
    manifest: { download_size: size, disk_size: size }
  }
}

export function getDownloadForApp(
  appName: string,
  platform: HumbleInstallPlatform
) {
  const item = libraryItems.get(appName)
  const picked = item && pickVariant(item, platform)
  return picked && { item, ...picked }
}

export const toHumblePlatform = (
  platform: InstallPlatform | HumbleInstallPlatform = 'windows'
) => PLATFORMS[platform.toLowerCase()] ?? 'windows'

export function logMissingItem(appName: string) {
  logError(['Could not find Humble item', appName], LogPrefix.HumbleBundle)
}

async function enrichArtwork() {
  const pending = Array.from(libraryItems.values()).filter(
    (item) =>
      !gridImageCache.get(item.contentId) &&
      !artworkAttempts.has(item.contentId)
  )

  if (!pending.length) return

  await mapLimit(pending, 4, async (item) => {
    artworkAttempts.add(item.contentId)
    const image = await findCover(item.title)
    if (image) gridImageCache.set(item.contentId, image)
  })

  rebuildLibrary()
  sendFrontendMessage('refreshLibrary', 'humble-bundle')
}
