import { wait, withTimeout } from 'backend/utils/with_timeout'
import { jsonValues } from 'backend/utils/text'
import { createHash } from 'crypto'
import { dirname, join } from 'path'
import { tmpdir, userInfo } from 'os'
import { spawn, spawnSync } from 'child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync
} from 'graceful-fs'
import { callRunner } from 'backend/launcher'
import { isMac, isWindows } from 'backend/constants/environment'
import {
  getHelperBin,
  getSteamLibraries,
  formatTime,
  sendProgressUpdate
} from 'backend/utils'
import { storesPath, userHome } from 'backend/constants/paths'
import { logError, logInfo, logWarning, LogPrefix } from 'backend/logger'
import type {
  CallRunnerOptions,
  ExecResult,
  InstallPlatform,
  Status
} from 'common/types'
import type {
  AureliaCloudSyncConfigResponse,
  AureliaConfigShowResponse,
  AureliaDownloadLimitResponse,
  AureliaInfoResponse,
  AureliaLibrariesResponse,
  AureliaProgressEvent,
  AureliaSteamRuntimeStatus
} from './aurelia_types'
import { onJsonLines, stripAnsi, windowsDaemonInfoPath } from './helpers'
import type {
  SteamInstallLibrary,
  SteamWindowsRuntimeStatus
} from 'common/types/steam'

export class AureliaError extends Error {
  readonly aborted: boolean
  /** Aurelia's error `type`, e.g. `disk_full`. */
  readonly kind?: string
  /** Aurelia's suggestion for the user. */
  readonly hint?: string
  constructor(message: string, aborted = false, kind?: string, hint?: string) {
    super(message)
    this.name = 'AureliaError'
    this.aborted = aborted
    this.kind = kind
    this.hint = hint
  }
}

/** Keeps Aurelia's session, config and cache under Zero's own config folder */
const aureliaConfigDir = join(storesPath, 'aurelia')

/** Sockets can't have long paths, which a portable folder may well have */
function socketFolder(): string {
  if (Buffer.byteLength(aureliaConfigDir) < 85) return aureliaConfigDir
  const id = createHash('md5').update(aureliaConfigDir).digest('hex')
  return join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), `zero-${id.slice(0, 8)}`)
}

/**
 * Aurelia's service, separate from the one of an Aurelia installed otherwise
 */
const aureliaDaemonSocket =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\aurelia-zero-${userInfo().username}`
    : join(socketFolder(), 'daemon.sock')

/** How long the service may take to start or to stop */
const SERVICE_WAIT_MS = 10_000

/** Elsewhere it sits beside the socket. */
const aureliaDaemonInfoPath =
  process.platform === 'win32'
    ? windowsDaemonInfoPath(aureliaDaemonSocket)
    : join(dirname(aureliaDaemonSocket), 'daemon.info')

function getAureliaPath(): string {
  const { dir, bin } = getHelperBin('aurelia')
  return dir ? join(dir, bin) : bin
}

/**
 * Identifies the Aurelia binary in use, so cached results can be dropped after it
 * changes.
 */
export function aureliaBinaryStamp(): string {
  const path = getAureliaPath()
  try {
    const { size, mtimeMs } = statSync(path)
    return `${path}:${size}:${mtimeMs}`
  } catch {
    // Found on PATH only
    return path
  }
}

// Aurelia ends at once if this asks for something the CPU can't do. Values which
// only turn features off (~) are fine, some games need them.
const cpuFeatures = process.env.OPENSSL_ia32cap
const badCpuFeatures =
  !!cpuFeatures && !/^(~[^:]*)?(:(~.*)?)?$/.test(cpuFeatures)

const aureliaEnv = {
  AURELIA_CONFIG_DIR: aureliaConfigDir,
  AURELIA_DAEMON_SOCKET: aureliaDaemonSocket,
  // Only Zero starts the service, and only when Steam is needed
  AURELIA_NO_SPAWN: '1',
  ...(badCpuFeatures && { OPENSSL_ia32cap: undefined })
}

/** Resolves once the service has ended */
type Service = Promise<{ ended: Promise<void> } | undefined>

/** The service holds the connection to Steam, so it is signed in to only once */
let service: Service | undefined
/** The last one, new commands are refused until it is gone */
let ending: Promise<void> = Promise.resolve()
let users = 0

/** The service writes this file once it takes commands */
function isServiceReady(): boolean {
  try {
    const info = JSON.parse(readFileSync(aureliaDaemonInfoPath, 'utf-8'))
    return info.owner_pid === process.pid
  } catch {
    return false
  }
}

async function startService(): Service {
  // One left behind would keep the test runner open
  if (process.env.CI === 'e2e') return
  try {
    if (!isWindows) {
      mkdirSync(dirname(aureliaDaemonSocket), { recursive: true, mode: 0o700 })
    }
    const child = spawn(
      getAureliaPath(),
      // It also ends with Zero
      ['daemon', '--owner-pid', String(process.pid)],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: { ...process.env, ...aureliaEnv }
      }
    )
    child.unref()
    let isRunning = true
    const ended = new Promise<void>((resolve) => {
      const end = (error?: unknown) => {
        isRunning = false
        if (error instanceof Error) {
          logError(
            ['Unable to start the Aurelia service', String(error)],
            LogPrefix.Steam
          )
        }
        resolve()
      }
      child.on('error', end)
      child.on('exit', () => end())
    })
    // Until then every command would sign in to Steam on its own
    const giveUp = Date.now() + SERVICE_WAIT_MS
    while (isRunning && !isServiceReady() && Date.now() < giveUp) {
      await wait(50)
    }
    return { ended }
  } catch (error) {
    logError(
      ['Unable to start the Aurelia service', String(error)],
      LogPrefix.Steam
    )
    return
  }
}

/** The running service, or a new one */
function ensureService(): Service {
  if (!service) {
    const started = startService()
    service = started
    void started
      .then((running) => running?.ended)
      .then(() => {
        if (service === started) service = undefined
      })
  }
  return service
}

/** Only with no command running, it would pause a download */
async function endService(running: Service) {
  const ended = (await running)?.ended
  if (!ended) return
  spawn(getAureliaPath(), ['daemon', 'drain'], {
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, ...aureliaEnv }
  }).on('error', () => undefined)
  await withTimeout(ended, SERVICE_WAIT_MS, undefined)
}

/**
 * Keeps the service running until the returned function is called. For jobs of
 * several commands, Steam limits how often one can sign in.
 */
export function holdAurelia(): () => void {
  users++
  let isHeld = true
  return () => {
    if (!isHeld) return
    isHeld = false
    users--
    if (users || !service) return
    // A failure must not stop the commands after it
    ending = endService(service).catch(() => undefined)
    service = undefined
  }
}

/** Keeps the service running until the job is done, if a command starts it */
export async function keepAurelia<T>(job: () => Promise<T>): Promise<T> {
  const release = holdAurelia()
  try {
    return await job()
  } finally {
    release()
  }
}

/** The other commands only read or change files on this computer */
function needsSteam(commandParts: string[]): boolean {
  const [command, action] = commandParts
  if (command === 'config') return commandParts.includes('--platform')
  if (command === 'install') {
    return !['list', 'pause', 'stop', 'forget'].includes(action)
  }
  return !['libraries', 'steam-wine', 'stop'].includes(command)
}

type AureliaPresence = 'online' | 'offline'

/** Configured Steam chat presence. */
export async function getAureliaPresence(): Promise<AureliaPresence> {
  const result = await runAurelia<{ chat_presence: AureliaPresence }>([
    'config',
    'presence'
  ])
  return result.chat_presence
}

/** Saves presence; the service reads it lazily. */
export async function setAureliaPresence(
  presence: AureliaPresence
): Promise<void> {
  await runAurelia(['config', 'presence', presence])
}

/** Whether Aurelia holds a Steam session. */
export function hasAureliaSession(): boolean {
  return existsSync(join(aureliaConfigDir, 'session.json'))
}

/** What Steam keeps in the registry on Windows, like where it is installed */
export function readSteamValue(name: string, subkey = ''): string | undefined {
  const { stdout } = spawnSync(
    'reg',
    ['query', `HKCU\\Software\\Valve\\Steam${subkey}`, '/v', name],
    { encoding: 'utf-8', windowsHide: true }
  )
  return stdout?.match(/REG_\w+\s+(.+)/)?.[1].trim()
}

/**
 * Aurelia only knows the folder of Steam's own cloud saves on Linux and macOS,
 * on Windows it has to be told. Saves went to a folder no game reads before.
 */
export function steamCloudPathArgs(appId: string): string[] {
  if (!isWindows) return []
  try {
    // Too long for a JSON number, its lower half is the account
    const id = readFileSync(
      join(aureliaConfigDir, 'session.json'),
      'utf-8'
    ).match(/"steam_id":\s*"?(\d+)/)?.[1]
    const steam = readSteamValue('SteamPath')
    if (!id || !steam || !existsSync(steam)) return []
    const folder = join('userdata', `${BigInt.asUintN(32, BigInt(id))}`, appId)

    // What was in step there says nothing about the right folder. Kept, an old
    // save in it would count as the newer one and replace the one in the cloud.
    const wrong = join(
      process.env.HOME || userHome,
      '.local/share/Steam',
      folder
    )
    if (existsSync(wrong)) {
      rmSync(join(aureliaConfigDir, 'cloud_sync', `${appId}.json`), {
        force: true
      })
      renameSync(wrong, `${wrong}.unused-${Date.now()}`)
    }
    return ['--path', join(steam, folder, 'remote')]
  } catch (error) {
    logWarning(['No Steam folder for cloud saves', error], LogPrefix.Steam)
    return []
  }
}

export async function runAureliaCommand(
  commandParts: string[],
  options: CallRunnerOptions = {}
): Promise<ExecResult> {
  return keepAurelia(async () => {
    await ending
    await (needsSteam(commandParts) ? ensureService() : service)
    const { dir, bin } = getHelperBin('aurelia')
    return callRunner(
      commandParts,
      { name: 'steam', logPrefix: LogPrefix.Steam, bin, dir },
      { ...options, env: { ...aureliaEnv, ...options.env } }
    )
  })
}

/**
 * Runs an `aurelia` command with `--json` and returns its parsed result.
 */
export async function runAurelia<T = unknown>(
  commandParts: string[],
  options: CallRunnerOptions = {}
): Promise<T> {
  const res = await runAureliaCommand([...commandParts, '--json'], {
    ...options,
    fullOutput: true
  })
  return parseAureliaJson<T>(res)
}

/** The last non-empty line of `text`, used to surface plain-text errors. */
const lastNonEmptyLine = (text: string) =>
  text.trim().split('\n').at(-1)!.trim()

export function parseAureliaJson<T>(res: ExecResult): T {
  if (res.abort) {
    throw new AureliaError('aurelia command was aborted', true)
  }

  // fall back to scanning stderr
  const stdout = stripAnsi(res.stdout)
  const stderr = stripAnsi(res.stderr)
  const parsed =
    [...jsonValues(stdout)].at(-1) ?? [...jsonValues(stderr)].at(-1)

  if (parsed === undefined) {
    const raw =
      res.error || lastNonEmptyLine(stderr) || lastNonEmptyLine(stdout)
    throw new AureliaError(raw || 'aurelia produced no JSON output')
  }
  if (
    parsed !== null &&
    typeof parsed === 'object' &&
    'error' in parsed &&
    parsed.error
  ) {
    // Errors and failed result lines.
    const { type, hint } = parsed as { type?: unknown; hint?: unknown }
    throw new AureliaError(
      String(parsed.error),
      false,
      typeof type === 'string' ? type : undefined,
      typeof hint === 'string' ? hint : undefined
    )
  }
  return parsed as T
}

/** Progress of install, update, verify and move */
export const makeAureliaProgressHandler = (appName: string, status: Status) =>
  onJsonLines<AureliaProgressEvent>((evt) => {
    if (evt.event !== 'progress') return

    // Match the MiB/s unit the other runners report.
    const downSpeed =
      typeof evt.speed_bps === 'number' ? evt.speed_bps / 1024 ** 2 : undefined

    sendProgressUpdate({
      appName,
      runner: 'steam',
      status,
      progress: {
        bytes: (evt.bytes_downloaded ?? 0) / 1024 ** 2,
        eta:
          typeof evt.eta_seconds === 'number'
            ? formatTime(Math.floor(evt.eta_seconds))
            : '--:--:--',
        percent:
          typeof evt.percent === 'number'
            ? Math.round(evt.percent * 100) / 100
            : undefined,
        downSpeed,
        diskSpeed: downSpeed,
        file: evt.file
      }
    })
  })

/** `platform_install` event of `aurelia play --json`. */
interface AureliaPlatformInstallEvent {
  state: 'started' | 'finished' | 'failed'
  platform: string
}

/**
 * Reports the game version Aurelia installs before a launch, when Steam had
 * swapped it for the other platform's.
 */
export const makeAureliaPlatformInstallHandler = (
  onEvent: (event: AureliaPlatformInstallEvent) => void
) =>
  onJsonLines<AureliaPlatformInstallEvent & { event: string }>(
    ({ event, state, platform }) => {
      if (event !== 'platform_install' || typeof platform !== 'string') return
      if (state && ['started', 'finished', 'failed'].includes(state)) {
        onEvent({ state, platform })
      }
    }
  )

export const makeAureliaQrHandler = (
  onUrl: (url: string) => void,
  onScanned?: () => void
) =>
  onJsonLines<{ event: string; url: string }>(({ event, url }) => {
    if (event === 'qr_challenge' && typeof url === 'string') {
      onUrl(url)
    } else if (event === 'qr_scanned') {
      onScanned?.()
    }
  })

/** One status line of `aurelia login --json` while it runs. */
interface AureliaLoginEvent {
  event?: string
  /** For `guard_required`: `email` | `device` | `device_confirmation`. */
  type?: string
  message?: string
}

export const makeAureliaLoginHandler = (
  onEvent: (event: AureliaLoginEvent) => void
) =>
  onJsonLines<AureliaLoginEvent>((event) => {
    if (typeof event.event === 'string') onEvent(event)
  })

/**
 * Fetches Steam store details for one or more app ids via `aurelia info`.
 */
export async function fetchAureliaInfo(
  appIds: string[],
  options: { extended?: boolean; language?: string } = {}
): Promise<AureliaInfoResponse[]> {
  if (!appIds.length) {
    return []
  }
  const result = await runAurelia<AureliaInfoResponse | AureliaInfoResponse[]>([
    'info',
    ...appIds,
    ...(options.extended ? ['--extended'] : []),
    ...(options.language ? ['-l', options.language] : [])
  ])
  return Array.isArray(result) ? result : [result]
}

/** Outcome of turning Aurelia's sync off. */
type AureliaCloudSyncOff = 'off' | 'game-override' | 'unsupported'

/** Zero owns sync; idempotent per launch. */
export async function disableAureliaCloudSync(
  appId: string
): Promise<AureliaCloudSyncOff> {
  try {
    const state = await runAurelia<AureliaCloudSyncConfigResponse>([
      'config',
      'cloud-sync',
      'off'
    ])
    if (state.enable_cloud_sync !== false) {
      throw new Error('config cloud-sync off did not apply')
    }
    return state.game_overrides?.[appId] ? 'game-override' : 'off'
  } catch (error) {
    logWarning(
      [
        "Could not turn off Aurelia's own Steam Cloud sync (Aurelia too old?)",
        error
      ],
      LogPrefix.Steam
    )
    return 'unsupported'
  }
}

export async function getSteamLibraryPath(): Promise<string | undefined> {
  try {
    const config = await runAurelia<AureliaConfigShowResponse>([
      'config',
      'show'
    ])
    return config.steam_library_path || undefined
  } catch (error) {
    logError(
      ['Unable to read Aurelia config for Steam library path', error],
      LogPrefix.Steam
    )
    return undefined
  }
}

/** Global download limit, kbit/s. */
export async function getSteamDownloadLimit(): Promise<number> {
  try {
    const result = await runAurelia<AureliaDownloadLimitResponse>([
      'config',
      'download-limit'
    ])
    return result.download_limit_kbit ?? 0
  } catch (error) {
    logWarning(['Unable to read Steam download limit', error], LogPrefix.Steam)
    return 0
  }
}

/** Zero removes the limit. */
export async function setSteamDownloadLimit(kbit: number): Promise<number> {
  const value = kbit > 0 ? String(Math.round(kbit)) : 'off'
  const result = await runAurelia<AureliaDownloadLimitResponse>([
    'config',
    'download-limit',
    value
  ])
  logInfo(['Steam download limit set to', value], LogPrefix.Steam)
  return result.download_limit_kbit ?? 0
}

/** When Aurelia downloads a game version the user switched to. */
type SteamPlatformSwitchInstall = 'play' | 'switch'

export async function getSteamPlatformSwitchInstall(): Promise<SteamPlatformSwitchInstall> {
  const result = await runAurelia<{
    platform_switch_install: SteamPlatformSwitchInstall
  }>(['config', 'platform-switch-install'])
  return result.platform_switch_install
}

export async function setSteamPlatformSwitchInstall(
  mode: SteamPlatformSwitchInstall
): Promise<SteamPlatformSwitchInstall> {
  const result = await runAurelia<{
    platform_switch_install: SteamPlatformSwitchInstall
  }>(['config', 'platform-switch-install', mode])
  logInfo(['Steam platform switch install set to', mode], LogPrefix.Steam)
  return result.platform_switch_install
}

/** The in-Wine Windows Steam runtime status. */
export async function getSteamRuntimeStatus(): Promise<SteamWindowsRuntimeStatus> {
  try {
    const status = await runAurelia<AureliaSteamRuntimeStatus>([
      'steam-wine',
      'status'
    ])
    return {
      installed: status.steam_exe_present,
      loggedIn: status.logged_in,
      savedLogin: status.saved_login ?? false,
      running: status.running,
      supported: status.supported,
      runnerConfigured: status.steam_wine_runner_configured,
      runnerPath: status.steam_wine_runner ?? undefined,
      winePrefix: status.wine_prefix
    }
  } catch (error) {
    logWarning(
      ['Unable to read the Windows Steam runtime status', error],
      LogPrefix.Steam
    )
    return {
      installed: false,
      loggedIn: false,
      savedLogin: false,
      running: false,
      supported: false,
      runnerConfigured: false
    }
  }
}

/** The Windows Steam client's own library root inside its Wine prefix. */
function windowsSteamLibraryRoot(winePrefix?: string): string | undefined {
  if (!winePrefix) return undefined
  const root = join(winePrefix, 'drive_c', 'Program Files (x86)', 'Steam')
  return existsSync(join(root, 'steamapps')) ? root : undefined
}

/**
 * Lists the Steam library folders a game can be installed into.
 *
 * On macOS a Windows build can install into the Steam client inside the
 * Windows Steam prefix, so that library is listed (and preferred) when it
 * exists. Aurelia is still the source for the host libraries; the filesystem
 * fallback covers a failed or unsupported Aurelia call.
 */
export async function getSteamInstallLibraries(
  platform?: InstallPlatform
): Promise<SteamInstallLibrary[]> {
  const libraries: SteamInstallLibrary[] = []
  const seen = new Set<string>()
  const add = (
    path: string,
    freeBytes: number | null,
    source: SteamInstallLibrary['source']
  ) => {
    const normalized = path.replace(/[/\\]+$/, '')
    if (!normalized || seen.has(normalized)) return
    seen.add(normalized)
    libraries.push({ path: normalized, free_bytes: freeBytes, source })
  }

  if (isMac && platform === 'Windows') {
    const runtime = await getSteamRuntimeStatus()
    const root = windowsSteamLibraryRoot(runtime.winePrefix)
    if (root) add(root, null, 'windows')
  }

  try {
    const result = await runAurelia<AureliaLibrariesResponse>(['libraries'])
    result.libraries?.forEach((library) =>
      add(library.path, library.free_bytes, 'host')
    )
  } catch (error) {
    logWarning(
      ['Unable to list Steam install libraries', error],
      LogPrefix.Steam
    )
  }

  if (!libraries.length) {
    const roots = await getSteamLibraries()
    roots
      .filter((root) => existsSync(join(root, 'steamapps')))
      .forEach((root) => add(root, null, 'host'))
  }

  return libraries
}
