import {
  buildContextMenuTemplate,
  createMainWindow,
  openMainWindow
} from '../main_window'
import { sendFrontendMessage } from '../ipc'
import { BrowserWindow, clipboard, Display, screen } from 'electron'
import { overrideProcessPlatform } from './platform'
import { configStore } from 'backend/constants/key_value_stores'

jest.mock('../logger')
jest.mock('i18next', () => ({ t: (key: string) => key }))

describe('buildContextMenuTemplate', () => {
  const open = (params: object, type = 'window') => {
    const contents = { getType: () => type, copy: jest.fn() }
    const template = buildContextMenuTemplate(
      contents as unknown as Electron.WebContents,
      { isEditable: false, selectionText: '', linkURL: '', ...params }
    )
    return { contents, template }
  }
  const link = 'https://www.gog.com/game/courier'

  it('offers editing actions for the fields of Zero only', () => {
    const field = { isEditable: true, selectionText: 'selected' }
    expect(open(field).template).toEqual([
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { type: 'separator' },
      { role: 'selectAll' }
    ])
    expect(open(field, 'webview').template).toHaveLength(1)
  })

  it.each(['window', 'webview'])('copies text and links of a %s', (type) => {
    const { contents, template } = open(
      { selectionText: 'log line', linkURL: link },
      type
    )
    expect(template.map(({ label }) => label)).toEqual([
      'contextMenu.copyText',
      'contextMenu.copyLink'
    ])
    const [text, address] = template.map(({ click }) => click as () => void)
    text()
    expect(contents.copy).toHaveBeenCalledTimes(1)
    const write = jest.spyOn(clipboard, 'writeText')
    address()
    expect(write).toHaveBeenCalledWith(link)
  })

  it.each([
    ['nothing', {}],
    ['an empty selection', { selectionText: ' \n ' }],
    ['a page of Zero', { linkURL: 'file:///C:/Zero/index.html#/settings' }]
  ])('does not open for %s', (_name, params) => {
    expect(open(params).template).toEqual([])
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
