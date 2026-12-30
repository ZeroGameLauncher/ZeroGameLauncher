/** @jest-environment jsdom */
import { act, render } from '@testing-library/react'
import { useContext } from 'react'
import type { GameInfo, GameStatus, Runner } from 'common/types'
import type { ContextType } from 'frontend/types'

jest.mock('react-i18next', () => ({
  withTranslation: () => (Component: React.ComponentType<object>) =>
    function Translated(props: object) {
      return <Component {...{ i18n: { language: 'en' }, ...props }} />
    }
}))
jest.mock('i18next', () => ({ t: (key: string) => key }))
jest.mock('frontend/components/UI/GameCheck', () => ({
  GameCheckResult: () => null
}))

const mockOpenInstall = jest.fn()
const mockClearProgress = jest.fn()
jest.mock('../InstallGameModal', () => ({
  openInstallGameModal: (options: object) => {
    mockOpenInstall(options)
  }
}))
jest.mock('../InstallProgress', () => ({
  clearInstallProgress: (...args: unknown[]) => {
    mockClearProgress(...args)
  }
}))

type Listener = (event: unknown, ...args: unknown[]) => void
const listeners: Record<string, Listener> = {}
const calls: string[] = []
let files: Record<string, Record<string, unknown>>
let context: ContextType
let refresh: jest.Mock

const get = (store: string, key: string, fallback?: unknown) =>
  key
    .split('.')
    .reduce<unknown>(
      (value, part) => (value as Record<string, unknown> | undefined)?.[part],
      files[store]
    ) ?? fallback

const api = {
  storeGet: get,
  storeHas: (store: string, key: string) => get(store, key) !== undefined,
  storeSet: (store: string, key: string, value: unknown) =>
    ((files[store] ??= {})[key] = value),
  refreshLibrary: async (runners: Runner[], checkForUpdates?: boolean) => {
    calls.push(
      `refresh ${runners.join(' ')}${checkForUpdates ? ' updates' : ''}`
    )
    return refresh(runners, checkForUpdates) as Promise<string[] | undefined>
  },
  getConnectivityStatus: async () => Promise.resolve({ status: 'online' }),
  isSteamSupported: async () => Promise.resolve(true),
  isFullscreen: async () => Promise.resolve(false),
  isFrameless: async () => Promise.resolve(true),
  getUserInfo: async () => Promise.resolve(calls.push('account')),
  getHumbleBundleUserInfo: async () => Promise.resolve(calls.push('humble')),
  getZoomUserInfo: async () => Promise.resolve(calls.push('zoom')),
  getItchioUserInfo: async () => Promise.resolve(calls.push('itchio')),
  getSteamUserInfo: async () => {
    calls.push('steam')
    return Promise.resolve({ username: 'steam user' })
  },
  getGameInfo: async (appName: string, runner: Runner) =>
    Promise.resolve(appName === 'gone' ? null : { app_name: appName, runner }),
  findMissingPaths: async (paths: string[]) => {
    calls.push(`look for ${paths.join(' ')}`)
    return Promise.resolve(['/gone'])
  },
  getAmazonUserInfo: async () => Promise.reject(new Error('offline')),
  frontendReady: () => calls.push('ready'),
  lock: (isPlaying: boolean) => calls.push(`lock ${isPlaying}`),
  unlock: () => calls.push('unlock'),
  logInfo: () => undefined,
  logError: (text: string) => calls.push(text)
}
Object.assign(window, {
  platform: 'win32',
  setTheme: async (theme: string) => Promise.resolve(theme),
  api: new Proxy(api, {
    get: (target, key: string) =>
      key in target
        ? target[key as keyof typeof target]
        : (listener: Listener) => (listeners[key] = listener)
  })
})

function Child() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  context = useContext(require('../ContextProvider').default as never)
  return null
}

const settle = async () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

async function start() {
  // It reads the files when it loads
  jest.resetModules()
  const { default: GlobalState } = await import('../GlobalState')
  render(
    <GlobalState>
      <Child />
    </GlobalState>
  )
  await settle()
}
const status = async (update: Partial<GameStatus>) => {
  act(() => listeners['handleGameStatus']({}, { appName: 'a', ...update }))
  await settle()
}
const game = (app_name: string, runner: Runner, more = {}) =>
  ({
    app_name,
    runner,
    title: app_name,
    install: {},
    is_installed: false,
    ...more
  }) as GameInfo

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  calls.length = 0
  files = {
    configStore: { userInfo: { displayName: 'me' } },
    legendary_library: { library: [game('epic', 'legendary')] }
  }
  refresh = jest.fn(async () => Promise.resolve(undefined))
})

describe('the start', () => {
  it('checks the account, then refreshes all stores once', async () => {
    await start()
    expect(calls.filter((call) => call !== 'unlock')).toEqual([
      'account',
      'refresh all updates',
      'ready'
    ])
    calls.length = 0
    // The interface was only ended while the window was minimized
    await start()
    expect(calls.filter((call) => call !== 'unlock')).toEqual([
      'account',
      'ready'
    ])
  })

  it('goes on if an account can not be checked', async () => {
    files['nileConfigStore'] = { userData: { user_id: '1', name: 'me' } }
    await start()
    expect(calls).toContain('Account check failed: Error: offline')
    expect(calls).toContain('ready')
  })

  it('checks each account, and those with a helper only once', async () => {
    Object.assign(files, {
      humbleConfigStore: { userData: {} },
      zoomConfigStore: { isLoggedIn: true },
      itchioConfigStore: { userData: {} },
      steamConfigStore: { isLoggedIn: true, username: 'old' }
    })
    await start()
    const known = ['humble', 'account', 'zoom', 'itchio', 'steam']
    expect(calls.filter((call) => known.includes(call))).toEqual(known)
    expect(context.steam.username).toBe('steam user')
    calls.length = 0
    await start()
    expect(calls.filter((call) => known.includes(call))).toEqual(
      known.slice(0, 3)
    )
  })

  it('refreshes for an account of GOG alone', async () => {
    files = { gogConfigStore: { userData: { username: 'me' } } }
    await start()
    expect(calls).toContain('refresh all updates')
  })

  it.each([
    ['no games', {}, false],
    ['games', { library: [game('a', 'nile')] }, true]
  ])('covers the library only with %s', async (_name, library, isHidden) => {
    files = {
      configStore: { userInfo: { displayName: 'me' } },
      nile_library: library
    }
    refresh.mockImplementation(async () => new Promise(() => undefined))
    await start()
    expect(context.refreshing).toBe(true)
    expect(context.refreshingInTheBackground).toBe(isHidden)
  })

  it('knows the window and the connection', async () => {
    await start()
    expect(context.connectivity).toEqual({ status: 'online' })
    expect(context.isFrameless).toBe(true)
    expect(context.isIntelMac).toBe(false)
    expect(context.isLinuxArm).toBe(false)
  })

  it('hides Steam where it is not supported', async () => {
    files['steamConfigStore'] = { isLoggedIn: true, username: 'old' }
    files['steam_library'] = { games: [game('10', 'steam')] }
    const isSupported = jest
      .spyOn(api, 'isSteamSupported')
      .mockRejectedValue(new Error('no helper'))
    await start()
    expect(context.steam.library).toEqual([])
    expect(context.steam.username).toBeUndefined()
    expect(calls).not.toContain('steam')
    isSupported.mockRestore()
  })

  it.each([
    ['midnightMirage', []],
    ['mine.css', ['mine.css']]
  ])('loads the theme %s if it is a file', async (theme, loaded) => {
    files['configStore']['theme'] = theme
    const setTheme = jest.spyOn(window, 'setTheme')
    await start()
    expect(setTheme.mock.calls.flat()).toEqual(loaded)
    setTheme.mockRestore()
  })

  it('needs no refresh without an account', async () => {
    files = {}
    await start()
    expect(calls.join()).not.toContain('refresh')
    expect(calls).toContain('ready')
  })
})

describe('a game that is worked on', () => {
  beforeEach(async () => {
    files['nile_library'] = { library: [game('a', 'nile')] }
    localStorage.setItem('updates', '["a","b"]')
    await start()
    calls.length = 0
  })

  it('shows as installed when it is done', async () => {
    await status({ runner: 'nile', status: 'installing' })
    expect(context.libraryStatus).toHaveLength(1)
    files['nile_library'] = {
      library: [game('a', 'nile', { is_installed: true })]
    }
    await status({ runner: 'nile', status: 'done' })
    expect(calls).toEqual(['lock false', 'refresh nile', 'unlock'])
    expect(context.libraryStatus).toEqual([])
    expect(context.amazon.library[0].is_installed).toBe(true)
    expect(context.gameUpdates).toEqual(['a', 'b'])
  })

  it.each(['updating', 'redist'] as const)(
    'needs no update after %s',
    async (step) => {
      await status({ runner: 'gog', status: 'updating' })
      await status({ runner: 'gog', status: step })
      await status({ runner: 'gog', status: 'done' })
      expect(calls).toContain('refresh gog updates')
      expect(context.gameUpdates).toEqual(['b'])
      expect(localStorage.getItem('updates')).toBe('["b"]')
    }
  )

  it('refreshes only its store when it is canceled', async () => {
    await status({ runner: 'nile', status: 'installing' })
    await status({ status: 'done' })
    expect(calls).toContain('refresh nile')
    expect(calls).not.toContain('refresh all')
  })

  it('loads a store with an account but no games along', async () => {
    files['legendary_library'] = {}
    await status({ runner: 'nile', status: 'installing' })
    await status({ runner: 'nile', status: 'done' })
    expect(calls).toContain('refresh nile legendary')
  })

  it('forgets the progress, also after an error', async () => {
    await status({ runner: 'nile', status: 'installing' })
    await status({ status: 'error' })
    expect(context.libraryStatus).toEqual([])
    expect(mockClearProgress).toHaveBeenCalledWith('a', 'nile')
  })

  it('changes nothing if the same comes again', async () => {
    await status({ runner: 'nile', status: 'installing' })
    const before = context.libraryStatus
    await status({ runner: 'nile', status: 'installing' })
    expect(context.libraryStatus).toBe(before)
    await status({ runner: 'nile', status: 'installing', context: 'x' })
    expect(context.libraryStatus).toHaveLength(1)
    expect(context.libraryStatus[0].context).toBe('x')
  })

  it('refreshes nothing for a game nobody worked on', async () => {
    await status({ runner: 'nile', status: 'done' })
    expect(calls).toEqual([])
  })

  it('keeps the screen on only while a game runs', async () => {
    await status({ runner: 'nile', status: 'installing' })
    await status({ appName: 'b', runner: 'nile', status: 'playing' })
    await status({ appName: 'b', runner: 'nile', status: 'done' })
    await status({ runner: 'nile', status: 'done' })
    expect(calls.filter((call) => call.includes('lock'))).toEqual([
      'lock false',
      'lock true',
      'lock false',
      'unlock'
    ])
  })

  it.each([
    ['a', false],
    ['b', true]
  ])(
    'closes the question about stopping %s: still open %s',
    async (name, isOpen) => {
      await status({ runner: 'nile', status: 'installing' })
      act(() => context.showDialogModal({ stopInstallAppName: name }))
      await status({ runner: 'nile', status: 'done' })
      expect(context.dialogModalOptions.showDialog).toBe(isOpen)
    }
  )
})

describe('refreshes', () => {
  beforeEach(async () => {
    await start()
    calls.length = 0
  })

  it('follow each other, and join while one runs', async () => {
    let end = (): void => undefined
    refresh.mockImplementationOnce(
      async () => new Promise<void>((resolve) => (end = resolve))
    )
    act(() => void context.refreshLibrary({ library: 'nile' }))
    expect(context.refreshing).toBe(true)
    act(() => {
      void context.refreshLibrary({ library: 'gog' })
      void context.refreshLibrary({ library: 'gog', checkForUpdates: true })
    })
    expect(calls).toHaveLength(1)
    end()
    await settle()
    expect(calls[1]).toMatch(/^refresh gog updates$/)
    expect(calls).toHaveLength(2)
    expect(context.refreshing).toBe(false)
  })

  it('load all stores after requests for different ones', async () => {
    let end = (): void => undefined
    refresh.mockImplementationOnce(
      async () => new Promise<void>((resolve) => (end = resolve))
    )
    act(() => void context.refreshLibrary({ library: 'nile' }))
    let isOver = false
    act(() => {
      void context.refreshLibrary({ library: 'gog' })
      void context
        .refreshLibrary({ library: 'zoom' })
        .then(() => (isOver = true))
    })
    await settle()
    expect(isOver).toBe(false)
    end()
    await settle()
    expect(isOver).toBe(true)
    expect(calls).toEqual(['refresh nile', 'refresh all'])
  })

  it('end also if one fails, and keep the games', async () => {
    refresh.mockRejectedValueOnce(new Error('offline'))
    await act(async () => context.refreshLibrary({ library: 'nile' }))
    expect(calls.at(-1)).toContain('Library refresh failed')
    expect(context.refreshing).toBe(false)
    expect(context.epic.username).toBe('me')
  })

  it('show the updates which were found', async () => {
    refresh.mockResolvedValueOnce(['x'])
    await act(async () => context.refreshLibrary({ checkForUpdates: true }))
    expect(context.gameUpdates).toEqual(['x'])
  })
})

describe('categories', () => {
  beforeEach(async () => {
    files['configStore']['games'] = {
      customCategories: { One: ['a'], Two: ['a', 'b'] }
    }
    localStorage.setItem('current_custom_categories', '["One"]')
    await start()
  })
  const list = () => context.customCategories.list

  it('are added without emptying one which exists', () => {
    act(() => context.customCategories.addCategory('One'))
    expect(list()['One']).toEqual(['a'])
    act(() => context.customCategories.addCategory('New'))
    expect(list()['New']).toEqual([])
    expect(context.currentCustomCategories).toEqual(['One', 'New'])
  })

  it('are put together when one gets the name of another', () => {
    act(() => context.customCategories.renameCategory('One', 'Two'))
    expect(list()).toEqual({ Two: ['a', 'b'] })
    expect(context.currentCustomCategories).toEqual(['Two'])
    expect(files['configStore']['games.customCategories']).toEqual(list())
  })

  it('lose and get games', () => {
    act(() => context.customCategories.addToGame('One', 'a'))
    act(() => context.customCategories.addToGame('One', 'c'))
    act(() => context.customCategories.removeFromGame('One', 'a'))
    expect(list()['One']).toEqual(['c'])
    act(() => context.customCategories.removeCategory('One'))
    expect(list()).toEqual({ Two: ['a', 'b'] })
    expect(context.currentCustomCategories).toEqual([])
  })
})

it('hides games, and shows ones which are hidden by default', async () => {
  await start()
  act(() => context.hiddenGames.add('a', 'A'))
  expect(files['configStore']['games.hidden']).toEqual([
    { appName: 'a', title: 'A' }
  ])
  act(() => context.hiddenGames.remove('a', 'A'))
  expect(context.hiddenGames.list).toEqual([])
  expect(context.hiddenGames.shown).toEqual([{ appName: 'a', title: 'A' }])
  act(() => context.hiddenGames.add('a', 'A'))
  expect(context.hiddenGames.shown).toEqual([])
})

it('puts games which arrive one by one into the library together', async () => {
  files['gog_library'] = { games: [game('a', 'gog'), game('b', 'gog')] }
  await start()
  act(() => {
    listeners['handleGamePush']({}, game('b', 'gog', { title: 'new' }))
    listeners['handleGamePush']({}, game('c', 'gog'))
    listeners['handleGamePush']({}, {})
  })
  await act(async () => new Promise((resolve) => setTimeout(resolve, 150)))
  expect(context.gog.library.map(({ title }) => title)).toEqual([
    'a',
    'new',
    'c'
  ])
})

describe('messages of the backend', () => {
  beforeEach(async () => {
    await start()
    calls.length = 0
  })
  const tell = async (name: string, ...args: unknown[]) => {
    act(() => {
      listeners[name]({}, ...args)
    })
    await settle()
  }

  it('are shown', async () => {
    await tell('handleFullscreen', true)
    expect(context.isFullscreen).toBe(true)
    await tell('onConnectivityChanged', { status: 'offline', retryIn: 5 })
    expect(context.connectivity.retryIn).toBe(5)
    await tell('handleRefreshLibrary', 'nile')
    expect(calls).toEqual(['refresh nile'])
    await tell('handleMetadataChanged', { epic: { title: 'My name' } })
    expect(context.epic.library[0].overrides).toEqual({ title: 'My name' })
    // Also for games which arrive later
    await tell('handleGamePush', game('epic', 'gog'))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 150)))
    expect(context.gog.library[0].overrides).toEqual({ title: 'My name' })
  })

  it('open the install window for a game', async () => {
    await tell('handleInstallGame', 'gone', 'nile')
    await tell('handleInstallGame', 'own', 'sideload')
    await status({ runner: 'nile', status: 'installing' })
    await tell('handleInstallGame', 'a', 'nile')
    expect(mockOpenInstall).not.toHaveBeenCalled()
    await tell('handleInstallGame', 'b', 'nile')
    expect(mockOpenInstall).toHaveBeenCalledWith(
      expect.objectContaining({ appName: 'b', runner: 'nile' })
    )
  })

  it('name the controller', () => {
    act(() => {
      window.dispatchEvent(
        new CustomEvent('controller-changed', { detail: { controllerId: 'x' } })
      )
    })
    expect(context.activeController).toBe('x')
  })
})

it('puts games in again when more arrive later', async () => {
  await start()
  const push = async (name: string) => {
    act(() => listeners['handleGamePush']({}, game(name, 'gog')))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 150)))
  }
  await push('a')
  const before = context.zoom
  await push('b')
  expect(context.gog.library.map(({ app_name }) => app_name)).toEqual([
    'a',
    'b'
  ])
  expect(context.zoom).toBe(before)
})

describe('the check of all games', () => {
  const at = (path: string, more = {}) => ({
    is_installed: true,
    install: { install_path: path, ...more }
  })
  type Result = { props: { games: GameInfo[]; missing: string[] } }
  const result = () =>
    (context.dialogModalOptions.message as unknown as Result).props

  beforeEach(async () => {
    files['nile_library'] = {
      library: [
        game('a', 'nile', at('/a')),
        game('not installed', 'nile'),
        game('dlc', 'nile', at('/dlc', { is_dlc: true })),
        game('ea', 'nile', { ...at('/ea'), thirdPartyManagedApp: 'EA' })
      ]
    }
    files['sideloadedStore'] = {
      games: [
        game('own', 'sideload', at('/own', { executable: '/own/game' })),
        game(
          'web',
          'sideload',
          at('/web', { platform: 'Browser', executable: '/web/x' })
        )
      ]
    }
    await start()
    calls.length = 0
  })

  it('looks for the games which have own files', async () => {
    refresh.mockRejectedValueOnce(new Error('offline'))
    let task: unknown
    act(() => {
      task = context.checkGames()
    })
    expect(context.isCheckingGames).toBe(true)
    await act(async () => task as Promise<void>)
    expect(calls).toEqual([
      'refresh steam',
      'Error: offline',
      'refresh ea',
      'refresh ubisoft',
      'refresh sideload',
      'look for /a /own/game'
    ])
    expect(result().games.map(({ app_name }) => app_name)).toEqual(['a', 'own'])
    expect(result().missing).toEqual(['/gone'])
    expect(context.isCheckingGames).toBe(false)
  })

  it('looks for one game where it is now', async () => {
    files['nile_library'] = { library: [game('a', 'nile', at('/moved'))] }
    await act(async () => context.checkGames(game('a', 'nile', at('/a'))))
    expect(calls.at(-1)).toBe('look for /moved')
    expect(context.amazon.library[0].install.install_path).toBe('/moved')
    // Another store can have a game of the same name
    await act(async () => context.checkGames(game('a', 'gog', at('/gog'))))
    expect(calls.at(-1)).toBe('look for /gog')
  })
})

it('remembers the changelog, and reads from the right in Arabic', async () => {
  await start()
  expect(localStorage.getItem('last_changelog')).toBeNull()
  act(() => context.setLastChangelogShown('1.0'))
  expect(localStorage.getItem('last_changelog')).toBe('"1.0"')
  act(() => context.setLanguage('ar'))
  expect(document.body.classList.contains('isRTL')).toBe(true)
  expect(document.documentElement.lang).toBe('ar')
  act(() => context.setLanguage('en'))
  expect(document.body.classList.contains('isRTL')).toBe(false)
})

it('adds and removes help', async () => {
  await start()
  const item = { title: 'Title', content: <p /> }
  act(() => context.help.addHelpItem('a', item))
  expect(context.help.items).toEqual({ a: item })
  act(() => context.help.removeHelpItem('a'))
  expect(context.help.items).toEqual({})
})
