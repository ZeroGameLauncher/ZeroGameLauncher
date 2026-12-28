import { app, screen, type Display } from 'electron'
import { limitTileMemory } from '../video_memory'

const window = { x: 10, y: 20, width: 1200, height: 690 }

it.each([
  ['1080p', 1920, 1080, 1, 64],
  ['1440p', 2560, 1440, 1, 64],
  ['4K', 3840, 2160, 1, 128],
  ['4K at 150%', 2560, 1440, 1.5, 128],
  ['5K at 200%', 2560, 1440, 2, 228]
])('%s', (_, width, height, scaleFactor, limit) => {
  const matching = jest
    .spyOn(screen, 'getDisplayMatching')
    .mockReturnValue({ size: { width, height }, scaleFactor } as Display)
  limitTileMemory(window)
  expect(matching).toHaveBeenCalledWith(window)
  expect(app.commandLine.appendSwitch).toHaveBeenLastCalledWith(
    'force-gpu-mem-available-mb',
    `${limit}`
  )
})
