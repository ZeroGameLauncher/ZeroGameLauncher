import { basename } from 'path'
import { availablePlatforms } from 'common/utils'
import { findGameInfo, logGamesList } from '../storeManagerCommon/games'
import { sendFrontendMessage } from '../../ipc'
import { ZoomUser } from './user'
import { GameInfo, InstalledInfo, ExecResult } from 'common/types'
import {
  ZoomGameInfo,
  ZoomLibraryResponse,
  ZoomDownloadFile,
  ZoomFilesResponse,
  ZoomInstallInfo
} from 'common/types/zoom'
import ZoomGame from './games'

import {
  logDebug,
  logError,
  logInfo,
  LogPrefix,
  logWarning
} from 'backend/logger'
import { parseSize } from '../../utils'
import {
  libraryStore,
  installedGamesStore,
  configStore,
  apiUrl,
  tokenPath,
  zoomConfigPath
} from './electronStores'
import { isOnline } from '../../online_monitor'
import { httpStatus } from 'backend/utils/text'
import { installerLookupError, withInstallPath } from './helpers'
import { isInstallableZoomFile, zoomFilesBytes } from 'common/zoomFiles'
import { LibraryManager, RunnerBackupPaths } from 'common/types/game_manager'
import { BACKUP_PATHS } from 'backend/importExport/constants'

const library: Map<string, GameInfo> = new Map()
const installedGames: Map<string, InstalledInfo> = new Map()

export default class ZoomLibraryManager implements LibraryManager {
  async init() {
    await this.refresh()
  }

  getGame(id: string): ZoomGame {
    return new ZoomGame(id)
  }

  async refresh(): Promise<ExecResult> {
    this.refreshInstalled()
    if (!(await ZoomUser.isLoggedIn())) {
      return { stdout: '', stderr: '' }
    }

    if (!isOnline()) {
      logWarning('App offline, unable to refresh Zoom library', LogPrefix.Zoom)
      return { stdout: '', stderr: 'App offline' }
    }

    logInfo('Getting Zoom library', LogPrefix.Zoom)
    const games = await this.getZoomLibrary()
    if (!games.length) {
      logError(
        'There was an error loading games library from Zoom',
        LogPrefix.Zoom
      )
      return { stdout: '', stderr: 'Error loading library' }
    }

    library.clear()

    for (const zoomGame of games) {
      const game = this.zoomToUnifiedInfo(zoomGame)
      const install = installedGames.get(game.app_name)
      if (install) Object.assign(game, { install, is_installed: true })
      library.set(game.app_name, game)
      sendFrontendMessage('pushGameToLibrary', game)
    }

    const loaded = [...library.values()]
    libraryStore.set('games', loaded)
    logGamesList('zoom', loaded)
    logInfo('Saved games data for Zoom', LogPrefix.Zoom)

    return { stdout: 'Library refreshed', stderr: '' }
  }

  private async getZoomLibrary(): Promise<ZoomGameInfo[]> {
    const url = `${apiUrl}/li/games`
    try {
      const games: ZoomGameInfo[] = []
      for (let page = 1; ; page++) {
        const response: ZoomLibraryResponse = await ZoomUser.makeRequest(
          page === 1 ? url : `${url}?page=${page}`
        )
        games.push(...response.games)
        if (page >= response.total_pages) return games
        await new Promise((resolve) => setTimeout(resolve, 1000)) // Avoid hitting API too fast
      }
    } catch (error) {
      logError(['Error fetching Zoom library:', error], LogPrefix.Zoom)
      return []
    }
  }

  zoomToUnifiedInfo(zoomGame: ZoomGameInfo): GameInfo {
    const isMacNative = zoomGame.operating_systems.includes('osx')
    const isLinuxNative = zoomGame.operating_systems.includes('linux')

    return {
      runner: 'zoom',
      app_name: String(zoomGame.id),
      title: zoomGame.name,
      art_cover: zoomGame.poster_url,
      art_square: zoomGame.poster_url,
      art_background: zoomGame.poster_url,
      cloud_save_enabled: false,
      extra: {
        about: { description: zoomGame.description, shortDescription: '' },
        reqs: [],
        genres: []
      },
      developer: zoomGame.developers.join(', '),
      folder_name: zoomGame.slug,
      install: {
        is_dlc: false
      },
      store_url: zoomGame.store_url,
      is_installed: false,
      save_folder: '',
      canRunOffline: true, // Assuming DRM-free as per zoom.py
      is_mac_native: isMacNative,
      is_linux_native: isLinuxNative,
      availablePlatforms: availablePlatforms(isLinuxNative, isMacNative),
      thirdPartyManagedApp: undefined
    }
  }

  getGameInfo(slug: string): GameInfo | undefined {
    return findGameInfo(slug, library, installedGames, libraryStore)
  }

  async getInstallInfo(
    appName: string,
    installPlatform = 'windows'
  ): Promise<ZoomInstallInfo | undefined> {
    logInfo(
      `Getting install info for ${appName} on ${installPlatform}`,
      LogPrefix.Zoom
    )

    const gameData = this.getGameInfo(appName)
    if (!gameData) {
      logError('Game data not found for install info', LogPrefix.Zoom)
      return
    }

    try {
      const files = await this.getFiles(appName, installPlatform)

      if (!files.game.length) {
        logWarning(
          `No game files found for ${appName} on platform ${installPlatform}`,
          LogPrefix.Zoom
        )
      }

      // Only game files count towards the size of the installation, extras
      // are optional bonus content.
      const sizeInBytes = zoomFilesBytes(files.game)

      const knownIds = new Set(
        [...files.game, ...files.extras].map((file) => file.id)
      )
      const storedIds = this.getInstalledFileIds(appName, installPlatform)

      return {
        game: {
          app_name: appName,
          title: gameData.title,
          owned_dlc: [],
          version: 'N/A',
          launch_options: [],
          branches: [],
          buildId: 'N/A'
        },
        manifest: {
          disk_size: sizeInBytes,
          download_size: sizeInBytes,
          app_name: appName,
          languages: [],
          versionEtag: '',
          dependencies: [],
          perLangSize: {
            '*': { download_size: sizeInBytes, disk_size: sizeInBytes }
          }
        },
        files,
        installedFileIds: storedIds?.filter((id) => knownIds.has(id))
      }
    } catch (error) {
      logError(['Error fetching Zoom install info:', error], LogPrefix.Zoom)
      return
    }
  }

  getInstalledFileIds(appName: string, platform: string): string[] | undefined {
    return configStore.get('installedFileIds', {})[appName]?.[platform]
  }

  saveInstalledFileIds(appName: string, platform: string, ids: string[]) {
    const stored = configStore.get('installedFileIds', {})

    configStore.set('installedFileIds', {
      ...stored,
      [appName]: { ...stored[appName], [platform]: ids }
    })
  }

  refreshInstalled() {
    installedGames.clear()
    for (const game of installedGamesStore.get('installed', [])) {
      if (game.appName) installedGames.set(game.appName, game)
    }
  }

  // Game files for the platform plus every optional extra
  async getFiles(
    appName: string,
    platform: string
  ): Promise<{ game: ZoomDownloadFile[]; extras: ZoomDownloadFile[] }> {
    const endpoint = `${apiUrl}/li/game/${appName}/files`

    logDebug(
      `Fetching files for ${appName} on platform ${platform}`,
      LogPrefix.Zoom
    )
    try {
      const filesRequest: ZoomFilesResponse =
        await ZoomUser.makeRequest(endpoint)

      const toDownloadFile = (file: ZoomDownloadFile): ZoomDownloadFile => ({
        url: file.url,
        // Joined with a folder later, so it must not be a path itself
        filename: basename(file.name),
        total_size: parseSize(file.size),
        id: file.id,
        name: file.name,
        size: file.size
      })

      const platformKey = platform.toLowerCase() as 'windows' | 'linux'

      return {
        game: (filesRequest[platformKey] || [])
          .filter((file) => isInstallableZoomFile(file.name, platformKey))
          .map(toDownloadFile),
        extras: [
          ...(filesRequest.manual || []),
          ...(filesRequest.misc || []),
          ...(filesRequest.soundtrack || [])
        ].map(toDownloadFile)
      }
    } catch (error) {
      const status = httpStatus(error)
      logError(
        [
          `Zoom file lookup failed for ${appName} on ${platform}`,
          endpoint,
          `status=${status ?? 'unknown'}`,
          error
        ],
        LogPrefix.Zoom
      )
      throw new Error(installerLookupError(status))
    }
  }

  async getDownloadUrl(fileId: string): Promise<string> {
    const endpoint = `${apiUrl}/li/download/${fileId}`

    try {
      const downloadRequest = await ZoomUser.makeRequest<{ url: string }>(
        endpoint
      )
      return downloadRequest.url
    } catch (error) {
      const status = httpStatus(error)
      logError(
        [`Zoom download link failed for ${fileId}`, endpoint, status, error],
        LogPrefix.Zoom
      )
      throw new Error(installerLookupError(status))
    }
  }

  async changeGameInstallPath(
    appName: string,
    newInstallPath: string
  ): Promise<void> {
    const installed = withInstallPath(
      installedGamesStore.get('installed', []),
      appName,
      newInstallPath
    )
    // Not `library`, which is empty while offline
    const game = this.getGameInfo(appName)
    if (!game || !installed) {
      logError(
        `Changing install path failed: ${appName} is not installed`,
        LogPrefix.Zoom
      )
      return
    }

    installedGamesStore.set('installed', installed)
    this.refreshInstalled()
    game.install = installedGames.get(appName)!
    sendFrontendMessage('pushGameToLibrary', game)
  }

  changeVersionPinnedStatus(appName: string, pinnedVersion: boolean) {
    const installed = installedGames.get(appName)
    if (installed) this.setInstalled(appName, { ...installed, pinnedVersion })
  }

  // Zoom has no update flow yet, so no game is ever reported as updateable
  async listUpdateableGames(): Promise<string[]> {
    return []
  }

  /** Without `info`, the game isn't installed (anymore) */
  setInstalled(appName: string, info?: InstalledInfo) {
    const installed = installedGamesStore
      .get('installed', [])
      .filter((game) => game.appName !== appName)
    if (info) installed.push(info)
    installedGamesStore.set('installed', installed)
    this.refreshInstalled()

    const game = this.getGameInfo(appName)
    if (!game) return
    game.is_installed = !!info
    game.install = info ?? { is_dlc: false }
    libraryStore.set(
      'games',
      libraryStore
        .get('games', [])
        .map((other) => (other.app_name === appName ? game : other))
    )
    sendFrontendMessage('pushGameToLibrary', game)
  }

  getBackupPaths(): RunnerBackupPaths {
    return {
      credentials: [
        {
          source: () => zoomConfigPath,
          destInZip: BACKUP_PATHS.credentials.zoomConfig
        },
        {
          source: () => tokenPath,
          destInZip: BACKUP_PATHS.credentials.zoomToken,
          indicatesLogin: false
        }
      ],
      libraryCache: [
        {
          source: () => libraryStore.path,
          destInZip: BACKUP_PATHS.libraryCache.zoomLibrary
        }
      ]
    }
  }
}
