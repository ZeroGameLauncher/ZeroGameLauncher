import {
  WineVersionInfo,
  InstalledInfo,
  UserInfo,
  RecentGame,
  HiddenGame,
  DMQueueElement,
  GOGLoginData,
  AppSettings,
  GameInfo,
  GameMetadataOverride,
  WindowProps,
  UploadedLogData
} from 'common/types'
import { UserData } from 'common/types/gog'
import { NileUserData } from './nile'
import { ItchioUserData } from './itchio'
import { ZoomCredentials } from './zoom'
import { BackupRollbackSnapshot } from './importExport'
import { SteamCloudSyncStatus, SteamPendingDlcChange } from './steam'
import {
  HumbleActionIds,
  HumbleBundleUserInfo,
  HumbleInstalledInfo
} from './humble_bundle'

export interface StoreStructure {
  configStore: {
    defaultInstallFolder: string
    userInfo: UserInfo
    games: {
      recent: RecentGame[]
      hidden: HiddenGame[]
      // Unhidden games hidden by default
      shown?: HiddenGame[]
      favourites: HiddenGame[]
      customCategories: Record<string, string[]>
    }
    theme: string
    zoomPercent: number
    contentFontFamily: string
    actionsFontFamily: string
    allTilesInColor: boolean
    titlesAlwaysVisible: boolean
    disableDialogBackdropClose: boolean
    disableAnimations: boolean
    language: string
    'window-props': WindowProps
    consoleModeOpen: boolean
    settings: AppSettings
    skipVcRuntime: boolean
    /** What installers of GOG put into this Windows, with their versions */
    gogRedists: { computer: string; installed: Record<string, string> }
    starterDate: number
    /** `done` until the user was told */
    heroicImport: 'done' | 'never'
  }
  wineDownloaderInfoStore: {
    'wine-releases': WineVersionInfo[]
  }
  gogInstalledGamesStore: {
    installed: InstalledInfo[]
  }
  zoomInstalledGamesStore: {
    installed: InstalledInfo[]
  }
  steamInstalledGamesStore: {
    installed: InstalledInfo[]
  }
  timestampStore: {
    [K: string]: {
      firstPlayed: string
      lastPlayed: string
      totalPlayed: number
    }
  }
  gogConfigStore: {
    userData: UserData
    credentials?: GOGLoginData
    isLoggedIn: boolean
  }
  zoomConfigStore: {
    credentials?: ZoomCredentials
    isLoggedIn: boolean
    username?: string
    // Selected Zoom download files per app, then per install platform
    installedFileIds?: Record<string, Record<string, string[]>>
  }
  humbleConfigStore: {
    userData: HumbleBundleUserInfo
    isLoggedIn: boolean
    actionIds?: HumbleActionIds
    // Legacy: installed games briefly shared this store's file
    installed?: HumbleInstalledInfo[]
  }
  humbleBundleInstalledStore: {
    installed: HumbleInstalledInfo[]
  }
  steamConfigStore: {
    isLoggedIn: boolean
    // Zero's idle default written once
    aureliaIdleTimeoutSeeded?: boolean
    // Daemon exits with Zero
    aureliaExitWithHeroic?: boolean
    username?: string
    pendingDlc?: SteamPendingDlcChange[]
    // Per-game chosen `aurelia launch-targets` id
    steamLaunchTarget?: Record<string, string>
    // Last Cloud sync outcome per app id, so the library can show sync state
    cloudSync?: Record<string, SteamCloudSyncStatus>
    // Offline mode hid presence
    presenceRestore?: boolean
  }
  nileConfigStore: {
    userData?: NileUserData
  }
  itchioConfigStore: {
    userData?: ItchioUserData
    profileId?: number
    /** The user's collections, as of the last refresh */
    collections?: { id: number; title: string }[]
    /** Ids of the ones the library shows, the usual ones if there are none */
    chosenCollections?: number[]
  }
  sideloadedStore: {
    games: GameInfo[]
  }
  downloadManager: {
    queue: DMQueueElement[]
    finished: DMQueueElement[]
  }
  gogSyncStore: {
    [appName: string]: {
      [saveName: string]: string
    }
  }
  gogPrivateBranches: {
    [appName: string]: string
  }
  uploadedLogs: Record<string, UploadedLogData>
  migrationsStore: {
    appliedMigrations: string[]
  }
  importExportRollbackStore: {
    lastSnapshot?: BackupRollbackSnapshot
  }
  gameOverridesStore: {
    overrides: Record<string, GameMetadataOverride>
  }
}
