import { axiosClient } from 'backend/utils'
import { apiInfoCache, installInfoStore, libraryStore } from '../electronStores'
import GOGLibraryManager from '../library'
import { GOGUser } from '../user'

jest.mock('electron-store')
jest.mock('backend/logger')
jest.mock('backend/online_monitor', () => ({
  isOnline: () => true,
  onConnectivityChange: () => undefined,
  runOnceWhenOnline: () => undefined
}))
jest.mock('../../storeManagerCommon/games', () => ({
  ...jest.requireActual<object>('../../storeManagerCommon/games'),
  logGamesList: () => undefined
}))
jest.mock('../../index', () => ({ libraryManagerMap: {} }))

const DAY = 24 * 60 * 60_000

const answer = (id: string, type = 'game') => ({
  id: `internal-${id}`,
  external_id: id,
  type,
  title: { '*': `Game ${id}` },
  summary: { '*': 'About', 'de-DE': 'Beschreibung' },
  supported_operating_systems: [{ slug: 'windows' }],
  game: {
    title: { '*': '' },
    visible_in_library: true,
    developers: [{ name: 'Dev' }],
    genres: [],
    releases: [{ platform_id: 'steam', external_id: '1' }],
    screenshots: ['not needed']
  }
})

let asked: string[]
const refresh = async () => {
  asked = []
  await new GOGLibraryManager().refresh()
  return asked
}
const titles = () => libraryStore.get('games', []).map(({ title }) => title)

beforeEach(() => {
  jest.useFakeTimers()
  jest.spyOn(GOGUser, 'isLoggedIn').mockReturnValue(true)
  jest
    .spyOn(GOGUser, 'getCredentials')
    .mockResolvedValue({ access_token: 'a', user_id: 'u' } as never)
  jest.spyOn(axiosClient, 'get').mockImplementation(async (url) => {
    if (url.includes('galaxy-library')) {
      const items = ['1', '2', '3'].map((external_id) => ({
        external_id,
        platform_id: 'gog'
      }))
      return Promise.resolve({ data: { items } })
    }
    const id = url.split('/').at(-1)!
    asked.push(id)
    return Promise.resolve({ data: answer(id, id === '3' ? 'spam' : 'game') })
  })
})
afterEach(() => jest.useRealTimers())

it('asks for each game once, and again after some hours', async () => {
  // Left by an older version
  apiInfoCache.set('gog_1' as 'games', { big: { at: 0 } })

  expect(await refresh()).toEqual(['1', '2', '3'])
  const first = titles()
  expect(first).toEqual(expect.arrayContaining(['Game 1', 'Game 2']))
  expect(first).not.toContain('Game 3')

  expect(await refresh()).toEqual([])
  expect(titles()).toEqual(first)

  jest.setSystemTime(Date.now() + DAY)
  expect(await refresh()).toEqual(['1', '2', '3'])
})

it('keeps only what the library needs', async () => {
  await refresh()
  expect(apiInfoCache.has('gog_1')).toBe(false)
  const saved = JSON.stringify(apiInfoCache.get('games'))
  expect(saved).toContain('Game 1')
  expect(saved).not.toMatch(/screenshots|Beschreibung|releases/)
})

it('forgets which DLCs the account owned', async () => {
  installInfoStore.set('1_windows_null_undefined_', {} as never)
  await refresh()
  expect(installInfoStore.get('1_windows_null_undefined_')).toBeUndefined()
})
