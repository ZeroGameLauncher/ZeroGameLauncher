import { libraryManagerMap } from '..'
import { getGamePrograms } from 'backend/running_game'
import { isAbsolute, join } from 'path'
import { GameConfig } from '../../game_config'
import { GlobalConfig } from '../../config'
import {
  errorHandler,
  getFileSize,
  spawnAsync,
  startWindowsProcess,
  shutdownWine,
  sendGameStatusUpdate,
  getPathDiskSize,
  getCometBin,
  axiosClient,
  moveStoreGame
} from '../../utils'
import {
  ExtraInfo,
  GameInfo,
  GameSettings,
  ExecResult,
  InstallArgs,
  InstalledInfo,
  InstallPlatform,
  LaunchOption,
  GameAchievement,
  CloudSyncReason,
  CloudSyncResult,
  CloudSyncState
} from 'common/types'
import { existsSync } from 'graceful-fs'
import {
  achievementStore,
  configStore,
  installedGamesStore,
  playtimeSyncQueue,
  privateBranchesStore,
  syncStore
} from './electronStores'
import {
  logError,
  logInfo,
  LogPrefix,
  logWarning,
  createGameLogWriter,
  getRunnerLogWriter
} from 'backend/logger'
import { GOGUser } from './user'
import { toIntlLocale } from 'common/utils'
import { parseGogdlOutput } from 'backend/cloud_saves/parse'
import { backupSaves } from 'backend/cloud_saves/backup'
import { getWinePath, launchCleanup, runWineCommand } from '../../launcher'
import { addShortcuts, removeShortcuts } from '../../shortcuts/shortcuts'
import setup from './setup'
import { removeNonSteamGame } from '../../shortcuts/nonesteamgame/nonesteamgame'
import shlex from 'shlex'
import { GOGCloudSavesLocation, GogInstallPlatform } from 'common/types/gog'
import { t } from 'i18next'
import { dialog } from 'electron'
import { showDialogBoxModalAuto } from '../../dialog'
import { sendFrontendMessage } from '../../ipc'
import { getGogScreenshots } from '../storeManagerCommon/screenshots'
import { Game, InstallResult, RemoveArgs } from 'common/types/game_manager'
import { getWineFlagsArray } from 'backend/utils/compatibility_layers'
import { removeAll } from 'backend/utils/filesystem'
import { summarizeError } from 'backend/utils/text'
import type { AxiosResponse } from 'axios'
import { isOnline, runOnceWhenOnline } from 'backend/online_monitor'
import { readdir, readFile } from 'fs/promises'
import ini from 'ini'
import { getRequiredRedistList, updateRedist } from './redist'
import { spawn } from 'child_process'
import { gogdlConfigPath, gogSupportPath } from './constants'
import { isLinux, isMac, isWindows } from 'backend/constants/environment'
import { installLanguageArgs } from './metadata'

import {
  DownloadProgress,
  execFailure,
  getAppSettings,
  launchParameters,
  isInstalledOnDisk,
  missingGameInfo,
  overrideExeArgs,
  prepareStoreLaunch
} from '../storeManagerCommon/games'
import type LogWriter from 'backend/logger/log_writer'

const REDMOD_ID = '1597316373'

const uninstallArgs = (productId: string) => [
  '/VERYSILENT',
  `/ProductId=${productId}`,
  '/galaxyclient',
  '/KEEPSAVES'
]

const promptGogSaveConflict = async (
  title: string
): Promise<'--force-download' | '--force-upload' | undefined> => {
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: t('box.saveConflict.title'),
    message: t('box.saveConflict.message', { game: title }),
    detail: t('box.saveConflict.detail'),
    buttons: [
      t('box.saveConflict.keepCloud'),
      t('box.saveConflict.keepLocal'),
      t('box.saveConflict.cancel')
    ],
    cancelId: 2,
    defaultId: 2
  })

  if (response === 0) return '--force-download'
  if (response === 1) return '--force-upload'
  return undefined
}

export default class GOGGame implements Game {
  private readonly id: string

  private readonly progress: DownloadProgress

  private get library() {
    return libraryManagerMap['gog']
  }

  constructor(id: string) {
    this.id = id
    this.progress = new DownloadProgress(id, 'gog', LogPrefix.Gog)
  }

  async getExtraInfo(): Promise<ExtraInfo> {
    const gameInfo = this.getGameInfo()
    let targetPlatform: GogInstallPlatform = 'windows'
    if (isMac && gameInfo.is_mac_native) targetPlatform = 'osx'
    else if (isLinux && gameInfo.is_linux_native) targetPlatform = 'linux'

    const [productInfo, gamesData] = await Promise.all([
      this.library.getProductApi(this.id, ['changelog']),
      this.library.getGamesData(this.id)
    ])
    const reqs = this.library.createReqsArray(gamesData, targetPlatform)

    const releaseDate =
      gamesData?._embedded.product?.globalReleaseDate?.substring(0, 19)

    return {
      about: gameInfo.extra?.about,
      genres: gameInfo.extra?.genres,
      reqs,
      releaseDate,
      storeUrl: gamesData?._links?.store.href,
      changelog: productInfo?.data.changelog,
      screenshots: getGogScreenshots(gamesData)
    }
  }

  async getAchievements(lang = 'en-US'): Promise<GameAchievement[]> {
    const locale = toIntlLocale(lang)
    const cached = achievementStore.get(this.id)
    if (cached?.locale === locale) return cached.achievements

    if (!GOGUser.isLoggedIn()) return []
    const credentials = await GOGUser.getCredentials()
    if (!credentials) return []
    const url = `https://gameplay.gog.com/clients/${this.id}/users/${credentials?.user_id}/achievements`

    const response: AxiosResponse | null = await axiosClient
      .get(url, {
        headers: {
          Authorization: `Bearer ${credentials.access_token}`,
          'X-Gog-Lc': locale
        }
      })
      .catch(() => {
        return null
      })

    if (!response?.data?.items) {
      return []
    }

    const achievements: GameAchievement[] = response.data.items
    achievementStore.set(this.id, { locale, achievements })

    return achievements
  }

  getGameInfo(): GameInfo {
    return (
      this.library.getGameInfo(this.id) ??
      missingGameInfo(this.id, 'gog', LogPrefix.Gog)
    )
  }

  async getSettings(): Promise<GameSettings> {
    return getAppSettings(this.id)
  }

  async importGame(folderPath: string): Promise<ExecResult> {
    const res = await this.library.runRunnerCommand(['import', folderPath], {
      abortId: this.id,
      logMessagePrefix: `Importing ${this.id}`
    })

    if (res.abort) {
      return res
    }

    if (res.error) {
      logError([`Failed to import ${this.id}:`, res.error], LogPrefix.Gog)
      return res
    }

    try {
      await this.library.importGame(JSON.parse(res.stdout), folderPath)
      addShortcuts(this)

      if (isLinux && this.isNative()) {
        this.useDefaultSteamRuntime()
      }
    } catch (error) {
      logError([`Failed to import ${this.id}:`, error], LogPrefix.Gog)
    }

    return res
  }

  onInstallOrUpdateOutput(action: 'installing' | 'updating', data: string) {
    this.progress.read(action, data, () => this.getGameInfo().title)
  }

  /** Downloads, updates or repairs the game with gogdl */
  private async download(
    action: 'install' | 'update' | 'repair',
    options: {
      platform: InstallPlatform
      path: string
      /** `undefined` leaves the choice to gogdl */
      dlcs?: string[]
      withDlcs?: boolean
      language?: string
      build?: string
      branch?: string
    }
  ) {
    const { platform, path, dlcs, language, build, branch } = options
    const withDlcs = options.withDlcs ?? !!dlcs?.length
    const { maxWorkers } = GlobalConfig.get().getSettings()
    const password = privateBranchesStore.get(this.id, '')

    const res = await this.library.runRunnerCommand(
      [
        action === 'install' ? 'download' : action,
        this.id,
        '--platform',
        platform,
        '--path',
        path,
        '--support',
        join(gogSupportPath, this.id),
        withDlcs ? '--with-dlcs' : '--skip-dlcs',
        ...(dlcs?.length ? ['--dlcs', dlcs.join(',')] : []),
        ...installLanguageArgs(language),
        ...(build ? ['--build', build] : []),
        ...(branch ? ['--branch', branch] : []),
        ...(maxWorkers ? ['--max-workers', `${maxWorkers}`] : []),
        ...(password ? ['--password', password] : [])
      ],
      {
        abortId: this.id,
        logWriters: [await createGameLogWriter(this.id, 'gog', action)],
        onOutput: (data) => {
          if (action === 'repair') return
          this.onInstallOrUpdateOutput(
            action === 'install' ? 'installing' : 'updating',
            data
          )
        },
        logMessagePrefix: `Running ${action} of ${this.id}`
      }
    )
    if (res.error && !res.abort) {
      logError([`Failed to ${action} ${this.id}:`, res.error], LogPrefix.Gog)
    }
    return res
  }

  async install({
    path,
    installDlcs,
    platformToInstall,
    installLanguage,
    build,
    branch
  }: InstallArgs): Promise<InstallResult> {
    if (branch === 'null') branch = undefined

    if (!(await GOGUser.getCredentials())) {
      logError(
        ['Failed to install', `${this.id}:`, 'No credentials'],
        LogPrefix.Gog
      )
      return { status: 'error' }
    }

    const platform =
      platformToInstall === 'Mac'
        ? 'osx'
        : (platformToInstall.toLowerCase() as GogInstallPlatform)

    const res = await this.download('install', {
      platform,
      path,
      dlcs: installDlcs,
      language: installLanguage,
      build,
      branch
    })
    if (res.abort) return { status: 'abort' }
    if (res.error) return { status: 'error', error: res.error }

    // Installation succeded
    // Save new game info to installed games store
    const installInfo = await this.library.getInstallInfo(this.id, platform, {
      branch,
      build
    })
    const gameInfo = this.getGameInfo()
    if (!installInfo || !gameInfo.folder_name) {
      logError('No install info or folder in GOG install', LogPrefix.Gog)
      return { status: 'error' }
    }

    const isLinuxNative = platform === 'linux'
    const linuxInstaller = isLinuxNative
      ? await this.library.getLinuxInstallerInfo(this.id)
      : undefined
    const install_path = join(path, gameInfo.folder_name)
    const sizeOnDisk = await getPathDiskSize(install_path)

    const installedData: InstalledInfo = {
      platform,
      executable: '',
      install_path,
      install_size: getFileSize(sizeOnDisk),
      install_size_bytes: sizeOnDisk,
      is_dlc: false,
      version: linuxInstaller?.version ?? installInfo.game.version,
      appName: this.id,
      installedDLCs: installDlcs,
      language: installLanguage,
      versionEtag: isLinuxNative ? '' : installInfo.manifest.versionEtag,
      buildId: isLinuxNative ? '' : installInfo.game.buildId,
      branch,
      pinnedVersion: !!build
    }
    this.saveInstalled(installedData)
    gameInfo.is_installed = true
    gameInfo.install = installedData

    if (isWindows) {
      logInfo(
        'Windows os, running setup instructions on install',
        LogPrefix.Gog
      )
      await setup(this.id, installedData).catch((error) =>
        logWarning(
          [
            `Failed to run setup instructions on install for ${gameInfo.title}`,
            'Error:',
            error
          ],
          LogPrefix.Gog
        )
      )
    } else if (isLinuxNative) {
      this.useDefaultSteamRuntime()
      await this.runLinuxInstaller(install_path)
    }
    addShortcuts(this)
    return { status: 'done' }
  }

  /** Writes what is installed of this game to disk, nothing removes it */
  private saveInstalled(installed?: InstalledInfo) {
    const others = installedGamesStore
      .get('installed', [])
      .filter(({ appName }) => appName !== this.id)
    installedGamesStore.set(
      'installed',
      installed ? [...others, installed] : others
    )
    this.library.refreshInstalled()
  }

  private showUninstalled() {
    const gameInfo = this.getGameInfo()
    gameInfo.is_installed = false
    gameInfo.install = { is_dlc: false }
    sendFrontendMessage('pushGameToLibrary', gameInfo)
  }

  /** The setup of a Windows game needs Windows or an existing Wine prefix */
  private async canRunSetup() {
    return (
      this.getGameInfo().install.platform === 'windows' &&
      (isWindows || existsSync((await this.getSettings()).winePrefix))
    )
  }

  isNative(): boolean {
    const { platform } = this.getGameInfo().install
    return (
      isWindows ||
      (isMac && platform === 'osx') ||
      (isLinux && platform === 'linux')
    )
  }

  private useDefaultSteamRuntime() {
    const globalConfig = GlobalConfig.get()
    GameConfig.get(this.id).setSetting(
      'steamRuntime',
      globalConfig.hasSetting('defaultSteamRuntime')
        ? globalConfig.getSettings().defaultSteamRuntime
        : 'umu-scout'
    )
  }

  private async runLinuxInstaller(installPath: string) {
    const installer = join(installPath, 'support/postinst.sh')
    if (!existsSync(installer)) return
    logInfo(`Running ${installer}`, LogPrefix.Gog)
    await spawnAsync(installer, []).catch((err) =>
      logError(
        `Failed to run linux installer: ${installer} - ${err}`,
        LogPrefix.Gog
      )
    )
  }

  async launch(
    logWriter: LogWriter,
    launchArguments?: LaunchOption,
    args: string[] = []
  ): Promise<boolean> {
    const gameSettings = await this.getSettings()
    const gameInfo = this.getGameInfo()

    const { install_path, platform, cyberpunk } = gameInfo.install
    if (!install_path || !platform) return false

    if (!existsSync(install_path)) {
      errorHandler('appears to be deleted', this.id, 'gog')
      return false
    }

    const prepared = await prepareStoreLaunch(this, this.id, 'gog', logWriter)
    if (!prepared) return false
    const { rpcClient, env, wrappers, isNative } = prepared

    let wineFlag: string[] = []
    if (!isNative) {
      wineFlag = await getWineFlagsArray(gameSettings, shlex.join(wrappers))
    } else if (wrappers.length) {
      wineFlag = ['--wrapper', shlex.join(wrappers)]
    }

    const commandParts = [
      'launch',
      install_path,
      ...overrideExeArgs(launchArguments, gameSettings),
      cyberpunk?.modsEnabled ? REDMOD_ID : this.id,
      ...wineFlag,
      '--platform',
      platform.toLowerCase(),
      ...shlex.split(launchParameters(launchArguments)),
      ...shlex.split(gameSettings.launcherArgs ?? ''),
      ...args
    ]

    if (cyberpunk?.modsEnabled) {
      const startFolder = join(install_path, 'tools', 'redmod', 'bin')

      if (existsSync(startFolder)) {
        const availableMods = await this.library.getCyberpunkMods()
        let mods = cyberpunk.modsToLoad.filter((mod) =>
          availableMods.includes(mod)
        )
        if (!cyberpunk.modsToLoad.length && availableMods.length) {
          logWarning(
            'No mods selected to load, loading all in alphabetic order'
          )
          mods = availableMods
        }

        const redModCommand = [
          'redMod.exe',
          'deploy',
          '-reportProgress',
          '-root',
          isWindows
            ? install_path
            : await getWinePath({
                path: install_path,
                variant: 'win',
                gameSettings
              }),
          ...mods.flatMap((mod) => ['-mod', mod])
        ]

        const [bin, ...redModArgs] = redModCommand
        const { stdout, stderr, code } = isWindows
          ? await spawnAsync(bin, redModArgs, { cwd: startFolder })
          : await runWineCommand({
              commandParts: redModCommand,
              wait: true,
              gameSettings,
              gameInstallPath: install_path,
              startFolder
            })
        logInfo(stdout, { prefix: LogPrefix.Gog })
        logWriter.writeString(
          `\nMods deploy log:\n${stdout}\n\n${stderr}\n\n\n`
        )
        if (code && !`${stdout}${stderr}`.includes('deploy has succeeded')) {
          showDialogBoxModalAuto({
            title: 'Mod deploy failed',
            message: `Following logs are also available in game log\n\nredMod log:\n ${stdout}\n\n\n${stderr}`,
            type: 'ERROR'
          })
          launchCleanup(rpcClient)
          return true
        }
        commandParts.push('--prefer-task', '0')
      } else {
        logError(['Unable to start modded game'], { prefix: LogPrefix.Gog })
      }
    }

    sendGameStatusUpdate({ appName: this.id, runner: 'gog', status: 'playing' })
    const comet = this.startComet()
    const programs = await getGamePrograms(this)

    const { error, abort } = await this.library.runRunnerCommand(commandParts, {
      abortId: this.id,
      env,
      logMessagePrefix: `Launching ${gameInfo.title}`,
      logWriters: [logWriter],
      programs
    })

    // It also ends by itself, some time after the game
    if (comet && (programs || !isWindows)) {
      logInfo(`Killing Comet!`, LogPrefix.Gog)
      comet.kill()
    }
    launchCleanup(rpcClient)
    // There may be new ones, they are kept when they can't be asked for again
    if (isOnline()) achievementStore.delete(this.id)

    if (abort) {
      return true
    }

    if (error) {
      logError(['Error launching game:', error], LogPrefix.Gog)
    }

    return !error
  }

  /** Stands in for GOG Galaxy: achievements and multiplayer */
  private startComet() {
    const username = configStore.get_nodefault('userData')?.username
    const { experimentalFeatures } = GlobalConfig.get().getSettings()
    if (!username || experimentalFeatures?.cometSupport === false) return

    logInfo(`Launching Comet!`, LogPrefix.Gog)
    const { dir, bin } = getCometBin()
    const comet = spawn(
      join(dir, bin),
      ['--from-heroic', '--username', username, '--quit'],
      { windowsHide: true }
    )
    // The game runs without it, only achievements are missing then
    comet.on('error', (error) =>
      logError(['Unable to run Comet:', error], LogPrefix.Gog)
    )
    const logWriter = getRunnerLogWriter('comet')
    for (const stream of [comet.stdout, comet.stderr]) {
      stream.setEncoding('utf-8')
      stream.on('data', (data: string) => logWriter.writeString(data))
    }
    return comet
  }

  async moveInstall(newInstallPath: string): Promise<InstallResult> {
    const result = await moveStoreGame(newInstallPath, this.getGameInfo())
    if (result.status === 'done' && (await this.canRunSetup())) {
      await setup(this.id, undefined, false)
    }
    return result
  }

  /*
   * This proces verifies and repairs game files
   * verification step doesn't have progress, but download does
   */
  async repair(): Promise<ExecResult> {
    if (!(await GOGUser.getCredentials())) {
      return execFailure('Unable to repair game, no credentials')
    }
    // Most of the data provided here is discarded and read from manifest instead
    const { install } = this.getGameInfo()
    return this.download('repair', {
      platform: install.platform!,
      path: install.install_path!,
      withDlcs: install.installedWithDLCs || !!install.installedDLCs?.length,
      language: install.language || 'en-US',
      build: install.buildId
    })
  }

  async syncSaves(
    arg: string,
    path: string,
    gogSaves?: GOGCloudSavesLocation[],
    promptOnConflict = true
  ): Promise<CloudSyncResult> {
    const result: CloudSyncResult = {
      appName: this.id,
      runner: 'gog',
      state: 'failed',
      output: ''
    }
    const fail = (output: string, reason: CloudSyncReason) => ({
      ...result,
      reason,
      output
    })

    if (!gogSaves?.length) {
      return fail('No save locations configured for this game', 'no-path')
    }
    if (!(await GOGUser.getCredentials())) {
      return fail('Unable to sync saves, no credentials', 'provider-error')
    }

    const { title, install } = this.getGameInfo()
    if (!install.platform) {
      return fail('Unable to sync saves, game info not found', 'provider-error')
    }

    const backUp = (force?: boolean) =>
      backupSaves({
        appName: this.id,
        title,
        locations: gogSaves
          .map(({ location }) => location)
          .filter((location) => isAbsolute(location)),
        force
      })

    const isDownload = arg === '--skip-upload' || arg === '--force-download'
    if (isDownload && !backUp(true)) {
      return fail(
        'Could not back up the current saves, aborting the download to protect them',
        'provider-error'
      )
    }

    const counts = { local: 0, cloud: 0, deletedLocal: 0, deletedCloud: 0 }
    let output = ''
    let state: CloudSyncState = 'ok'
    let reason: CloudSyncReason | undefined

    for (const location of gogSaves) {
      if (!isAbsolute(location.location)) {
        const message = `Not syncing "${location.name}": "${location.location}" is not an absolute path`
        logError(message, LogPrefix.Gog)
        output += `${message}\n`
        if (state !== 'conflicts') {
          state = 'failed'
          reason ??= 'no-path'
        }
        continue
      }

      const commandParts = [
        'save-sync',
        location.location,
        this.id,
        '--os',
        install.platform,
        '--ts',
        syncStore.get(`${this.id}.${location.name}`, '0'),
        '--name',
        location.name,
        arg
      ]

      logInfo([`Syncing saves for ${title}`], LogPrefix.Gog)

      const res = await this.library.runRunnerCommand(commandParts, {
        abortId: this.id,
        logMessagePrefix: `Syncing saves for ${title}`,
        onOutput: (chunk) => (output += chunk)
      })

      if (res.error) {
        logError(
          ['Failed to sync saves for', `${this.id}`, `${res.error}`],
          LogPrefix.Gog
        )
      }

      const parsed = parseGogdlOutput(res.stdout, res.stderr)

      if (parsed.timestamp) {
        syncStore.set(`${this.id}.${location.name}`, parsed.timestamp)
      }

      for (const kind of Object.keys(counts) as (keyof typeof counts)[]) {
        counts[kind] += parsed.counts?.[kind] ?? 0
      }

      if (parsed.state === 'conflicts') {
        state = 'conflicts'
        reason = 'conflict'
      } else if (parsed.state === 'failed' && state !== 'conflicts') {
        state = 'failed'
        reason ??= parsed.reason
      } else if (
        (parsed.state === 'incomplete' || parsed.state === 'unknown') &&
        state === 'ok'
      ) {
        state = 'incomplete'
      }
    }

    if (state === 'conflicts' && promptOnConflict) {
      const forcedArg = await promptGogSaveConflict(title)
      if (forcedArg) {
        logInfo(
          ['Resolving save conflict for', title, 'with', forcedArg],
          LogPrefix.Gog
        )
        return this.syncSaves(forcedArg, path, gogSaves, false)
      }
      logInfo(['Save conflict for', title, 'left unresolved'], LogPrefix.Gog)
    }

    if (state !== 'failed') backUp()

    return { ...result, state, reason, counts, output }
  }

  async uninstall({ shouldRemovePrefix }: RemoveArgs): Promise<ExecResult> {
    const object = installedGamesStore
      .get('installed', [])
      .find(({ appName }) => appName === this.id)
    if (!object) throw Error("Game isn't installed")

    logInfo(['Removing', object.install_path], LogPrefix.Gog)
    const uninstallerPath = join(object.install_path, 'unins000.exe')

    if (existsSync(uninstallerPath)) {
      logInfo(['Executing uninstall command', uninstallerPath], LogPrefix.Gog)
      if (isWindows) {
        await startWindowsProcess(
          uninstallerPath,
          ['/verysilent', `/dir=${object.install_path}`],
          { asAdmin: true }
        )
      } else {
        const gameSettings = await this.getSettings()
        if (existsSync(gameSettings.winePrefix) && !shouldRemovePrefix) {
          await runWineCommand({
            gameSettings,
            commandParts: [uninstallerPath, ...uninstallArgs(this.id)],
            wait: true
          })
        }
      }
    }
    for (const path of [
      object.install_path,
      // gogdl would try to patch the not installed game
      join(gogdlConfigPath, 'manifests', this.id),
      join(gogSupportPath, this.id)
    ]) {
      await removeAll(path)
    }
    this.saveInstalled()
    await removeShortcuts(this)
    syncStore.delete(this.id)
    await removeNonSteamGame(this)
    this.showUninstalled()
    return { stdout: '', stderr: '' }
  }

  async update(
    changes: {
      build?: string
      /** 'null' is the main branch, `undefined` keeps the current one */
      branch?: string
      language?: string
      dlcs?: string[]
      dependencies?: string[]
    } = {}
  ): Promise<InstallResult> {
    // TODO: Implement GOG redist as a subclass of GOGGame & move this logic to it
    if (this.id === 'gog-redist') {
      const required = await getRequiredRedistList()
      return updateRedist([
        ...new Set([...required, ...(changes.dependencies ?? [])])
      ])
    }

    const gameInfo = this.getGameInfo()
    const { platform, install_path } = gameInfo.install
    const installed = installedGamesStore
      .get('installed', [])
      .find(({ appName }) => appName === this.id)
    if (
      !installed ||
      !platform ||
      !install_path ||
      !(await GOGUser.getCredentials())
    ) {
      return { status: 'error' }
    }

    const { build } = changes
    const dlcs = changes.dlcs ?? installed.installedDLCs
    const language = changes.language || installed.language || 'en-US'
    const branch =
      changes.branch === 'null'
        ? undefined
        : (changes.branch ?? installed.branch)

    if (changes.dlcs) {
      await this.uninstallDlcs(
        (installed.installedDLCs ?? []).filter((dlc) => !dlcs?.includes(dlc))
      )
    }

    const res = await this.download('update', {
      platform,
      path: install_path,
      dlcs,
      withDlcs:
        !!dlcs?.length || (!changes.dlcs && !!installed.installedWithDLCs),
      language,
      build,
      branch
    })
    if (res.abort) return { status: 'abort' }
    if (res.error) return { status: 'error', error: res.error }

    if (platform === 'linux') {
      const installer = await this.library.getLinuxInstallerInfo(this.id)
      if (!installer) return { status: 'error' }
      installed.version = installer.version
    } else {
      const installInfo = await this.library.getInstallInfo(this.id, platform, {
        branch,
        build
      })
      if (!installInfo) return { status: 'error' }
      // TODO: use installInfo.game.builds
      const { etag } = await this.library.getMetaResponse(
        { ...installed, branch },
        installInfo.manifest.versionEtag
      )
      installed.buildId = installInfo.game.buildId
      installed.version = installInfo.game.version
      installed.branch = branch
      installed.language = language
      installed.versionEtag = etag
    }
    installed.installedDLCs = dlcs
    installed.install_size_bytes = await getPathDiskSize(install_path)
    installed.install_size = getFileSize(installed.install_size_bytes)
    this.saveInstalled(installed)

    // Only possible with an existing prefix outside of Windows
    if (await this.canRunSetup()) await setup(this.id, installed, false)
    else if (platform === 'linux') await this.runLinuxInstaller(install_path)

    gameInfo.install = installed
    sendFrontendMessage('pushGameToLibrary', gameInfo)
    return { status: 'done' }
  }

  /** Runs the uninstallers of DLCs, which are listed in `unins000.ini` etc. */
  private async uninstallDlcs(dlcs: string[]) {
    if (!dlcs.length || !(await this.canRunSetup())) return
    const installPath = this.getGameInfo().install.install_path!

    for (const file of await readdir(installPath)) {
      if (!/unins\d{3}\.ini/.test(file)) continue
      const { InstallSettings } = ini.parse(
        await readFile(join(installPath, file), 'utf8')
      )
      const productId = InstallSettings?.productID
      if (!dlcs.includes(productId)) continue

      const uninstaller = join(installPath, file.replace('ini', 'exe'))
      const args = uninstallArgs(productId)
      if (isWindows) {
        await startWindowsProcess(uninstaller, args, {
          asAdmin: true,
          cwd: installPath
        })
      } else {
        await runWineCommand({
          gameSettings: await this.getSettings(),
          protonVerb: 'run',
          commandParts: [uninstaller, ...args],
          startFolder: installPath
        })
      }
    }
  }

  async forceUninstall(): Promise<void> {
    this.saveInstalled()
    this.showUninstalled()
  }

  // GOGDL now handles the signal, this is no longer needed
  async stop(stopWine = true): Promise<void> {
    if (stopWine && !this.isNative()) {
      await shutdownWine(await this.getSettings())
    }
  }

  async isGameAvailable(): Promise<boolean> {
    return isInstalledOnDisk(this.getGameInfo())
  }

  async updateGOGPlaytime(startPlayingDate: Date, finishedPlayingDate: Date) {
    // Let server know about new session
    const sessionDate = Math.floor(startPlayingDate.getTime() / 1000) // In seconds
    const time = Math.floor(
      (finishedPlayingDate.getTime() - startPlayingDate.getTime()) / 1000 / 60
    ) // In minutes

    // It makes no sense to post 0 minutes of playtime
    if (time < 1) {
      return
    }

    const session = { session_date: sessionDate, time, appName: this.id }
    const queueSession = (userId: string) =>
      playtimeSyncQueue.set(userId, [
        ...playtimeSyncQueue.get(userId, []),
        session
      ])
    const credentials = await GOGUser.getCredentials()

    if (!credentials) {
      logWarning(['Unable to post session, credentials not present'], {
        prefix: LogPrefix.Gog
      })
      return
    }

    if (!isOnline()) {
      logWarning(['App offline, unable to post new session at this time'], {
        prefix: LogPrefix.Gog
      })
      queueSession(credentials.user_id)
      runOnceWhenOnline(() => this.library.syncQueuedPlaytime())
      return
    }

    if (!(await this.library.postPlaytimeSession(session))) {
      queueSession(credentials.user_id)
      return
    }

    logInfo('Posted session to gameplay.gog.com', { prefix: LogPrefix.Gog })
  }

  async getGOGPlaytime(): Promise<number | undefined> {
    if (!isOnline()) {
      return
    }
    const credentials = await GOGUser.getCredentials()

    if (!credentials) {
      return
    }
    const response = await axiosClient
      .get(
        `https://gameplay.gog.com/games/${this.id}/users/${credentials.user_id}/sessions`,
        {
          headers: {
            Authorization: `Bearer ${credentials.access_token}`
          }
        }
      )
      .catch((error) => {
        logWarning(
          ['Failed attempt to get playtime of', this.id, summarizeError(error)],
          LogPrefix.Gog
        )
        return null
      })

    return response?.data?.time_sum
  }

  getBranchPassword(): string {
    return privateBranchesStore.get(this.id, '')
  }

  setBranchPassword(password: string): void {
    privateBranchesStore.set(this.id, password)
  }
}
