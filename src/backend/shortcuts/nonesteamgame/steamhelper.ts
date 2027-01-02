import { crc32 } from 'zlib'
import { mkdirSync, rmSync } from 'graceful-fs'
import { join } from 'path'
import { GameInfo } from 'common/types'
import { logError, logInfo, LogPrefix } from 'backend/logger'
import { checkImageExistsAlready, createImage, downloadImage } from '../utils'
import { nativeImage } from 'electron'
import { getMainWindow } from 'backend/main_window'

const generateImage = async (src: string): Promise<string> => {
  const window = getMainWindow()
  // A hidden window has no interface running, it would never answer
  if (!window || window.webContents.isCrashed()) return ''

  return window.webContents.executeJavaScript(
    `window.imageData(${JSON.stringify(src)}, 1920, 620)`
  )
}

export type GridAppIDs = {
  /** Used for Big Picture grids */
  bigPictureAppID: string
  /** Used for all other grids */
  otherGridAppID: string
}

const gridFiles = (
  steamUserConfigDir: string,
  { otherGridAppID }: GridAppIDs
) => {
  const file = join(steamUserConfigDir, 'grid', otherGridAppID)
  return {
    coverArt: file + coverArtSufix,
    headerArt: file + pictureExt,
    backGroundArt: file + backGroundArtSufix,
    logoArt: file + logoArtSufix
  }
}

export async function prepareImagesForSteam(props: {
  steamUserConfigDir: string
  appID: GridAppIDs
  gameInfo: GameInfo
  steamID: string | undefined
}) {
  const files = gridFiles(props.steamUserConfigDir, props.appID)
  const { coverArt, headerArt, backGroundArt, logoArt } = files
  mkdirSync(join(props.steamUserConfigDir, 'grid'), { recursive: true })

  logInfo(
    `Prepare Steam images for ${props.gameInfo.title}`,
    LogPrefix.Shortcuts
  )

  const errors: string[] = []

  // What the user chose, before the pictures of Steam and the store
  const { overrides, art_cover, art_square } = props.gameInfo

  let bkgDataUrl = ''
  if (!props.steamID) {
    await generateImage(overrides?.art_cover || art_cover)
      .then((img) => (bkgDataUrl = img))
      .catch((error) =>
        errors.push(`Failed to generate background image with ${error}`)
      )
  }
  const images = new Map<string, string>([
    [
      coverArt,
      overrides?.art_square ||
        (props.steamID
          ? `${steamDBBaseURL}/${props.steamID}/library_600x900_2x.jpg`
          : art_square)
    ],
    [
      headerArt,
      overrides?.art_cover ||
        (props.steamID
          ? `${steamDBBaseURL}/${props.steamID}/header.jpg`
          : art_cover)
    ],
    [
      backGroundArt,
      props.steamID
        ? `${steamDBBaseURL}/${props.steamID}/library_hero.jpg`
        : bkgDataUrl
    ]
  ])

  // if no steam logo or logo art is provided we add a 1x1 transparent png
  // to get rid of game title in steam
  if (props.steamID) {
    images.set(logoArt, `${steamDBBaseURL}/${props.steamID}/logo.png`)
  } else if ('art_logo' in props.gameInfo && props.gameInfo.art_logo) {
    images.set(logoArt, props.gameInfo.art_logo)
  } else {
    const error = createImage(
      Buffer.from(transparentSteamLogoHex, 'hex'),
      logoArt
    )
    if (error) errors.push(error)
  }

  for (const [key, imgUrl] of images) {
    if (!imgUrl || checkImageExistsAlready(key)) continue
    const error = imgUrl.startsWith('data:')
      ? createImage(nativeImage.createFromDataURL(imgUrl).toJPEG(90), key)
      : await downloadImage(imgUrl, key)
    if (error) errors.push(error)
  }

  if (errors.length > 0) {
    logError(
      [
        `Preparing Steam images for ${props.gameInfo.title} failed with:\n`,
        errors.join('\n')
      ],
      LogPrefix.Shortcuts
    )
  }

  return files
}

export function removeImagesFromSteam(
  steamUserConfigDir: string,
  appID: GridAppIDs
) {
  const files = [
    ...Object.values(gridFiles(steamUserConfigDir, appID)),
    join(steamUserConfigDir, 'grid', appID.bigPictureAppID + pictureExt)
  ]
  for (const file of files) {
    try {
      rmSync(file, { force: true })
    } catch (error) {
      logError(
        [`Could not remove the Steam image ${file}:`, error],
        LogPrefix.Shortcuts
      )
    }
  }
}

// This function where copied over from steam-rom-manager
// https://github.com/SteamGridDB/steam-rom-manager/blob/master/src/lib/helpers/steam/generate-app-id.ts
// Special Thanks to there project

function generatePreliminaryId(exe: string, appname: string) {
  const key = exe + appname
  const top = BigInt(crc32(key)) | BigInt(0x80000000)
  return (top << BigInt(32)) | BigInt(0x02000000)
}

export function gridAppIDs(exe: string, appname: string): GridAppIDs {
  const id = generatePreliminaryId(exe, appname)
  return {
    bigPictureAppID: String(id),
    otherGridAppID: String(id >> BigInt(32))
  }
}

// Used as appid in shortcuts.vdf
export function generateShortcutId(exe: string, appname: string) {
  return Number(
    (generatePreliminaryId(exe, appname) >> BigInt(32)) - BigInt(0x100000000)
  )
}

const transparentSteamLogoHex =
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b494441541895636000020000050001d69f16cd0000000049454e44ae426082'

const pictureExt = '.jpg'
const coverArtSufix = 'p' + pictureExt
const backGroundArtSufix = '_hero' + pictureExt
const logoArtSufix = '_logo' + pictureExt
const steamDBBaseURL = 'https://cdn.cloudflare.steamstatic.com/steam/apps'
