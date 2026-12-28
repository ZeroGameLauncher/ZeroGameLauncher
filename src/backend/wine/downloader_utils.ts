import { spawnSync } from 'child_process'

import { VersionInfo, Type } from 'common/types'
import { axiosClient } from 'backend/utils'
import { isMac } from 'backend/constants/environment'

interface fetchProps {
  url: string
  type: Type
  count: number
}

interface ReleaseAsset {
  name: string
  browser_download_url: string
  size: number
}

interface Release {
  tag_name: string
  published_at: string
  html_url: string
  assets: ReleaseAsset[]
}

const TARBALL = /\.tar\.(gz|xz)$/

export function isCompatibleDownload(
  type: Type,
  download: string | undefined
): boolean {
  if (type !== 'GE-Proton' && type !== 'Proton-CachyOS') return true
  if (!download) return false

  if (type === 'Proton-CachyOS') {
    const arch = { arm64: 'arm64', x64: 'x86_64' }[process.arch as string]
    return !!arch && download.endsWith(`-${arch}.tar.xz`)
  }

  if (!TARBALL.test(download)) return false
  const isArm64 = /-(aarch64|arm64)\.tar\.(gz|xz)$/.test(download)
  return process.arch === 'arm64' ? isArm64 : process.arch === 'x64' && !isArm64
}

function pickAssets(
  type: Type,
  assets: ReleaseAsset[]
): { download?: ReleaseAsset; checksum?: ReleaseAsset } {
  switch (type) {
    case 'Wine-Staging-macOS':
      // Sometimes, the wine-devel package is first in the list, we want to download Wine-Staging always
      return { download: assets.find(({ name }) => name.includes('staging')) }
    case 'GE-Proton':
    case 'Proton-CachyOS': {
      const download = assets.find((asset) =>
        isCompatibleDownload(type, asset.browser_download_url)
      )
      const checksumName = download?.name.replace(TARBALL, '.sha512sum')
      return {
        download,
        checksum: assets.find(({ name }) => name === checksumName)
      }
    }
    default:
      return {
        download: assets.findLast(({ name }) => /tar\.(gz|xz)$/.test(name)),
        checksum: assets.findLast(({ name }) => name.endsWith('sha512sum'))
      }
  }
}

/**
 * Helper to fetch releases from given url.
 *
 * @param url url where to fetch releases from.
 * @param type type of the releases (wine, proton, ge, ...)
 * @param count number of releases to fetch
 * @returns * resolves with an array of {@link VersionInfo}
 *          * rejects with an {@link Error}
 */
export async function fetchReleases({
  url,
  type,
  count
}: fetchProps): Promise<VersionInfo[]> {
  let data: Release[]
  try {
    data = (await axiosClient.get<Release[]>(`${url}?per_page=${count}`)).data
  } catch (error) {
    throw new Error(
      `Could not fetch available releases from ${url} with error:\n ${error}`
    )
  }

  const releases = data.flatMap((release): VersionInfo[] => {
    const { download, checksum } = pickAssets(type, release.assets)
    if (!download) return []
    return [
      {
        version: type.includes('Wine')
          ? `Wine-${release.tag_name}`
          : release.tag_name,
        type,
        date: release.published_at.split('T')[0],
        disksize: 0,
        release_notes_link: release.html_url,
        download: download.browser_download_url,
        downsize: download.size,
        ...(checksum && { checksum: checksum.browser_download_url })
      } as VersionInfo
    ]
  })
  if (!releases.length) return releases

  // sort out specific versions like LoL or diablo wine
  const latest =
    releases.find((release) => /\d+-\d+$/.test(release.version)) ?? releases[0]
  return [{ ...latest, version: `${latest.type}-latest` }, ...releases]
}

/**
 * Helper to get disk space of installed version.
 *
 * @param folder absolute path to folder
 * @returns size of folder in bytes
 */
export function getFolderSize(folder: string): number {
  const param = isMac ? '-sk' : '-sb'
  const { stdout } = spawnSync('du', [param, folder])
  const value = parseInt(stdout.toString())

  // on mac we get the size in kilobytes so we need to convert it to bytes
  return isMac ? value * 1024 : value
}
