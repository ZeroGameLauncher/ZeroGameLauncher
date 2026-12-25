import {
  ExecResult,
  GameSettings,
  Runner,
  Tool,
  WineCommandArgs
} from 'common/types'

import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  rmSync
} from 'graceful-fs'

import { spawn } from 'child_process'
import {
  axiosClient,
  downloadFile,
  execAsync,
  extractFiles,
  getWineFromProton
} from '../utils'
import { execOptions } from 'backend/constants/others'
import { logError, logInfo, LogPrefix, logWarning } from 'backend/logger'
import i18next from 'i18next'
import { dirname, join } from 'path'
import { isOnline } from '../online_monitor'
import { showDialogBoxModalAuto } from '../dialog'
import {
  runWineCommand,
  setupEnvVars,
  setupWineEnvVars,
  validWine
} from '../launcher'
import { chmod, copyFile, readFile, stat, writeFile } from 'fs/promises'
import {
  any_gpu_supports_version,
  get_nvngx_path,
  get_vulkan_instance_version
} from '../utils/vulkan'
import { lt as semverLt } from 'semver'
import { createAbortController } from '../utils/aborthandler'
import { libraryManagerMap } from '../storeManagers'
import { sendFrontendMessage } from '../ipc'
import { getUmuPath, isUmuSupported } from 'backend/utils/compatibility_layers'
import { summarizeError } from 'backend/utils/text'
import { toolsPath, userHome } from 'backend/constants/paths'
import {
  isIntelMac,
  isLinux,
  isMac,
  isWindows
} from 'backend/constants/environment'
import './dxmt'
import { Game } from '../../common/types/game_manager'
import { steamToolPrefix } from 'backend/storeManagers/steam/launch_options'

type ReleasesResponse = {
  assets: {
    name: string
    browser_download_url: string
  }[]
}

/** The version in the first line of a file, empty if there is none */
export const readVersion = (file: string) =>
  existsSync(file) ? readFileSync(file, 'utf-8').split('\n')[0] : ''

export async function installOrUpdateTool(tool: Tool) {
  if (tool.os !== process.platform) return

  const {
    data: { assets }
  } = await axiosClient.get<ReleasesResponse>(tool.url)

  let asset = assets[0]
  if (tool.name === 'dxvk-macOS' && asset.name.includes('-builtin')) {
    // Do not use -builtin asset for dxvk macos
    // TODO: implement proper use of the -builtin using the WINEDLLPATH_PREPEND
    // env variable, check https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/pull/5342#issuecomment-3936553327
    // for more details
    asset = assets.find((asset) => asset.name.endsWith('repack.tar.gz'))!
  }
  const { name, browser_download_url: downloadUrl } = asset

  const latestVersion = name.replace(/\.tar\.[gx]z/, '')
  const toolFolder = join(toolsPath, tool.name)
  const archive = join(toolFolder, name)
  const versionFile = join(toolFolder, `latest_${tool.name}`)
  const extractDestination = join(toolFolder, latestVersion)

  if (
    readVersion(versionFile) === latestVersion &&
    existsSync(extractDestination)
  ) {
    return
  }

  mkdirSync(extractDestination, { recursive: true })

  logInfo([`Updating ${tool.name} to:`, latestVersion], LogPrefix.ToolInstaller)

  try {
    await downloadFile({
      url: downloadUrl,
      dest: archive,
      abortSignal: createAbortController(tool.name).signal
    })
  } catch (error) {
    logWarning(
      [`Error when downloading ${tool.name}`, error],
      LogPrefix.ToolInstaller
    )

    // Would look like a finished installation
    rmSync(extractDestination, { recursive: true, force: true })
    showDialogBoxModalAuto({
      title: i18next.t(
        tool.name === 'dxmt' ? 'box.error.dxmt.title' : 'box.error.dxvk.title'
      ),
      message: i18next.t(
        tool.name === 'dxmt'
          ? 'box.error.dxmt.message'
          : 'box.error.dxvk.message'
      ),
      type: 'ERROR'
    })
    return
  }

  logInfo(`Downloaded ${tool.name}, extracting...`, LogPrefix.ToolInstaller)

  const { error } = await extractFiles({
    path: archive,
    destination: extractDestination,
    strip: tool.strip ?? 1
  })
  rmSync(archive)

  if (!error) {
    writeFileSync(versionFile, latestVersion)
    logInfo(`${tool.name} updated!`, LogPrefix.ToolInstaller)
  }
}

const setDllOverride = async (
  gameSettings: GameSettings,
  dll: string,
  action: 'add' | 'delete'
) =>
  runWineCommand({
    gameSettings,
    commandParts: [
      'reg',
      action,
      'HKEY_CURRENT_USER\\Software\\Wine\\DllOverrides',
      '/v',
      // it fails with the .dll extension
      dll.replace('.dll', ''),
      ...(action === 'add' ? ['/d', 'native,builtin'] : []),
      '/f'
    ],
    wait: true,
    protonVerb: 'run'
  })

export const DXVK = {
  getLatest: async () => {
    if (isWindows) return
    if (!isOnline()) {
      logWarning(
        'App offline, skipping possible DXVK update.',
        LogPrefix.ToolInstaller
      )
      return
    }

    const tools: Tool[] = [
      {
        name: 'vkd3d',
        url: getVkd3dUrl(),
        os: 'linux'
      },
      {
        name: 'dxvk',
        url: getDxvkUrl(),
        os: 'linux'
      },
      {
        name: 'dxvk-nvapi',
        url: 'https://api.github.com/repos/jp7677/dxvk-nvapi/releases/latest',
        os: 'linux',
        strip: 0
      },
      {
        name: 'dxvk-macOS',
        // url: 'https://api.github.com/repos/Gcenx/DXVK-macOS/releases/latest',
        // TODO: go back to using latest once we implement the WINEDLLPATH_PREPEND
        // env variable for dxvk-macos and dxmt
        url: 'https://api.github.com/repos/Gcenx/DXVK-macOS/releases/tags/v1.10.3-20230507-repack',
        os: 'darwin'
      }
    ]

    await Promise.all(
      tools.map((tool) =>
        installOrUpdateTool(tool).catch((error) => {
          // A blocked or rate limited GitHub API must not break the other
          // tools, nor surface as an unhandled rejection.
          logWarning(
            `Could not update ${tool.name}: ${summarizeError(error)}`,
            LogPrefix.ToolInstaller
          )
        })
      )
    )
  },

  installRemove: async (
    gameSettings: GameSettings,
    tool: 'dxvk' | 'dxvk-nvapi' | 'vkd3d' | 'dxvk-macOS',
    action: 'backup' | 'restore'
  ): Promise<boolean> => {
    if (gameSettings.wineVersion.bin.includes('toolkit')) {
      // we don't want to install dxvk on the toolkit prefix since it breaks Apple's implementation
      logWarning(
        'Skipping DXVK install on Game Porting Toolkit prefix!',
        LogPrefix.ToolInstaller
      )
      return true
    }

    if (isMac && gameSettings.wineVersion.name.endsWith('-DXMT')) {
      // we don't want to install dxvk if we use DXMT
      logWarning(
        'Skipping DXVK install on Wine Staging with DXMT!',
        LogPrefix.ToolInstaller
      )
      return true
    }

    if (isMac && tool !== 'dxvk') return true

    const winePrefix = gameSettings.winePrefix.replace(/^~/, userHome)
    if (!existsSync(join(winePrefix, '.update-timestamp'))) {
      logWarning(
        'DXVK cannot be installed on a Proton or a invalid prefix!',
        LogPrefix.ToolInstaller
      )
      // will return true anyway because otherwise the toggle will be stuck and the prefix might just not be crated yet.
      return true
    }

    if (isMac) tool = 'dxvk-macOS'
    const toolFolder = join(toolsPath, tool)
    const latestFile = join(toolFolder, `latest_${tool}`)
    if (!existsSync(latestFile)) {
      logWarning(`${tool} not found!`, LogPrefix.ToolInstaller)
      await DXVK.getLatest()
    }
    const version = readVersion(latestFile)
    if (!version) return false

    const windows = join(winePrefix, 'drive_c', 'windows')
    const is64bitPrefix = existsSync(join(windows, 'syswow64'))
    if (!is64bitPrefix) {
      logWarning('32-bit prefix detected!', LogPrefix.ToolInstaller)
    }
    const folder32 = tool === 'vkd3d' ? 'x86' : 'x32'
    const folders = is64bitPrefix
      ? [
          ['x64', 'system32'],
          [folder32, 'syswow64']
        ]
      : [[folder32, 'system32']]
    const dlls = folders.flatMap(([folder, target]) =>
      readdirSync(join(toolFolder, version, folder)).map((dll) => ({
        dll,
        source: join(toolFolder, version, folder, dll),
        target: join(windows, target, dll)
      }))
    )
    const dllNames = new Set(dlls.map(({ dll }) => dll))
    const installedFile = join(winePrefix, `current_${tool}`)

    if (action === 'restore') {
      logInfo(`Removing ${tool}`, LogPrefix.ToolInstaller)
      rmSync(installedFile, { force: true })
      dllNames.forEach(
        (dll) => void setDllOverride(gameSettings, dll, 'delete')
      )
      dlls.forEach(({ target }) => {
        try {
          rmSync(target)
        } catch (err) {
          logError([`Error removing ${target}`, err], LogPrefix.ToolInstaller)
        }
      })

      logInfo('Restoring Wine stock DLLs', LogPrefix.ToolInstaller)
      await runWineCommand({
        gameSettings,
        commandParts: ['wineboot', '-u'],
        wait: true,
        protonVerb: 'run'
      })
      return true
    }

    if (readVersion(installedFile) === version) {
      logInfo(`${tool} already installed!`, LogPrefix.ToolInstaller)
      return true
    }

    logInfo([`installing ${tool} on...`, winePrefix], LogPrefix.ToolInstaller)
    try {
      await Promise.all(
        dlls.map(({ source, target }) => copyFile(source, target))
      )
      dllNames.forEach((dll) => void setDllOverride(gameSettings, dll, 'add'))
      if (tool === 'dxvk-nvapi') {
        await installDlss(gameSettings, join(windows, 'system32'))
      }
      writeFileSync(installedFile, version)
      return true
    } catch (err) {
      logError([`Error when installing ${tool}`, err], LogPrefix.ToolInstaller)
      return false
    }
  }
}

/** Copies the files of the Nvidia driver which DLSS needs into the prefix */
async function installDlss(gameSettings: GameSettings, system32: string) {
  try {
    const driverFolder = get_nvngx_path()
    if (!driverFolder) {
      logWarning('Could not find nvngx.dll for DLSS!', LogPrefix.ToolInstaller)
      return
    }
    await Promise.all(
      ['nvngx.dll', '_nvngx.dll'].map((dll) =>
        copyFile(join(driverFolder, 'nvidia/wine', dll), join(system32, dll))
      )
    )
    await runWineCommand({
      gameSettings,
      commandParts: [
        'reg',
        'add',
        'HKEY_LOCAL_MACHINE\\SOFTWARE\\NVIDIA Corporation\\Global\\NGXCore',
        '/v',
        'FullPath',
        '/d',
        'C:\\windows\\system32',
        '/f'
      ],
      wait: true,
      protonVerb: 'run'
    })
  } catch (err) {
    logError(['Error when installing nvngx.dll', err], LogPrefix.ToolInstaller)
  }
}

let installingComponent = ''
export const Winetricks = {
  download: async () => {
    if (isWindows || !isOnline()) return

    const path = `${toolsPath}/winetricks`
    try {
      const lastDownload = await stat(path).catch(() => null)
      const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
      if (!lastDownload || lastDownload.mtimeMs < oneWeekAgo) {
        logInfo('Downloading Winetricks', LogPrefix.WineTricks)
        const { data } = await axiosClient.get<string>(
          'https://raw.githubusercontent.com/Winetricks/winetricks/master/src/winetricks',
          { responseType: 'text' }
        )
        await writeFile(path, data)
      }
      await chmod(path, 0o755)
    } catch (error) {
      logWarning(['Error Downloading Winetricks', error], LogPrefix.WineTricks)
    }
  },
  runWithArgs: async (
    runner: Runner,
    appName: string,
    args: string[],
    returnOutput = false
  ) => {
    const gameSettings = await getToolSettings(
      libraryManagerMap[runner].getGame(appName)
    )

    if (!(await validWine(gameSettings.wineVersion))) return

    let winetricks = `${toolsPath}/winetricks`
    const gui = args.includes('--gui')

    if (!existsSync(winetricks)) await Winetricks.download()

    if (await isUmuSupported(gameSettings)) {
      winetricks = await getUmuPath()

      // Umu has its own way to say these
      args = args.filter((arg) => arg !== '-q' && arg !== '--gui')
      args.unshift(gui ? '' : 'winetricks')
    }

    const { winePrefix, wineVersion: alwaysWine_wineVersion } =
      await getWineFromProton(gameSettings)
    return new Promise<string[]>((resolve) => {
      const wineBin = alwaysWine_wineVersion.bin
      // We have to run Winetricks with an actual `wine` binary, meaning we
      // might need to set some environment variables differently than normal
      // (e.g. `WINEESYNC=1` vs `PROTON_NO_ESYNC=0`).
      // These settings will be a copy of the normal game settings, but with
      // their wineVersion set to one always of the type `wine`
      const settingsWithWineVersion = {
        ...gameSettings,
        wineVersion: alwaysWine_wineVersion
      }

      const winepath = dirname(wineBin)

      const linuxEnvs = {
        ...process.env,
        ...setupEnvVars(settingsWithWineVersion),
        ...setupWineEnvVars(settingsWithWineVersion, appName),
        WINEPREFIX: winePrefix,
        PATH: `${winepath}:${process.env.PATH}`,
        GAMEID:
          gameSettings.umuGameId?.trim() || (gui ? 'winetricks-gui' : 'umu-0'),
        UMU_RUNTIME_UPDATE: '0'
      }

      const wineServer = join(winepath, 'wineserver')

      const macEnvs = {
        ...process.env,
        // FIXME: Do we want to use `settingsWithWineVersion` here?
        ...setupEnvVars(gameSettings),
        ...setupWineEnvVars(gameSettings, appName),
        WINEPREFIX: winePrefix,
        WINESERVER: wineServer,
        WINE: wineBin,
        WINE64: wineBin,
        PATH: isIntelMac
          ? `/opt/local/bin:/usr/local/bin:${process.env.PATH}`
          : `/opt/local/bin:/opt/homebrew/bin:${process.env.PATH}`
      }

      const envs = isMac ? macEnvs : linuxEnvs

      const executeMessages: string[] = []
      const appendMessage = (message: string) => {
        // Don't send more than 100 messages at once, to keep rendering fast
        if (executeMessages.length >= 100) executeMessages.shift()
        executeMessages.push(message)
      }
      // The interface adds them to the ones it already has
      const sendMessages = () => {
        if (!executeMessages.length) return
        sendFrontendMessage('progressOfWinetricks', {
          messages: executeMessages.splice(0),
          installingComponent
        })
      }
      const sendProgress = setInterval(sendMessages, 1000)

      Winetricks.checkDependencies(envs, appendMessage)

      logInfo(`Running ${winetricks} ${args.join(' ')}`, LogPrefix.WineTricks)

      const child = spawn(winetricks, args, { env: envs })

      let output = ''
      const finish = () => {
        clearInterval(sendProgress)
        sendMessages()
        resolve(output.split('\n').filter(Boolean))
      }

      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (data: string) => {
        if (returnOutput) {
          output += data
        } else {
          appendMessage(data)
          logInfo(data, LogPrefix.WineTricks)
        }
      })

      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (data: string) => {
        logError(data, LogPrefix.WineTricks)
        appendMessage(data)
      })

      child.on('error', (error) => {
        logError(['Winetricks threw Error:', error], LogPrefix.WineTricks)
        showDialogBoxModalAuto({
          title: i18next.t('box.error.winetricks.title'),
          message: i18next.t('box.error.winetricks.message', {
            newLine: '\n',
            error: `${error}`
          }),
          type: 'ERROR'
        })
        finish()
      })

      // What it started may go on writing, but a list has to be complete
      child.on(returnOutput ? 'close' : 'exit', () => {
        finish()
        sendFrontendMessage('progressOfWinetricks', {
          messages: ['Done'],
          installingComponent
        })
      })
    })
  },
  run: async (runner: Runner, appName: string) => {
    await Winetricks.runWithArgs(runner, appName, ['-q', '--gui'])
  },
  listAvailable: async (runner: Runner, appName: string) => {
    const names: string[] = []
    for (const category of ['dlls', 'fonts']) {
      const lines = await Winetricks.runWithArgs(
        runner,
        appName,
        [category, 'list'],
        true
      )
      // The first word of each line is the name of the component
      names.push(...(lines ?? []).map((line) => line.split(' ', 1)[0]))
    }
    return names
  },
  listInstalled: async (game: Game) => {
    const gameSettings = await getToolSettings(game)
    const { winePrefix } = await getWineFromProton(gameSettings)
    const log = await readFile(
      join(winePrefix, 'winetricks.log'),
      'utf8'
    ).catch(() => '')
    return log.split('\n').filter(Boolean)
  },
  install: async (runner: Runner, appName: string, component: string) => {
    sendFrontendMessage('installing-winetricks-component', component)
    try {
      installingComponent = component
      await Winetricks.runWithArgs(runner, appName, ['-q', component])
    } finally {
      installingComponent = ''
      sendFrontendMessage('installing-winetricks-component', '')
    }
  },
  checkDependencies: async (
    envs: Record<string, string>,
    appendMessage: (message: string) => void
  ) => {
    // check if winetricks dependencies are installed
    const dependencies = ['7z', 'cabextract', 'zenity', 'unzip', 'curl']
    const missingDeps: string[] = []
    for (const dependency of dependencies) {
      try {
        await execAsync(`which ${dependency}`, { ...execOptions, env: envs })
      } catch {
        missingDeps.push(dependency)
        const message = `${dependency} not installed! Winetricks might fail to install some packages or even open`
        appendMessage(message)
        logWarning([message], LogPrefix.WineTricks)
      }
    }

    if (missingDeps.length > 0 && isMac) {
      const message = `Check https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/wiki/Using-Heroic-on-a-Mac-computer#winetricks-setup to install the missing dependencies.`
      appendMessage(message)
      logWarning([message], LogPrefix.WineTricks)
    }
  }
}

/**
 * Figures out the right DXVK version to use, taking the user's hardware
 * (specifically their Vulkan support) into account
 */
function getDxvkUrl(): string {
  if (!isLinux) return ''

  if (any_gpu_supports_version([1, 4, 0])) {
    const instance_version = get_vulkan_instance_version()
    if (instance_version && semverLt(instance_version.join('.'), '1.4.0')) {
      logWarning(
        'Vulkan 1.4 is supported by GPUs in this system, but instance version is outdated',
        LogPrefix.ToolInstaller
      )
    }
    return 'https://api.github.com/repos/doitsujin/dxvk/releases/latest'
  }
  if (any_gpu_supports_version([1, 3, 0])) {
    logInfo(
      'The GPU(s) in this system support Vulkan 1.3, falling back to DXVK 2.7.1 for Wine',
      LogPrefix.ToolInstaller
    )
    return 'https://api.github.com/repos/doitsujin/dxvk/releases/tags/v2.7.1'
  }
  if (any_gpu_supports_version([1, 1, 0])) {
    logInfo(
      'The GPU(s) in this system only support Vulkan 1.1/1.2, falling back to DXVK 1.10.3 for Wine, or use DXVK-Sarek with proton-cachyos',
      LogPrefix.ToolInstaller
    )
    return 'https://api.github.com/repos/doitsujin/dxvk/releases/tags/v1.10.3'
  }
  logWarning(
    'No GPU with Vulkan 1.1 support found, DXVK will not work',
    LogPrefix.ToolInstaller
  )
  // FIXME: We currently lack a "Don't download at all" option here, but
  //        that would also need bigger changes in the frontend
  return 'https://api.github.com/repos/doitsujin/dxvk/releases/tags/v1.10.3'
}

/**
 * Figures out the right VKD3D version to use, taking the user's hardware
 * (specifically their Vulkan support) into account
 */
function getVkd3dUrl(): string {
  if (!isLinux) return ''

  if (any_gpu_supports_version([1, 3, 0])) {
    const instance_version = get_vulkan_instance_version()
    if (instance_version && semverLt(instance_version.join('.'), '1.3.0')) {
      // FIXME: How does the instance version matter? Even with 1.2, newer VKD3D seems to work fine
      logWarning(
        'Vulkan 1.3 is supported by GPUs in this system, but instance version is outdated',
        LogPrefix.ToolInstaller
      )
    }
    return 'https://api.github.com/repos/Heroic-Games-Launcher/vkd3d-proton/releases/latest'
  }
  if (any_gpu_supports_version([1, 1, 0])) {
    logInfo(
      'The GPU(s) in this system only support Vulkan 1.1/1.2, falling back to VKD3D 2.6 for Wine, or use DXVK-Sarek with proton-cachyos',
      LogPrefix.ToolInstaller
    )
    return 'https://api.github.com/repos/Heroic-Games-Launcher/vkd3d-proton/releases/tags/v2.6'
  }
  logWarning(
    'No GPU with Vulkan 1.1 support found, VKD3D will not work',
    LogPrefix.ToolInstaller
  )
  // FIXME: We currently lack a "Don't download at all" option here, but
  //        that would also need bigger changes in the frontend
  return 'https://api.github.com/repos/Heroic-Games-Launcher/vkd3d-proton/releases/tags/v2.6'
}

/** Settings with the tool-facing prefix. */
async function getToolSettings(game: Game): Promise<GameSettings> {
  const settings = await game.getSettings()
  const { runner, app_name, install } = game.getGameInfo()
  // Aurelia owns Linux Steam prefixes
  if (runner !== 'steam' || !isLinux) return settings
  const winePrefix = steamToolPrefix(
    settings,
    install.install_path,
    app_name,
    userHome
  )
  return winePrefix ? { ...settings, winePrefix } : settings
}

export async function runWineCommandOnGame(
  runner: Runner,
  appName: string,
  { commandParts, wait = false, protonVerb, startFolder }: WineCommandArgs
): Promise<ExecResult> {
  const game = libraryManagerMap[runner].getGame(appName)
  if (game.isNative()) {
    logError('runWineCommand called on native game!', LogPrefix.Gog)
    return { stdout: '', stderr: '' }
  }
  const { folder_name, install } = game.getGameInfo()
  const gameSettings = await getToolSettings(game)

  return runWineCommand({
    gameSettings,
    installFolderName: folder_name,
    gameInstallPath: install.install_path,
    commandParts,
    wait,
    protonVerb,
    startFolder
  })
}
