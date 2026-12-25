import {
  Runner,
  WineInstallation,
  RpcClient,
  Release,
  GameInfo,
  GameSettings,
  GameStatus,
  type AppSettings,
  type WineManagerStatus
} from 'common/types'
import axios from 'axios'
import https from 'node:https'
import {
  app,
  dialog,
  shell,
  Notification,
  BrowserWindow,
  session
} from 'electron'
import {
  type ChildProcess,
  exec,
  spawn,
  SpawnOptions,
  spawnSync
} from 'child_process'
import {
  existsSync,
  readdirSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync
} from 'graceful-fs'
import { promisify } from 'util'
import i18next, { t } from 'i18next'

import {
  logError,
  logInfo,
  LogPrefix,
  logWarning,
  logDebug
} from 'backend/logger'
import { basename, dirname, join, resolve, sep } from 'path'
import {
  gameInfoStore,
  installStore,
  libraryStore
} from 'backend/storeManagers/legendary/electronStores'
import {
  achievementStore as GOGAchievementStore,
  apiInfoCache as GOGapiInfoCache,
  installInfoStore as GOGinstallInfoStore,
  libraryStore as GOGlibraryStore
} from './storeManagers/gog/electronStores'
import {
  itemsCache as humbleBundleItemsCache,
  libraryStore as humbleBundleLibraryStore
} from './storeManagers/humble_bundle/electronStores'
import gogPresence from './storeManagers/gog/presence'
import { stopAureliaDaemonOnExit } from './storeManagers/steam/aurelia'
import {
  installStore as nileInstallStore,
  libraryStore as nileLibraryStore
} from './storeManagers/nile/electronStores'
import { libraryStore as zoomLibraryStore } from './storeManagers/zoom/electronStores'
import {
  installInfoStore as steamInstallInfoStore,
  libraryStore as steamLibraryStore,
  extraInfoStore as steamExtraInfoStore
} from './storeManagers/steam/electronStores'
import * as fileSize from 'filesize'
import { Client as discordClient } from '@xhayper/discord-rpc'
import { showDialogBoxModalAuto } from './dialog'
import { getMainWindow } from './main_window'
import { sendFrontendMessage } from './ipc'
import { GlobalConfig } from './config'
import { GameConfig } from './game_config'
import { endStoreCommands, validWine, runWineCommand } from './launcher'
import { libraryManagerMap } from 'backend/storeManagers'
import {
  installWineVersion,
  updateWineVersionInfos,
  wineDownloaderInfoStore
} from './wine/manager'
import { readdir, lstat, rename, rm } from 'fs/promises'
import { backendEvents } from './backend_events'
import { wikiGameInfoStore } from './wiki_game_info/electronStore'
import { clearImagesCache } from './images_cache'
import { cleanStorePages } from './store_pages'
import { withTimeout } from './utils/with_timeout'
import EasyDl from 'easydl'

import { deviceNameCache, vendorNameCache } from './utils/systeminfo/gpu'
import { isUmuSupported } from './utils/compatibility_layers'
import { configStore } from './constants/key_value_stores'
import { GITHUB_API } from './constants/others'
import { commit } from 'common/build'
import { REPO_URL, unquotePath } from 'common/utils'
import { isLinux, isMac, isIntelMac, isWindows } from './constants/environment'
import {
  configPath,
  fixAsarPath,
  gamesConfigPath,
  shortcutIconsFolder,
  publicDir,
  toolsPath,
  windowIcon
} from './constants/paths'
import { parse } from '@node-steam/vdf'

import type LogWriter from 'backend/logger/log_writer'
import {
  isRunning,
  pauseCurrentDownload
} from './downloadmanager/downloadqueue'
import { isOnline } from './online_monitor'
import type { Game, InstallResult } from 'common/types/game_manager'

export const execAsync = promisify(exec)

export function getGame(id: string, runner: Runner): Game {
  return libraryManagerMap[runner].getGame(id)
}

export const getFileSize = fileSize.partial({ base: 2 }) as (
  arg: unknown
) => string

export async function getWineFromProton(
  gameSettings: GameSettings
): Promise<{ winePrefix: string; wineVersion: WineInstallation }> {
  const wineVersion = gameSettings.wineVersion
  let winePrefix = gameSettings.winePrefix

  if (wineVersion.type !== 'proton' || (await isUmuSupported(gameSettings))) {
    return { winePrefix, wineVersion }
  }

  winePrefix = join(winePrefix, 'pfx')

  // GE-Proton & Proton Experimental use 'files', Proton 7 and below use 'dist'
  for (const distPath of ['dist', 'files']) {
    const protonBaseDir = dirname(wineVersion.bin)
    const wineBin = join(protonBaseDir, distPath, 'bin', 'wine')
    if (!existsSync(wineBin)) continue

    const wineserverBin = join(protonBaseDir, distPath, 'bin', 'wineserver')
    return {
      winePrefix,
      wineVersion: {
        ...wineVersion,
        type: 'wine',
        bin: wineBin,
        wineserver: existsSync(wineserverBin) ? wineserverBin : undefined
      }
    }
  }

  logError(
    [
      'Proton',
      wineVersion.name,
      'has an abnormal structure, unable to supply Wine binary!'
    ],
    LogPrefix.Backend
  )

  return { wineVersion, winePrefix }
}

export async function isEpicServiceOffline(
  type: 'Epic Games Store' | 'Fortnite' | 'Rocket League' = 'Epic Games Store'
) {
  if (!isOnline()) return true

  const epicStatusApi = 'https://status.epicgames.com/api/v2/components.json'

  try {
    const { data } = await axiosClient.get<{
      components: { name: string; status: string }[]
    }>(epicStatusApi)

    const component = data.components.find(({ name }) => name === type)
    if (component?.status !== 'major') return false

    new Notification({
      title: `${type} ${t('epic.offline-notification-title')}`,
      body: t('epic.offline-notification-body')
    }).show()
    return true
  } catch (error) {
    logError(
      ['Failed to get epic service status with', error],
      LogPrefix.Backend
    )
    return false
  }
}

export const showAboutWindow = () => {
  app.setAboutPanelOptions({
    applicationName: 'Zero Game Launcher',
    applicationVersion: `${app.getVersion()} ${commit}`,
    copyright: 'GPL V3',
    iconPath: windowIcon,
    website: REPO_URL
  })
  return app.showAboutPanel()
}

/** @param relaunch What to start afterwards, `{}` for Zero itself */
export async function handleExit(relaunch?: Electron.RelaunchOptions) {
  const mainWindow = getMainWindow()

  if (isRunning() && mainWindow) {
    const { response } = await dialog.showMessageBox(mainWindow, {
      buttons: [i18next.t('box.no'), i18next.t('box.yes')],
      message: i18next.t('box.quit.message'),
      title: i18next.t('box.quit.title')
    })

    if (response === 0) return

    // A paused download stays in the queue and goes on with the next start
    if (isRunning()) pauseCurrentDownload()
    endStoreCommands()
  }

  mainWindow?.hide()
  await gogPresence.deletePresence()
  await stopAureliaDaemonOnExit()
  await withTimeout(cleanStorePages(), 3000, undefined)

  if (relaunch) app.relaunch(relaunch)
  app.exit()
}

export async function askForceUninstall(game: Game) {
  const { title } = game.getGameInfo()
  const { response } = await dialog.showMessageBox({
    type: 'question',
    title,
    message: i18next.t('box.error.folder-not-found.title'),
    buttons: [i18next.t('box.no'), i18next.t('box.yes')]
  })

  if (response === 1) await game.forceUninstall()
  return response
}

/** Asks or tells about the few errors the user can do something about */
export async function errorHandler(
  error: string,
  appName: string,
  runner: Runner
): Promise<void> {
  if (error.includes('appears to be deleted') && appName) {
    await askForceUninstall(getGame(appName, runner))
    return
  }

  const ignored = [
    // this message appears on macOS when no Crossover was found in the system, but it's a false alarm
    'IndexError: list index out of range',
    // Happens with the Zipapp build of Legendary on Linux, if the user updates
    // dependencies requests relies on
    'RequestsDependencyWarning',
    // It is started again with more memory
    'MemoryError: '
  ]
  if (ignored.some((message) => error.includes(message))) return

  const isLegendaryCrash = /legendary.*\.py/.test(error)
  if (!isLegendaryCrash && !error.includes('No saved credentials')) return
  showDialogBoxModalAuto({
    title: runner === 'legendary' ? 'Legendary (Epic Games)' : runner,
    message: !isLegendaryCrash
      ? i18next.t('box.error.credentials.message')
      : /requests\.exceptions\.\w*(Timeout|ConnectionError)/.test(error)
        ? i18next.t('box.error.legendary.unreachable')
        : i18next.t('box.error.legendary.generic', { error, newline: '\n' }),
    type: 'ERROR'
  })
}

export async function openUrlOrFile(url: string): Promise<string | void> {
  if (url.includes('://') && URL.canParse(url)) {
    return shell.openExternal(url)
  }
  return shell.openPath(url)
}

const cachesOf: Partial<Record<Runner, { clear: () => void }[]>> = {
  gog: [
    GOGapiInfoCache,
    GOGlibraryStore,
    GOGinstallInfoStore,
    GOGAchievementStore
  ],
  legendary: [installStore, libraryStore, gameInfoStore],
  nile: [nileInstallStore, nileLibraryStore],
  zoom: [zoomLibraryStore],
  steam: [steamInstallInfoStore, steamLibraryStore, steamExtraInfoStore],
  'humble-bundle': [humbleBundleLibraryStore, humbleBundleItemsCache]
}

/** Clears the caches of one store or all of them */
export function clearCache(runner?: Runner, fromVersionChange = false) {
  wikiGameInfoStore.clear()
  const caches = runner ? cachesOf[runner] : Object.values(cachesOf).flat()
  caches?.forEach((cache) => cache.clear())
  if (!runner || runner === 'legendary') {
    libraryManagerMap['legendary'].runRunnerCommand(
      { subcommand: 'cleanup' },
      { abortId: 'legandary-cleanup' }
    )
  }
  if (!fromVersionChange) {
    deviceNameCache.clear()
    vendorNameCache.clear()
  }
  if (!runner && !fromVersionChange) void clearBrowserCaches()
  // Clear the downloaded image cache so covers are re-fetched fresh.
  try {
    clearImagesCache()
  } catch (e) {
    logWarning(['Failed to clear images cache:', e], LogPrefix.Backend)
  }
}

/** Empties the browser caches of Zero and the store pages, logins stay */
async function clearBrowserCaches() {
  const folder = join(app.getPath('sessionData'), 'Partitions')
  const stores = existsSync(folder) ? readdirSync(folder) : []
  const sessions = [
    session.defaultSession,
    ...stores.map((name) => session.fromPartition(`persist:${name}`))
  ]
  try {
    await Promise.all(
      sessions.flatMap((store) => [
        store.clearCache(),
        store.clearCodeCaches({})
      ])
    )
  } catch (error) {
    logWarning(['Could not clear browser caches:', error], LogPrefix.Backend)
  }
}

/** Signs the login window of a store out */
export async function clearStoreSession(name: string) {
  const store = session.fromPartition(`persist:${name}`)
  try {
    await Promise.all([
      store.clearStorageData(),
      store.clearCache(),
      store.clearAuthCache()
    ])
  } catch (error) {
    logWarning(
      [`Could not clear the login window of ${name}:`, error],
      LogPrefix.Backend
    )
  }
}

export function clearAchievementCache(appName: string) {
  GOGAchievementStore.delete(appName)
}

export function resetApp() {
  for (const folder of [gamesConfigPath, configPath]) {
    rmSync(folder, { recursive: true, force: true })
  }
  // wait a sec to avoid racing conditions
  setTimeout(() => {
    app.relaunch()
    app.quit()
  }, 1000)
}

export function showItemInFolder(item: string) {
  if (existsSync(item)) {
    try {
      shell.showItemInFolder(item)
    } catch (error) {
      logError(
        ['Failed to show item in folder with:', error],
        LogPrefix.Backend
      )
    }
  }
}

const splitPathAndName = (path: string) => ({
  dir: dirname(path),
  bin: basename(path)
})

const archSpecificBinary = (name: string) =>
  join(
    publicDir,
    'bin',
    process.arch,
    process.platform,
    isWindows ? `${name}.exe` : name
  )

type HelperBinary = { dir: string; bin: string }

const defaultBinPaths = new Map<string, string>()
function helperBinary(name: string, customPath?: string): HelperBinary {
  if (customPath) return splitPathAndName(customPath)
  let path = defaultBinPaths.get(name)
  if (!path) {
    path = fixAsarPath(archSpecificBinary(name))
    defaultBinPaths.set(name, path)
  }
  return splitPathAndName(path)
}

export const getLegendaryBin = () =>
  helperBinary('legendary', GlobalConfig.get().getSettings()?.altLegendaryBin)
export const getGOGdlBin = () =>
  helperBinary('gogdl', GlobalConfig.get().getSettings()?.altGogdlBin)
export const getCometBin = () =>
  helperBinary('comet', GlobalConfig.get().getSettings()?.altCometBin)
export const getNileBin = () =>
  helperBinary('nile', GlobalConfig.get().getSettings()?.altNileBin)
export const getButlerBin = () =>
  helperBinary('butler', GlobalConfig.get().getSettings()?.altButlerBin)

export function getAureliaBin(): HelperBinary {
  const { altAureliaBin } = GlobalConfig.get().getSettings()
  const binary = helperBinary('aurelia', altAureliaBin)
  // Not bundled for every platform, look for it on the PATH then
  return altAureliaBin || existsSync(join(binary.dir, binary.bin))
    ? binary
    : { dir: '', bin: isWindows ? 'aurelia.exe' : 'aurelia' }
}

export function createNecessaryFolders() {
  const folders = [gamesConfigPath, shortcutIconsFolder]
  if (!isWindows) folders.push(toolsPath)
  folders.forEach((folder) => mkdirSync(folder, { recursive: true }))
}

export async function getSteamLibraries(): Promise<string[]> {
  const { defaultSteamPath } = GlobalConfig.get().getSettings()
  const root = unquotePath(defaultSteamPath)
  const libraries = new Set<string>()
  if (root) libraries.add(root)
  if (isLinux) libraries.add('/usr/share/steam')

  const vdfFile = join(root, 'steamapps', 'libraryfolders.vdf')
  if (existsSync(vdfFile)) {
    try {
      const json = parse(readFileSync(vdfFile, 'utf-8'))
      const folders: { path: string }[] = Object.values(
        json.libraryfolders ?? {}
      )
      folders.forEach((folder) => {
        if (folder.path) libraries.add(folder.path)
      })
    } catch (error) {
      logWarning(['Unable to parse Steam libraries', error], LogPrefix.Backend)
    }
  } else {
    logDebug(
      'Unable to load Steam Libraries, libraryfolders.vdf not found',
      LogPrefix.Backend
    )
  }

  return [...libraries].filter((path) => existsSync(path))
}

export function constructAndUpdateRPC(gameInfo: GameInfo): RpcClient {
  const client = new discordClient({
    clientId: '852942976564723722'
  })

  const versionText = `Zero ${app.getVersion()}`

  const image = gameInfo.art_icon || gameInfo.art_square
  const title = gameInfo.title

  const overrides = image.startsWith('http')
    ? {
        largeImageKey: image,
        smallImageKey: 'icon_new',
        largeImageText: title,
        smallImageText: versionText
      }
    : {
        largeImageKey: 'icon_new',
        largeImageText: versionText
      }

  const os = isWindows ? 'Windows' : isMac ? 'macOS' : 'Linux'
  client.on('ready', async () => {
    await client.user?.setActivity({
      name: title,
      type: 0,
      startTimestamp: Date.now(),
      state: `via Zero on ${os}`,
      statusDisplayType: 0, // Use game title for name plate
      ...overrides
    })
  })

  client.login().then(
    () => logInfo('Started Discord Rich Presence', LogPrefix.Backend),
    (error) => logWarning(['Discord did not answer:', error], LogPrefix.Backend)
  )
  return client
}

const specialCharactersRegex =
  /('\w)|(\\(\w|\d){5})|(\\"(\\.|[^"])*")|[^((0-9)|(a-z)|(A-Z)|\s)]/g // addeed regex for capturings "'s" + unicodes + remove subtitles in quotes
const cleanTitle = (title: string) =>
  title
    .replaceAll(specialCharactersRegex, '')
    .replaceAll(' ', '-')
    .toLowerCase()
    .split('--definitive')[0]

export const formatEpicStoreUrl = (title: string) => {
  const storeUrl = `https://www.epicgames.com/store/product/`
  return `${storeUrl}${cleanTitle(title)}`
}

const isQuoted = (text: string) => text.startsWith('"') && text.endsWith('"')

export function quoteIfNecessary(text: string) {
  return text.includes(' ') && !isQuoted(text) ? `"${text}"` : text
}

export function removeQuoteIfNecessary(text: string) {
  return isQuoted(text) ? text.replace(/^"+|"+$/g, '') : text
}

/**
 * Detects MS Visual C++ Redistributable and prompts for its installation if it's not found
 * Many games require this while not actually specifying it, so it's good to have
 *
 * Only works on Windows of course
 */
export async function detectVCRedist(mainWindow: BrowserWindow) {
  if (!isWindows || configStore.get('skipVcRuntime', false)) return

  // Reads the list of installed programs, without starting PowerShell for it
  const uninstallKey = 'Microsoft\\Windows\\CurrentVersion\\Uninstall'
  const keys = [
    `HKLM\\Software\\${uninstallKey}`,
    `HKLM\\Software\\WOW6432Node\\${uninstallKey}`
  ]
  try {
    // The output of spawnAsync itself only has the last messages
    const lists = await Promise.all(
      keys.map(async (key) => {
        let list = ''
        const { code } = await spawnAsync(
          'reg',
          ['query', key, '/s', '/v', 'DisplayName'],
          { windowsHide: true },
          (data) => (list += data)
        )
        if (code) throw new Error(`reg query failed with code ${code}`)
        return list
      })
    )
    const detectedVCRInstallations = lists
      .flatMap((list) => list.split('\n'))
      .filter((line) => /Microsoft Visual C\+\+ (2022|v14)/.test(line))
    // VCR installers install both the "Minimal" and "Additional" runtime, and we have 2 installers (x86 and x64) -> 4 installations in total
    if (detectedVCRInstallations.length < 4) {
      const { response } = await dialog.showMessageBox(mainWindow, {
        title: t('box.vcruntime.notfound.title'),
        message: t('box.vcruntime.notfound.message'),
        buttons: [t('box.downloadNow'), t('box.ok'), t('box.dontShowAgain')]
      })

      if (response === 2) {
        return configStore.set('skipVcRuntime', true)
      }

      if (response === 0) {
        openUrlOrFile('https://aka.ms/vs/17/release/vc_redist.x86.exe')
        openUrlOrFile('https://aka.ms/vs/17/release/vc_redist.x64.exe')
        dialog.showMessageBox(mainWindow, {
          message: t('box.vcruntime.install.message')
        })
      }
    } else {
      logInfo('VCRuntime is installed', LogPrefix.Backend)
    }
  } catch (error) {
    logError(['Check of VCRuntime failed with:', error], LogPrefix.Backend)
  }
}

export const getCurrentChangelog = async (): Promise<Release | null> => {
  logInfo('Checking for current version changelog', LogPrefix.Backend)

  try {
    // A version can have several releases, the newest one comes first
    const { data } = await axiosClient.get<Release[]>(GITHUB_API, {
      headers: { Accept: 'application/vnd.github.html+json' }
    })
    const tag = `v${app.getVersion()}`
    return data.find(({ tag_name }) => tag_name.startsWith(tag)) ?? null
  } catch (error) {
    logError(
      ['Error when checking for current Zero changelog:', error],
      LogPrefix.Backend
    )
    return null
  }
}

export function killPattern(pattern: string) {
  logInfo(['Trying to kill', pattern], LogPrefix.Backend)
  if (isWindows) {
    const image = /\.exe$/i.test(pattern) ? pattern : `${pattern}.exe`
    spawnSync('taskkill', ['/F', '/IM', image])
  } else {
    const name = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const { stdout } = spawnSync('pgrep', ['-f', '--', name], {
      encoding: 'utf-8'
    })
    // Zero has the game in its own command when a shortcut started it
    const pids = (stdout ?? '')
      .split('\n')
      .filter((pid) => pid && Number(pid) !== process.pid)
    if (pids.length) spawnSync('kill', pids)
  }
}

export async function shutdownWine(gameSettings: GameSettings) {
  if (gameSettings.wineVersion.wineserver) {
    spawnSync(gameSettings.wineVersion.wineserver, ['-k'], {
      env: { WINEPREFIX: gameSettings.winePrefix }
    })
  } else {
    await runWineCommand({
      gameSettings,
      commandParts: ['wineboot', '-k'],
      wait: true,
      protonVerb: 'run'
    })
  }
}

export const spawnAsync = async (
  command: string,
  args: string[],
  options: SpawnOptions = {},
  onOutput?: (data: string) => void
): Promise<{ code: number | null; stdout: string; stderr: string }> => {
  const child = spawn(command, args, options)
  const stdout = memoryLog()
  const stderr = memoryLog()

  child.stdout?.on('data', (data: Buffer) => {
    onOutput?.(data.toString())
    stdout.push(data.toString())
  })
  child.stderr?.on('data', (data: Buffer) => {
    onOutput?.(data.toString())
    stderr.push(data.toString())
  })

  return new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (code) => {
      resolve({
        code,
        stdout: stdout.join(''),
        stderr: stderr.join('')
      })
    })
  })
}

/** A literal string for PowerShell, which also ends one at curly quotes */
export const quotePowerShell = (text: string) =>
  `'${text.replace(/['\u2018-\u201b]/g, '$&$&')}'`

/** Quotes an argument the way Windows programs split their command line */
export const quoteWindowsArg = (arg: string) =>
  `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, '$&$&')}"`

/**
 * Runs a Windows program and waits for it, optionally asking for administrator
 * rights. Everything is quoted: game folders often have spaces in their path.
 * @param options.ignoreChildren Don't wait for what the program started, such
 *   as a store client which opens after its installation
 */
export const startWindowsProcess = async (
  exe: string,
  args: string[],
  {
    asAdmin = false,
    ignoreChildren = false,
    cwd
  }: { asAdmin?: boolean; ignoreChildren?: boolean; cwd?: string } = {}
) => {
  const quotedArgs = args.map((arg) =>
    quotePowerShell(arg.includes(' ') ? quoteWindowsArg(arg) : arg)
  )
  const script = [
    `$p = Start-Process -FilePath ${quotePowerShell(exe)} -PassThru`,
    !ignoreChildren && '-Wait',
    asAdmin && '-Verb RunAs',
    args.length && `-ArgumentList ${quotedArgs.join(',')}`
  ]
    .filter(Boolean)
    .join(' ')
  return spawnAsync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `${script}; if (!$p) { exit 1 }; $null = $p.Handle; $p.WaitForExit(); exit $p.ExitCode`
    ],
    { cwd }
  )
}

async function askToUseOtherWine(
  selectedWine: string,
  foundWine: string
): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    title: i18next.t('box.warning.wine-change.title'),
    message: i18next.t('box.warning.wine-change.message', {
      newline: '\n',
      selectedWine,
      foundWine
    }),
    buttons: [i18next.t('box.yes'), i18next.t('box.no')]
  })
  if (response !== 0) logInfo('User canceled the launch', LogPrefix.Backend)
  return response === 0
}

export async function downloadDefaultWine() {
  if (isWindows) return null
  // refresh wine list
  await updateWineVersionInfos(true)
  // get list of wines on wineDownloaderInfoStore
  const availableWine = wineDownloaderInfoStore.get('wine-releases', [])
  const isMacOSUpToDate = isMacSonomaOrHigher()
  const wantedType = isLinux
    ? 'Proton-CachyOS'
    : isIntelMac || !isMacOSUpToDate
      ? 'Wine-Crossover'
      : 'Game-Porting-Toolkit'
  const release = availableWine.find(({ type }) => type === wantedType)

  if (!release) {
    logError('Could not find default wine version', LogPrefix.Backend)
    return null
  }

  // download the latest version
  const onProgress = (state: WineManagerStatus) => {
    sendFrontendMessage('progressOfWineManager', release.version, state)
  }
  const result = await installWineVersion(release, onProgress)

  if (result !== 'success') return null

  const downloadedWine = (await GlobalConfig.get().getAlternativeWine()).at(0)
  if (!downloadedWine) {
    logError('The downloaded wine version was not found', LogPrefix.Backend)
    return null
  }
  logInfo(`Changing wine version to ${downloadedWine.name}`)
  GlobalConfig.get().setSetting('wineVersion', downloadedWine)
  return downloadedWine
}

export async function checkWineBeforeLaunch(
  gameInfo: GameInfo,
  gameSettings: GameSettings,
  logWriter: LogWriter
): Promise<boolean> {
  const selected = gameSettings.wineVersion
  if (await validWine(selected)) return true

  const { disableLogs, wineVersion: defaultWine } =
    GlobalConfig.get().getSettings()
  if (!disableLogs) {
    logError(
      `Wine version ${selected.name} is not valid, trying another one.`,
      LogPrefix.Backend
    )
  }
  if (gameSettings.verboseLogs) {
    void logWriter.logWarning([
      'Wine version',
      selected.name,
      'is not valid, trying another one.\n'
    ])
  }

  const changeTo = (wine: WineInstallation) => {
    logInfo(`Changing wine version to ${wine.name}`)
    if (gameSettings.verboseLogs) {
      void logWriter.logInfo(['Changing wine version to', wine.name, '\n'])
    }
    gameSettings.wineVersion = wine
    GameConfig.get(gameInfo.app_name).setSetting('wineVersion', wine)
    return true
  }

  // The default version comes first, then anything that is installed
  let found: WineInstallation | undefined = defaultWine
  if (!(await validWine(found))) {
    found = (await GlobalConfig.get().getAlternativeWine()).at(0)
    if (!found || !(await validWine(found))) {
      const downloaded = await downloadDefaultWine()
      return downloaded ? changeTo(downloaded) : false
    }
  }
  return (await askToUseOtherWine(selected.name, found.name))
    ? changeTo(found)
    : false
}

type MoveResult =
  | { status: 'done'; installPath: string }
  | { status: 'error'; error: string }

/**
 * Copying a folder into itself, or into one of its own subfolders, ends with
 * the copy reporting success and the cleanup deleting the game (#6031). The
 * comparison follows symlinks, because the same folder can be named twice on
 * systems where /home is a symlink (Fedora Atomic, Bazzite).
 * @returns Why the game can't be moved there, if it can't
 */
function findMoveProblem(source: string, destination: string) {
  let from: string
  let to: string
  try {
    from = realpathSync(source)
    to = join(realpathSync(dirname(destination)), basename(destination))
  } catch {
    from = resolve(source)
    to = resolve(destination)
  }
  if (isWindows) {
    from = from.toLowerCase()
    to = to.toLowerCase()
  }
  if (to === from) {
    return 'The destination is the folder the game is already installed in'
  }
  if (to.startsWith(from + sep)) {
    return 'The destination is inside the folder the game is installed in'
  }
  return
}

/** Moves the folder of a game into another one, keeping its name */
export async function moveGame(
  newInstallPath: string,
  gameInfo: GameInfo
): Promise<MoveResult> {
  const { install_path } = gameInfo.install
  if (!install_path) return { status: 'error', error: 'No install path found' }
  logInfo(`Moving ${gameInfo.title} to ${newInstallPath}`, LogPrefix.Backend)

  const destination = join(newInstallPath, basename(install_path))
  const problem =
    findMoveProblem(install_path, destination) ??
    ((await renameFolder(install_path, destination))
      ? undefined
      : await (isWindows ? moveOnWindows : moveOnUnix)(
          install_path,
          destination,
          (progress) =>
            sendFrontendMessage('progressUpdate', {
              appName: gameInfo.app_name,
              runner: gameInfo.runner,
              status: 'moving',
              progress
            })
        ))
  if (problem) {
    logError([`Error moving ${gameInfo.title}:`, problem], LogPrefix.Backend)
    return { status: 'error', error: problem }
  }
  logInfo(`Finished Moving ${gameInfo.title}`, LogPrefix.Backend)
  return { status: 'done', installPath: destination }
}

/** Moves a game and tells its store about the new place */
export async function moveStoreGame(
  newInstallPath: string,
  gameInfo: GameInfo
): Promise<InstallResult> {
  const result = await moveGame(newInstallPath, gameInfo)
  if (result.status === 'error') return result
  const { app_name, runner } = gameInfo
  await libraryManagerMap[runner].changeGameInstallPath(
    app_name,
    result.installPath
  )
  return { status: 'done' }
}

/** Instant, but only possible within one disk and to a folder that is new */
async function renameFolder(source: string, destination: string) {
  try {
    if ((await lstat(source)).isSymbolicLink()) return false
    await rename(source, destination)
    return true
  } catch {
    return false
  }
}

type MoveFunction = (
  source: string,
  destination: string,
  onProgress: (progress: NonNullable<GameStatus['progress']>) => void
) => Promise<string | undefined>

const moveOnWindows: MoveFunction = async (source, destination, onProgress) => {
  let file = ''
  const { code, stderr } = await spawnAsync(
    'robocopy',
    // Without /R and /W it tries a file in use for almost a year
    // prettier-ignore
    [source, destination, '/MOVE', '/E', '/NJH', '/NJS', '/NDL', '/R:5', '/W:3'],
    { windowsHide: true },
    (data) => {
      file = data.match(/([\w.:\\]+)$/)?.[1] ?? file
      // Robocopy does not report the bytes moved or an ETA
      const percent = Number(data.match(/(\d+)(?:\.\d+)?%/)?.[1] ?? 0)
      onProgress({ percent, file, bytes: undefined, eta: '' })
    }
  )
  // Robocopy uses the codes below 8 to tell what it did, all of them are fine
  if (code !== null && code < 8) return
  const reason = stderr.trim() || `robocopy exited with ${code ?? 'a signal'}`
  return `${reason}. Some files may already be in ${destination}`
}

const moveOnUnix: MoveFunction = async (source, destination, onProgress) => {
  // The one of macOS can't tell its progress this way
  const hasRsync =
    !isMac &&
    (await execAsync('which rsync').then(
      () => true,
      () => false
    ))
  if (!hasRsync) {
    // With the name of the game it would end up inside of a folder that exists
    const parent = join(dirname(destination), sep)
    const { code, stderr } = await spawnAsync('mv', ['-f', source, parent])
    return code === 0 && existsSync(destination)
      ? undefined
      : stderr || `mv exited with ${code ?? 'a signal'}`
  }

  let file = ''
  const { code, stderr } = await spawnAsync(
    'rsync',
    [
      '--archive',
      '--no-human-readable',
      '--info=name,progress',
      source + '/',
      destination
    ],
    {},
    (data) => {
      let progress = { percent: 0, eta: '', bytes: 0 }
      // One `data` can have several lines: names of the files being copied and
      // the progress of the last one, which starts with a space
      for (const line of data.trimEnd().split('\n')) {
        if (/^[^\s%:][^%:]*$/.test(line)) {
          file = line
          progress = { percent: 0, eta: '', bytes: 0 }
          continue
        }
        const bytes = line.match(/^\s+(\d+)/)?.[1]
        const eta = line.match(/(\d+:\d{2}:\d{2})/)?.[1]
        const percent = line.match(/(\d+)%/)?.[1]
        if (bytes) progress.bytes = Number(bytes) / 1024 ** 2
        if (eta) progress.eta = eta
        if (percent) progress.percent = Number(percent)
      }
      onProgress({ ...progress, file })
    }
  )
  // The copy leaves the source untouched, so a failure can return here with
  // the game still installed and playable. Only a zero exit code with a
  // destination on disk may reach the rm below.
  if (code !== 0) {
    const reason = stderr.trim() || `rsync exited with ${code ?? 'a signal'}`
    return `${reason}. A partial copy may be in ${destination}`
  }
  if (!existsSync(destination)) {
    return `rsync finished but ${destination} is missing`
  }
  await spawnAsync('rm', ['-rf', source])
  return
}

// helper object for an array with a length limit
// this is used when calling system processes to not store the complete output in memory
//
// the `limit` is the number of messages, it doesn't mean it will be exactly `limit` lines since a message can be multi-line
export const memoryLog = (limit = 50) => {
  const lines: string[] = []

  return {
    push: (newLine: string) => {
      lines.push(newLine)
      if (lines.length > limit) lines.shift()
    },
    join: (separator = '') => lines.join(separator)
  }
}

export function removeFolder(path: string, folderName: string) {
  // Would be the folder with all games
  if (!folderName) return

  const parent =
    path === 'default'
      ? GlobalConfig.get().getSettings().defaultInstallPath
      : path
  const folder = join(unquotePath(parent), folderName)
  setTimeout(() => {
    rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch((error) =>
      logError([`Failed to remove ${folder}:`, error], LogPrefix.Backend)
    )
  }, 2000)
}

export async function getPathDiskSize(path: string): Promise<number> {
  const statData = await lstat(path)
  if (statData.isSymbolicLink()) return 0
  if (!statData.isDirectory()) return statData.size

  let size = 0
  for (const item of await readdir(path)) {
    size += await getPathDiskSize(join(path, item))
  }
  return size
}

export async function checkRosettaInstall() {
  if (isIntelMac) return

  try {
    // Fails when Rosetta is not installed
    await execAsync('arch -x86_64 /usr/sbin/sysctl sysctl.proc_translated')
    logInfo('Rosetta is available on this system.', LogPrefix.Backend)
  } catch {
    logInfo(
      'Rosetta is not available, install it with: softwareupdate --install-rosetta from the terminal',
      LogPrefix.Backend
    )
    await dialog.showMessageBox({
      title: i18next.t('box.warning.rosetta.title'),
      message: i18next.t('box.warning.rosetta.message'),
      buttons: ['OK'],
      icon: windowIcon
    })
  }
}

export const isMacSonomaOrHigher = () =>
  isMac && parseInt(process.getSystemVersion()) >= 14

export function sendGameStatusUpdate(payload: GameStatus) {
  sendFrontendMessage('gameStatusUpdate', payload)
  backendEvents.emit('gameStatusUpdate', payload)

  // Bring the game window to the foreground once it starts playing.
  if (payload.status === 'playing') {
    focusGameWindow()
  }
}

let activeFocusProcess: ChildProcess | undefined

const FOCUS_NEWEST_WINDOW = [
  'Add-Type -AssemblyName Microsoft.VisualBasic;',
  '$since = [DateTime]::Now.AddSeconds(-20);',
  '$deadline = [DateTime]::Now.AddSeconds(10);',
  'while ([DateTime]::Now -lt $deadline) {',
  '  $p = Get-Process | Where-Object {',
  '    $_.MainWindowHandle -ne 0 -and $_.StartTime -gt $since -and',
  '    $_.ProcessName -ne "Zero"',
  '  } | Sort-Object StartTime -Descending | Select-Object -First 1;',
  '  if ($p) { try { [Microsoft.VisualBasic.Interaction]::AppActivate($p.Id); break } catch {} };',
  '  Start-Sleep -Milliseconds 500',
  '}'
].join('')

/**
 * Brings the window of the game which just started to the foreground, once. It
 * waits up to 10 seconds for that window. Programs which were running before
 * are left alone. Linux and macOS do this by themselves.
 *
 * Only one polling loop runs at a time, starting a new one cancels any
 * in-progress focus attempt to prevent overlapping loops from activating the
 * wrong window.
 */
function focusGameWindow() {
  if (!isWindows) return
  activeFocusProcess?.kill()
  activeFocusProcess = spawn(
    'powershell',
    ['-NoProfile', '-Command', FOCUS_NEWEST_WINDOW],
    { timeout: 15000, stdio: 'ignore', windowsHide: true }
  )
  // The game also runs without it
  activeFocusProcess.on('error', () => undefined)
}

export function sendProgressUpdate(payload: GameStatus) {
  sendFrontendMessage('progressUpdate', payload)
  backendEvents.emit(`progressUpdate-${payload.appName}`, payload)
}

interface ProgressCallback {
  (
    downloadedBytes: number,
    downloadSpeed: number,
    progress: number,
    diskWriteSpeed: number
  ): void
}

interface DownloadArgs {
  url: string
  dest: string
  abortSignal?: AbortSignal
  progressCallback?: ProgressCallback
  ignoreFailure?: boolean
}

/**
 * Downloads a file from a given URL to a specified destination path.
 * @param {string} url - The URL of the file to download.
 * @param {string} dest - The destination path to save the downloaded file.
 * @param {AbortSignal} abortSignal - The AbortSignal instance to cancel the download.
 * @param {ProgressCallback} [progressCallback] - An optional callback function to track the download progress.
 * @param {boolean} ignoreFailure - When "true", failure to download the file is ignore (no log and no thrown error).
 * @returns {Promise<void>} - A Promise that resolves when the download is complete.
 * @throws {Error} - If the download fails or is incomplete.
 */
export async function downloadFile({
  url,
  dest,
  abortSignal,
  progressCallback,
  ignoreFailure
}: DownloadArgs): Promise<void> {
  let lastProgressUpdateTime = Date.now()
  let lastBytesWritten = 0

  try {
    const { headers } = await axiosClient.head(url)
    const fileSize = Number(headers['content-length'] ?? 0)
    // The event is not sent again for one that was stopped by now
    abortSignal?.throwIfAborted()

    const dl = new EasyDl(url, dest, {
      existBehavior: 'overwrite',
      connections: 5
    }).start()

    abortSignal?.addEventListener('abort', () => dl.destroy())

    dl.on('error', (error) => logError(error, LogPrefix.Backend))
    dl.on('retry', ({ attempt, error }) =>
      logInfo([`Retrying download (${attempt}):`, error], LogPrefix.Backend)
    )
    dl.on('progress', ({ total }) => {
      const { bytes = 0, speed = 0, percentage = 0 } = total
      const currentTime = Date.now()
      const timeElapsed = currentTime - lastProgressUpdateTime
      if (!progressCallback || timeElapsed < 1000) return

      logInfo(
        `Downloaded: ${bytesToSize(bytes)} / ${bytesToSize(
          fileSize
        )}  @${bytesToSize(speed)}/s (${percentage.toFixed(2)}%)`,
        LogPrefix.Backend
      )
      const writingSpeed = (bytes - lastBytesWritten) / (timeElapsed / 1000) // Bytes per second
      progressCallback(bytes, speed, percentage, writingSpeed)

      lastProgressUpdateTime = currentTime
      lastBytesWritten = bytes
    })

    if (!(await dl.wait())) throw new Error('Download stopped or paused')

    logInfo(
      `Downloader: Finished downloading ${url}`,
      LogPrefix.DownloadManager
    )
  } catch (error) {
    if (ignoreFailure) return
    logError(
      `Downloader: Could not download ${url}: ${error}`,
      LogPrefix.DownloadManager
    )
    throw new Error(`Download failed with ${error}`)
  }
}

function bytesToSize(bytes: number) {
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB']
  if (bytes === 0) return `0 ${sizes[0]}`
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  return `${parseFloat((bytes / Math.pow(1024, i)).toFixed(2))} ${sizes[i]}`
}

export function parseSize(size: string): number {
  const units = ['bytes', 'kb', 'mb', 'gb', 'tb', 'pb']
  size = size.trim().toLowerCase()
  const exponent = units.findIndex((unit) => size.endsWith(unit))
  const bytes = Math.round(parseFloat(size) * 1024 ** Math.max(exponent, 0))
  if (Number.isFinite(bytes)) return bytes
  logWarning(`Invalid size value '${size}'`, LogPrefix.Backend)
  return 0
}

export function formatTime(seconds: number): string {
  const parts = [seconds / 3600, (seconds / 60) % 60, seconds % 60]
  return parts
    .map((part) => Math.floor(part).toString().padStart(2, '0'))
    .join(':')
}

export function calculateEta(
  downloadedBytes: number,
  downloadSpeed: number,
  downloadSize: number,
  lastProgressTime: number = Date.now()
): string | null {
  // Calculate the remaining seconds
  const remainingBytes = downloadSize - downloadedBytes
  const elapsedSeconds = (Date.now() - lastProgressTime) / 1000
  const remainingSeconds = remainingBytes / downloadSpeed - elapsedSeconds

  // Check if the download has completed or failed
  if (remainingSeconds <= 0) {
    return '00:00:00'
  } else if (!isFinite(remainingSeconds)) {
    return null
  }

  return formatTime(Math.floor(remainingSeconds))
}

interface ExtractOptions {
  path: string
  destination: string
  strip?: number
}

export async function extractFiles({
  path,
  destination,
  strip = 0
}: ExtractOptions): Promise<{ error?: string }> {
  if (!path.includes('.tar')) {
    logError(['extractFiles: Unsupported file', path], LogPrefix.Backend)
    return { error: 'Unsupported file type' }
  }
  const { code, stderr } = await spawnAsync('tar', [
    '-xf',
    path,
    '-C',
    destination,
    `--strip-components=${strip}`
  ])
  if (code === 0) return {}
  logError(`Extracting Error: ${stderr}`, LogPrefix.Backend)
  return { error: stderr || `tar exited with ${code ?? 'a signal'}` }
}

export const axiosClient = axios.create({
  timeout: 10 * 1000,
  httpsAgent: new https.Agent({ keepAlive: true }),
  headers: {
    'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ZeroGameLauncher/${app.getVersion()}`
  }
})

export const writeConfig = async (
  appName: string,
  config: Partial<AppSettings>
) => {
  logInfo(
    `Writing config for ${appName === 'default' ? 'Zero' : appName}`,
    LogPrefix.Backend
  )
  const oldConfig =
    appName === 'default'
      ? GlobalConfig.get().getSettings()
      : await GameConfig.get(appName).getSettings()

  // log only the changed setting
  const sharedKeys = (
    Object.keys(oldConfig) as (keyof typeof oldConfig)[]
  ).filter((key) => key in config)
  const changedKeys = sharedKeys.filter(
    (key) => JSON.stringify(oldConfig[key]) !== JSON.stringify(config[key])
  )
  for (const key of changedKeys) {
    const oldValue = oldConfig[key]
    const newValue = config[key]
    logInfo(
      ['Changed config:', key, 'from', oldValue, 'to', newValue],
      LogPrefix.Backend
    )
  }

  if (appName === 'default') {
    GlobalConfig.get().set(config as AppSettings)
    GlobalConfig.get().flush()
    const currentConfigStore = configStore.get_nodefault('settings')
    if (currentConfigStore) {
      configStore.set('settings', { ...currentConfigStore, ...config })
    }
  } else {
    GameConfig.get(appName).config = config as GameSettings
    GameConfig.get(appName).flush()
  }
}
