import type LogWriter from 'backend/logger/log_writer'
import type { GamePrograms } from 'backend/running_game'
import {
  BuildItem,
  GOGCloudSavesLocation,
  GogInstallPlatform
} from './types/gog'
import { LegendaryInstallPlatform, GameMetadataInner } from './types/legendary'
import { NileInstallPlatform } from './types/nile'
import {
  ItchioGameClassification,
  ItchioGameSource,
  ItchioGameStatus
} from './types/itchio'
import type { DisplayUnits } from './format'
import type { FreeGameStore } from './types/discounts'
import { ZoomDownloadFile, ZoomInstallPlatform } from './types/zoom'
import {
  SteamDrmInfo,
  SteamInstallLanguages,
  SteamLinuxRuntimeChoice
} from './types/steam'
import { TitleBarOverlay } from 'electron'
import { ChildProcess } from 'child_process'
import type { HowLongToBeatInfo } from 'backend/wiki_game_info/howlongtobeat'

export type Runner =
  | 'legendary'
  | 'gog'
  | 'sideload'
  | 'nile'
  | 'zoom'
  | 'itchio'
  | 'steam'
  | 'humble-bundle'
  | 'ea'
  | 'ubisoft'

export type DialogType = 'MESSAGE' | 'ERROR'

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'dangerSubtle'
  | 'link'
  | 'tertiary'

export interface ButtonOptions {
  text: string
  onClick?: () => void
  variant?: ButtonVariant
}

export type LaunchParams = {
  appName: string
  launchArguments?: LaunchOption
  runner: Runner
  skipVersionCheck?: boolean
  args?: string[]
}

export type LaunchOption =
  | BaseLaunchOption
  | AltExeLaunchOption
  | DLCLaunchOption

// Option to append extra parameters to the launch command
interface BaseLaunchOption {
  type?: 'basic'
  name: string
  parameters: string
  // Steam launch entry id
  steamLaunchId?: string
}

// Option to launch an alternative executable instead
interface AltExeLaunchOption {
  type: 'altExe'
  executable: string
}

// Option to launch a DLC (another game) instead of the base game
interface DLCLaunchOption {
  type: 'dlc'
  dlcAppName: string
  dlcTitle: string
}

interface About {
  description: string
  shortDescription: string
}

export type ExperimentalFeatures = {
  enableHelp: boolean
  cometSupport: boolean
  steamExperimentalSupport?: boolean
}

/** The programs which do the work for the stores */
export type HelperName =
  | 'legendary'
  | 'gogdl'
  | 'comet'
  | 'nile'
  | 'aurelia'
  | 'butler'

export interface AppSettings extends GameSettings {
  addDesktopShortcuts: boolean
  addStartMenuShortcuts: boolean
  addSteamShortcuts: boolean
  altGogdlBin: string
  altCometBin: string
  altLegendaryBin: string
  legendaryApiTimeout?: number
  altNileBin: string
  altButlerBin: string
  altAureliaBin: string
  autoUpdateGames: boolean
  startSteam: boolean
  blackScreen: boolean
  disableGameTracking: boolean
  checkForAppUpdates: boolean
  backupSaves: boolean
  maxSaveBackupSize: number
  customCSS: string
  customThemesPath: string
  customWinePaths: string[]
  logo?: 'clean' | 'worn' | 'cut'
  /** Like #c4161c */
  iconColor?: string
  lightIcon?: boolean
  defaultInstallPath: string
  defaultSteamPath: string
  sharedWinePrefix: string
  defaultWinePrefix: string // only here for backwards compatibility, don't use in new code
  defaultWinePrefixDir: string
  disableController: boolean
  disableGuideButton: boolean
  disablePlaytimeSync: boolean
  disableSmoothScrolling: boolean
  disableLogs: boolean
  disableDiscounts: boolean
  disableAnimations: boolean
  discordRPC: boolean
  disableGOGPresence: boolean
  downloadNoHttps: boolean
  downloadProtonToSteam: boolean
  egsLinkedPath: string
  exitToTray: boolean
  gamepadRepeatDelay: number
  gamepadInitialRepeatDelay: number
  gamepadDeadzone: number
  gamepadButtonMapping: Partial<Record<RemappableGamepadAction, number | null>>
  noTrayIcon: boolean
  experimentalFeatures?: ExperimentalFeatures
  framelessWindow: boolean
  /** Stores whose new free games are shown as a notification */
  freeGameNotifications?: FreeGameStore[]
  hideChangelogsOnStartup: boolean
  hideWindowOnProtocolLaunch: boolean
  libraryTopSection: LibraryTopSectionOptions
  maxWorkers: number
  downloadUnits: DisplayUnits
  minimizeOnLaunch: boolean
  minimizeToTray: boolean
  startInConsoleMode: boolean
  rememberConsoleMode: boolean
  enableControllerInConsoleMode: boolean
  startInTray: boolean
  allowInstallationBrokenAnticheat: boolean
  disableUMU: boolean
  verboseLogs: boolean
  defaultSteamRuntime: SteamRuntimeName | false
  showValveProton: boolean
  steamGridDbApiKey: string
}

export type LibraryTopSectionOptions =
  | 'disabled'
  | 'recently_played'
  | 'recently_played_installed'
  | 'favourites'

export type ExecResult = {
  stderr: string
  stdout: string
  fullCommand?: string
  error?: string
  abort?: boolean
  exitCode?: number
}

export interface ExtraInfo {
  about?: About
  reqs: Reqs[]
  releaseDate?: string
  storeUrl?: string
  changelog?: string
  genres?: string[]
  background?: string
  cover?: string
  score?: string
  platforms?: InstallPlatform[]
  screenshots?: GameScreenshot[]
  steamDrm?: SteamDrmInfo
}

export interface GameScreenshot {
  full: string
  thumbnail?: string
}

export type GameAchievement = {
  achievement_id: string
  achievement_key: string
  visible: boolean
  name: string
  description: string
  image_url_unlocked: string
  image_url_locked: string
  rarity: number
  date_unlocked: string | null
  rarity_level_description: string
  rarity_level_slug: string
}

export interface GameInfo {
  runner: Runner
  store_url?: string
  app_name: string
  art_cover: string
  art_logo?: string
  art_background?: string
  art_icon?: string
  art_square: string
  cloud_save_enabled?: boolean
  developer?: string
  extra?: ExtraInfo
  folder_name?: string
  install: Partial<InstalledInfo>
  installable?: boolean
  is_installed: boolean
  namespace?: string
  // NOTE: This is the save folder without any variables filled in...
  save_folder?: string
  // ...and this is the folder with them filled in
  save_path?: string
  gog_save_location?: GOGCloudSavesLocation[]
  title: string
  canRunOffline: boolean
  thirdPartyManagedApp?: string
  isEAManaged?: boolean
  isUbisoftManaged?: boolean
  /** Of all ways to start a game of Ubisoft Connect, in the order of its links */
  launchNames?: string[]
  is_mac_native?: boolean
  is_linux_native?: boolean
  availablePlatforms?: InstallPlatform[]
  // True for Steam games that come from a Steam Family member's library
  isFamilyShare?: boolean
  itchio_source?: ItchioGameSource
  itchio_status?: ItchioGameStatus
  itchio_classification?: ItchioGameClassification
  // Steam game pulled from the store
  storeStatus?: 'removed' | 'delisted'
  // Steam licence, not in GetOwnedGames
  licenseOnly?: boolean
  browserUrl?: string
  description?: string
  //used for store release versions. if remote !== local, then update
  version?: string
  dlcList?: GameMetadataInner[]
  customUserAgent?: string
  launchFullScreen?: boolean
  /** Id of the Add Game preset this entry was created from, if any. */
  presetId?: string
  /** Launcher preset this game was discovered from. */
  sourcePresetId?: string
  /** Store-specific id (e.g. Ubisoft game id) for scanned games. */
  storeGameId?: string
  /** Link or Microsoft Store app which starts the game, instead of a file. */
  launchUrl?: string
  overrides?: GameMetadataOverride
}

export interface StoreApp {
  name: string
  id: string
}

/** What starts a game that is not from a store */
export interface GameTarget {
  target: string
  title: string
}

/** Title and images the user picked instead of the ones of the store */
export interface GameMetadataOverride {
  title?: string
  art_cover?: string
  art_square?: string
  /** Unset: only on the cover of the store */
  show_logo?: boolean
}

export type HDRMode = 'auto' | 'force' | 'off'
export type NVAPIMode = 'auto' | 'off' | 'force'

export interface GameSettings {
  autoInstallDxvk: boolean
  autoInstallVkd3d: boolean
  autoInstallDxvkNvapi: boolean
  autoSyncSaves: boolean
  battlEyeRuntime: boolean
  DXVKFpsCap: string //Entered as string but used as number
  eacRuntime: boolean
  enableDXVKFpsLimit: boolean
  enableEsync: boolean
  enableFSR: boolean
  enableMsync: boolean
  enableFsync: boolean
  enableWineWayland: boolean
  /** @deprecated use hdrMode */
  enableHDR: boolean
  hdrMode?: HDRMode
  nvapiMode?: NVAPIMode
  disableNTSync?: boolean
  fsr4Upgrade?: boolean
  dlssUpgrade?: boolean
  useOptiScaler?: boolean
  umuGameId?: string
  disableProtonFixes?: boolean
  enableWoW64: boolean
  gamescope: GameScopeSettings
  enviromentOptions: EnviromentVariable[]
  ignoreGameUpdates: boolean
  language: string
  /** Seconds. A game without one, or with -1, follows the general setting */
  launchDelay?: number
  /** Program to wait for if Zero does not find the game by itself */
  gameProgram?: string
  launcherArgs: string
  lastUsedLaunchOption?: LaunchOption
  maxSharpness?: number
  nvidiaPrime: boolean
  offlineMode: boolean
  preferSystemLibs: boolean
  showFps: boolean
  showMangohud: boolean
  targetExe: string
  useGameMode: boolean
  steamRuntime: SteamRuntimeName | false
  // Steam games: Aurelia's runtime container
  aureliaLinuxRuntime?: SteamLinuxRuntimeChoice
  // Steam games: custom compatdata folder
  steamPrefix?: string
  wineCrossoverBottle: string
  winePrefix: string
  wineVersion: WineInstallation
  wrapperOptions: WrapperVariable[]
  savesPath: string
  savesPathFingerprint?: string
  savePathIsCustom?: boolean
  gogSaves?: GOGCloudSavesLocation[]
  beforeLaunchScriptPath: string
  afterLaunchScriptPath: string
  disableUMU: boolean
  verboseLogs: boolean
  advertiseAvxForRosetta: boolean
}

export type Status =
  | 'installing'
  | 'importing'
  | 'updating'
  | 'launching'
  | 'playing'
  | 'uninstalling'
  | 'repairing'
  | 'done'
  | 'canceled'
  | 'moving'
  | 'queued'
  | 'error'
  | 'syncing-saves'
  | 'notAvailable'
  | 'notSupportedGame'
  | 'notInstalled'
  | 'installed'
  | 'redist'
  | 'extracting'
  | 'winetricks'

/** What the last check for a newer Zero found, `current` is no newer one */
export interface AppUpdate {
  status: 'current' | 'available' | 'downloading' | 'ready'
  percent?: number
  /** Its version and commit */
  name?: string
  /** From the page of the release, as HTML */
  changes?: string
}

export interface GameStatus {
  appName: string
  progress?: InstallProgress
  folder?: string
  context?: string // Additional context e.g current step
  runner?: Runner
  status: Status
}

export interface InstallProgress {
  bytes?: number
  eta: string
  folder?: string
  percent?: number
  downSpeed?: number
  diskSpeed?: number
  file?: string
}
export interface InstalledInfo {
  executable: string
  install_path: string
  install_size: string
  install_size_bytes?: number
  is_dlc: boolean
  isDosbox?: boolean
  dosboxConf?: string[]
  version: string
  platform: InstallPlatform
  appName?: string
  installedWithDLCs?: boolean // OLD DLC boolean (all dlcs installed)
  installedDLCs?: string[] // New installed GOG DLCs array
  language?: string // For GOG games
  versionEtag?: string // Checksum for checking GOG updates
  buildId?: string // For verifing and version pinning of GOG games
  branch?: string // GOG beta channels
  // Whether to skip update check for this title (currently only used for GOG as it is the only platform actively supporting version rollback)
  pinnedVersion?: boolean
  cyberpunk?: {
    // Cyberpunk compatibility options
    modsEnabled: boolean
    modsToLoad: string[] // If this is empty redmod will load mods in alphabetic order
  }
}

export interface Reqs {
  minimum: string
  recommended: string
  title: string
}

export type SyncType =
  | '--skip-upload'
  | '--skip-download'
  | '--force-download'
  | '--force-upload'

export type CloudSyncState =
  | 'ok'
  | 'conflicts'
  | 'incomplete'
  | 'failed'
  | 'unknown'

export type CloudSyncReason =
  | 'no-path'
  | 'offline'
  | 'lock'
  | 'unresolved-vars'
  | 'conflict'
  | 'not-supported'
  | 'provider-error'

export interface CloudSyncCounts {
  local?: number
  cloud?: number
  deletedLocal?: number
  deletedCloud?: number
}

export interface CloudSyncResult {
  appName: string
  runner: Runner
  state: CloudSyncState
  action?: 'upload' | 'download' | 'none'
  reason?: CloudSyncReason
  remoteDate?: string
  localDate?: string
  counts?: CloudSyncCounts
  output: string
}

export interface DetectSavePathsResult {
  paths: string | GOGCloudSavesLocation[]
  updated: boolean
  cancelled?: boolean
}

export interface SaveBackupEntry {
  id: string
  createdAt: string
  location: string
  changed: number
  deleted: number
  isCurrent?: boolean
}

export type UserInfo = {
  account_id: string
  displayName: string
  user: string
}
export interface WineInstallation {
  bin: string
  name: string
  type: 'wine' | 'proton' | 'crossover' | 'toolkit'
  lib?: string
  lib32?: string
  wineserver?: string
}

export interface InstallArgs {
  path: string
  platformToInstall: InstallPlatform
  installDlcs?: Array<string>
  // DLCs left out, Steam only
  skippedDlcs?: Array<string>
  sdlList?: string[]
  installLanguage?: string
  branch?: string
  build?: string
  dependencies?: string[]
  zoomFileIds?: string[]
}

export interface InstallParams extends InstallArgs {
  appName: string
  gameInfo: GameInfo
  runner: Runner
  /** Only in the history of older versions */
  size?: string
  sizeBytes?: number
}

export interface UpdateParams {
  appName: string
  runner: Runner
  gameInfo: GameInfo
  installDlcs?: Array<string>
  installLanguage?: string
  build?: string
  branch?: string
}

export interface GOGLoginData {
  access_token: string
  refresh_token: string
  user_id: string
  error?: boolean
}

export interface GOGImportData {
  appName: string
  buildId: string
  title: string
  tasks: Array<{
    category: string
    isPrimary?: boolean
    languages?: Array<string>
    arguments?: Array<string> | string
    path: string
    name: string
    type: string
  }>
  installedLanguage: string
  platform: GogInstallPlatform
  versionName: string
  dlcs: string[]
}

export interface LaunchPreperationResult {
  success: boolean
  failureReason?: string
  rpcClient?: RpcClient
  mangoHudCommand?: string[]
  gameModeBin?: string
  gameScopeCommand?: string[]
  steamRuntime?: string[]
  offlineMode?: boolean
}

export interface RpcClient {
  destroy(): void
}

export type OutputStream = 'stdout' | 'stderr'

export interface CallRunnerOptions {
  logMessagePrefix?: string
  logWriters?: LogWriter[]
  logSanitizer?: (line: string) => string
  env?: Record<string, string> | NodeJS.ProcessEnv
  /** Programs to start the command with (MangoHud, GameMode, ...) */
  wrappers?: string[]
  onOutput?: (
    output: string,
    child: ChildProcess,
    stream?: OutputStream
  ) => void
  abortId?: string
  cwd?: string
  /**
   * For games: wait until none of them runs, not just the started one. When it
   * is there but undefined, Windows only starts the game.
   */
  programs?: GamePrograms
  // Keep all of stdout, untrimmed
  fullOutput?: boolean
}

export interface EnviromentVariable {
  key: string
  value: string
}

interface WrapperVariable {
  exe: string
  args: string
}

type AntiCheat =
  | 'Arbiter'
  | 'BattlEye'
  | 'Denuvo Anti-Cheat'
  | 'Easy Anti-Cheat'
  | 'EQU8'
  | 'FACEIT'
  | 'FairFight'
  | 'Mail.ru Anti-Cheat'
  | 'miHoYo Protect'
  | 'miHoYo Protect 2'
  | 'NEAC Protect'
  | 'Nexon Game Security'
  | 'nProtect GameGuard'
  | 'PunkBuster'
  | 'RICOCHET'
  | 'Sabreclaw'
  | 'Treyarch Anti-Cheat'
  | 'UNCHEATER'
  | 'Unknown (Custom)'
  | 'VAC'
  | 'Vanguard'
  | 'Warden'
  | 'XIGNCODE3'
  | 'Zakynthos'

export interface AntiCheatInfo {
  status: 'Broken' | 'Denied' | 'Working' | 'Running' | 'Supported'
  anticheats: AntiCheat[]
  notes: string[]
  native: boolean
  storeIds: {
    epic?: {
      namespace: string
      slug: string
    }
    steam?: string
  }
  reference: string
  updates: AntiCheatReference[]
}

interface AntiCheatReference {
  name: string
  date: string
  reference: string
}

export interface Runtime {
  id: number
  name: string
  created_at: string
  architecture: string
  url: string
}

export type RuntimeName = 'eac_runtime' | 'battleye_runtime' | 'umu'

export type RecentGame = {
  appName: string
  title: string
  /** Store the game came from. */
  runner?: Runner
}

export type HiddenGame = RecentGame

/** The drive is named when all of it is not there */
export type MissingPath = { path: string; drive?: string }

export type RefreshOptions = {
  checkForUpdates?: boolean
  library?: Runner | 'all'
  runInBackground?: boolean
}

export interface WineVersionInfo extends VersionInfo {
  isInstalled: boolean
  hasUpdate: boolean
  installDir: string
}

/**
 * Actions that can be bound to a different physical button in
 * Settings → Gamepad. Directions (d-pad/sticks) come from axes/buttons that
 * are already conventional and are not remappable.
 */
export type RemappableGamepadAction =
  | 'mainAction'
  | 'back'
  | 'altAction'
  | 'rightClick'
  | 'prevPage'
  | 'nextPage'
  | 'prevTab'
  | 'nextTab'
  | 'enter'
  | 'guide'

export type ValidGamepadAction = GamepadActionArgs['action']

export type GamepadActionArgs =
  | GamepadActionArgsWithMetadata
  | GamepadActionArgsWithoutMetadata

interface GamepadActionArgsWithMetadata {
  action: 'rightClick'
  metadata: {
    elementTag: string
    x: number
    y: number
  }
}

interface GamepadActionArgsWithoutMetadata {
  action:
    | 'padUp'
    | 'padDown'
    | 'padLeft'
    | 'padRight'
    | 'leftStickUp'
    | 'leftStickDown'
    | 'leftStickLeft'
    | 'leftStickRight'
    | 'rightStickUp'
    | 'rightStickDown'
    | 'rightStickLeft'
    | 'rightStickRight'
    | 'prevTab'
    | 'nextTab'
    | 'mainAction'
    | 'back'
    | 'altAction'
    | 'prevPage'
    | 'nextPage'
    | 'esc'
    | 'tab'
    | 'shiftTab'
    | 'keyboardClick'
    | 'enter'
    | 'sort'
    | 'guide'
  metadata?: undefined
}

export type InstallPlatform =
  | LegendaryInstallPlatform
  | GogInstallPlatform
  | NileInstallPlatform
  | ZoomInstallPlatform
  | 'Browser'

export type ConnectivityStatus = 'offline' | 'check-online' | 'online'

export interface Tools {
  exe?: string
  tool: string
  appName: string
  runner: Runner
}

export interface Tool {
  name: string
  url: string
  os: string
  strip?: number
}

export type DMStatus = 'done' | 'error' | 'abort' | 'paused'
export interface DMQueueElement {
  type: 'update' | 'install'
  params: InstallParams
  addToQueueTime: number
  startTime: number
  endTime: number
  status?: DMStatus
  /** Set while a paused game waits. */
  pausedAt?: number
}

type ProtonVerb =
  | 'run'
  | 'waitforexitandrun'
  | 'runinprefix'
  | 'destroyprefix'
  | 'getcompatpath'
  | 'getnativepath'

export type WineCommandArgs = {
  commandParts: string[]
  wait?: boolean
  protonVerb?: ProtonVerb
  gameSettings?: GameSettings
  gameInstallPath?: string
  installFolderName?: string
  options?: CallRunnerOptions
  startFolder?: string
  skipPrefixCheckIKnowWhatImDoing?: boolean
  ignoreLogging?: boolean
  logToApp?: { appName: string; runner: Runner }
}

export interface SaveSyncArgs {
  arg: string | undefined
  path: string
  appName: string
  runner: Runner
}

export interface ImportGameArgs {
  appName: string
  path: string
  runner: Runner
  platform: InstallPlatform
  winePrefix?: string
  wineVersion?: WineInstallation
  wineCrossoverBottle?: string
}

export interface MoveGameArgs {
  appName: string
  path: string
  runner: Runner
  /** Steam only: close a running Steam for the move and start it again after. */
  restartSteam?: boolean
  /** Steam only: which copy to keep when the destination has one too. */
  unify?: MoveUnify
}

/** `destination`: delete the copy being moved. `source`: replace the other one. */
export type MoveUnify = 'destination' | 'source'

/** Steam move result for the frontend. */
export interface MoveGameOutcome {
  /** Already installed at the destination. */
  duplicate?: boolean
  /** Notes from a finished move. */
  warnings?: string[]
}

export interface DiskSpaceData {
  free: number
  diskSize: number
  message: string
  validPath: boolean
}

export interface ToolArgs {
  appName: string
  action: 'backup' | 'restore'
}

export type StatusPromise = Promise<{
  status: 'done' | 'error' | 'abort'
  error?: string
}>

export interface GameScoreInfo {
  score: string
  urlid: string
}

/**
 * Critic scores resolved from third-party providers (Metacritic, OpenCritic),
 * independently of PCGamingWiki.
 */
export interface GameScores {
  metacritic?: GameScoreInfo
  opencritic?: GameScoreInfo
}
export interface PCGamingWikiInfo {
  steamID: string
  howLongToBeatID: string
  metacritic: GameScoreInfo
  opencritic: GameScoreInfo
  igdb: GameScoreInfo
  direct3DVersions: string[]
  genres: string[]
  releaseDate: string[]
  cover?: string
}

export interface AppleGamingWikiInfo {
  crossoverRating: string
  wineRating: string
  crossoverLink: string
}

export interface GamesDBInfo {
  steamID: string
}

export interface ProtonDBCompatibilityInfo {
  level: string
}

export interface SteamDeckComp {
  category: number
}

export interface SteamInfo {
  compatibilityLevel: string | null
  steamDeckCatagory: number | null
}

export interface WikiInfo {
  pcgamingwiki: PCGamingWikiInfo | null
  applegamingwiki: AppleGamingWikiInfo | null
  howlongtobeat: HowLongToBeatInfo | null
  gamesdb: GamesDBInfo | null
  steamInfo: SteamInfo | null
  umuId: string | null
  scores?: GameScores
}

/** The projects whose Wine and Proton builds can be installed */
export type Type =
  | 'GE-Proton'
  | 'Wine-Crossover'
  | 'Wine-Staging-macOS'
  | 'Game-Porting-Toolkit'
  | 'Proton-CachyOS'

export interface VersionInfo {
  version: string
  type: Type
  date: string
  download: string
  downsize: number
  disksize: number
  checksum: string
  release_notes_link: string
}

export type WineManagerStatus =
  | { status: 'idle' | 'unzipping' }
  | { status: 'downloading'; percentage: number; avgSpeed: number; eta: string }

export type DownloadManagerState = 'idle' | 'running' | 'paused' | 'stopped'

export interface WindowProps extends Electron.Rectangle {
  maximized: boolean
  frame?: boolean
  titleBarStyle?: 'default' | 'hidden' | 'hiddenInset'
  titleBarOverlay?: TitleBarOverlay | boolean
}

export interface GameScopeSettings {
  enableUpscaling: boolean
  enableLimiter: boolean
  enableForceGrabCursor: boolean
  enableHDR?: boolean
  enableAdaptiveSync?: boolean
  windowType: string
  gameWidth: string
  gameHeight: string
  upscaleWidth: string
  upscaleHeight: string
  upscaleMethod: string
  fpsLimiter: string
  fpsLimiterNoFocus: string
  additionalOptions: string
}

export interface InstallSize {
  download_size: number
  disk_size: number
}

/** The part for all languages is `*` */
export type PerLanguageSize = Record<string, InstallSize | undefined>

export interface DLCInfo extends Partial<InstallSize> {
  app_name: string
  title: string
  perLangSize?: PerLanguageSize
}

export interface TagSize {
  tag: string
  size: number
}

/** What a game needs and offers before its install. Optional: some stores */
export interface InstallInfo {
  game: {
    owned_dlc: DLCInfo[]
    branches?: (string | null)[]
    // Folder of the default library of Steam
    path?: string
  }
  manifest: InstallSize & {
    // Without DLCs
    base?: InstallSize
    perLangSize?: PerLanguageSize
    tag_disk_size?: TagSize[]
    tag_download_size?: TagSize[]
    builds?: BuildItem[]
    // Redistributables
    dependencies?: string[]
  } & Partial<SteamInstallLanguages>
  files?: { game: ZoomDownloadFile[]; extras: ZoomDownloadFile[] }
  installedFileIds?: string[]
}

export interface KnownFixesInfo {
  title: string
  notes?: Record<string, string>
  winetricks?: string[]
  runInPrefix?: string[]
  envVariables?: Record<string, string>
  wikiLink?: string
}

export interface KnownFixesFile {
  amazon: Record<string, KnownFixesInfo>
  epic: Record<string, KnownFixesInfo>
  gog: Record<string, KnownFixesInfo>
  itchio?: Record<string, KnownFixesInfo>
  zoom: Record<string, KnownFixesInfo>
  // Not published upstream yet
  steam?: Record<string, KnownFixesInfo>
  'humble-bundle'?: Record<string, KnownFixesInfo>
}

export interface UploadedLogData {
  // Descriptive name of the log file (e.g. "Game log of ...")
  name: string
  // Time the log file was uploaded (used to know whether it expired)
  uploadedAt: number
}

export interface ControllerBattery {
  name: string
  capacity: number
  /** The system only knows a rough level, `capacity` stands for it */
  approximate?: boolean
  status: string
}

export interface SGDBGrid {
  id: number
  url: string
  thumb: string
}

export interface SGDBGame {
  id: number
  name: string
}

export type ReleasesInfo = Record<
  | 'ge-proton'
  | 'game-porting-toolkit'
  | 'proton-cachyos'
  | 'wine-staging'
  | 'wine-crossover'
  | 'dxvk'
  | 'dxvk-mac'
  | 'dxmt'
  | 'vkd3d',
  {
    tag: string
    published_at: string
  }
> & {
  anticheatFiles: {
    shaMac: string
    shaLinux: string
  }
  knownFixesSha: string
}

export type SteamRuntimeName =
  | 'umu-scout'
  | 'umu-soldier'
  | 'umu-sniper'
  | 'umu-steamrt4'

export interface DesktopEntry {
  Name: string
  Exec: string
  Icon?: string
  Path?: string
}

export interface ParsedProtonShorctut {
  name: string
  executable: string
  icon?: string
}

/** The other stores have neither an update nor a repair flow */
export const canUpdateAndRepair = (runner: Runner) =>
  !['sideload', 'zoom', 'ea', 'ubisoft'].includes(runner)
