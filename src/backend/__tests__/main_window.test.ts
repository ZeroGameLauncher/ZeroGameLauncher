import {
  buildTextContextMenuTemplate,
  createMainWindow,
  openMainWindow
} from '../main_window'
import { sendFrontendMessage } from '../ipc'
import { BrowserWindow, Display, screen } from 'electron'
import { overrideProcessPlatform } from './platform'
import { configStore } from 'backend/constants/key_value_stores'

jest.mock('../logger')

describe('buildTextContextMenuTemplate', () => {
  it('offers editing actions for editable fields', () => {
    expect(
      buildTextContextMenuTemplate({
        isEditable: true,
        selectionText: 'selected'
      })
    ).toEqual([
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { type: 'separator' },
      { role: 'selectAll' }
    ])
  })

  it('offers copy actions for a text selection', () => {
    expect(
      buildTextContextMenuTemplate({
        isEditable: false,
        selectionText: 'log line'
      })
    ).toEqual([{ role: 'copy' }, { role: 'selectAll' }])
  })

  it('does not open a menu without a selection', () => {
    expect(
      buildTextContextMenuTemplate({
        isEditable: false,
        selectionText: ' \n '
      })
    ).toEqual([])
  })
})

describe('sendFrontendMessage', () => {
  afterEach(() => BrowserWindow.setAllWindows([]))

  it('returns false without a window', () => {
    BrowserWindow.setAllWindows([])
    expect(sendFrontendMessage('message')).toBe(false)
  })

  it('sends a message to the window', () => {
    const send = jest.fn()
    BrowserWindow.setAllWindows([{ webContents: { send } }])
    sendFrontendMessage('message', 'param1', 'param2')
    expect(send).toBeCalledWith('message', 'param1', 'param2')
  })
})

describe('openMainWindow', () => {
  afterEach(() => BrowserWindow.setAllWindows([]))

  it.each([
    [true, ['restore', 'show']],
    [false, ['show']]
  ])('restores the window if it was minimized: %s', (isMinimized, steps) => {
    const done: string[] = []
    BrowserWindow.setAllWindows([
      {
        isMinimized: () => isMinimized,
        restore: () => done.push('restore'),
        show: () => done.push('show')
      }
    ])
    openMainWindow()
    expect(done).toEqual(steps)
  })
})

describe('createMainWindow', () => {
  const create = (stored?: object, framelessWindow = false) => {
    jest.spyOn(configStore, 'has').mockReturnValue(!!stored)
    jest
      .spyOn(configStore, 'get')
      .mockImplementation(((key: string) =>
        key === 'window-props' ? stored : { framelessWindow }) as never)
    return createMainWindow().options
  }

  it('uses the stored geometry', () => {
    const geometry = { width: 800, height: 600, x: 10, y: 20 }
    expect(create(geometry)).toMatchObject(geometry)
  })

  it('ignores a place on a screen which is gone', () => {
    expect(create({ width: 800, height: 600, x: 2500, y: 20 })).toMatchObject({
      width: 1200,
      height: 690,
      x: 0,
      y: 0
    })
  })

  it('fits the default geometry on the screen', () => {
    const geometry = { width: 1200, height: 690, x: 0, y: 0 }
    expect(create()).toMatchObject(geometry)

    jest.spyOn(screen, 'getPrimaryDisplay').mockReturnValue({
      workAreaSize: { height: 768, width: 1024 }
    } as Display)
    expect(create()).toMatchObject({ ...geometry, width: 1024 * 0.8 })
  })

  it.each([
    ['linux', true, { frame: false }],
    ['darwin', true, { titleBarStyle: 'hidden', titleBarOverlay: true }],
    ['win32', true, { titleBarStyle: 'hidden', titleBarOverlay: true }],
    ['win32', false, {}]
  ])('on %s with frameless %s', (platform, frameless, expected) => {
    const originalPlatform = overrideProcessPlatform(platform)
    const { frame, titleBarStyle, titleBarOverlay } = create(
      undefined,
      frameless
    )
    overrideProcessPlatform(originalPlatform)
    expect({ frame, titleBarStyle, titleBarOverlay }).toEqual(expected)
  })
})
