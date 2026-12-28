export type ZoomInstallPlatform = 'windows' | 'linux'

export interface ZoomCredentials {
  access_token: string
}

export interface ZoomGameInfo {
  id: number
  slug: string
  name: string
  poster_url: string
  description: string
  store_url: string
  operating_systems: string[]
  developers: string[]
}

export interface ZoomDownloadFile {
  id: string
  name: string
  size: string
  url?: string // This will be fetched later
  filename: string
  total_size: number
}

export interface ZoomLibraryResponse {
  total_pages: number
  games: ZoomGameInfo[]
}

export interface ZoomFilesResponse {
  manual: ZoomDownloadFile[]
  misc: ZoomDownloadFile[]
  soundtrack: ZoomDownloadFile[]
  windows?: ZoomDownloadFile[]
  linux?: ZoomDownloadFile[]
}
