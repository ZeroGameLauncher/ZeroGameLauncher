import { availablePlatforms } from 'common/utils'
import { ProductsEndpointData } from 'common/types/gog'
import type { GOGClientsResponse, GOGCloudSavesInfo } from 'common/types/gog'
import { GameInfo } from 'common/types'

export function installLanguageArgs(installLanguage?: string): string[] {
  return installLanguage ? ['--lang', installLanguage] : []
}

export const GOG_REMOTE_CONFIG_COMPONENT_VERSION = '2.0.45'
export const GOG_REMOTE_CONFIG_TTL = 24 * 60 * 60 * 1000

export const clientIdFromManifest = (data: {
  version?: number
  clientId?: string
}): string | undefined => (data.version === 2 ? data.clientId : undefined)

export const parseGOGCloudStorage = (
  response: GOGClientsResponse | undefined,
  platform: 'Windows' | 'MacOS'
): GOGCloudSavesInfo | undefined => {
  const cloudStorage = response?.content?.[platform]?.cloudStorage
  if (!cloudStorage) {
    return undefined
  }

  return {
    enabled: Boolean(cloudStorage.enabled),
    locations: cloudStorage.locations ?? []
  }
}

function normalizeImageUrl(url?: string): string {
  if (!url) return ''
  return url.startsWith('//') ? `https:${url}` : url
}

export function productToGameInfo(
  info: ProductsEndpointData,
  appName = String(info.id)
): GameInfo {
  const artCover = normalizeImageUrl(info.images.logo || info.images.icon)
  const artSquare = normalizeImageUrl(
    info.images.icon || info.images.sidebarIcon || info.images.logo
  )
  const description = info.description?.full || info.description?.lead || ''
  const isMacNative = info.content_system_compatibility.osx
  const isLinuxNative = info.content_system_compatibility.linux

  return {
    runner: 'gog',
    app_name: appName,
    art_cover: artCover,
    art_square: artSquare || artCover,
    art_logo: normalizeImageUrl(info.images.logo),
    art_background: normalizeImageUrl(info.images.background),
    art_icon: normalizeImageUrl(info.images.icon),
    cloud_save_enabled: false,
    extra: {
      about: {
        description,
        shortDescription: info.description?.lead || ''
      },
      reqs: []
    },
    folder_name: '',
    install: {
      is_dlc: info.game_type !== 'game'
    },
    installable: info.is_installable,
    is_installed: false,
    title: info.title.trim(),
    canRunOffline: true,
    is_mac_native: isMacNative,
    is_linux_native: isLinuxNative,
    availablePlatforms: availablePlatforms(isLinuxNative, isMacNative)
  }
}
