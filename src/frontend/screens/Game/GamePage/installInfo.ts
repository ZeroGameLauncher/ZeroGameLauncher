import { InstallInfo } from 'common/types'

// A zero/zero manifest is the GOG goodie case: the store answered, but there
// is no downloadable content. Both the initial load and Try again must use it.
export function isGoodieInstallInfo(info: InstallInfo): boolean {
  return Boolean(
    info.manifest &&
    info.manifest.disk_size === 0 &&
    info.manifest.download_size === 0
  )
}
