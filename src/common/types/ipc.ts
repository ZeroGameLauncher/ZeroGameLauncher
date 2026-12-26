import type { OpenDialogOptions, TitleBarOverlay } from 'electron'

import type { SystemInformation } from 'backend/utils/systeminfo'

import {
  type AppUpdate,
  ParsedProtonShorctut,
  type AntiCheatInfo,
  type AppSettings,
  type ButtonOptions,
  type CloudSyncResult,
  type ConnectivityStatus,
  type ControllerBattery,
  type DetectSavePathsResult,
  type SaveBackupEntry,
  type DialogType,
  type DiskSpaceData,
  type DMQueueElement,
  type DownloadManagerState,
  type ExtraInfo,
  type MissingPath,
  type GameAchievement,
  type GameInfo,
  type GameMetadataOverride,
  type GamepadActionArgs,
  type GameSettings,
  type GameStatus,
  type ImportGameArgs,
  type InstallInfo,
  type InstallParams,
  type InstallPlatform,
  type KnownFixesInfo,
  type LaunchOption,
  type LaunchParams,
  type MoveGameArgs,
  type MoveGameOutcome,
  type RecentGame,
  type Runner,
  type RuntimeName,
  type SaveSyncArgs,
  type StatusPromise,
  type ToolArgs,
  type Tools,
  type UpdateParams,
  type UploadedLogData,
  type UserInfo,
  type WikiInfo,
  type WineCommandArgs,
  type WineInstallation,
  type WineManagerStatus,
  type WineVersionInfo,
  type GameTarget,
  StoreApp
} from 'common/types'
import type {
  MissingSideloadGame,
  ScannedSideloadGame
} from '../sideload_presets'
import type {
  CatalogLocaleSettings,
  CatalogProduct,
  FreeGame,
  FreeGameKind,
  GogDealsRegion
} from './discounts'
import type { GOGCloudSavesLocation, UserData } from './gog'
import type { NileLoginData, NileRegisterData, NileUserData } from './nile'
import type {
  ItchioOAuthCodeData,
  ItchioOAuthLoginData,
  ItchioRegisterData,
  ItchioUserData
} from './itchio'
import type { GameOverride, SelectiveDownload } from './legendary'
import type { GetLogFileArgs } from 'backend/logger/formatter'
import type {
  BackupApplyOptions,
  BackupApplyResult,
  BackupDiscoveryResult,
  BackupValidationReport,
  BackupExportOptions,
  BackupExportResult,
  BackupRollbackSnapshot,
  HeroicData,
  HeroicImportError
} from './importExport'
import type {
  SteamAccount,
  SteamCloudFile,
  SteamCloudSyncDirection,
  SteamCloudSyncStatus,
  SteamDataFetchFailure,
  SteamDLCInfo,
  SteamInstallLibrary,
  SteamLaunchTargets,
  SteamLinuxRuntimeChoice,
  SteamLinuxRuntimeGame,
  SteamLinuxRuntimeSettings,
  SteamLoginData,
  SteamWindowsRuntimeStatus
} from './steam'
import { HumbleBundleUserInfo } from './humble_bundle'

/** Of an action which reports what went wrong */
type ActionResult = Promise<{ status: 'done' | 'error'; error?: string }>

export interface SyncIPCFunctions {
  installAppUpdate: () => void
  cancelSavePathsDetection: (appName: string, runner: Runner) => void
  setZoomFactor: (zoomFactor: string) => void
  changeLanguage: (language: string) => void
  notify: (args: { title: string; body: string }) => void
  frontendReady: () => void
  lock: (playing: boolean) => void
  unlock: () => void
  quit: () => void
  openExternalUrl: (url: string) => void
  openFolder: (folder: string) => void
  focusMainWindow: () => void
  showConfigFileInFolder: (appName: string) => void
  clearCache: (showDialog?: boolean, fromVersionChange?: boolean) => void
  clearAchievementCache: (appName: string) => void
  resetApp: () => void
  createNewWindow: (url: string) => void
  logoutGOG: () => void
  logError: (message: unknown) => void
  logInfo: (message: unknown) => void
  showItemInFolder: (item: string) => void
  clipboardWriteText: (text: string) => void
  processShortcut: (combination: string) => void
  addNewApp: (args: GameInfo) => void
  showLogFileInFolder: (args: GetLogFileArgs) => void
  addShortcut: (appName: string, runner: Runner, fromMenu: boolean) => void
  removeShortcut: (appName: string, runner: Runner) => void
  removeFromDMQueue: (appName: string) => void
  reorderDMQueueItem: (
    appName: string,
    targetAppName: string,
    place: 'before' | 'after'
  ) => void
  abort: (id: string) => void
  'connectivity-changed': (newStatus: ConnectivityStatus) => void
  'set-connectivity-online': () => void
  setSetting: (args: {
    appName: string
    key: keyof AppSettings
    value: unknown
  }) => void
  resumeCurrentDownload: () => void
  pauseCurrentDownload: () => void
  cancelDownload: (removeDownloaded: boolean) => void
  cancelQueuedDownload: (appName: string, removeDownloaded: boolean) => void
  copySystemInfoToClipboard: () => void
  minimizeWindow: () => void
  maximizeWindow: () => void
  unmaximizeWindow: () => void
  closeWindow: () => void
  setConsoleMode: (isOpen: boolean) => void
  setTitleBarOverlay: (options: TitleBarOverlay) => void
  winetricksInstall: (
    runner: Runner,
    appName: string,
    component: string
  ) => void
  changeGameVersionPinnedStatus: (
    appName: string,
    runner: Runner,
    status: boolean
  ) => void
  logoutZoom: () => void
  cancelSteamQrLogin: () => void
  submitSteamGuardCode: (code: string) => void
  logoutSteamAccount: (steamId: string) => void
  setGameMetadataOverride: (
    args: GameMetadataOverride & { appName: string }
  ) => void
}

export interface AsyncIPCFunctions {
  kill: (appName: string, runner: Runner) => Promise<void>
  clearImagesCache: () => Promise<void>
  checkDiskSpace: (folder: string) => Promise<DiskSpaceData>
  callTool: (args: Tools) => Promise<void>
  runWineCommand: (
    args: WineCommandArgs
  ) => Promise<{ stdout: string; stderr: string }>
  winetricksInstalled: (runner: Runner, appName: string) => Promise<string[]>
  winetricksAvailable: (runner: Runner, appName: string) => Promise<string[]>
  checkGameUpdates: () => Promise<string[]>
  getMaxCpus: () => number
  getAppVersion: () => string
  getAppUpdate: () => AppUpdate | undefined
  checkForAppUpdate: () => Promise<boolean | undefined>
  getControllerBatteries: () => Promise<ControllerBattery[]>
  getLegendaryVersion: () => Promise<string>
  getGogdlVersion: () => Promise<string>
  getNileVersion: () => Promise<string>
  getAureliaVersion: () => Promise<string>
  isFullscreen: () => boolean
  isFrameless: () => boolean
  isMaximized: () => boolean
  getGameInfo: (appName: string, runner: Runner) => Promise<GameInfo | null>
  getAchievements: (
    appName: string,
    runner: Runner,
    lang?: string
  ) => Promise<GameAchievement[]>
  getExtraInfo: (
    appName: string,
    runner: Runner,
    lang?: string
  ) => Promise<ExtraInfo | null>
  getGameSettings: (
    appName: string,
    runner: Runner
  ) => Promise<GameSettings | null>
  getInstallInfoResult: (
    appName: string,
    runner: Runner,
    installPlatform: InstallPlatform,
    build?: string,
    branch?: string
  ) => Promise<{ info: InstallInfo | null; error?: string }>
  getUserInfo: () => Promise<UserInfo | undefined>
  getAmazonUserInfo: () => Promise<NileUserData | undefined>
  getItchioUserInfo: () => Promise<ItchioUserData | undefined>
  getZoomUserInfo: () => Promise<{ username: string } | undefined>
  getSteamUserInfo: () => Promise<{ username: string } | undefined>
  isSteamSupported: () => Promise<boolean>
  getSteamDlcInfo: (
    appName: string,
    noCache?: boolean
  ) => Promise<SteamDLCInfo[]>
  getSteamCloudSyncStatus: (appName: string) => Promise<SteamCloudSyncStatus>
  runSteamCloudSync: (
    appName: string,
    direction: SteamCloudSyncDirection
  ) => Promise<SteamCloudSyncStatus>
  resolveSteamCloudSync: (
    appName: string,
    resolve: 'cloud' | 'local'
  ) => Promise<SteamCloudSyncStatus>
  listSteamCloudFiles: (appName: string) => Promise<SteamCloudFile[]>
  getSteamInstallLibraries: (
    platform?: InstallPlatform
  ) => Promise<SteamInstallLibrary[]>
  getSteamDownloadLimit: () => Promise<number>
  getAureliaIdleTimeout: () => Promise<number | undefined>
  setAureliaIdleTimeout: (minutes: number) => Promise<number>
  getAureliaExitWithApp: () => Promise<boolean | undefined>
  setAureliaExitWithApp: (enabled: boolean) => Promise<boolean>
  setSteamDownloadLimit: (kbit: number) => Promise<number>
  getSteamPlatformSwitchInstall: () => Promise<'play' | 'switch' | undefined>
  setSteamPlatformSwitchInstall: (
    mode: 'play' | 'switch'
  ) => Promise<'play' | 'switch'>
  setSteamDlcEnabled: (dlcAppId: string, enabled: boolean) => Promise<void>
  getSteamLinuxRuntimeSettings: () => Promise<SteamLinuxRuntimeSettings>
  setSteamLinuxRuntimeSetting: (
    key: 'enabled' | 'autoInstall',
    value: boolean
  ) => Promise<SteamLinuxRuntimeSettings>
  getSteamLinuxRuntime: (appName: string) => Promise<SteamLinuxRuntimeGame>
  setSteamLinuxRuntime: (
    appName: string,
    choice: SteamLinuxRuntimeChoice
  ) => Promise<SteamLinuxRuntimeGame>
  getSteamLaunchTargets: (appName: string) => Promise<SteamLaunchTargets>
  setSteamLaunchTarget: (appName: string, targetId: string) => void
  applySteamLaunchTarget: (appName: string) => void
  getSteamRuntimeStatus: () => Promise<SteamWindowsRuntimeStatus>
  installSteamWineRuntime: () => ActionResult
  loginSteamWineRuntime: () => ActionResult
  setSteamWineRunner: (bin: string) => ActionResult
  stopSteamWineRuntime: () => ActionResult
  getHumbleBundleUserInfo: () => Promise<HumbleBundleUserInfo | undefined>
  login: (sid: string) => Promise<{
    status: 'done' | 'failed'
    data: UserInfo | undefined
  }>
  authGOG: (code: string) => Promise<{
    status: 'done' | 'error'
    data?: UserData
  }>
  authHumbleBundle: () => Promise<{
    status: 'done' | 'error'
    data?: HumbleBundleUserInfo
  }>
  authAmazon: (data: NileRegisterData) => Promise<{
    status: 'done' | 'failed'
    user: NileUserData | undefined
  }>
  authItchio: (data: ItchioRegisterData) => Promise<{
    status: 'done' | 'failed'
    user: ItchioUserData | undefined
  }>
  itchioAddGameToCatalog: (appName: string) => Promise<{
    status: 'done' | 'failed'
    error?: string
  }>
  getItchioOAuthUrl: () => Promise<ItchioOAuthLoginData>
  authItchioOAuth: (data: ItchioOAuthCodeData) => Promise<{
    status: 'done' | 'failed'
    user: ItchioUserData | undefined
  }>
  authZoom: (url: string) => Promise<{ status: 'done' | 'error' }>
  loginSteam: (credentials: SteamLoginData) => ActionResult
  loginSteamQr: () => ActionResult
  logoutLegendary: () => Promise<void>
  logoutAmazon: () => Promise<void>
  logoutItchio: () => Promise<void>
  logoutHumble: () => Promise<void>

  getAlternativeWine: () => Promise<WineInstallation[]>
  requestAppSettings: () => AppSettings
  requestGameSettings: (appName: string) => Promise<GameSettings>
  writeConfig: (args: { appName: string; config: Partial<AppSettings> }) => void
  refreshLibrary: (library?: Runner | 'all') => Promise<void>
  launch: (args: LaunchParams) => StatusPromise
  openDialog: (args: OpenDialogOptions) => Promise<string | false>
  openFilesDialog: (args: OpenDialogOptions) => Promise<string[]>
  install: (args: InstallParams) => Promise<void>
  uninstall: (
    appName: string,
    runner: Runner,
    shouldRemovePrefix: boolean,
    shouldRemoveSetting: boolean
  ) => Promise<void>
  repair: (appName: string, runner: Runner) => Promise<void>
  moveInstall: (args: MoveGameArgs) => Promise<MoveGameOutcome>
  importGame: (args: ImportGameArgs) => Promise<void>
  updateGame: (args: UpdateParams) => Promise<void>
  changeInstallPath: (args: MoveGameArgs) => Promise<void>
  egsSync: (arg: string) => Promise<string>
  syncGOGSaves: (
    gogSaves: GOGCloudSavesLocation[],
    appname: string,
    arg: string
  ) => Promise<CloudSyncResult>
  syncSaves: (args: SaveSyncArgs) => Promise<CloudSyncResult>
  getSaveBackups: (
    appName: string,
    runner: Runner
  ) => Promise<SaveBackupEntry[]>
  getSaveBackupPath: (appName: string) => Promise<string>
  detectSavePaths: (
    appName: string,
    runner: Runner
  ) => Promise<DetectSavePathsResult>
  restoreSaveBackup: (
    appName: string,
    runner: Runner,
    backupId: string
  ) => Promise<{
    status: 'done' | 'error'
    error?: string
    alreadyCurrent?: boolean
  }>
  gamepadAction: (args: GamepadActionArgs) => Promise<void>
  getWebviewPreloadPath: () => string
  clipboardReadText: () => Promise<string>
  getCustomThemes: () => Promise<string[]>
  getThemeCSS: (theme: string) => Promise<string>
  isNative: (args: { appName: string; runner: Runner }) => boolean
  getLogContent: (args: GetLogFileArgs) => Promise<string>
  installWineVersion: (release: WineVersionInfo) => Promise<void>
  refreshWineVersionInfo: (fetch?: boolean) => Promise<void>
  removeWineVersion: (release: WineVersionInfo) => Promise<void>
  'wine.isValidVersion': (release: WineInstallation) => Promise<boolean>
  shortcutsExists: (appName: string, runner: Runner) => boolean
  addToSteam: (appName: string, runner: Runner) => Promise<boolean>
  removeFromSteam: (appName: string, runner: Runner) => Promise<boolean>
  isAddedToSteam: (appName: string, runner: Runner) => Promise<boolean>
  getAnticheatInfo: (appNamespace: string) => Promise<AntiCheatInfo | null>
  getKnownFixes: (appName: string, runner: Runner) => KnownFixesInfo | null
  getEosOverlayStatus: () => {
    isInstalled: boolean
    version?: string
    install_path?: string
  }
  getLatestEosOverlayVersion: () => Promise<string>
  updateEosOverlayInfo: () => Promise<void>
  installEosOverlay: () => Promise<string | undefined>
  removeEosOverlay: () => Promise<boolean>
  enableEosOverlay: (
    appName: string
  ) => Promise<{ wasEnabled: boolean; installNow?: boolean }>
  disableEosOverlay: (appName: string) => Promise<void>
  isEosOverlayEnabled: (appName?: string) => Promise<boolean>
  downloadRuntime: (runtime_name: RuntimeName) => Promise<boolean>
  isRuntimeInstalled: (runtime_name: RuntimeName) => Promise<boolean>
  getDMQueueInformation: () => {
    elements: DMQueueElement[]
    finished: DMQueueElement[]
    state: DownloadManagerState
  }
  'get-connectivity-status': () => {
    status: ConnectivityStatus
    retryIn: number
  }
  getSystemInfo: (cache?: boolean) => Promise<SystemInformation>
  removeRecent: (appName: string) => Promise<void>
  getWikiGameInfo: (appName: string, runner: Runner) => Promise<WikiInfo | null>
  getDefaultSavePath: (
    appName: string,
    runner: Runner,
    alreadyDefinedGogSaves: GOGCloudSavesLocation[]
  ) => Promise<string | GOGCloudSavesLocation[]>
  isGameAvailable: (args: {
    appName: string
    runner: Runner
  }) => Promise<boolean>
  toggleDXVK: (args: ToolArgs) => Promise<boolean>
  toggleVKD3D: (args: ToolArgs) => Promise<boolean>
  toggleDXVKNVAPI: (args: ToolArgs) => Promise<boolean>
  pathExists: (path: string) => Promise<boolean>
  findMissingPaths: (paths: string[]) => Promise<MissingPath[]>
  getLaunchOptions: (appName: string, runner: Runner) => Promise<LaunchOption[]>
  getGameOverride: () => Promise<GameOverride>
  getGameSdl: (appName: string) => Promise<SelectiveDownload[]>
  getPlaytimeFromRunner: (
    runner: Runner,
    appName: string
  ) => Promise<number | undefined>
  getAmazonLoginData: () => Promise<NileLoginData>
  hasExecutable: (executable: string) => Promise<boolean>
  getPrimaryDisplay: () => Promise<{
    width: number
    height: number
    scaleFactor: number
  }>

  setPrivateBranchPassword: (appName: string, password: string) => void
  getPrivateBranchPassword: (appName: string) => string

  getAvailableCyberpunkMods: () => Promise<string[]>
  setCyberpunkModConfig: (props: {
    enabled: boolean
    modsToLoad: string[]
  }) => Promise<void>

  uploadLogFile: (
    name: string,
    args: GetLogFileArgs
  ) => Promise<false | [string, UploadedLogData]>
  getUploadedLogFiles: () => Promise<Record<string, UploadedLogData>>
  getCustomCSS: () => Promise<string>
  isIntelMac: () => boolean
  isLinuxArm: () => boolean
  getSteamUsers: () => Promise<SteamAccount[]>
  getGogDealsRegion: () => Promise<GogDealsRegion | null>
  getGogDiscounts: (
    locale: CatalogLocaleSettings,
    hideOwned?: boolean
  ) => Promise<CatalogProduct[]>
  getGogWishlist: () => Promise<string[]>
  getFreeGames: (kind: FreeGameKind) => Promise<FreeGame[]>
  getGmgDiscounts: (currencyCode?: string) => Promise<CatalogProduct[]>
  getHumbleDiscounts: (currencyCode?: string) => Promise<CatalogProduct[]>
  'steamgriddb.hasApiKey': () => Promise<boolean>
  'steamgriddb.setApiKey': (key: string) => Promise<void>
  'steamgriddb.searchGame': (
    query: string
  ) => Promise<Array<{ id: number; name: string }>>
  'steamgriddb.getGrids': (args: {
    gameId: number
    styles?: string[]
    dimensions?: string[]
  }) => Promise<Array<{ id: number; url: string; thumb: string }>>
  'steamgriddb.getHeroes': (args: {
    gameId: number
    styles?: string[]
    dimensions?: string[]
  }) => Promise<Array<{ id: number; url: string; thumb: string }>>
  getProtonShortcuts: (prefix: string) => Promise<Array<ParsedProtonShorctut>>
  getHomeDir: () => Promise<string>
  listBackups: () => Promise<BackupDiscoveryResult>
  getWineImportProgress: () => Promise<{
    completed: number
    total: number
    pending: string[]
  }>
  exportBackup: (options: BackupExportOptions) => Promise<BackupExportResult>
  validateBackup: (sourcePath: string) => Promise<BackupValidationReport>
  applyBackup: (options: BackupApplyOptions) => Promise<BackupApplyResult>
  getRollbackSnapshot: () => Promise<BackupRollbackSnapshot | null>
  rollbackBackup: () => Promise<BackupApplyResult>
  restartApp: () => Promise<void>
  findHeroic: (isStart: boolean) => Promise<HeroicData>
  importHeroic: (folder: string) => Promise<HeroicImportError>
  getStoreApps: () => Promise<StoreApp[]>
  readGameFiles: (paths: string[]) => Promise<GameTarget[]>
  findCover: (title: string) => Promise<string | undefined>
  getSideloadPresetArtwork: (presetId: string) => Promise<{
    square: string
    hero: string
  }>
  downloadSideloadPresetInstaller: (
    presetId: string
  ) => Promise<{ installerPath: string }>
  runSideloadPresetInstaller: (
    presetId: string,
    silent?: boolean
  ) => ActionResult
  detectSideloadPresetExecutable: (presetId: string) => Promise<string | null>
  getSideloadPresetStatuses: () => Promise<
    Record<
      string,
      { installed: boolean; prefixExists: boolean; prefix?: string }
    >
  >
  scanSideloadPresetGames: (presetId: string) => Promise<{
    games: ScannedSideloadGame[]
    missing: MissingSideloadGame[]
    prefix?: string
    error?: string
  }>
  addScannedSideloadGames: (
    presetId: string,
    gameIds: string[]
  ) => Promise<{ added: string[]; error?: string }>
}

export interface FrontendMessages {
  appUpdate: (update: AppUpdate) => void
  gameStatusUpdate: (status: GameStatus) => void
  wineVersionsUpdated: () => void
  showDialog: (
    title: string,
    message: string,
    type: DialogType,
    buttons?: Array<ButtonOptions>
  ) => void
  changedDMQueueInformation: (
    elements: DMQueueElement[],
    state: DownloadManagerState
  ) => void
  maximized: () => void
  unmaximized: () => void
  fullscreen: (status: boolean) => void
  refreshLibrary: (runner?: Runner) => void
  openScreen: (screen: string) => void
  'connectivity-changed': (status: {
    status: ConnectivityStatus
    retryIn: number
  }) => void
  installGame: (appName: string, runner: Runner) => void
  recentGamesChanged: (newRecentGames: RecentGame[]) => void
  pushGameToLibrary: (info: GameInfo) => void
  progressOfWinetricks: (payload: {
    messages: string[]
    installingComponent: string
  }) => void
  progressOfWineManager: (version: string, progress: WineManagerStatus) => void
  wineImportProgress: (state: {
    completed: number
    total: number
    pending: string[]
  }) => void
  'installing-winetricks-component': (component: string) => void
  logFileUploaded: (url: string, data: UploadedLogData) => void
  progressUpdate: (progress: GameStatus) => void
  steamQrChallenge: (url: string) => void
  steamQrScanned: () => void
  steamGuardRequired: (type: string) => void
  steamLoginStatus: (status: { state: string; message?: string }) => void
  steamCloudSyncStatusChanged: (status: SteamCloudSyncStatus) => void
  steamDataFetchFailed: (failure: SteamDataFetchFailure) => void
  metadataChanged: (overrides: Record<string, GameMetadataOverride>) => void
  itchioOAuthCallback: (url: string) => void
  presetDownloadProgress: (progress: {
    presetId: string
    progress: number
  }) => void

  // Used inside tests, so we can be a bit lenient with the type checking here
  message: (...params: unknown[]) => void
}
