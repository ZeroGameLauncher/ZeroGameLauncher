import { execFile } from 'child_process'
import { app, BrowserWindow, nativeImage } from 'electron'
import {
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'graceful-fs'
import { join } from 'path'
import { defaultIconColor, logoParts, logoShapes } from 'common/logo'
import type { AppSettings } from 'common/types'
import { backendEvents } from './backend_events'
import { GlobalConfig } from './config'
import { appId, isMac, isWindows } from './constants/environment'
import { configStore } from './constants/key_value_stores'
import { appFolder, shortcutIconsFolder, windowIcon } from './constants/paths'
import { portableData, portableRoot, zeroExe } from './constants/portable'
import { logInfo, LogPrefix, logWarning } from './logger'
import { removeAll } from './utils/filesystem'

/** Blue, green, red and opacity, the order icon files use */
type Pixel = number[]

/** The logo is drawn on this many pixels in both directions */
const GRID = 32
const SIZES = [16, 24, 32, 48, 64, 128, 256]
const HEADER = 40

function drawGrid(
  logo: keyof typeof logoShapes,
  color: string,
  isLight: boolean
) {
  const tile = isLight ? [238, 241, 244] : [15, 12, 14]
  const edge = isLight ? [196, 200, 206] : [38, 32, 38]
  const grid: Pixel[] = []
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const side = Math.min(x, GRID - 1 - x)
      const top = Math.min(y, GRID - 1 - y)
      const isTile = side && top && side + top > 2
      // Without the corners
      grid.push([...(isTile ? tile : edge), side + top < 2 ? 0 : 255])
    }
  }

  const mark = [5, 3, 1].map((at) => parseInt(color.slice(at, at + 2), 16))
  const colors = {
    light: mark.map((part) => Math.min(255, part + 44)),
    mark,
    shade: mark.map((part) => part * 0.62)
  }
  for (const part of logoParts) {
    const runs = logoShapes[logo][part].matchAll(/M(\d+) (\d+)h(\d+)/g)
    for (const run of runs) {
      const [x, y, width] = run.slice(1).map(Number)
      const start = y * GRID + x
      grid.fill([...colors[part], 255], start, start + width)
    }
  }
  return grid
}

/**
 * Every image is stored without compression, so that all icons have the same
 * size and one can be written over another inside Zero.exe.
 */
function drawImage(grid: Pixel[], size: number) {
  const maskSize = Math.ceil(size / 32) * 4 * size
  const image = Buffer.alloc(HEADER + size * size * 4 + maskSize)
  image.writeUInt32LE(HEADER, 0)
  image.writeInt32LE(size, 4)
  image.writeInt32LE(size * 2, 8)
  image.writeUInt16LE(1, 12)
  image.writeUInt16LE(32, 14)

  // Sizes that do not fit the grid are blended from several points
  const points = size % GRID ? 4 : 1
  const onGrid = (pixel: number, point: number) =>
    Math.floor(((pixel + point / points) * GRID) / size)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0, 0]
      for (let a = 0; a < points; a++) {
        for (let b = 0; b < points; b++) {
          const pixel = grid[onGrid(y, a) * GRID + onGrid(x, b)]
          pixel.forEach((part, index) => (sum[index] += part))
        }
      }
      image.set(
        sum.map((part) => part / points ** 2),
        // The lowest row comes first
        HEADER + ((size - 1 - y) * size + x) * 4
      )
    }
  }
  return image
}

export function drawIcon({
  logo = 'worn',
  iconColor = defaultIconColor,
  lightIcon = false
}: Partial<AppSettings>) {
  const grid = drawGrid(logo, iconColor, lightIcon)
  const images = SIZES.map((size) => drawImage(grid, size))

  const head = Buffer.alloc(6 + 16 * SIZES.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(SIZES.length, 4)
  let offset = head.length
  SIZES.forEach((size, index) => {
    const at = 6 + 16 * index
    head.set([size % 256, size % 256], at)
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(images[index].length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += images[index].length
  })
  return { ico: Buffer.concat([head, ...images]), images }
}

/** @returns the program with other icons, or null if it has none to replace */
export function replaceIcons(program: Buffer, images: Buffer[]) {
  const result = Buffer.from(program)
  for (const image of images) {
    const at = program.indexOf(image.subarray(0, 20))
    if (at < 0) return null
    image.copy(result, at)
  }
  return result
}

/**
 * The Zero.exe people see only starts the real one, so it can be changed. It
 * still runs when a game got started from Steam or a shortcut. Windows lets a
 * running program be renamed but not overwritten, so it is swapped.
 */
function colorStarter(images: Buffer[]) {
  const starter = zeroExe()
  const program = app.getPath('exe')
  if (!portableRoot || starter === program) return
  const next = `${program}.new`
  const last = `${program}.old`
  try {
    rmSync(last, { force: true })
    const current = readFileSync(starter)
    const changed = replaceIcons(current, images)
    if (!changed || changed.equals(current)) return

    writeFileSync(next, changed)
    renameSync(starter, last)
    try {
      renameSync(next, starter)
    } catch (error) {
      renameSync(last, starter)
      throw error
    }
    // Still runs after a start with arguments, the next start removes it then
    removeAll(last).catch(() => undefined)
    logInfo('Zero.exe has the icon from the settings now', LogPrefix.Backend)
  } catch (error) {
    logWarning(['Zero.exe keeps its icon:', error], LogPrefix.Backend)
  }
}

/** Windows keeps showing the old icon of a changed or updated Zero.exe */
function redrawIcon() {
  if (!portableData) return
  const date = statSync(zeroExe(), { throwIfNoEntry: false })?.mtimeMs
  if (!date || configStore.get_nodefault('starterDate') === date) return
  configStore.set('starterDate', date)
  execFile('ie4uinit.exe', ['-show'], () => undefined)
}

const iconType = isWindows ? 'ico' : 'png'
const iconFile = join(shortcutIconsFolder, `zero_launcher.${iconType}`)

/** The icon for the window and the tray */
export const programIcon = () => (isMac ? windowIcon : iconFile)

/** Everything except Windows starts with the highest row */
function toPng(image: Buffer, size: number) {
  const rows = Array.from({ length: size }, (_, y) =>
    image.subarray(HEADER + y * size * 4, HEADER + (y + 1) * size * 4)
  )
  return nativeImage
    .createFromBitmap(Buffer.concat(rows.reverse()), {
      width: size,
      height: size
    })
    .toPNG()
}

export function initProgramIcon(mainWindow: BrowserWindow) {
  // The icon belongs to the program there
  if (isMac) return

  const update = () => {
    const { ico, images } = drawIcon(GlobalConfig.get().getSettings())
    const size = SIZES[SIZES.length - 1]
    writeFileSync(
      iconFile,
      isWindows ? ico : toPng(images[images.length - 1], size)
    )
    mainWindow.setIcon(iconFile)
    if (!isWindows) return images
    // What Windows uses when Zero gets pinned to the taskbar
    mainWindow.setAppDetails({
      appId,
      appIconPath: iconFile,
      appIconIndex: 0,
      relaunchCommand: `"${zeroExe()}"`,
      relaunchDisplayName: 'Zero'
    })
    return images
  }

  // Where it was in the first builds of 0.5.0
  rmSync(join(appFolder, `icon.${iconType}`), { force: true })

  // Zero.exe follows at the next start, the settings say so
  const images = update()
  if (isWindows) {
    colorStarter(images)
    redrawIcon()
  }
  backendEvents.on('settingChanged', ({ key }) => {
    if (!['logo', 'iconColor', 'lightIcon'].includes(key)) return
    update()
    backendEvents.emit('programIconChanged')
  })
}
