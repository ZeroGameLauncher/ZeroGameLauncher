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
  isFrameless: async () => Promise.resolve(false),
  getUserInfo: async () => Promise.resolve(calls.push('account')),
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
