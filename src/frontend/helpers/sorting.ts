import type { GameInfo } from 'common/types'
import { timestampStore } from './electronStores'

const SORT_MODES = ['last_played', 'alpha_asc', 'alpha_desc'] as const
export type SortMode = (typeof SORT_MODES)[number]

// The library and Console Mode share it
const SORT_KEY = 'gamesSort'

export const readSortMode = () =>
  SORT_MODES.find((mode) => mode === localStorage.getItem(SORT_KEY)) ??
  'alpha_asc'

export function nextSortMode(mode: SortMode) {
  const next = SORT_MODES[(SORT_MODES.indexOf(mode) + 1) % SORT_MODES.length]
  localStorage.setItem(SORT_KEY, next)
  return next
}

const collator = new Intl.Collator()

// Cached games can lack a title
function sortTitle(game: GameInfo): string {
  const title = game.overrides?.title || game.title || game.app_name || ''
  return title.toUpperCase().replace(/^THE /, '')
}

/** Games which were never played are after the others, by title */
export function sortGames(games: GameInfo[], mode: SortMode): GameInfo[] {
  const direction = mode === 'alpha_desc' ? -1 : 1
  const getPlayed = ({ app_name }: GameInfo) =>
    Date.parse(timestampStore.get_nodefault(app_name)?.lastPlayed ?? '') || 0
  return games
    .map((game) => ({
      game,
      title: sortTitle(game),
      played: mode === 'last_played' ? getPlayed(game) : 0
    }))
    .sort(
      (a, b) =>
        b.played - a.played || direction * collator.compare(a.title, b.title)
    )
    .map(({ game }) => game)
}
