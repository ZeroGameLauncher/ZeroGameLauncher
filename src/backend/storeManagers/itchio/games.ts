import {
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmdirSync
} from 'graceful-fs'
import { basename, dirname, join, resolve } from 'path'

import {
  ExecResult,
  ExtraInfo,
  GameInfo,
  GameSettings,
  InstallArgs,
  InstallPlatform,
  LaunchOption,
  CloudSyncResult
} from 'common/types'
import { Game, InstallResult } from 'common/types/game_manager'
import { getGameFolderName } from 'common/utils'
import type LogWriter from 'backend/logger/log_writer'
import { dialog } from 'electron'
import i18next from 'i18next'

import {
  LogPrefix,
  createGameLogWriter,
  logError,
  logInfo,
  logWarning
} from 'backend/logger'
import {
  getPathDiskSize,
  killPattern,
  moveGame,
  sendProgressUpdate,
  shutdownWine
} from 'backend/utils'
import { sendFrontendMessage } from '../../ipc'
import {
  execFailure,
  getAppSettings,
  launchGame,
  noCloudSaves,
  missingGameInfo
} from 'backend/storeManagers/storeManagerCommon/games'
import { isLinux, isMac, isWindows } from 'backend/constants/environment'
import { getMainWindow } from 'backend/main_window'
import { addShortcuts, removeShortcuts } from 'backend/shortcuts/shortcuts'
import { removeNonSteamGame } from 'backend/shortcuts/nonesteamgame/nonesteamgame'

import { getClient } from './butlerd'
import { installStore } from './electronStores'
import {
  butlerdPlatformKey,
  changeGameInstallPath,
  gameIdFromAppName,
  getGameInfo as getItchioLibraryGameInfo,
  getStrictInstallInfo,
  installState as setLibraryInstallState
} from './library'
import {
  ItchioGame as ItchioGameData,
  ItchioInstallInfo,
  ItchioUpload
} from 'common/types/itchio'
import {
  pickLaunchCandidate,
  isDebugSymbolFile,
  ensureExecutablePermission,
  resolveAppBundleExecutable,
  scanForExecutable
} from './executables'
import type { ButlerdVerdict } from './executables'
import { getItchioScreenshots } from './screenshots'
import { withTimeout } from 'backend/utils/with_timeout'
import {
  createAbortController,
  deleteAbortController
} from 'backend/utils/aborthandler'

const warn = (message: string, err: unknown) =>
  logWarning([message, (err as Error).message], LogPrefix.Itchio)

/** Saves the install fields of a game and shows them */
function saveInstallState(appName: string, installed: boolean) {
  setLibraryInstallState(appName, installed)
  const updated = getItchioLibraryGameInfo(appName)
  if (updated) sendFrontendMessage('pushGameToLibrary', updated)
}

// The description comes from the library and should show right away. The
// gallery needs an extra request to the game page, so wait only a moment for
// it and let the fetch finish in the background (it caches the result).
const SCREENSHOTS_TIMEOUT_MS = 1200

interface InstallQueueResult {
  id: string
  installFolder: string
  stagingFolder: string
  caveId: string
}

interface ButlerdCave {
  id: string
  game?: { id?: number }
  upload?: ItchioUpload
  installInfo?: {
    installFolder?: string
    installedSize?: number
    verdict?: ButlerdVerdict
  }
}

interface FetchCaveResult {
  cave?: ButlerdCave
}

interface ButlerdProgress {
  progress?: number
  eta?: number
  bps?: number
}

interface InstallLocation {
  id: string
  path: string
}

interface InstallLocationsListResult {
  installLocations: InstallLocation[]
}

interface InstallLocationsAddResult {
  installLocation: InstallLocation
}

interface FetchCavesResult {
  items: ButlerdCave[]
  nextCursor?: string
}

// butlerd retains caves across Zero restarts, so a previous uninstall
// from Zero's UI may leave a cave behind that makes a fresh
// Install.Queue fail with "That upload is already installed!". But a cave
// can also point at a LIVE install Zero doesn't track, e.g. a sibling
// game adopted by an import scan that the itch.io app owns, and hard-
// uninstalling that would silently delete its files. So: adopt any cave
// whose install folder still exists on disk, and only clear caves whose
// folder is actually gone.
async function adoptOrClearExistingCaves(
  appName: string,
  client: Awaited<ReturnType<typeof getClient>>,
  gameId: number,
  installInfo: ItchioInstallInfo,
  platform: InstallPlatform
): Promise<boolean> {
  try {
    const result = await client.call<FetchCavesResult>('Fetch.Caves', {
      filters: { gameId }
    })
    for (const cave of result.items ?? []) {
      const folder = cave.installInfo?.installFolder
      if (folder && existsSync(folder)) {
        logInfo(
          `itch.io install ${appName}: adopting existing cave ${cave.id} ` +
            `at ${folder} instead of downloading`,
          LogPrefix.Itchio
        )
        await persistInstalledCave(
          appName,
          client,
          cave.id,
          folder,
          installInfo,
          platform
        )
        await addShortcuts(new ItchioGame(appName))
        return true
      }
      try {
        await client.call('Uninstall.Perform', {
          caveId: cave.id,
          hard: true
        })
        logInfo(
          `itch.io: cleared stale cave ${cave.id} for game ${gameId}`,
          LogPrefix.Itchio
        )
      } catch (err) {
        warn(`itch.io: failed to clear stale cave ${cave.id}:`, err)
      }
    }
  } catch (err) {
    warn('itch.io: Fetch.Caves failed:', err)
  }
  return false
}

// Matches installer-style names. Used at launch time to detect cases where
// the chosen executable IS the installer (e.g. the itch.io upload ships
// an installer rather than a ready-to-run game), so we can warn the user
// and pass silent-install args. We deliberately do NOT require a word
// boundary before the keyword, itch.io devs commonly concatenate the
// game title with "Installer" (e.g. OctodadInstallerV1.5.3.exe).
const WINDOWS_INSTALLER_EXE_RE = /(setup|install)/i
const WINDOWS_UNINSTALLER_RE = /uninst/i

function isLikelyWindowsInstaller(executablePath: string): boolean {
  const name = basename(executablePath).toLowerCase()
  if (!name.endsWith('.exe')) return false
  if (WINDOWS_UNINSTALLER_RE.test(name)) return false
  return WINDOWS_INSTALLER_EXE_RE.test(name)
}

// Record the platform the user actually requested whenever the upload
// supports it, only falling back to the upload's advertised platforms (or
// 'windows') otherwise. Returning a different platform than requested would
// make pickLaunchCandidate/isNative resolve the wrong executable flavor for
// multi-platform uploads. The lowercase keys ('osx'/'linux'/'windows') match
// what `handleRunnersPlatforms` in `frontend/helpers/index.ts` produces, so
// install.platform round-trips cleanly through the frontend.
function uploadInstalledPlatform(
  upload: ItchioUpload | undefined,
  requested: InstallPlatform
): InstallPlatform {
  const key = butlerdPlatformKey(requested) ?? 'windows'
  const available = (['osx', 'linux', 'windows'] as const).filter(
    (platform) => upload?.platforms?.[platform]
  )
  if (!available.includes(key)) return available[0] ?? key
  return key
}

// Create a wrapper folder named after the game inside the user-chosen
// install root, then register that wrapper with butlerd as its install
// location. butlerd will create its own `game-<id>` subfolder inside,
// keeping its cave path stable (so updates keep working) while the
// user sees "Game Name/" in their file manager. On collision (existing
// directory with the same sanitised name) we suffix `(2)`, `(3)`…
function ensureGameWrapperFolder(
  parent: string,
  title: string,
  appName: string
): string {
  const base = getGameFolderName(title, appName).trim()
  let wrapper = join(parent, base)
  let n = 2
  // Only `downloads` in it: butlerd's leftovers of a cancelled install
  while (
    existsSync(wrapper) &&
    readdirSync(wrapper).some((name) => name !== 'downloads')
  ) {
    wrapper = join(parent, `${base} (${n})`)
    n += 1
  }
  mkdirSync(wrapper, { recursive: true })
  return wrapper
}

async function ensureInstallLocationId(path: string): Promise<string> {
  const client = await getClient()
  const list = await client.call<InstallLocationsListResult>(
    'Install.Locations.List'
  )
  const existing = list.installLocations?.find((loc) => loc.path === path)
  if (existing) return existing.id

  const added = await client.call<InstallLocationsAddResult>(
    'Install.Locations.Add',
    { path }
  )
  return added.installLocation.id
}

/** Install info of an upload that is already installed through butlerd */
function caveInstallInfo(
  info: GameInfo | undefined,
  gameId: number,
  cave: ButlerdCave,
  upload: ItchioUpload
): ItchioInstallInfo {
  const download_size = upload.size ?? 0
  const install_size = cave.installInfo?.installedSize ?? download_size
  return {
    game: { ...info, id: gameId, owned_dlc: [] } as unknown as ItchioGameData,
    upload,
    install_size,
    download_size,
    launch_options: [],
    manifest: { disk_size: install_size, download_size }
  }
}

class CancelledError extends Error {}

function failedInstall(what: string, err: unknown): InstallResult {
  if (err instanceof CancelledError) return { status: 'abort' }
  const { message } = err as Error
  logError([`itch.io ${what} failed:`, message], LogPrefix.Itchio)
  return { status: 'error', error: message }
}

/** Installs, updates or repairs through butlerd's queue */
async function runInstallQueue(
  appName: string,
  client: Awaited<ReturnType<typeof getClient>>,
  action: 'installing' | 'updating',
  logWriter: LogWriter,
  params: Record<string, unknown>
): Promise<InstallQueueResult> {
  const onProgress = createProgressEmitter(appName, action, logWriter)
  const unsub = client.on('Progress', (progress) =>
    onProgress(progress as ButlerdProgress)
  )
  const { signal } = createAbortController(appName)
  try {
    const queued = await client.call<InstallQueueResult>(
      'Install.Queue',
      params
    )
    signal.throwIfAborted()
    // Makes the call below fail
    signal.addEventListener('abort', () => {
      client
        .call('Install.Cancel', { id: queued.id })
        .catch((err) => warn(`itch.io: could not cancel ${appName}:`, err))
    })
    await client.call('Install.Perform', {
      id: queued.id,
      stagingFolder: queued.stagingFolder
    })
    return queued
  } catch (err) {
    if (signal.aborted) throw new CancelledError()
    throw err
  } finally {
    unsub()
    deleteAbortController(appName)
  }
}

interface InstallLocationsScanResult {
  numFoundItems?: number
  numImportedItems?: number
}

function isSameFolder(known: string | undefined, folder: string) {
  if (!known) return false
  if (resolve(known) === resolve(folder)) return true
  return (
    existsSync(known) &&
    existsSync(folder) &&
    realpathSync(known) === realpathSync(folder)
  )
}

// A folder installed by the itch.io app carries a butlerd receipt at
// `.itch/receipt.json.gz`. For those we register the folder's parent as a
// butlerd install location and run Install.Locations.Scan, which re-creates
// the cave from the receipt, so the imported game gets working updates and
// uninstall, exactly as if Zero had installed it. Returns false when no
// cave could be adopted (caller falls back to the cave-less import).
async function adoptCaveFromScan(
  appName: string,
  path: string,
  platform: InstallPlatform,
  installInfo: ItchioInstallInfo | undefined
): Promise<boolean> {
  const gameId = gameIdFromAppName(appName)
  if (gameId === undefined) return false

  try {
    const client = await getClient()
    await ensureInstallLocationId(dirname(path))

    // The scan ends with a ConfirmImport server->client request; without a
    // handler the client rejects it and butlerd discards the found items.
    const unhandle = client.handle(
      'Install.Locations.Scan.ConfirmImport',
      () => ({ confirm: true })
    )
    let scan: InstallLocationsScanResult
    try {
      scan = await client.call<InstallLocationsScanResult>(
        'Install.Locations.Scan'
      )
    } finally {
      unhandle()
    }
    logInfo(
      `itch.io import ${appName}: scan found ${scan.numFoundItems ?? 0} ` +
        `item(s), imported ${scan.numImportedItems ?? 0}`,
      LogPrefix.Itchio
    )

    const caves = await client.call<FetchCavesResult>('Fetch.Caves', {
      filters: { gameId }
    })
    const cave = caves.items?.find(({ installInfo }) =>
      isSameFolder(installInfo?.installFolder, path)
    )
    if (!cave) return false

    const upload = cave.upload ?? installInfo?.upload
    if (!upload) return false

    await persistInstalledCave(
      appName,
      client,
      cave.id,
      cave.installInfo?.installFolder ?? path,
      installInfo ??
        caveInstallInfo(
          getItchioLibraryGameInfo(appName),
          gameId,
          cave,
          upload
        ),
      platform
    )
    await addShortcuts(new ItchioGame(appName))
    return true
  } catch (err) {
    warn(`itch.io import ${appName}: butlerd scan adoption failed:`, err)
    return false
  }
}

// Adopt an already-installed copy of the game. Folders installed by the
// itch.io app (identified by their butlerd receipt) are re-attached to
// butlerd via Install.Locations.Scan so updates keep working. Any other
// folder is recorded as-is, without a cave: updates are unavailable until
// the game is reinstalled through Zero, and uninstalling only removes
// the library entry.
async function importGame(
  appName: string,
  path: string,
  platform: InstallPlatform
): Promise<ExecResult> {
  const info = getItchioLibraryGameInfo(appName)
  if (!info) {
    return execFailure(`Unknown itch.io app ${appName}`)
  }
  if (!existsSync(path)) {
    return execFailure(`Path does not exist: ${path}`)
  }

  logInfo(`Importing ${appName} from ${path}`, LogPrefix.Itchio)

  // Upload metadata (version/channel) is nice-to-have; importing must also
  // work offline, so a failed fetch never aborts the import.
  const installInfo = await getStrictInstallInfo(appName, platform).catch(
    () => undefined
  )
  if (installInfo) installStore.set(appName, installInfo)

  if (existsSync(join(path, '.itch', 'receipt.json.gz'))) {
    const adopted = await adoptCaveFromScan(
      appName,
      path,
      platform,
      installInfo
    )
    if (adopted) return { stdout: 'done', stderr: '' }
    logWarning(
      `itch.io import ${appName}: receipt found but no cave could be ` +
        'adopted; importing without update support.',
      LogPrefix.Itchio
    )
  }

  const installedPlatform = uploadInstalledPlatform(
    installInfo?.upload,
    platform
  )

  const platformKey = butlerdPlatformKey(installedPlatform) ?? 'windows'
  const executable =
    platformKey === 'osx' && path.endsWith('.app')
      ? resolveAppBundleExecutable(path)?.path
      : scanForExecutable(path, platformKey)
  if (!executable) {
    logWarning(
      `itch.io import ${appName}: no executable found in ${path}; set ` +
        'Target Executable in game settings.',
      LogPrefix.Itchio
    )
  }
  ensureExecutablePermission(executable, platformKey)

  const installSize = await getPathDiskSize(path).catch(() => 0)

  info.install = {
    install_path: path,
    install_size: String(installSize),
    install_size_bytes: installSize,
    is_dlc: false,
    version: installInfo?.upload?.channelName ?? '0',
    platform: installedPlatform,
    executable: executable ?? '',
    appName
  }
  info.is_installed = true
  info.folder_name = path
  saveInstallState(appName, true)
  await addShortcuts(new ItchioGame(appName))
  return { stdout: 'done', stderr: '' }
}

// Per-call closure-bound progress emitter. butlerd fires Progress
// several times per second; throttle the log output (once per percent
// step or every 2s) so install.log stays readable. Frontend messages
// are not throttled, the progress bar can absorb the rate.
function createProgressEmitter(
  appName: string,
  action: 'installing' | 'updating',
  logWriter: LogWriter
) {
  let lastLoggedPercent = -1
  let lastLoggedAt = 0
  return (p: ButlerdProgress): void => {
    if (p.progress === undefined) return
    const percent = Math.round(p.progress * 100)
    const eta =
      p.eta !== undefined && Number.isFinite(p.eta)
        ? new Date(p.eta * 1000).toISOString().substring(11, 19)
        : ''
    const downSpeed =
      p.bps !== undefined ? Math.round(p.bps / (1024 * 1024)) : undefined

    sendProgressUpdate({
      appName,
      runner: 'itchio',
      status: action,
      progress: { percent, bytes: undefined, eta, downSpeed }
    })

    const now = Date.now()
    if (percent === lastLoggedPercent && now - lastLoggedAt < 2000) return
    lastLoggedPercent = percent
    lastLoggedAt = now
    const line = `Progress for ${appName}: ${percent}% ${
      eta ? `ETA ${eta}` : ''
    }${downSpeed !== undefined ? ` Down: ${downSpeed}MB/s` : ''}`.trim()
    logInfo(line, LogPrefix.Itchio)
    logWriter.logInfo(line).catch(() => {
      /* writer may be closed */
    })
  }
}

async function closeWriter(writer: LogWriter): Promise<void> {
  try {
    await writer.close()
  } catch {
    /* already closed */
  }
}

// After butlerd finishes an install/update, resolve the real install folder
// and executable from the cave, then persist them to BOTH the in-memory
// library and the on-disk cache. The persist (setLibraryInstallState) must
// run AFTER the install fields are set, otherwise the cache is left with
// `is_installed: true` but empty install info / no caveId, which breaks
// launch and uninstall after a restart.
async function persistInstalledCave(
  appName: string,
  client: Awaited<ReturnType<typeof getClient>>,
  caveId: string,
  fallbackInstallFolder: string,
  installInfo: ItchioInstallInfo,
  requestedPlatform: InstallPlatform
): Promise<void> {
  installStore.set(appName, installInfo)

  // Re-fetch the cave: butlerd may resolve to a different upload, and
  // the verdict/installFolder live there.
  const { cave } = await client
    .call<FetchCaveResult>('Fetch.Cave', { caveId })
    .catch((err): FetchCaveResult => {
      warn(
        'itch.io: Fetch.Cave after install failed (using queued values):',
        err
      )
      return {}
    })
  const installFolder =
    cave?.installInfo?.installFolder ?? fallbackInstallFolder
  const installedUpload = cave?.upload ?? installInfo.upload
  const installedPlatform = uploadInstalledPlatform(
    installedUpload,
    requestedPlatform
  )
  const platformKey = butlerdPlatformKey(installedPlatform) ?? 'windows'
  const candidate = pickLaunchCandidate(cave?.installInfo?.verdict, platformKey)
  let executable = candidate ? join(installFolder, candidate.path) : ''
  if (platformKey === 'osx' && executable.endsWith('.app')) {
    executable = resolveAppBundleExecutable(executable)?.path ?? executable
  }
  if (!executable) {
    const scanned = scanForExecutable(installFolder, platformKey)
    if (scanned) {
      executable = scanned
      logInfo(
        `itch.io install ${appName}: executable picked by folder scan: ${scanned}`,
        LogPrefix.Itchio
      )
    } else {
      logWarning(
        `itch.io install ${appName}: butlerd verdict and folder scan ` +
          'both came up empty; set Target Executable in game settings.',
        LogPrefix.Itchio
      )
    }
  }
  ensureExecutablePermission(executable, platformKey)

  const cachedInfo = getItchioLibraryGameInfo(appName)
  if (cachedInfo) {
    cachedInfo.install = {
      install_path: installFolder,
      install_size: String(installInfo.install_size),
      install_size_bytes: installInfo.install_size,
      is_dlc: false,
      version: installedUpload?.channelName ?? '0',
      platform: installedPlatform,
      executable,
      appName
    }
    cachedInfo.is_installed = true
    cachedInfo.folder_name = installFolder
    cachedInfo.caveId = caveId
  }

  saveInstallState(appName, true)
}

async function install(
  appName: string,
  { path, platformToInstall }: InstallArgs
): Promise<InstallResult> {
  const info = getItchioLibraryGameInfo(appName)
  if (!info) {
    return { status: 'error', error: `Unknown itch.io app ${appName}` }
  }

  const installInfo = await getStrictInstallInfo(appName, platformToInstall)
  if (!installInfo) {
    return {
      status: 'error',
      error: `no ${platformToInstall} upload available for ${appName}`
    }
  }

  const installLogWriter = await createGameLogWriter(
    appName,
    'itchio',
    'install'
  )
  let wrapperFolder: string | undefined
  try {
    const headline = `Installing ${appName} (${platformToInstall})`
    logInfo(headline, LogPrefix.Itchio)
    installLogWriter.logInfo(headline)

    const client = await getClient()

    const numericGameId = gameIdFromAppName(appName)
    if (numericGameId !== undefined) {
      const adopted = await adoptOrClearExistingCaves(
        appName,
        client,
        numericGameId,
        installInfo,
        platformToInstall
      )
      if (adopted) {
        installLogWriter.logInfo(
          'Adopted an existing butlerd install; nothing to download'
        )
        return { status: 'done' }
      }
    }

    // Create a `<path>/<Game Name>` wrapper and register IT as butlerd's
    // install location, so butlerd's `game-<id>` slug ends up nested
    // inside the title-named folder. Cave path stays stable (updates keep
    // working) while the file manager shows a friendly name.
    wrapperFolder = ensureGameWrapperFolder(path, info.title, appName)

    const queued = await runInstallQueue(
      appName,
      client,
      'installing',
      installLogWriter,
      {
        game: installInfo.game,
        upload: installInfo.upload,
        installLocationId: await ensureInstallLocationId(wrapperFolder),
        reason: 'install'
      }
    )

    await persistInstalledCave(
      appName,
      client,
      queued.caveId,
      queued.installFolder,
      installInfo,
      platformToInstall
    )
    await addShortcuts(new ItchioGame(appName))
    return { status: 'done' }
  } catch (err) {
    if (wrapperFolder) removeEmptyWrapper(wrapperFolder)
    return failedInstall('install', err)
  } finally {
    await closeWriter(installLogWriter)
  }
}

function isNative(appName: string): boolean {
  const platform = getItchioLibraryGameInfo(appName)?.install?.platform
  if (!platform) return false
  const key = butlerdPlatformKey(platform)
  return isWindows || (isMac && key === 'osx') || (isLinux && key === 'linux')
}

// Installs recorded before the debug-symbol filter pointed at Unity's
// `UnityPlayer_s.debug`, which is a debug shared object, not the game.
// Re-scan the folder once at launch so those installs heal without a
// reinstall.
function repairDebugSymbolExecutable(cached: GameInfo): void {
  const executable = cached.install?.executable
  const installPath = cached.install?.install_path
  if (!executable || !installPath) return
  if (!isDebugSymbolFile(executable)) return

  const { platform } = cached.install
  if (!platform || butlerdPlatformKey(platform) !== 'linux') return

  const scanned = scanForExecutable(installPath, 'linux')
  if (!scanned || isDebugSymbolFile(scanned)) return

  logWarning(
    `itch.io launch: ${cached.app_name} pointed at a debug file ` +
      `(${basename(executable)}); using ${basename(scanned)} instead`,
    LogPrefix.Itchio
  )
  cached.install.executable = scanned
  setLibraryInstallState(cached.app_name, true)
}

// itch.io is DRM-free, so we skip butlerd's Launch RPC (which insists
// on Windows prereq scaffolding) and run the recorded executable directly,
// going through Zero's wine path on non-Windows for Windows builds.
async function launch(
  appName: string,
  logWriter: LogWriter,
  args: string[] = []
): Promise<boolean> {
  const cached = getItchioLibraryGameInfo(appName)
  if (!cached) {
    logError(`itch.io launch: unknown app ${appName}`, LogPrefix.Itchio)
    return false
  }
  const { targetExe } = await getAppSettings(appName)
  if (!cached.install?.executable && !targetExe) {
    logError(
      `itch.io launch: ${appName} has no executable recorded. Set Target ` +
        'Executable in the game settings, or reinstall.',
      LogPrefix.Itchio
    )
    return false
  }
  repairDebugSymbolExecutable(cached)
  ensureExecutablePermission(
    targetExe || cached.install.executable,
    cached.install.platform
      ? butlerdPlatformKey(cached.install.platform)
      : undefined
  )

  // Some itch.io uploads ship a Windows installer rather than a ready-to-run
  // game. butlerd then exposes that installer as the only candidate, so a
  // plain launch ends up running setup.exe and prompting the user inside Wine.
  // Detect that case, warn the user, and try a silent install into the
  // already-chosen install folder. If the installer flags don't apply, the
  // user can override the executable via Settings > Advanced > Alternative exe.
  // An executable chosen by the user is never second-guessed.
  const launchArgs = targetExe
    ? args
    : await maybePrepareInstallerLaunch(cached, args)
  if (launchArgs === null) return false

  return launchGame(new ItchioGame(appName), logWriter, launchArgs)
}

async function maybePrepareInstallerLaunch(
  cached: GameInfo,
  args: string[]
): Promise<string[] | null> {
  const executable = cached.install?.executable
  const installPath = cached.install?.install_path
  const platform = cached.install?.platform

  if (!executable || !installPath || !platform) return args
  if (butlerdPlatformKey(platform) !== 'windows') return args
  if (!isLikelyWindowsInstaller(executable)) return args

  logWarning(
    `itch.io launch: ${cached.app_name} executable looks like an installer ` +
      `(${basename(executable)}); attempting silent install into ${installPath}`,
    LogPrefix.Itchio
  )

  const mainWindow = getMainWindow()
  if (mainWindow) {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: i18next.t('box.warning.itchio.installer.title'),
      message: i18next.t('box.warning.itchio.installer.message', {
        title: cached.title,
        exe: basename(executable),
        path: installPath,
        // Electron's dialog renders the text verbatim, so without this "/"
        // would show up as "&#x2F;"
        interpolation: { escapeValue: false }
      }),
      buttons: [i18next.t('box.yes'), i18next.t('box.no')],
      defaultId: 0,
      cancelId: 1
    })
    if (response !== 0) return null
  }

  // /quiet covers MSI-wrapper installers, /S covers NSIS, and
  // /SILENT + /DIR=... cover InnoSetup. The installer runs as a Windows
  // program, so under Wine the target must be in Windows form (host paths
  // are exposed through the Z: drive). If the installer ignores these
  // flags it still launches interactively, same as before this hook.
  const winPath = isWindows
    ? installPath
    : 'Z:' + installPath.split('/').join('\\')
  return [...args, '/quiet', '/S', '/SILENT', `/DIR=${winPath}`]
}

async function moveInstall(
  appName: string,
  newInstallPath: string
): Promise<InstallResult> {
  const cached = getItchioLibraryGameInfo(appName)
  const oldPath = cached?.install?.install_path
  if (!cached || !oldPath) {
    return { status: 'error', error: 'no current install path' }
  }
  logInfo(
    `itch.io moveInstall(${appName}): ${oldPath} -> ${newInstallPath}`,
    LogPrefix.Itchio
  )

  // Physically move the game folder into a fresh `<dest>/<Game Name>`
  // wrapper, mirroring the layout install() creates.
  const wrapperFolder = ensureGameWrapperFolder(
    newInstallPath,
    cached.title,
    appName
  )
  const moveResult = await moveGame(wrapperFolder, cached)
  if (moveResult.status === 'error') {
    removeEmptyWrapper(wrapperFolder)
    return moveResult
  }
  const movedPath = moveResult.installPath

  // Clean up the old wrapper folder
  removeEmptyWrapper(dirname(oldPath))

  await changeGameInstallPath(appName, movedPath)

  // Offline it happens before the next update
  await findCave(appName).catch((err) =>
    warn(`itch.io moveInstall(${appName}): could not follow the move:`, err)
  )
  return { status: 'done' }
}

/**
 * butlerd remembers absolute folders and would change the old one after the
 * game, or Zero's own folder with it, was moved. The game keeps its receipt,
 * so a scan registers it again where it is now.
 */
async function findCave(appName: string): Promise<string | undefined> {
  const info = getItchioLibraryGameInfo(appName)
  const folder = info?.install?.install_path
  if (!info?.caveId || !folder) return info?.caveId

  const client = await getClient()
  const { cave } = await client.call<FetchCaveResult>('Fetch.Cave', {
    caveId: info.caveId
  })
  const known = cave?.installInfo?.installFolder
  if (!known || isSameFolder(known, folder)) return info.caveId
  if (!existsSync(join(folder, '.itch', 'receipt.json.gz'))) return undefined

  const oldCaveId = info.caveId
  const platform = info.install.platform ?? 'Windows'
  if (!(await adoptCaveFromScan(appName, folder, platform, undefined))) {
    throw new Error(`butler could not find ${info.title} in ${folder}`)
  }
  // Removes the folder too, which can belong to another copy of Zero
  if (!existsSync(known)) {
    await client
      .call('Uninstall.Perform', { caveId: oldCaveId, hard: true })
      .catch((err) => warn('itch.io: failed to drop a stale cave:', err))
  }
  return getCaveId(appName)
}

// Queue a butlerd operation against the EXISTING cave only, passing a
// game/upload here would let butlerd switch the install to whatever upload
// the lenient install-info picked (possibly a different variant or even
// platform); with just the caveId butlerd sticks to the upload the cave
// was installed from, and reinstalls/updates into the same folder.
async function performCaveOperation(
  appName: string,
  reason: 'update' | 'reinstall',
  action: 'updating' | 'installing'
): Promise<InstallResult> {
  const info = getItchioLibraryGameInfo(appName)
  const gameId = gameIdFromAppName(appName)
  if (!info || gameId === undefined) {
    return { status: 'error', error: `Unknown itch.io app ${appName}` }
  }
  const platform = (info.install?.platform as InstallPlatform) ?? 'Windows'

  const logWriter = await createGameLogWriter(
    appName,
    'itchio',
    reason === 'update' ? 'update' : 'install'
  )
  try {
    const headline = `${
      reason === 'update' ? 'Updating' : 'Repairing'
    } ${appName} (${platform})`
    logInfo(headline, LogPrefix.Itchio)
    logWriter.logInfo(headline)

    const caveId = await findCave(appName)
    if (!caveId) {
      return {
        status: 'error',
        error: `butler did not install ${appName}; reinstall it instead`
      }
    }
    const client = await getClient()
    const { cave } = await client.call<FetchCaveResult>('Fetch.Cave', {
      caveId
    })
    const upload = cave?.upload
    if (!upload) {
      return {
        status: 'error',
        error: `could not resolve the installed upload for ${appName}`
      }
    }

    const queued = await runInstallQueue(appName, client, action, logWriter, {
      caveId,
      reason
    })

    // Re-resolve the executable/version from the cave afterwards: the
    // operation can change the upload's executable name or path, and
    // without this the cached install info would point at a stale binary.
    await persistInstalledCave(
      appName,
      client,
      queued.caveId,
      queued.installFolder,
      caveInstallInfo(info, gameId, cave, upload),
      platform
    )
    return { status: 'done' }
  } catch (err) {
    return failedInstall(reason, err)
  } finally {
    await closeWriter(logWriter)
  }
}

async function repair(appName: string): Promise<ExecResult> {
  const cached = getItchioLibraryGameInfo(appName)
  if (!cached?.is_installed) {
    return execFailure(`${appName} is not installed`)
  }
  const result = await performCaveOperation(appName, 'reinstall', 'installing')
  return result.status === 'error'
    ? execFailure(result.error ?? 'Repair failed')
    : { stdout: '', stderr: '', abort: result.status === 'abort' }
}

function getCaveId(appName: string): string | undefined {
  return getItchioLibraryGameInfo(appName)?.caveId
}

/**
 * butlerd removes its own `game-<id>` folder, the wrapper around it is ours.
 * Never recursively delete a non-empty directory here: if butlerd installed
 * without nesting (or the install was moved via changeGameInstallPath), this
 * can be the user's install root with every other game in it.
 */
function removeEmptyWrapper(folder: string) {
  try {
    if (existsSync(folder) && readdirSync(folder).length === 0) {
      rmdirSync(folder)
    }
  } catch (err) {
    warn(`itch.io: failed to delete wrapper folder ${folder}:`, err)
  }
}

async function uninstall(appName: string): Promise<ExecResult> {
  const removeFromLibrary = async () => {
    await removeShortcuts(new ItchioGame(appName))
    await removeNonSteamGame(new ItchioGame(appName))
    forceUninstall(appName)
  }
  // butlerd installed into `<wrapper>/game-<id>/` and removes the slug
  // folder on hard uninstall, but leaves the wrapper directory behind.
  // Capture the install path now so we can clean up the empty wrapper
  // ourselves after butlerd is done.
  const installPath = getItchioLibraryGameInfo(appName)?.install?.install_path
  try {
    const caveId = await findCave(appName)
    if (!caveId) {
      await removeFromLibrary()
      return { stdout: 'no cave', stderr: '' }
    }
    const client = await getClient()
    await client.call('Uninstall.Perform', { caveId, hard: true })
    if (installPath) removeEmptyWrapper(dirname(installPath))
    await removeFromLibrary()
    return { stdout: 'done', stderr: '' }
  } catch (err) {
    logError(
      ['itch.io uninstall failed:', (err as Error).message],
      LogPrefix.Itchio
    )
    return execFailure((err as Error).message)
  }
}

async function update(appName: string): Promise<InstallResult> {
  const cached = getItchioLibraryGameInfo(appName)
  if (!cached?.is_installed) {
    return { status: 'error', error: `${appName} is not installed` }
  }
  return performCaveOperation(appName, 'update', 'updating')
}

function forceUninstall(appName: string): void {
  installStore.delete(appName)
  saveInstallState(appName, false)
}

async function stop(appName: string): Promise<void> {
  const cached = getItchioLibraryGameInfo(appName)
  const executable = cached?.install?.executable
  if (!executable) {
    logWarning(
      `itch.io stop(${appName}): no executable recorded, nothing to kill`,
      LogPrefix.Itchio
    )
    return
  }
  killPattern(basename(executable))
  if (!isNative(appName)) await shutdownWine(await getAppSettings(appName))
}

async function isGameAvailable(appName: string): Promise<boolean> {
  const cached = getItchioLibraryGameInfo(appName)
  if (!cached?.is_installed) return false
  const local = cached.install?.install_path
  if (local && existsSync(join(local))) return true

  const caveId = getCaveId(appName)
  if (!caveId) return false
  try {
    const client = await getClient()
    const { cave } = await client.call<FetchCaveResult>('Fetch.Cave', {
      caveId
    })
    const installFolder = cave?.installInfo?.installFolder
    return Boolean(installFolder && existsSync(installFolder))
  } catch (err) {
    warn('itch.io isGameAvailable: Fetch.Cave failed:', err)
    return false
  }
}

// Per-game manager. The functions above hold the implementation and take
// `appName` explicitly; this class binds an app to satisfy the `Game`
// contract used by the class-based store-manager architecture.
export default class ItchioGame implements Game {
  constructor(public appName: string) {}

  getSettings(): Promise<GameSettings> {
    return getAppSettings(this.appName)
  }

  getGameInfo(): GameInfo {
    return (
      getItchioLibraryGameInfo(this.appName) ??
      missingGameInfo(this.appName, 'itchio', LogPrefix.Itchio)
    )
  }

  async getExtraInfo(): Promise<ExtraInfo> {
    const game = getItchioLibraryGameInfo(this.appName)
    const screenshots = await withTimeout(
      getItchioScreenshots(game?.store_url),
      SCREENSHOTS_TIMEOUT_MS,
      []
    )
    const description = game?.description ?? ''
    return {
      about: { description, shortDescription: description },
      reqs: [],
      releaseDate: undefined,
      storeUrl: game?.store_url,
      changelog: undefined,
      screenshots
    }
  }

  importGame(path: string, platform: InstallPlatform): Promise<ExecResult> {
    return importGame(this.appName, path, platform)
  }

  install(args: InstallArgs): Promise<InstallResult> {
    return install(this.appName, args)
  }

  isNative(): boolean {
    return isNative(this.appName)
  }

  launch(
    logWriter: LogWriter,
    _launchArguments?: LaunchOption,
    args?: string[]
  ): Promise<boolean> {
    return launch(this.appName, logWriter, args)
  }

  moveInstall(newInstallPath: string): Promise<InstallResult> {
    return moveInstall(this.appName, newInstallPath)
  }

  repair(): Promise<ExecResult> {
    return repair(this.appName)
  }

  // itch.io has no save sync
  async syncSaves(): Promise<CloudSyncResult> {
    return noCloudSaves(this.appName, 'itchio')
  }

  uninstall(): Promise<ExecResult> {
    return uninstall(this.appName)
  }

  update(): Promise<InstallResult> {
    return update(this.appName)
  }

  async forceUninstall(): Promise<void> {
    forceUninstall(this.appName)
  }

  stop(): Promise<void> {
    return stop(this.appName)
  }

  isGameAvailable(): Promise<boolean> {
    return isGameAvailable(this.appName)
  }
}
