/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router-dom'
import type {
  GameInfo,
  InstallInfo,
  InstallPlatform,
  Runner
} from 'common/types'
import type { ContextType, DialogModalOptions } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import DownloadDialog from '..'

const mockGetInstallInfo = jest.fn()
const mockConfirmation = jest.fn()
const mockOpenInstall = jest.fn()
const mockWriteConfig = jest.fn()
const languages = ['en']

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', languages }
  })
}))
jest.mock('frontend/helpers', () => ({
  getInstallInfo: (...args: unknown[]) =>
    mockGetInstallInfo(...args) as unknown,
  getPreferredInstallLanguage: (available: string[]) => available[0],
  getProgress: ({ percent }: { percent?: number }) => percent ?? 0,
  size: (bytes: number) => `${bytes} B`,
  writeConfig: (settings: object) => {
    mockWriteConfig(settings)
  }
}))
jest.mock('frontend/helpers/electronStores', () => ({
  configStore: {
    get_nodefault: () => ({ defaultInstallPath: '/games' }),
    get: (_key: string, fallback: unknown) => fallback
  }
}))
jest.mock('frontend/state/StoreStatusWarning', () => ({
  confirmStoreStatus: async () => Promise.resolve(true)
}))
jest.mock('frontend/state/InstallGameModal', () => ({
  openInstallGameModal: (options: object) => {
    mockOpenInstall(options)
  }
}))
jest.mock('frontend/hooks/game', () => ({ useAnticheatInfo: () => null }))
jest.mock('frontend/helpers/games', () => ({
  anticheatConfirmationFor: () => mockConfirmation() as unknown
}))
jest.mock('frontend/components/UI/Anticheat', () => ({
  __esModule: true,
  default: () => null,
  getFortniteLinuxConfirmOptions: () => ({ title: 'fortnite' })
}))
jest.mock('frontend/screens/Settings/components/runners', () => ({
  WindowsSteamRuntime: () => null
}))

const settle = async () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

const install = jest.fn()
const close = jest.fn()
const setPlatform = jest.fn()
let dialogs: DialogModalOptions[]
let free: number

const info = (manifest = {}, game = {}) =>
  ({
    manifest: { download_size: 50, disk_size: 100, ...manifest },
    game: { owned_dlc: [], ...game }
  }) as unknown as InstallInfo

async function open(
  runner: Runner = 'gog',
  props: Partial<ComponentProps<typeof DownloadDialog>> = {},
  platform = 'linux'
) {
  const context = {
    libraryStatus: [],
    platform,
    showDialogModal: (options: DialogModalOptions) => dialogs.push(options)
  } as unknown as ContextType
  const ui = (platformToInstall: InstallPlatform) => (
    <MemoryRouter>
      <ContextProvider.Provider value={context}>
        <DownloadDialog
          backdropClick={close}
          appName="game"
          runner={runner}
          setPlatformToInstall={setPlatform}
          availablePlatforms={[]}
          winePrefix="/prefix"
          crossoverBottle=""
          wineVersion={undefined}
          wineSelectionValid
          platformSelection={null}
          gameInfo={
            { app_name: 'game', title: 'Game', runner, install: {} } as GameInfo
          }
          {...props}
          platformToInstall={platformToInstall}
        />
      </ContextProvider.Provider>
    </MemoryRouter>
  )
  const { rerender } = render(ui(props.platformToInstall ?? 'Windows'))
  await settle()
  return { rerender: (to: InstallPlatform) => rerender(ui(to)) }
}
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name })
const press = async (name = 'button.install') => {
  fireEvent.click(button(name))
  await settle()
}
const choose = (id: string, value: string) =>
  fireEvent.change(document.getElementById(id)!, { target: { value } })

beforeEach(() => {
  localStorage.clear()
  Element.prototype.scrollTo = jest.fn() as never
  dialogs = []
  free = 1000
  mockGetInstallInfo.mockResolvedValue(info())
  Object.assign(window, {
    platform: 'linux',
    api: {
      install,
      checkDiskSpace: async () =>
        Promise.resolve({ free, message: `${free} B`, validPath: true }),
      getPrivateBranchPassword: async () => Promise.resolve(''),
      getGameOverride: async () => Promise.resolve({}),
      requestAppSettings: async () => Promise.resolve({}),
      getSteamInstallLibraries: async () =>
        Promise.resolve([
          { path: '/one', free_bytes: 1 },
          { path: '/two', free_bytes: 1 }
        ]),
      logError: jest.fn()
    }
  })
})

it('installs into the chosen folder', async () => {
  await open()
  await press()
  expect(close).toHaveBeenCalledTimes(1)
  expect(install).toHaveBeenCalledWith(
    expect.objectContaining({
      appName: 'game',
      path: '/games',
      runner: 'gog',
      platformToInstall: 'Windows'
    })
  )
})

describe('a stopped download', () => {
  beforeEach(() =>
    localStorage.setItem('game', '{"percent":40,"folder":"/two"}')
  )

  it('goes on in its folder and needs less space', async () => {
    free = 60
    await open()
    expect(document.body.textContent).not.toContain('not-enough-disk-space')
    await press('button.continue')
    expect(install.mock.calls[0][0]).toMatchObject({ path: '/two' })
    expect(localStorage.getItem('game')).not.toBeNull()
  })

  it('goes on in its Steam library', async () => {
    await open('steam')
    await press('button.continue')
    expect(install.mock.calls[0][0]).toMatchObject({ path: '/two' })
  })

  it('starts again if its Steam library is gone', async () => {
    localStorage.setItem('game', '{"percent":40,"folder":"/gone"}')
    await open('steam')
    await press()
    expect(install.mock.calls[0][0]).toMatchObject({ path: '/one' })
  })
})

describe('the Steam library', () => {
  it('is the one Steam uses', async () => {
    mockGetInstallInfo.mockResolvedValue(info({}, { path: '/two' }))
    await open('steam')
    await press()
    expect(install.mock.calls[0][0]).toMatchObject({ path: '/two' })
  })

  it('stays as chosen while the sizes load', async () => {
    let loaded: (info: InstallInfo) => void = () => undefined
    mockGetInstallInfo.mockReturnValue(
      new Promise((resolve) => (loaded = resolve))
    )
    await open('steam')
    expect(button('button.install').disabled).toBe(true)
    choose('steamLibrarySelector', '/two')
    loaded(info({}, { path: '/one' }))
    await settle()
    await press()
    expect(install.mock.calls[0][0]).toMatchObject({ path: '/two' })
  })

  it('is needed', async () => {
    window.api.getSteamInstallLibraries = async () =>
      Promise.reject(new Error('no Steam'))
    await open('steam')
    expect(button('button.install').disabled).toBe(true)
    expect(screen.queryByText('install.steam-no-libraries')).not.toBeNull()
  })
})

it('tells when there is too little space, but installs if told to', async () => {
  free = 99
  await open()
  expect(document.body.textContent).toContain('not-enough-disk-space')
  await press('button.force-innstall')
  expect(install).toHaveBeenCalledTimes(1)
})

describe('DLCs', () => {
  const owned_dlc = [
    { app_name: 'a', title: 'A', download_size: 1, disk_size: 10 },
    { app_name: 'b', title: 'B', download_size: 2, disk_size: 20 }
  ]

  it('are all installed, and Steam is told which are not', async () => {
    mockGetInstallInfo.mockResolvedValue(
      info({ base: { download_size: 50, disk_size: 100 } }, { owned_dlc })
    )
    await open('steam')
    expect(document.body.textContent).toContain('53 B')
    expect(document.body.textContent).toContain('130 B')
    fireEvent.click(screen.getByRole('tab', { name: 'install.tabs.dlcs' }))
    fireEvent.click(screen.getByLabelText(/^B/))
    expect(document.body.textContent).toContain('51 B')
    await press()
    expect(install.mock.calls[0][0]).toMatchObject({
      installDlcs: ['a'],
      skippedDlcs: ['b']
    })
  })
})

it('adds the sizes of the language to those of all languages', async () => {
  const size = (bytes: number) => ({ download_size: bytes, disk_size: bytes })
  mockGetInstallInfo.mockResolvedValue(
    info({
      languages: ['fr', 'en'],
      perLangSize: { en: size(1), fr: size(2), '*': size(200) }
    })
  )
  await open()
  expect(document.body.textContent).toContain('201 B')
  await press()
  expect(install.mock.calls[0][0]).toMatchObject({ installLanguage: 'en' })
})

describe('versions', () => {
  const build = (build_id: string, branch: string | null, day: string) => ({
    build_id,
    branch,
    version_name: build_id,
    date_published: `2026-01-${day}`
  })
  it('belong to their branch', async () => {
    mockGetInstallInfo.mockResolvedValue(
      info(
        {
          builds: [
            build('1', null, '01'),
            build('2', null, '02'),
            build('beta', 'Beta', '03')
          ]
        },
        { branches: [null, 'Beta'] }
      )
    )
    await open()
    expect(screen.queryByText(/beta/)).toBeNull()
    expect(mockGetInstallInfo).toHaveBeenCalledTimes(1)
    expect(mockGetInstallInfo.mock.calls[0]).toEqual([
      'game',
      'gog',
      'Windows',
      undefined,
      undefined
    ])
    fireEvent.click(document.getElementById('buildsSelectorToggle')!)
    await settle()
    choose('buildsSelectorField', '1')
    await settle()
    expect(mockGetInstallInfo.mock.lastCall).toContain('1')
    choose('modify-branches', 'Beta')
    await settle()
    expect(mockGetInstallInfo.mock.lastCall!.slice(3)).toEqual([
      undefined,
      'Beta'
    ])
    await press()
    expect(install.mock.calls[0][0]).toMatchObject({ branch: 'Beta' })

    // Back to the normal one
    const branches = document.getElementById(
      'modify-branches'
    ) as HTMLSelectElement
    branches.selectedIndex = 0
    fireEvent.change(branches)
    await settle()
    expect(mockGetInstallInfo.mock.lastCall!.slice(3)).toEqual([
      undefined,
      undefined
    ])
    await press()
    expect(install.mock.calls[1][0]).toMatchObject({ branch: undefined })
  })
})

describe('no info', () => {
  it('closes the window with the reason', async () => {
    mockGetInstallInfo.mockRejectedValue(new Error('offline'))
    await open()
    expect(dialogs).toEqual([
      expect.objectContaining({ type: 'ERROR', message: 'Error: offline' })
    ])
    expect(close).toHaveBeenCalled()
  })

  it('takes Windows for a Steam game without files for Linux', async () => {
    mockGetInstallInfo.mockResolvedValue(
      info({ download_size: 0, disk_size: 0 })
    )
    await open('steam', {
      platformToInstall: 'linux',
      availablePlatforms: [
        { name: 'Windows', available: true, value: 'Windows' }
      ] as never
    })
    expect(setPlatform).toHaveBeenCalledWith('Windows')
    expect(dialogs).toEqual([])
  })

  it('says that nothing can be installed', async () => {
    mockGetInstallInfo.mockResolvedValue(
      info({ download_size: 0, disk_size: 0 })
    )
    await open()
    expect(dialogs[0].title).toBe('label.game.not-installable-game')
    expect(close).toHaveBeenCalled()
  })
})

describe('questions before the install', () => {
  const answer = async (dialog: DialogModalOptions, text: string) => {
    act(() => {
      dialog.buttons!.find((option) => option.text.endsWith(text))!.onClick!()
    })
    await settle()
  }

  it('asks once about the folder of Humble games on Windows', async () => {
    await open('humble-bundle', {}, 'win32')
    await press()
    expect(install).not.toHaveBeenCalled()
    await answer(dialogs[0], 'continue-no-again')
    expect(install).toHaveBeenCalledTimes(1)
    await press()
    expect(dialogs).toHaveLength(1)
    expect(install).toHaveBeenCalledTimes(2)
  })

  it('asks if the anticheat does not work', async () => {
    mockConfirmation.mockReturnValue('generic')
    await open()
    await press()
    expect(dialogs[0].buttons).toHaveLength(1)
    expect(install).not.toHaveBeenCalled()

    window.api.requestAppSettings = async () =>
      Promise.resolve({ allowInstallationBrokenAnticheat: true } as never)
    await press()
    await answer(dialogs[1], 'install_anyway')
    expect(install).toHaveBeenCalledTimes(1)
  })
})

it('goes to the import', async () => {
  await open()
  await press('button.import')
  expect(close).toHaveBeenCalled()
  expect(mockOpenInstall).toHaveBeenCalledWith(
    expect.objectContaining({ appName: 'game', action: 'import' })
  )
})

describe('Zoom files', () => {
  const file = (id: string, total_size: number) => ({
    id,
    name: id,
    filename: id,
    total_size
  })
  const files = {
    game: [file('one', 1), file('two', 2)],
    extras: [file('music', 4)]
  }
  const zoomInfo = (more = {}) => ({ ...info(), files, ...more })
  const text = () => document.body.textContent

  it('are chosen, at least one of the game', async () => {
    mockGetInstallInfo.mockResolvedValue(zoomInfo())
    await open('zoom')
    expect(text()).toContain('3 B')
    fireEvent.click(screen.getByLabelText(/music/))
    fireEvent.click(screen.getByLabelText(/one/))
    expect(text()).toContain('6 B')
    expect(text()).not.toContain('selectOne')
    await press()
    expect(install.mock.calls[0][0]).toMatchObject({
      zoomFileIds: ['two', 'music']
    })
    fireEvent.click(screen.getByLabelText(/two/))
    expect(text()).toContain('zoom.collections.selectOne')
    expect(button('button.install').disabled).toBe(true)
  })

  it('are the ones of the last install', async () => {
    mockGetInstallInfo.mockResolvedValue(
      zoomInfo({ installedFileIds: ['two', 'gone'] })
    )
    await open('zoom')
    await press()
    expect(install.mock.calls[0][0]).toMatchObject({ zoomFileIds: ['two'] })
  })

  it('can be loaded again after an error', async () => {
    mockGetInstallInfo.mockRejectedValueOnce(new Error('offline'))
    mockGetInstallInfo.mockResolvedValue(zoomInfo())
    jest.spyOn(console, 'error').mockImplementation()
    await open('zoom')
    expect(dialogs).toEqual([])
    expect(close).not.toHaveBeenCalled()
    expect(button('button.install').disabled).toBe(true)
    await press('zoom.collections.retry')
    expect(text()).not.toContain('loadError')
    expect(button('button.install').disabled).toBe(false)
  })

  it('can be none', async () => {
    mockGetInstallInfo.mockResolvedValue(
      zoomInfo({ files: { game: [], extras: [] } })
    )
    await open('zoom')
    expect(text()).toContain('zoom.collections.noFiles')
    expect(button('button.install').disabled).toBe(true)
  })
})

it('installs the parts of an Epic game which are chosen or needed', async () => {
  Object.assign(window.api, {
    getGameOverride: async () => Promise.resolve({ sdl_config: { game: 1 } }),
    getGameSdl: async () =>
      Promise.resolve([
        { name: 'Core', description: '', tags: ['core'], required: true },
        { name: 'French', description: '', tags: ['fr', 'all'] },
        { name: 'German', description: '', tags: ['de', 'all'] }
      ])
  })
  mockGetInstallInfo.mockResolvedValue(
    info({
      tag_download_size: [
        { tag: 'core', size: 100 },
        { tag: 'fr', size: 11 },
        { tag: 'de', size: 7000 }
      ]
    })
  )
  await open('legendary')
  expect(document.body.textContent).toContain('100 B')
  fireEvent.click(screen.getByRole('tab', { name: 'install.tabs.components' }))
  fireEvent.click(screen.getByLabelText(/^French/))
  expect(document.body.textContent).toContain('111 B')
  await press()
  expect(install.mock.calls[0][0]).toMatchObject({
    sdlList: ['core', 'fr', 'all']
  })
})

it('shows only what belongs to the platform chosen last', async () => {
  const answers: Record<string, (info: InstallInfo) => void> = {}
  mockGetInstallInfo.mockImplementation(
    async (_name, _runner, platform: string) =>
      new Promise((resolve) => (answers[platform] = resolve))
  )
  const { rerender } = await open('gog', { platformToInstall: 'Windows' })
  rerender('linux')
  await settle()
  answers['linux'](info({ download_size: 7 }))
  await settle()
  answers['Windows'](info({ download_size: 9 }))
  await settle()
  expect(document.body.textContent).toContain('7 B')
  expect(document.body.textContent).not.toContain('9 B')
})

it('keeps the chosen Wine and its prefix', async () => {
  const wineVersion = { name: 'Wine', bin: '/wine', type: 'wine' } as const
  Object.assign(window.api, {
    requestGameSettings: async () => Promise.resolve({ language: 'en' })
  })
  await open('gog', { wineVersion })
  await press()
  expect(mockWriteConfig).toHaveBeenCalledWith({
    appName: 'game',
    config: {
      language: 'en',
      winePrefix: '/prefix',
      wineCrossoverBottle: '',
      wineVersion
    }
  })
})

it('needs a Wine that exists', async () => {
  await open('gog', { wineSelectionValid: false })
  expect(button('button.install').disabled).toBe(true)
})
