import { shell } from 'electron'
import { existsSync } from 'graceful-fs'
import type {
  ExecResult,
  ExtraInfo,
  GameInfo,
  LaunchOption
} from 'common/types'
import type { Game, InstallResult } from 'common/types/game_manager'
import type { ExternalRunner } from 'common/utils'
import type LogWriter from 'backend/logger/log_writer'
import { isWindows } from 'backend/constants/environment'
import { launchCleanup } from 'backend/launcher'
import { getGamePrograms, waitForGame } from 'backend/running_game'
import {
  execFailure,
  getAppSettings,
  launchGame,
  launchParameters,
  noCloudSaves,
  prepareStoreLaunch
} from 'backend/storeManagers/storeManagerCommon/games'
import { getSteamScreenshotsByTitle } from 'backend/storeManagers/storeManagerCommon/steam_storefront'
import { sendGameStatusUpdate } from 'backend/utils'
import {
  callAbortController,
  createAbortController,
  deleteAbortController
} from 'backend/utils/aborthandler'
import { libraryStores } from './electronStores'

const UNSUPPORTED = 'Only the launcher of the store can do this'

/** A game that the launcher of its store installs, updates and starts */
export default class ExternalGame implements Game {
  constructor(
    private readonly id: string,
    private readonly runner: ExternalRunner
  ) {}

  private get watchId() {
    return `${this.id}_game`
  }

  getGameInfo(): GameInfo {
    const info = libraryStores[this.runner]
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

  async launch(
    logWriter: LogWriter,
    launchArguments?: LaunchOption
  ): Promise<boolean> {
    return this.runner === 'ea'
      ? this.launchWithEA(logWriter)
      : this.launchWithUbisoft(logWriter, launchParameters(launchArguments))
  }

  private async launchWithEA(logWriter: LogWriter): Promise<boolean> {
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

  /**
   * If Ubisoft Connect was closed, the link starts it. The game is over when
   * both are closed, as programs of the game can come and go before it runs. If
   * it was open, the link ends before there is a game, so that one is awaited.
   */
  private async launchWithUbisoft(
    logWriter: LogWriter,
    option: string
  ): Promise<boolean> {
    const launchUrl = this.getGameInfo().launchUrl?.replace(
      /\d+$/,
      option || '0'
    )
    const programs = await getGamePrograms(this)
    const watch = createAbortController(this.watchId)
    const game = programs && waitForGame(programs, new Date(), watch.signal)
    try {
      const isStarted = await launchGame(this, logWriter, [], launchUrl)
      if (isStarted) await game
      return isStarted
    } finally {
      // It is still waiting if the start failed or was stopped
      watch.abort()
      deleteAbortController(this.watchId)
    }
  }

  // The start itself is aborted by its id
  async stop(): Promise<void> {
    if (this.runner === 'ubisoft') callAbortController(this.watchId)
  }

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
  syncSaves = async () => noCloudSaves(this.id, this.runner)
  async forceUninstall(): Promise<void> {}
}
