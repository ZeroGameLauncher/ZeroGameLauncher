import { app, screen, type Rectangle } from 'electron'

/** For a 4K screen, about 8 times all of its pixels. The page flashes with half */
const TILES_MB = 256
const UHD_PIXELS = 3840 * 2160
const MIN_TILES_MB = 128
const IMAGES_MB = 96

/**
 * Chromium keeps the parts of the page it has drawn, and the images in them,
 * on the graphics card until it reaches a limit. Its own ones are far higher
 * than what the library needs, so covers scrolled past stay there.
 */
export function limitImageMemory() {
  app.commandLine.appendSwitch(
    'force-gpu-mem-discardable-limit-mb',
    `${IMAGES_MB}`
  )
}

/** Goes by the screen, as the window can grow. Read when the interface starts */
export function limitTileMemory(window: Rectangle) {
  const { size, scaleFactor } = screen.getDisplayMatching(window)
  const pixels = size.width * size.height * scaleFactor ** 2
  const limit = Math.round((TILES_MB * pixels) / UHD_PIXELS)
  app.commandLine.appendSwitch(
    'force-gpu-mem-available-mb',
    `${Math.max(MIN_TILES_MB, limit)}`
  )
}
