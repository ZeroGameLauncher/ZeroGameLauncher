/**
 * @jest-environment jsdom
 */
import type { GameInfo } from 'common/types'
import { nextSortMode, readSortMode, sortGames } from '../sorting'

const mockPlayed: Record<string, string> = {
  b: '2026-12-30T10:00:00.000Z',
  c: '2026-12-31T10:00:00.000Z'
}
jest.mock('../electronStores', () => ({
  timestampStore: {
    get_nodefault: (name: string) =>
      // Started, but not finished yet
      name === 'd' ? { firstPlayed: '' } : { lastPlayed: mockPlayed[name] }
  }
}))

const games = ['The d', 'b', 'a', 'c'].map(
  (title) => ({ app_name: title.slice(-1), title }) as GameInfo
)
const order = (...args: Parameters<typeof sortGames>) =>
  sortGames(...args)
    .map(({ app_name }) => app_name)
    .join('')

it('puts the last played first, and the others after them by title', () => {
  expect(order(games, 'last_played')).toBe('cbad')
  expect(order(games, 'alpha_asc')).toBe('abcd')
  expect(order(games, 'alpha_desc')).toBe('dcba')
})

it('goes through the three orders and keeps the last one', () => {
  expect(readSortMode()).toBe('alpha_asc')
  const seen = [1, 2, 3].map(() => nextSortMode(readSortMode()))
  expect(seen).toEqual(['alpha_desc', 'last_played', 'alpha_asc'])
  nextSortMode('alpha_asc')
  expect(readSortMode()).toBe('alpha_desc')
})
