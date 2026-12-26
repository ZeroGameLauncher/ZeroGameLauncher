import {
  ExecResult,
  ExtraInfo,
  GameInfo,
  GameSettings,
  InstallArgs,
  LaunchOption,
  CloudSyncResult
} from 'common/types'
import { getGamePrograms } from 'backend/running_game'
import { Game, InstallResult } from 'common/types/game_manager'
import { libraryManagerMap } from '..'
import {
  LogPrefix,
  logDebug,
  logError,
  createGameLogWriter
} from 'backend/logger'
import { launchCleanup } from 'backend/launcher'
import { getWineFlagsArray } from 'backend/utils/compatibility_layers'
import shlex from 'shlex'
import {
  killPattern,
  sendGameStatusUpdate,
  shutdownWine,
  moveStoreGame
} from 'backend/utils'
import { GlobalConfig } from 'backend/config'
import { addShortcuts, removeShortcuts } from '../../shortcuts/shortcuts'
import { removeNonSteamGame } from 'backend/shortcuts/nonesteamgame/nonesteamgame'
import { sendFrontendMessage } from '../../ipc'
import setup from './setup'
import { isWindows } from 'backend/constants/environment'

import {
  DownloadProgress,
  execFailure,
  getAppSettings,
  launchParameters,
  isInstalledOnDisk,
  missingGameInfo,
  noCloudSaves,
  overrideExeArgs,
  prepareStoreLaunch
} from '../storeManagerCommon/games'
import type LogWriter from 'backend/logger/log_writer'

export default class NileGameManager implements Game {
  private readonly id: string

  private readonly progress: DownloadProgress

  private get library() {
    return libraryManagerMap['nile']
  }

  constructor(id: string) {
    this.id = id
    this.progress = new DownloadProgress(id, 'nile', LogPrefix.Nile)
  }

  async getSettings(): Promise<GameSettings> {
    return getAppSettings(this.id)
  }

  getGameInfo(): GameInfo {
    return (
      this.library.getGameInfo(this.id) ??
      missingGameInfo(this.id, 'nile', LogPrefix.Nile)
    )
  }

  async getExtraInfo(): Promise<ExtraInfo> {
    const info = this.getGameInfo()
    return {
      reqs: [],
      about: info.description
        ? {
            description: info.description,
            shortDescription: info.description
          }
        : undefined,
      releaseDate: info.extra?.releaseDate,
      genres: info.extra?.genres,
      screenshots: info.extra?.screenshots
    }
  }

  async importGame(folderPath: string): Promise<ExecResult> {
    const importLogWriter = await createGameLogWriter(this.id, 'nile', 'import')
    const res = await this.library.runRunnerCommand(
      ['import', '--path', folderPath, this.id],
      {
        abortId: this.id,
        logWriters: [importLogWriter],
        logMessagePrefix: `Importing ${this.id}`
      }
    )

    if (res.abort) return res

    res.error ??= res.stderr.match(/ERROR \[IMPORT]:\t(.*)/)?.[1]
    if (res.error) {
      logError(['Failed to import', `${this.id}:`, res.error], LogPrefix.Nile)
      return res
    }

    addShortcuts(this)
    this.library.installState(this.id, true)
    return res
  }

  onInstallOrUpdateOutput(action: 'installing' | 'updating', data: string) {
    this.progress.read(action, data, () => this.getGameInfo().title)
  }

  /** Installs or updates the game with nile */
  private async download(
    action: 'install' | 'update',
    args: string[] = []
  ): Promise<InstallResult> {
    const { maxWorkers } = GlobalConfig.get().getSettings()
    const res = await this.library.runRunnerCommand(
      [
        action,
        ...args,
        ...(maxWorkers ? ['--max-workers', `${maxWorkers}`] : []),
        this.id
      ],
      {
        abortId: this.id,
        logWriters: [await createGameLogWriter(this.id, 'nile', action)],
        onOutput: (data) =>
          this.onInstallOrUpdateOutput(
            action === 'install' ? 'installing' : 'updating',
            data
          ),
        logMessagePrefix: `Running ${action} of ${this.id}`
      }
    )
    if (res.abort) return { status: 'abort' }
    if (res.error) {
      logError([`Failed to ${action} ${this.id}:`, res.error], LogPrefix.Nile)
      return { status: 'error', error: res.error }
    }
    return { status: 'done' }
  }

  async install({ path }: InstallArgs): Promise<InstallResult> {
    const result = await this.download('install', ['--base-path', path])
    if (result.status !== 'done') return result

    addShortcuts(this)
    this.library.installState(this.id, true)
    if (isWindows) {
      await setup(this.id, this.library.getInstallMetadata(this.id)?.path)
    }
    return result
  }

  isNative(): boolean {
    return isWindows
  }

  async launch(
    logWriter: LogWriter,
    launchArguments?: LaunchOption,
    args: string[] = []
  ): Promise<boolean> {
    const prepared = await prepareStoreLaunch(this, this.id, 'nile', logWriter)
    if (!prepared) return false
    const { gameSettings, gameInfo, rpcClient, env, wrappers } = prepared

    let wineFlag: string[] = []
    if (!prepared.isNative) {
      wineFlag = [
        ...(await getWineFlagsArray(gameSettings, shlex.join(wrappers))),
        '--wine-prefix',
        gameSettings.winePrefix
      ]
    } else if (wrappers.length) {
      wineFlag = ['--wrapper', shlex.join(wrappers)]
    }

    const commandParts = [
      'launch',
      ...overrideExeArgs(launchArguments, gameSettings),
      ...wineFlag,
      ...shlex.split(launchParameters(launchArguments)),
      ...shlex.split(gameSettings.launcherArgs ?? ''),
      this.id,
      ...args
    ]

    sendGameStatusUpdate({
      appName: this.id,
      runner: 'nile',
      status: 'playing'
    })

    const { error } = await this.library.runRunnerCommand(commandParts, {
      abortId: this.id,
      env,
      logMessagePrefix: `Launching ${gameInfo.title}`,
      logWriters: [logWriter],
      programs: await getGamePrograms(this)
    })

    if (error) {
      logError(['Error launching game:', error], LogPrefix.Nile)
    }

    launchCleanup(rpcClient)

    return !error
  }

  async moveInstall(newInstallPath: string): Promise<InstallResult> {
    return moveStoreGame(newInstallPath, this.getGameInfo())
  }

  async repair(): Promise<ExecResult> {
    const { install_path } = this.getGameInfo().install
    if (!install_path) {
      const error = `Could not find install path for ${this.id}`
      logError(error, LogPrefix.Nile)
      return execFailure(error)
    }

    logDebug([this.id, 'is installed at', install_path], LogPrefix.Nile)
    const repairLogWriter = await createGameLogWriter(this.id, 'nile', 'repair')
    const res = await this.library.runRunnerCommand(
      ['verify', '--path', install_path, this.id],
      {
        abortId: this.id,
        logWriters: [repairLogWriter],
        logMessagePrefix: `Repairing ${this.id}`
      }
    )

    if (res.error) {
      logError(['Failed to repair', `${this.id}:`, res.error], LogPrefix.Nile)
    }

    return res
  }

  async syncSaves(): Promise<CloudSyncResult> {
    // Amazon Games doesn't support cloud saves
    return noCloudSaves(this.id, 'nile')
  }

  // FIXME: This doesn't respect the `RemoveArgs` passed to it
  async uninstall(): Promise<ExecResult> {
    const res = await this.library.runRunnerCommand(['uninstall', this.id], {
      abortId: this.id,
      logMessagePrefix: `Uninstalling ${this.id}`
    })

    if (res.error) {
      logError(
        ['Failed to uninstall', `${this.id}:`, res.error],
        LogPrefix.Nile
      )
    } else if (!res.abort) {
      await removeShortcuts(this)
      await removeNonSteamGame(this)
      this.library.installState(this.id, false)
    }
    sendFrontendMessage('refreshLibrary', 'nile')
    return res
  }

  async update(): Promise<InstallResult> {
    return this.download('update')
  }

  async forceUninstall() {
    this.library.removeFromInstalledConfig(this.id)
    sendFrontendMessage('refreshLibrary', 'nile')
  }

  async stop(stopWine = true) {
    // On Windows, aborting the command already ended everything it started.
    // Nile may be busy with another game, so it can't be ended by name.
    if (!isWindows) killPattern(this.id)

    if (stopWine && !this.isNative()) {
      await shutdownWine(await this.getSettings())
    }
  }

  async isGameAvailable(): Promise<boolean> {
    return isInstalledOnDisk(this.getGameInfo())
  }
}
