import type { GameInfo, InstallInfo, PerLanguageSize } from 'common/types'

export type GogInstallPlatform = 'windows' | 'osx' | 'linux'

// What Zero makes of the `info` command of gogdl
export interface GogInstallInfo extends InstallInfo {
  game: InstallInfo['game'] & { version: string; buildId: string }
  manifest: InstallInfo['manifest'] & { versionEtag: string }
}

export interface GOGSessionSyncQueueItem {
  appName: string
  session_date: number
  time: number
}

// Raw output of gogdl info command
export interface GOGDLInstallInfo {
  size: PerLanguageSize
  download_size?: number // only linux native
  disk_size?: number
  languages: Array<string>
  dlcs: Array<{ title: string; id: string; size: PerLanguageSize }>
  buildId: string
  dependencies: Array<string>
  versionName: string
  versionEtag: string
  folder_name: string
  available_branches: Array<string>
  builds: {
    items: Array<BuildItem>
  }
}

export interface GOGCloudSavesLocation {
  name: string
  location: string
}

export interface GOGCloudSavesInfo {
  enabled: boolean
  locations: GOGCloudSavesLocation[]
}

// Data inside the `goggame-appName.info` file in the game installation directory
export interface GOGGameDotInfoFile {
  buildId?: string
  clientId?: string
  name: string
  playTasks: (FileTask | URLTask)[]
}

interface TaskBase {
  name?: string
  isPrimary?: true
  isHidden?: true
  category?: TaskCategory
}

interface FileTask extends TaskBase {
  type: 'FileTask'
  path: string
  workingDir?: string
}
interface URLTask extends TaskBase {
  type: 'URLTask'
}

type TaskCategory = 'game' | 'tool' | 'document' | 'launcher' | 'other'

export interface GOGGameDotIdFile {
  buildId: string
}

// Data returned from https://remote-config.gog.com/components/galaxy_client/clients/clientId?component_version=2.0.45
export interface GOGClientsResponse {
  content: Record<'MacOS' | 'Windows', { cloudStorage: GOGCloudSavesInfo }>
}

export type SaveFolderVariable =
  | 'INSTALL'
  | 'SAVED_GAMES'
  | 'APPLICATION_DATA_LOCAL'
  | 'APPLICATION_DATA_LOCAL_LOW'
  | 'APPLICATION_DATA_ROAMING'
  | 'DOCUMENTS'
  | 'APPLICATION_SUPPORT'

// Data returned from https://users.gog.com/users/${user_id}
export interface UserData {
  username: string
  /** Added by Zero, for sessions which end offline */
  user_id?: string
}

// Data returned by https://gamesdb.gog.com/platforms/$PLATFORM/external_releases/$APP_ID
interface GamesDBDataBase {
  id: string
  title: LanguageMapper<string>
  type: 'game' | 'dlc' | 'spam' | 'mod'
  summary: LanguageMapper<string>
  logo: {
    url_format: string
  }
}

export interface GamesDBData extends GamesDBDataBase {
  external_id: string
  supported_operating_systems: SingleLanguageDataObjectWithoutId[]
  game: GamesDBDataInner
}

/** What was found about each owned game and when, nothing if it is no game */
export type KnownGogGames = Record<string, { at: number; info?: GameInfo }>

interface GamesDBDataInner extends GamesDBDataBase {
  releases: Release[]
  developers: SingleLanguageDataObject[]
  genres: MultiLanguageDataObject[]
  visible_in_library: true
  background?: {
    url_format: string
  }
  vertical_cover?: {
    url_format: string
  }
  icon?: {
    url_format: string
  }
  square_icon?: {
    url_format: string
  }
}

interface SingleLanguageDataObject {
  name: string
  slug: string
}
type SingleLanguageDataObjectWithoutId = Omit<SingleLanguageDataObject, 'id'>

interface MultiLanguageDataObject {
  name: LanguageMapper<string>
}
type LanguageMapper<T> = {
  '*': T
  [code: string]: T | undefined
}

interface Release {
  platform_id: string
  external_id: string
}

// Data returned from https://galaxy-library.gog.com/users/${credentials.user_id}/releases
export interface Library {
  next_page_token?: string
  items: Array<GalaxyLibraryEntry>
}

export interface GalaxyLibraryEntry {
  platform_id: string
  external_id: string
  certificate: string
}

// One item from https://content-system.gog.com/products/GAMEID/os/windows/builds?generation=2 endpoint
export interface BuildItem {
  build_id: string // Linux is not yet supported but it's good to have it here
  branch: string | null
  version_name: string
  date_published: string
  generation: number
  // Visible only with _version=2 parameter
  urls?: {
    url: string
  }[]
}

interface ProductsEndpointInstaller {
  os: 'windows' | 'osx' | 'linux'
  version: string
}

export interface ProductsEndpointData {
  id: number
  title: string
  content_system_compatibility: {
    osx: boolean
    linux: boolean
  }
  is_installable: boolean
  game_type: 'game' | 'dlc' | 'pack'
  images: {
    background: string
    logo: string
    icon: string
    sidebarIcon: string
  }
  // Requires expanded description
  description?: {
    lead: string
    full: string
  }
  // Requires downloads
  downloads?: {
    installers: Array<ProductsEndpointInstaller>
  }
  changelog?: string
}

// MANIFESTS

export interface GOGv1Manifest {
  version: 1
  product: {
    timestamp: number
    depots: Array<{ redist?: string }>

    support_commands: {
      languages: string[]
      executable: string
      gameID: string
    }[]
  }
}

export interface GOGv2Manifest {
  version: 2
  dependencies?: string[]
  products: Array<{
    productId: string
    temp_executable: string
  }>
  scriptInterpreter?: boolean
}

export interface GOGRedistManifest {
  depots: Array<{
    dependencyId: string
    executable: { arguments: string; path: string }
    readableName: string
    manifest: string
  }>
  build_id?: string
  HGLInstalled?: string[]
}

export interface GOGCredentials {
  access_token: string
  user_id: string
}

export interface StoredCredentials extends GOGCredentials {
  refresh_token: string
  /** In seconds, like `expires_in` */
  loginTime: number
  expires_in: number
}
