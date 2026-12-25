import { GameInfo } from 'common/types'
import { readdirSync } from 'graceful-fs'
import { dirname, join } from 'path'
import { libraryStore, sideloadLibraryPath } from './electronStores'
import { logWarning, LogPrefix } from 'backend/logger'
import { addShortcuts } from 'backend/shortcuts/shortcuts'
import { sendFrontendMessage } from 'backend/ipc'
import { isMac } from 'backend/constants/environment'
import { LibraryManager, RunnerBackupPaths } from 'common/types/game_manager'
import { BACKUP_PATHS, countInFile } from 'backend/importExport/constants'
import SideloadGame from './games'

export default class SideloadLibraryManager implements LibraryManager {
  init = () => Promise.resolve()

  getGame(id: string): SideloadGame {
    return new SideloadGame(id)
  }

  addNewApp({
    app_name,
    title,
    install: { executable, platform, install_path },
    art_cover,
    art_square,
    browserUrl,
    is_installed = true,
    canRunOffline: providedCanRunOffline,
    description,
    customUserAgent,
    launchFullScreen,
    presetId,
    sourcePresetId,
    storeGameId,
    launchUrl,
    folder_name: providedFolderName
  }: GameInfo): void {
    const game: GameInfo = {
      runner: 'sideload',
      app_name,
      title,
      install: {
        executable,
        platform,
        is_dlc: false,
        install_path
      },
      folder_name:
        providedFolderName ?? (executable ? dirname(executable) : undefined),
      art_cover,
      is_installed,
      art_square,
      canRunOffline: providedCanRunOffline ?? !browserUrl,
      browserUrl,
      description,
      customUserAgent,
      launchFullScreen,
      ...(presetId ? { presetId } : {}),
      ...(sourcePresetId ? { sourcePresetId } : {}),
      ...(storeGameId ? { storeGameId } : {}),
      // Also when there is none, an edit can replace a link with a program
      launchUrl
    }

    if (isMac && executable?.endsWith('.app')) {
      const folder = join(executable, 'Contents', 'MacOS')
      game.install.executable = join(folder, readdirSync(folder)[0])
    }

    const current = libraryStore.get('games', [])

    const gameIndex = current.findIndex((value) => value.app_name === app_name)

    // edit app in case it exists
    if (gameIndex !== -1) {
      current[gameIndex] = { ...current[gameIndex], ...game }
    } else {
      current.push(game)
    }

    // Persist before creating shortcuts: addShortcuts reads the game info back
    // from the store, so it has to exist first.
    libraryStore.set('games', current)

    if (gameIndex === -1) {
      void addShortcuts(new SideloadGame(app_name)).catch((error) => {
        logWarning(['Failed to add shortcuts:', error], LogPrefix.Sideload)
      })
    }

    sendFrontendMessage('refreshLibrary', 'sideload')
  }

  // Added games are only in the store above, there is nothing to ask elsewhere
  refresh = async () => null
  listUpdateableGames = async () => []
  getInstallInfo = async () => undefined
  getGameInfo = (appName: string) =>
    structuredClone(
      libraryStore.peek('games', []).find((game) => game.app_name === appName)
    )
  changeGameInstallPath = async () => {}

  getBackupPaths(): RunnerBackupPaths {
    return {
      credentials: [],
      libraryCache: [],
      sideloadLibrary: {
        source: () => sideloadLibraryPath,
        destInZip: BACKUP_PATHS.sideloadLibrary.library,
        countGames: () => countInFile(sideloadLibraryPath, (data) => data.games)
      }
    }
  }
}
