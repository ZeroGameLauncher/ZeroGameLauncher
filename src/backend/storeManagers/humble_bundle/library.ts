import {
  ExecResult,
  GameInfo,
  InstallInfo,
  InstallPlatform
} from 'common/types'
import { LibraryManager } from 'common/types/game_manager'
import { logError, LogPrefix } from 'backend/logger'
import { HumbleBundleUser } from './user'
import HumbleBundleGame from './games'
import {
  changeInstallPath,
  getGameInfo,
  getInstallInfo,
  listUpdateableGames,
  loadState,
  refreshLibrary
} from './library_state'

export default class HumbleBundleLibraryManager implements LibraryManager {
  async init(): Promise<void> {
    loadState()
  }

  getGame(id: string): HumbleBundleGame {
    return new HumbleBundleGame(id)
  }

  async refresh(): Promise<ExecResult> {
    try {
      if (await HumbleBundleUser.isLoggedIn()) await refreshLibrary()
    } catch (error) {
      logError(
        ['Failed to refresh Humble library:', error],
        LogPrefix.HumbleBundle
      )
      return { stdout: '', stderr: `${error}` }
    }

    return { stdout: '', stderr: '' }
  }

  getGameInfo(appName: string): GameInfo | undefined {
    return getGameInfo(appName)
  }

  async getInstallInfo(
    appName: string,
    installPlatform: InstallPlatform
  ): Promise<InstallInfo | undefined> {
    return getInstallInfo(appName, installPlatform)
  }

  async listUpdateableGames(): Promise<string[]> {
    return listUpdateableGames()
  }

  async changeGameInstallPath(appName: string, newPath: string): Promise<void> {
    changeInstallPath(appName, newPath)
  }
}
