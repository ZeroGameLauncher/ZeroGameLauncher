import type { GameInfo } from 'common/types'
import type { ItchioGame } from 'common/types/itchio'
import { sendFrontendMessage } from 'backend/ipc'

import ItchioLibraryManager, { addGameToCatalog } from '../library'

const mockCall = jest.fn<Promise<unknown>, [string, Record<string, unknown>]>()
const mockLibrarySet = jest.fn<void, [string, unknown]>()
let mockConfig: Record<string, unknown> = {}

jest.mock('../butlerd', () => ({
  getClient: () => Promise.resolve({ call: mockCall })
}))
jest.mock('../electronStores', () => ({
  configStore: {
    get_nodefault: (key: string) => mockConfig[key],
    set: (key: string, value: unknown) => {
      mockConfig[key] = value
    }
  },
  libraryStore: {
    get: () => [],
    set: (key: string, value: unknown) => mockLibrarySet(key, value)
  }
}))
jest.mock('../user', () => ({
  ItchioUser: { isLoggedIn: () => true }
}))
jest.mock('../games', () => ({ __esModule: true, default: class {} }))
jest.mock('../constants', () => ({
  butlerDbPath: '/tmp/itchio/butler.db',
  itchioStoreConfigPath: '/tmp/itchio/config.json'
}))
jest.mock('backend/ipc', () => ({ sendFrontendMessage: jest.fn() }))
jest.mock('backend/logger', () => ({
  logInfo: jest.fn(),
  logDebug: jest.fn(),
  logWarning: jest.fn(),
  logError: jest.fn(),
  LogPrefix: { Itchio: 'Itchio' }
}))
jest.mock('backend/importExport/constants', () => ({ BACKUP_PATHS: {} }))

type ButlerdHandler = (params: Record<string, unknown>) => unknown

const nothingOwned: Record<string, ButlerdHandler> = {
  'Fetch.ProfileOwnedKeys': () => ({ items: [] }),
  'Fetch.ProfileBundleOwnerships': () => ({}),
  'Fetch.ProfileOwnedBundles': () => ({ items: [] }),
  'Fetch.ProfileCollections': () => ({ items: [] })
}

function mockButlerd(handlers: Record<string, ButlerdHandler>) {
  mockCall.mockImplementation((method, params) => {
    const handler = handlers[method]
    if (!handler) {
      return Promise.reject(new Error(`unexpected butlerd method ${method}`))
    }
    return Promise.resolve(handler(params))
  })
}

function makeGame(id: number, title: string): ItchioGame {
  return {
    id,
    title,
    url: `https://example.itch.io/${id}`,
    user: { username: 'dev' },
    platforms: { windows: true }
  }
}

function refreshedLibrary(): GameInfo[] {
  const call = mockLibrarySet.mock.calls.find(([key]) => key === 'library')
  expect(call).toBeDefined()
  return call![1] as GameInfo[]
}

function libraryEntry(library: GameInfo[], title: string): GameInfo {
  const entry = library.find((game) => game.title === title)
  expect(entry).toBeDefined()
  return entry!
}

const winUpload = {
  id: 5,
  filename: 'game.zip',
  size: 1234,
  platforms: { windows: true }
}

beforeEach(() => {
  mockConfig = { profileId: 42 }
})

describe('itch.io library refresh', () => {
  it('merges owned keys, bundle games and the named discovery collections', async () => {
    mockButlerd({
      ...nothingOwned,
      'Fetch.ProfileOwnedKeys': () => ({
        items: [{ id: 1, gameId: 10, game: makeGame(10, 'Owned') }]
      }),
      'Fetch.ProfileOwnedBundles': () => ({
        items: [{ bundleId: 100, bundle: { id: 100, title: 'Bundle' } }]
      }),
      'Fetch.BundleGames': () => ({
        items: [{ bundleId: 100, gameId: 11, game: makeGame(11, 'Bundled') }]
      }),
      'Fetch.ProfileCollections': () => ({
        items: [
          { id: 7, title: 'jams' },
          { id: 8, title: ' Heroic ' }
        ]
      }),
      'Fetch.Collection.Games': (params) => {
        expect(params.collectionId).toBe(8)
        return {
          items: [
            { collectionId: 8, gameId: 12, game: makeGame(12, 'Collected') }
          ]
        }
      }
    })

    await new ItchioLibraryManager().refresh()

    const library = refreshedLibrary()
    expect(library.map((game) => game.title).sort()).toEqual([
      'Bundled',
      'Collected',
      'Owned'
    ])
    expect(libraryEntry(library, 'Owned').itchio_source).toBe('owned')
    expect(libraryEntry(library, 'Bundled').itchio_source).toBe('bundle')
    expect(libraryEntry(library, 'Bundled').itchio_status).toBe('owned')
    expect(libraryEntry(library, 'Collected').itchio_source).toBe('collection')
    expect(libraryEntry(library, 'Collected').itchio_status).toBe('free')
  })

  it('marks unowned paid collection games as not installable', async () => {
    mockButlerd({
      ...nothingOwned,
      'Fetch.ProfileCollections': () => ({
        items: [{ id: 8, title: 'heroic' }]
      }),
      'Fetch.Collection.Games': () => ({
        items: [
          {
            collectionId: 8,
            gameId: 30,
            game: {
              ...makeGame(30, 'Paid'),
              canBeBought: true,
              minPrice: 499
            }
          }
        ]
      })
    })

    await new ItchioLibraryManager().refresh()

    const paid = libraryEntry(refreshedLibrary(), 'Paid')
    expect(paid.itchio_status).toBe('unowned')
    expect(paid.installable).toBe(false)
  })

  it('dedupes a game that is both an owned key and a bundle game', async () => {
    mockButlerd({
      ...nothingOwned,
      'Fetch.ProfileOwnedKeys': () => ({
        items: [{ id: 1, gameId: 10, game: makeGame(10, 'Owned') }]
      }),
      'Fetch.ProfileOwnedBundles': () => ({
        items: [{ bundleId: 100, bundle: { id: 100, title: 'Bundle' } }]
      }),
      'Fetch.BundleGames': () => ({
        items: [{ bundleId: 100, gameId: 10, game: makeGame(10, 'Owned') }]
      }),
      'Fetch.ProfileCollections': () => ({
        items: [
          { id: 8, title: 'lutris' },
          { id: 9, title: 'not-ours' }
        ]
      }),
      'Fetch.Collection.Games': () => ({
        items: [{ collectionId: 8, gameId: 10, game: makeGame(10, 'Owned') }]
      })
    })

    await new ItchioLibraryManager().refresh()

    expect(refreshedLibrary()).toHaveLength(1)
  })

  it('marks games with a Linux upload as native on Linux', async () => {
    const games: [string, ItchioGame['platforms'], string[]][] = [
      ['Linux only', { linux: true }, ['linux']],
      ['Windows only', { windows: true }, ['Windows']],
      [
        'All platforms',
        { linux: true, osx: true, windows: true },
        ['linux', 'Mac', 'Windows']
      ]
    ]
    mockButlerd({
      ...nothingOwned,
      'Fetch.ProfileOwnedKeys': () => ({
        items: games.map(([title, platforms], id) => ({
          id,
          gameId: id + 40,
          game: { ...makeGame(id + 40, title), platforms }
        }))
      })
    })

    await new ItchioLibraryManager().refresh()

    const library = refreshedLibrary()
    for (const [title, platforms, availablePlatforms] of games) {
      expect(libraryEntry(library, title)).toMatchObject({
        is_linux_native: !!platforms?.linux,
        availablePlatforms
      })
    }
  })

  it('keeps the owned games when the bundle/collection sources fail', async () => {
    mockButlerd({
      ...nothingOwned,
      'Fetch.ProfileOwnedKeys': () => ({
        items: [{ id: 1, gameId: 10, game: makeGame(10, 'Owned') }]
      }),
      'Fetch.ProfileBundleOwnerships': () => {
        throw new Error('Method not found')
      },
      'Fetch.ProfileOwnedBundles': () => {
        throw new Error('Method not found')
      },
      'Fetch.ProfileCollections': () => ({
        items: [{ id: 8, title: 'heroic' }]
      }),
      'Fetch.Collection.Games': () => ({
        items: [
          { collectionId: 8, gameId: 12, game: makeGame(12, 'Collected') }
        ]
      })
    })

    await new ItchioLibraryManager().refresh()

    expect(
      refreshedLibrary()
        .map((game) => game.title)
        .sort()
    ).toEqual(['Collected', 'Owned'])
  })
})

describe('itch.io chosen collections', () => {
  const collections = [
    { id: 7, title: 'jams' },
    { id: 8, title: 'heroic' },
    { id: 9 }
  ]
  const collectionGames: ButlerdHandler = ({ collectionId }) => ({
    items: [
      {
        collectionId,
        game: makeGame(100 + Number(collectionId), `Of ${String(collectionId)}`)
      }
    ]
  })
  const withCollections = {
    ...nothingOwned,
    'Fetch.ProfileCollections': () => ({ items: collections }),
    'Fetch.Collection.Games': collectionGames
  }

  async function shownAfter(handlers: Record<string, ButlerdHandler>) {
    mockLibrarySet.mockClear()
    mockButlerd(handlers)
    await new ItchioLibraryManager().refresh()
    return refreshedLibrary()
      .map(({ title }) => title)
      .sort()
  }

  it.each([
    ['the chosen ones', [7, 9], ['Of 7', 'Of 9']],
    ['the usual ones without a choice', [], ['Of 8']],
    ['the usual ones if the chosen ones were deleted', [55], ['Of 8']],
    ['the chosen ones which still exist', [55, 7], ['Of 7']]
  ])('shows %s', async (_name, chosenCollections, titles) => {
    mockConfig.chosenCollections = chosenCollections
    expect(await shownAfter(withCollections)).toEqual(titles)
  })

  it('keeps the collections for the settings, with a name for each', async () => {
    await shownAfter(withCollections)
    expect(mockConfig.collections).toEqual([
      { id: 7, title: 'jams' },
      { id: 8, title: 'heroic' },
      { id: 9, title: '#9' }
    ])
  })

  it('keeps the games and the collections when itch.io fails', async () => {
    mockConfig.chosenCollections = [7]
    await shownAfter(withCollections)
    const failing = {
      ...withCollections,
      'Fetch.ProfileCollections': () => {
        throw new Error('offline')
      }
    }
    expect(await shownAfter(failing)).toEqual(['Of 7'])
    expect(mockConfig.collections).toHaveLength(3)
  })

  it.each([
    ['the choice changed', { chosenCollections: [9] }],
    ['the user logged out', { profileId: undefined }]
  ])('drops a refresh during which %s', async (_name, change) => {
    mockLibrarySet.mockClear()
    mockButlerd({
      ...withCollections,
      'Fetch.Collection.Games': (params) => {
        Object.assign(mockConfig, change)
        return collectionGames(params)
      }
    })
    await new ItchioLibraryManager().refresh()
    expect(mockLibrarySet).not.toHaveBeenCalled()
  })

  it('adds new games to the first chosen one', async () => {
    mockConfig.chosenCollections = [9, 7]
    mockButlerd({ ...withCollections, 'Collections.AddGame': () => ({}) })
    await addGameToCatalog('itchio-12')
    expect(mockCall).toHaveBeenLastCalledWith('Collections.AddGame', {
      profileId: 42,
      collectionId: 9,
      gameId: 12
    })
  })
})

describe('itch.io catalog collection', () => {
  const jams = { id: 7, title: 'jams' }

  it.each([
    [
      'adds the game to the existing collection',
      [jams, { id: 8, title: 'Heroic' }],
      'Collections.AddGame',
      { profileId: 42, collectionId: 8, gameId: 12 }
    ],
    [
      'creates a private collection when none exists',
      [jams],
      'Collections.Create',
      { profileId: 42, title: 'zero', private: true, gameId: 12 }
    ]
  ])('%s', async (_name, items, method, params) => {
    mockButlerd({
      'Fetch.ProfileCollections': () => ({ items }),
      [method]: () => ({})
    })

    const result = await addGameToCatalog('itchio-12')

    expect(result.error).toBeUndefined()
    expect(mockCall).toHaveBeenLastCalledWith(method, params)
  })
})

describe('itch.io install info', () => {
  async function seedLibrary(gameId: number) {
    mockButlerd({
      ...nothingOwned,
      'Fetch.ProfileOwnedKeys': () => ({
        items: [{ id: 2, gameId, game: makeGame(gameId, 'Bundled') }]
      })
    })
    await new ItchioLibraryManager().refresh()
    mockLibrarySet.mockClear()
  }

  it('materializes the bundle download key when the view path lists no uploads', async () => {
    await seedLibrary(20)
    mockButlerd({
      'Fetch.GameUploads': () => ({ uploads: [] }),
      'Fetch.GameOwnership': () => ({ owned: true, bundleId: 9 }),
      'Install.GetUploads': () => ({
        uploads: [],
        incompatibleUploads: [winUpload]
      })
    })

    const info = await new ItchioLibraryManager().getInstallInfo(
      'itchio-20',
      'Windows'
    )

    expect((info as { upload?: unknown } | undefined)?.upload).toEqual(
      winUpload
    )
    expect(sendFrontendMessage).toHaveBeenCalledWith(
      'pushGameToLibrary',
      expect.objectContaining({
        app_name: 'itchio-20',
        itchio_source: 'owned',
        itchio_status: 'owned',
        installable: true
      })
    )
  })

  it('does not claim anything when the uploads are already listed', async () => {
    await seedLibrary(21)
    // Any other request fails
    mockButlerd({ 'Fetch.GameUploads': () => ({ uploads: [winUpload] }) })

    const info = await new ItchioLibraryManager().getInstallInfo(
      'itchio-21',
      'Windows'
    )

    expect((info as { upload?: unknown } | undefined)?.upload).toEqual(
      winUpload
    )
    expect(mockCall).not.toHaveBeenCalledWith(
      'Install.GetUploads',
      expect.anything()
    )
    expect(sendFrontendMessage).not.toHaveBeenCalled()
  })
})
