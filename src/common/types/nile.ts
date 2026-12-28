export interface NileInstallMetadataInfo {
  id: string
  version: string
  path: string
  size?: number
}

// Amazon Games only supports Windows games
export type NileInstallPlatform = 'Windows'

export interface NileGameInfo {
  product: NileGameProduct
}

interface NileGameProduct {
  id: string
  // For some reason, some games might not have a title
  title?: string
  productDetail: NileGameProductDetails
}

interface NileGameProductDetails {
  iconUrl: string
  details: {
    backgroundUrl1: string
    backgroundUrl2: string
    developer: string
    genres: string[]
    logoUrl: string
    releaseDate: string
    screenshots: string[]
    shortDescription: string
  }
}

interface FuelPostInstall {
  Command: string
  Args: string[]
}

export interface FuelSchema {
  PostInstall?: FuelPostInstall[]
}

export interface NileUserData {
  user_id: string
  name: string
}

export interface NileLoginData {
  url: string
  code_verifier: string
  serial: string
  client_id: string
}

export interface NileRegisterData {
  code: string
  code_verifier: string
  serial: string
  client_id: string
}

export interface NileGameDownloadInfo {
  download_size: number
}
