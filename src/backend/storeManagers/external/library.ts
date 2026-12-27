import type { GameInfo, LaunchOption } from 'common/types'
import type {
  LibraryManager,
  RunnerBackupPaths
} from 'common/types/game_manager'
import type { ExternalRunner } from 'common/utils'
import { isWindows } from 'backend/constants/environment'
import { sendFrontendMessage } from 'backend/ipc'
import { logError, logInfo, RunnerToLogPrefixMap } from 'backend/logger'
import { findCover } from 'backend/steamgrid'
import { stripTrademarks } from '../sideload/scan'
import { findEAGames } from './ea'
import { libraryStores } from './electronStores'
import ExternalGame from './games'
import { findUbisoftGames } from './ubisoft'

export interface ExternalGameInfo {
  id: string
  title: string
  folder: string
  launchUrl: string
  launchNames?: string[]
}

const finders = { ea: findEAGames, ubisoft: findUbisoftGames }

/**
 * For stores with a launcher that installs, updates and starts the games. This
 * only finds them, on Windows.
 */
export default class ExternalLibraryManager implements LibraryManager {
  constructor(private readonly runner: ExternalRunner) {}

  private getGames = () => libraryStores[this.runner].get('games', [])

  init = async () => {
    if (await this.update()) sendFrontendMessage('refreshLibrary', this.runner)
  }

  private async findGames(): Promise<GameInfo[]> {
    const known = new Map(this.getGames().map((game) => [game.app_name, game]))
    return Promise.all(
      (await finders[this.runner]()).map(async (game) => {
        // Settings are stored under it for all stores, and others also use
        // numbers
        const app_name = `${this.runner}_${game.id.replace(/[^\w.-]/g, '_')}`
        const title = stripTrademarks(game.title)
        const cover =
          known.get(app_name)?.art_square || (await findCover(title)) || ''
        return {
          runner: this.runner,
          app_name,
          title,
          install: {
            install_path: game.folder,
            platform: 'Windows',
            is_dlc: false
          },
          art_cover: cover,
          art_square: cover,
          is_installed: true,
          canRunOffline: true,
          launchUrl: game.launchUrl,
          launchNames: game.launchNames
        }
      })
    )
  }

  /** @returns Whether something changed */
  private async update() {
    if (!isWindows) return false
    const logPrefix = RunnerToLogPrefixMap[this.runner]
    try {
      const games = await this.findGames()
      if (JSON.stringify(games) === JSON.stringify(this.getGames())) {
        return false
      }
      libraryStores[this.runner].set('games', games)
      logInfo(`Found ${games.length} games`, logPrefix)
      return true
    } catch (error) {
      // The ones of the last time stay
      logError(['Could not look for games:', error], logPrefix)
      return false
    }
  }

  refresh = async () => {
    await this.update()
    return null
  }

  getGame = (id: string) => new ExternalGame(id, this.runner)
  getGameInfo = (appName: string) =>
    this.getGames().find((game) => game.app_name === appName)
  getLaunchOptions = (appName: string): LaunchOption[] => {
    const names = this.getGameInfo(appName)?.launchNames ?? []
    if (names.length < 2) return []
    return names.map((name, index) => ({ name, parameters: `${index}` }))
  }
  listUpdateableGames = async () => []
  getInstallInfo = async () => undefined
  changeGameInstallPath = async () => {}
  getBackupPaths = (): RunnerBackupPaths => ({
    credentials: [],
    libraryCache: []
  })
}
