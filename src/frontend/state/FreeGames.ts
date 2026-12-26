import { useContext, useEffect, useMemo } from 'react'
import { create } from 'zustand'

import type { FreeGame } from 'common/types/discounts'
import { normalizeTitle } from 'frontend/helpers/library'
import ContextProvider from './ContextProvider'

const SEEN_KEY = 'seen-free-games'
const CHECK_MS = 6 * 60 * 60_000

const useFreeGames = create<{ games: FreeGame[]; seen: string[] }>()(() => ({
  games: [],
  seen: JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]
}))

export const markFreeGamesSeen = (games: FreeGame[]) => {
  const seen = games.map(({ id }) => id)
  localStorage.setItem(SEEN_KEY, JSON.stringify(seen))
  useFreeGames.setState({ games, seen })
}

/** How many free games are new since the last look and not in the library */
export function useNewFreeGames(isEnabled: boolean) {
  const { allGames } = useContext(ContextProvider)
  const { games, seen } = useFreeGames()

  useEffect(() => {
    if (!isEnabled) return
    const load = () =>
      void window.api
        .getFreeGames('game')
        .then((found) => useFreeGames.setState({ games: found }))
        .catch((error) => window.api.logError(`${error}`))
    load()
    const timer = setInterval(load, CHECK_MS)
    return () => clearInterval(timer)
  }, [isEnabled])

  return useMemo(() => {
    const unseen = games.filter(({ id }) => !seen.includes(id))
    if (!unseen.length) return 0
    // Cached games can lack a title
    const owned = new Set(
      allGames.map(({ title }) => normalizeTitle(title || ''))
    )
    return unseen.filter(({ title }) => !owned.has(normalizeTitle(title)))
      .length
  }, [games, seen, allGames])
}
