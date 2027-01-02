import { InstallInfo, LaunchOption, Reqs } from 'common/types'

interface CatalogMapping {
  pageSlug: string
  pageType: string
}

export interface Catalog {
  catalogNs: {
    mappings: CatalogMapping[]
  }
}

export interface Product {
  sandbox: {
    configuration: ProductConfig[]
  }
}

interface ProductConfig {
  configs: {
    shortDescription: string
    technicalRequirements: {
      windows: Reqs[] | null
    }
  }
}

// Types specifically for Legendary/Epic

// Possible platforms for `legendary list --platform`
export type LegendaryInstallPlatform =
  | 'Windows'
  | 'Win32'
  | 'Mac'
  | 'Android'
  | 'iOS'

// Metadata in `~/.config/legendary/installed.json`
export interface InstalledJsonMetadata {
  app_name: string
  executable: string
  install_path: string
  install_size: number
  platform: LegendaryInstallPlatform
  save_path?: string
  version: string
}

// Metadata in `~/.config/legendary/metadata/AppName.json`
export interface GameMetadata {
  metadata: GameMetadataInner
}

export interface GameMetadataInner {
  categories: { path: string }[]
  customAttributes?: Record<string, { value: string } | undefined>
  description: string
  developer: string
  dlcItemList?: GameMetadataInner[]
  keyImages: KeyImage[]
  mainGameItem?: GameMetadataInner
  shortDescription?: string
  namespace: string
  releaseInfo: ReleaseInfo[]
  title: string
}

interface ReleaseInfo {
  appId?: string
  platform?: LegendaryInstallPlatform[]
}

// Output of `legendary info AppName --json`
export interface LegendaryInstallInfo extends InstallInfo {
  game: InstallInfo['game'] & { launch_options: LaunchOption[] }
  manifest: InstallInfo['manifest'] & { prerequisites?: Prerequisite }
}

interface Prerequisite {
  args: string
  path: string
}

// types for the Legendary API https://heroic.legendary.gl/v1/version.json
export type GameOverride = {
  sdl_config: Record<string, number>
}

export type ResponseDataLegendaryAPI = {
  game_overrides: GameOverride
}

export interface SelectiveDownload {
  tags: Array<string>
  name: string
  description: string
  required?: boolean
}

export interface EpicPlaytimeSession {
  appName: string
  startTime: string
  endTime: string
}

export interface EpicPlaytimeQueueItem {
  session: EpicPlaytimeSession
  accountId?: string
}

interface KeyImage {
  type: string
  url: string
}
