import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'graceful-fs'
import { GameInfo } from 'common/types'
import { join, parse } from 'path'
import { fileURLToPath } from 'url'
import { libraryManagerMap } from '../storeManagers'
import { downloadFile } from 'backend/utils'
import { logWarning, LogPrefix } from 'backend/logger'
import { isMac } from 'backend/constants/environment'
import { shortcutIconsFolder as iconsFolder } from 'backend/constants/paths'

export function createImage(
  buffer: Buffer,
  outputFilePath: string
): string | undefined {
  try {
    writeFileSync(outputFilePath, buffer)
  } catch (error) {
    return `${error}`
  }
  return
}

export async function downloadImage(
  imageURL: string,
  outputFilePath: string
): Promise<string | undefined> {
  try {
    // Preset artwork and user-picked images live on disk, not on the network.
    if (imageURL.startsWith('file://')) {
      copyFileSync(fileURLToPath(imageURL), outputFilePath)
      return
    }
    await downloadFile({ url: imageURL, dest: outputFilePath })
  } catch (error) {
    return `Downloading of ${imageURL} failed with:\n${error}`
  }
  return
}

export function checkImageExistsAlready(image: string): boolean {
  const { dir, name } = parse(image)
  return ['.png', '.jpg'].some((ext) => existsSync(join(dir, name + ext)))
}

export async function getIcon(appName: string, gameInfo: GameInfo) {
  mkdirSync(iconsFolder, { recursive: true })

  // By default use vertical image - art_square in jpg format
  let image = gameInfo.art_square.replaceAll(' ', '%20').replace('{ext}', 'jpg')
  let icon = `${iconsFolder}/${appName}.jpg`

  if (gameInfo.runner === 'gog') {
    const ownIcon = [`goggame-${appName}.ico`, join('support', 'icon.png')]
      .map((file) => join(gameInfo.install.install_path!, file))
      // macOS cannot convert .ico files
      .find((file) => existsSync(file) && !(isMac && file.endsWith('.ico')))
    if (ownIcon) return ownIcon

    const productApiData = await libraryManagerMap['gog'].getProductApi(appName)
    if (productApiData?.data.images?.icon) {
      image = 'https:' + productApiData.data.images.icon
      icon = `${iconsFolder}/${appName}.png` // Allow transparency
    }
  }

  if (!checkImageExistsAlready(icon)) {
    const error = await downloadImage(image, icon)
    if (error) logWarning(error, LogPrefix.Shortcuts)
  }
  return icon
}
