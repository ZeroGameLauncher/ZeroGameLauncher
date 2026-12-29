import { GameInfo, RecentGame, Runner } from 'common/types'
import { backendEvents } from './backend_events'
import { attachOverrides } from './game_overrides'
import { sendFrontendMessage } from './ipc'
import { configStore } from 'backend/constants/key_value_stores'
import { configStore as steamConfigStore } from 'backend/storeManagers/steam/electronStores'

export const getRecentGames = () => configStore.get('games.recent', [])

const setRecentGames = (recentGames: RecentGame[]) => {
  configStore.set('games.recent', recentGames)
  sendFrontendMessage('recentGamesChanged', recentGames)
  backendEvents.emit('recentGamesChanged', recentGames)
}

export const addRecentGame = (game: GameInfo) => {
  const updatedList = getRecentGames().filter(
    (a) => a.appName && a.appName !== game.app_name
  )
  updatedList.unshift({
    appName: game.app_name,
    title: attachOverrides(game).overrides?.title || game.title,
    runner: game.runner
  })
  setRecentGames(updatedList)
}

export const removeRecentGame = (appName: string) => {
  const games = getRecentGames()
  if (!games.length) return
  setRecentGames(games.filter((a) => a.appName && a.appName !== appName))
}

/** Hide Steam games while logged out. */
export const visibleRecentGames = (games: RecentGame[]) => {
  const steamLoggedIn = steamConfigStore.get('isLoggedIn', false)
  return games.filter((game) => steamLoggedIn || game.runner !== 'steam')
}

/** Tag older untagged entries with a runner. */
export const tagRecentGames = (runner: Runner, appNames: Set<string>) => {
  const games = getRecentGames()
  let tagged = false
  const updatedList = games.map((game) => {
    if (game.runner || !appNames.has(game.appName)) return game
    tagged = true
    return { ...game, runner }
  })
  if (tagged) setRecentGames(updatedList)
}

/** Re-send the list after a login change. */
export const notifyRecentGamesChanged = () => setRecentGames(getRecentGames())
