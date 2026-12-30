/**
 * Adds games of one's own with the whole window, as it is used on Windows
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { GameInfo } from 'common/types'
import { SIDELOAD_PRESETS } from 'common/sideload_presets'
import type { ContextType, DialogModalOptions } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import SideloadDialog from '../SideloadDialog'
import InstallGameWrapper from '..'

jest.mock('react-i18next', () => {
  const t = (key: string) => key
  const i18n = { language: 'en' }
  return {
    useTranslation: () => ({ t, i18n }),
    Trans: () => null
  }
})
const mockClose = jest.fn()
jest.mock('frontend/state/InstallGameModal', () => ({
  useInstallGameModal: () => ({
    appName: '',
    runner: 'sideload',
    gameInfo: null,
    action: 'install'
  }),
  closeInstallGameModal: () => {
    mockClose()
  }
}))
let mockEdited: Partial<GameInfo> | null
jest.mock('frontend/helpers', () => ({
  getGameInfo: async () => Promise.resolve(mockEdited),
  getGameSettings: async () => Promise.resolve({}),
  writeConfig: jest.fn(),
  size: String
}))
jest.mock('frontend/helpers/electronStores', () => ({
  configStore: { get: () => '', get_nodefault: () => undefined }
}))
jest.mock('../DownloadDialog', () => ({
  __esModule: true,
  default: () => null
}))
jest.mock('../ThirdPartyDialog', () => ({
  __esModule: true,
  default: () => null
}))
jest.mock('../SideloadDialog/steps/ImagesStep', () => ({
  __esModule: true,
  default: () => null
}))
jest.mock('frontend/components/UI/Winetricks', () => ({
  __esModule: true,
  default: () => null
}))
jest.mock('frontend/screens/Settings/components/EnvVariablesTable', () => ({
  __esModule: true,
  default: () => null
}))

const addNewApp = jest.fn()
const installer = jest.fn()
const download = jest.fn()
const detect = jest.fn()
const scan = jest.fn()
let dialogs: DialogModalOptions[]
const settle = async () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

async function show(content: JSX.Element) {
  const context = {
    platform: 'win32',
    showDialogModal: (options: DialogModalOptions) => dialogs.push(options)
  } as unknown as ContextType
  const { unmount } = render(
    <MemoryRouter>
      <ContextProvider.Provider value={context}>
        {content}
      </ContextProvider.Provider>
    </MemoryRouter>
  )
  await settle()
  return unmount
}
const click = async (element: Element | null) => {
  fireEvent.click(element!)
  await settle()
}
const press = async (name: string) =>
  click(screen.getByRole('button', { name }))
const type = async (id: string, value: string) => {
  fireEvent.change(document.getElementById(id)!, { target: { value } })
  await settle()
}
const finish = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'button.finish' })
const added = () => addNewApp.mock.lastCall![0] as GameInfo

beforeEach(() => {
  dialogs = []
  mockEdited = null
  detect.mockResolvedValue('C:\\launcher.exe')
  download.mockResolvedValue(undefined)
  installer.mockResolvedValue({ status: 'done' })
  scan.mockResolvedValue({ games: [] })
  Object.assign(window, {
    platform: 'win32',
    api: {
      addNewApp,
      steamgriddb: { hasApiKey: async () => Promise.resolve(false) },
      getStoreApps: async () =>
        Promise.resolve([{ id: 'shell:AppsFolder\\X!App', name: 'Store X' }]),
      openDialog: async () => Promise.resolve('C:\\Games\\My game.exe'),
      writeConfig: async () => Promise.resolve(),
      getGameInfo: async () => Promise.resolve(null),
      getLogContent: async () => Promise.resolve(''),
      getSideloadPresetArtwork: async () =>
        Promise.resolve({ square: 'square', hero: 'hero' }),
      getSideloadPresetStatuses: async () => Promise.resolve({}),
      onPresetDownloadProgress: () => () => undefined,
      downloadSideloadPresetInstaller: download,
      runSideloadPresetInstaller: installer,
      detectSideloadPresetExecutable: detect,
      scanSideloadPresetGames: scan,
      logError: jest.fn()
    }
  })
})

describe('a game of its own', () => {
  beforeEach(async () => {
    await show(<InstallGameWrapper />)
    await click(screen.getByTestId('preset-custom'))
  })

  it('is a program, which gives its name', async () => {
    expect(finish().disabled).toBe(true)
    await click(document.querySelector('#sideload-target ~ *, .inputIcon'))
    expect(finish().disabled).toBe(false)
    await click(finish())
    expect(added()).toMatchObject({
      title: 'My game',
      install: { executable: 'C:\\Games\\My game.exe', platform: 'Windows' }
    })
    expect(mockClose).toHaveBeenCalledTimes(1)
  })

  it('can be a copied path with quotes, or a link', async () => {
    await type('sideload-target', ' "C:\\a b.exe" ')
    await click(finish())
    expect(added().install.executable).toBe('C:\\a b.exe')
    expect(added().launchUrl).toBeUndefined()
  })

  it('can be a link of a launcher', async () => {
    await type('sideload-target', 'uplay://launch/1/0')
    await click(finish())
    expect(added().install.executable).toBeUndefined()
    expect(added().launchUrl).toBe('uplay://launch/1/0')
  })

  it('can be an app of the Microsoft Store', async () => {
    await type('sideload-store-app', 'shell:AppsFolder\\X!App')
    await click(finish())
    expect(added().title).toBe('Store X')
    expect(added().launchUrl).toBe('shell:AppsFolder\\X!App')
  })

  it('keeps the name which was typed', async () => {
    await type('sideload-title', 'Mine')
    await type('sideload-store-app', 'shell:AppsFolder\\X!App')
    await type('sideload-title', '  ')
    expect(finish().disabled).toBe(true)
    await type('sideload-title', ' Mine ')
    await click(finish())
    expect(added().title).toBe('Mine')
  })

  it('is a page only as long as the browser is chosen', async () => {
    await type('platformPick', 'Browser')
    await type('sideload-game-url', 'example.com/play')
    await type('platformPick', 'Windows')
    expect(finish().disabled).toBe(true)
    await type('sideload-target', 'C:\\game.exe')
    await click(finish())
    // A page would be opened instead of the program
    expect(added().browserUrl).toBeFalsy()
    expect(added().install.executable).toBe('C:\\game.exe')
  })

  it('has no program as a page', async () => {
    await type('sideload-target', 'C:\\game.exe')
    await type('platformPick', 'Browser')
    expect(finish().disabled).toBe(true)
    await type('sideload-game-url', 'example.com/play')
    await click(finish())
    expect(added()).toMatchObject({
      browserUrl: 'https://example.com/play',
      install: { platform: 'Browser' }
    })
    // It would be ended together with the page
    expect(added().install.executable).toBeFalsy()
    expect(added().launchUrl).toBeUndefined()
  })
})

describe('an edit', () => {
  const edit = async (game: Partial<GameInfo>) => {
    mockEdited = { runner: 'sideload', app_name: 'x', title: 'X', ...game }
    await show(
      <SideloadDialog
        availablePlatforms={[]}
        winePrefix=""
        crossoverBottle=""
        wineVersion={undefined}
        wineSelectionValid={false}
        platformToInstall="Windows"
        platformSelection={null}
        backdropClick={mockClose}
        appName="x"
        title="X"
        setTitle={jest.fn()}
        finishSlot={document.body}
      />
    )
    await click(finish())
    return added()
  }

  it.each<[string, Partial<GameInfo>]>([
    ['program', { install: { executable: 'C:\\x.exe', platform: 'windows' } }],
    ['link', { launchUrl: 'uplay://x', install: { platform: 'Windows' } }],
    [
      'page',
      {
        browserUrl: 'https://x',
        customUserAgent: 'me',
        launchFullScreen: true,
        install: { platform: 'Browser' }
      }
    ]
  ])('without a change keeps the %s', async (_name, game) => {
    expect(
      await edit({ art_square: 's', art_cover: 'c', ...game })
    ).toMatchObject({ app_name: 'x', art_square: 's', art_cover: 'c', ...game })
  })

  it('makes a program again of one with an old link', async () => {
    const game = await edit({
      browserUrl: 'https://x',
      install: { executable: 'C:\\x.exe', platform: 'Windows' }
    })
    expect(game.browserUrl).toBeFalsy()
  })
})

describe('a launcher', () => {
  const preset = SIDELOAD_PRESETS.find(
    ({ launcher }) => launcher && !launcher.installer.silentArgs
  )!
  const silent = SIDELOAD_PRESETS.find(
    ({ launcher }) => launcher?.installer.silentArgs
  )!
  const start = async ({ id } = preset) => {
    const unmount = await show(<InstallGameWrapper />)
    await click(screen.getByTestId(`preset-${id}`))
    return unmount
  }

  it('is downloaded, installed, found and added', async () => {
    await start(silent)
    await press('button.next')
    expect(download).toHaveBeenCalledTimes(1)
    expect(installer).toHaveBeenCalledWith(silent.id, true)
    await click(finish())
    expect(added()).toMatchObject({
      app_name: `preset-${silent.id}`,
      presetId: silent.id,
      art_square: 'square',
      art_cover: 'hero',
      install: { executable: 'C:\\launcher.exe', platform: 'Windows' }
    })
    expect(scan).toHaveBeenCalledWith(silent.id)
  })

  it('can be installed again with its own window after a failure', async () => {
    installer.mockResolvedValueOnce({ status: 'error', error: 'code 5' })
    await start(silent)
    await press('button.next')
    expect(document.body.textContent).toContain('code 5')
    await press('sideload.presets.retry-interactive')
    expect(installer).toHaveBeenLastCalledWith(silent.id, false)
    expect(finish().disabled).toBe(false)
  })

  it('is looked for again if it was not found', async () => {
    detect.mockResolvedValueOnce(undefined)
    await start(silent)
    await press('button.next')
    await press('sideload.presets.check-again')
    expect(installer).toHaveBeenCalledTimes(1)
    expect(finish().disabled).toBe(false)
  })

  it('asks before it is left, and then adds nothing', async () => {
    let end: (result: object) => void = () => undefined
    installer.mockReturnValue(new Promise((resolve) => (end = resolve)))
    await start(silent)
    await press('button.next')
    await press('button.cancel')
    expect(dialogs).toHaveLength(1)
    act(() => dialogs[0].buttons![0].onClick!())
    await settle()
    end({ status: 'done' })
    await settle()
    expect(detect).not.toHaveBeenCalled()
    expect(screen.queryByText('button.finish')).toBeNull()
  })

  it('goes on without waiting for its installer', async () => {
    installer.mockReturnValue(new Promise(() => undefined))
    await start(silent)
    await press('button.next')
    await press('sideload.presets.continue')
    expect(finish().disabled).toBe(false)
  })
})

it('adds a page of the list', async () => {
  const web = SIDELOAD_PRESETS.find(({ kind }) => kind === 'web')!
  await show(<InstallGameWrapper />)
  await click(screen.getByTestId(`preset-${web.id}`))
  await click(finish())
  expect(added()).toMatchObject({
    browserUrl: web.web!.url,
    install: { platform: 'Browser' }
  })
})
