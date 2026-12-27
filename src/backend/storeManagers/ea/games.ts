import { shell } from 'electron'
import { existsSync } from 'graceful-fs'
import type { ExecResult, ExtraInfo, GameInfo } from 'common/types'
import type { Game, InstallResult } from 'common/types/game_manager'
import type LogWriter from 'backend/logger/log_writer'
import { isWindows } from 'backend/constants/environment'
import { launchCleanup } from 'backend/launcher'
import { getGamePrograms, waitForGame } from 'backend/running_game'
import {
  execFailure,
  getAppSettings,
  noCloudSaves,
  prepareStoreLaunch
} from 'backend/storeManagers/storeManagerCommon/games'
import { getSteamScreenshotsByTitle } from 'backend/storeManagers/storeManagerCommon/steam_storefront'
import { sendGameStatusUpdate } from 'backend/utils'
import {
  createAbortController,
  deleteAbortController
} from 'backend/utils/aborthandler'
import { libraryStore } from './electronStores'

const UNSUPPORTED = 'Only the EA app can do this'

export default class EAGame implements Game {
  constructor(private readonly id: string) {}

  getGameInfo(): GameInfo {
    const info = libraryStore
      .get('games', [])
      .find((game) => game.app_name === this.id)
    // @ts-expect-error TODO: As with SideloadGame, handle this properly
    return info ? structuredClone(info) : {}
  }

  getSettings = async () => getAppSettings(this.id)

  isNative = () => isWindows

  async isGameAvailable(): Promise<boolean> {
    const { install } = this.getGameInfo()
    return !!install?.install_path && existsSync(install.install_path)
  }

  async getExtraInfo(): Promise<ExtraInfo> {
    return {
      about: { description: '', shortDescription: '' },
      reqs: [],
      storeUrl: '',
      screenshots: await getSteamScreenshotsByTitle(
        this.getGameInfo().title ?? ''
      )
    }
  }

  async launch(logWriter: LogWriter): Promise<boolean> {
    const { launchUrl } = this.getGameInfo()
    if (!launchUrl) return false
    const prepared = await prepareStoreLaunch(this, this.id, 'ea', logWriter)
    if (!prepared) return false

    const programs = await getGamePrograms(this)
    const since = new Date()
    // From here on it can be stopped, also when the game never comes
    const { signal } = createAbortController(this.id)
    sendGameStatusUpdate({ appName: this.id, runner: 'ea', status: 'playing' })
    try {
      await logWriter.logInfo(`Opening ${launchUrl}`)
      await shell.openExternal(launchUrl)
      if (programs) await waitForGame(programs, since, signal)
    } finally {
      deleteAbortController(this.id)
      launchCleanup(prepared.rpcClient)
    }
    return true
  }

  // Aborting the launch ends the game
  async stop(): Promise<void> {}

  private unsupported = async (): Promise<ExecResult> =>
    execFailure(UNSUPPORTED)
  private notInstalled = async (): Promise<InstallResult> => ({
    status: 'error',
    error: UNSUPPORTED
  })

  importGame = this.unsupported
  repair = this.unsupported
  uninstall = this.unsupported
  install = this.notInstalled
  moveInstall = this.notInstalled
  update = this.notInstalled
  syncSaves = async () => noCloudSaves(this.id, 'ea')
  async forceUninstall(): Promise<void> {}
}
