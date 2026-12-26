import axios from 'axios'
import { app } from 'electron'
import i18next from 'i18next'

import { backendEvents } from 'backend/backend_events'
import CacheStore from 'backend/cache'
import { GlobalConfig } from 'backend/config'
import { notify } from 'backend/dialog'
import { addHandler, sendFrontendMessage } from 'backend/ipc'
import { logWarning, LogPrefix } from 'backend/logger'
import { getMainWindow } from 'backend/main_window'
import {
  FREE_GAME_STORES,
  freeGamePage,
  type FreeGame
} from 'common/types/discounts'

// The official list for programs, https://www.gamerpower.com/api-read
const LIST_URL =
  'https://www.gamerpower.com/api/giveaways?platform=pc&type=game'
const CACHE_MS = 60 * 60_000
const CHECK_MS = 6 * 60 * 60_000

const requestOptions = () => ({
  timeout: 15_000,
  headers: { 'User-Agent': `ZeroGameLauncher/${app.getVersion()}` }
})

interface Giveaway {
  id: number
  title: string
  platforms: string
  image: string
  open_giveaway_url: string
  end_date: string
}

/** Titles look like "Name (Epic Games) Giveaway" */
export function parseGiveaway(giveaway: Giveaway): FreeGame[] {
  const { id, title, platforms, image, open_giveaway_url, end_date } = giveaway
  const source = `${title.slice(title.lastIndexOf('('))} ${platforms}`
  const name = /\b(epic|gog|humble|steam)\b/i.exec(source)?.[1].toLowerCase()
  const store = FREE_GAME_STORES.find((known) => known === name)
  if (!store || !open_giveaway_url.startsWith('https://')) return []
  return [
    {
      id: `${id}`,
      store,
      url: open_giveaway_url,
      title: title.replace(/ \([^()]*\)[^()]*$/, ''),
      image,
      // "2027-01-03 23:59:00" or "N/A"
      until: /^\d{4}-\d\d-\d\d/.exec(end_date)?.[0] ?? ''
    }
  ]
}

/** The links lead to the store through the site of the list */
async function withStoreLink(game: FreeGame): Promise<FreeGame> {
  try {
    const { headers } = await axios.head(game.url, {
      ...requestOptions(),
      maxRedirects: 0,
      validateStatus: () => true
    })
    const url = `${headers.location}`
    return url.startsWith('https://') ? { ...game, url } : game
  } catch {
    return game
  }
}

let cached: { at: number; games: Promise<FreeGame[]> } | undefined

async function fetchGames() {
  const { data } = await axios.get<Giveaway[]>(LIST_URL, requestOptions())
  // Without any giveaway it is a message
  const giveaways = Array.isArray(data) ? data : []
  return Promise.all(giveaways.flatMap(parseGiveaway).map(withStoreLink))
}

async function getFreeGames(): Promise<FreeGame[]> {
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const games = fetchGames()
    cached = { at: Date.now(), games }
    games.catch(() => (cached = undefined))
  }
  const today = new Date().toISOString().slice(0, 10)
  return (await cached.games).filter(({ until }) => !until || until >= today)
}

const seenStore = new CacheStore<string[]>('free_giveaways', null, {
  isUserData: true
})

/** Shows a notification for every game which was not there the last time */
async function checkFreeGames(isSilent = false) {
  const stores = GlobalConfig.get().getSettings().freeGameNotifications
  if (!stores?.length) return
  try {
    const games = await getFreeGames()
    const seen = seenStore.get('ids')
    if (seen && !isSilent) {
      for (const game of games) {
        const { id, store, title } = game
        if (seen.includes(id) || !stores.includes(store)) continue
        notify({ title, body: i18next.t('notify.free-game') }, () => {
          getMainWindow()?.show()
          sendFrontendMessage('openScreen', freeGamePage(game))
        })
      }
    }
    const ids = new Set([...(seen ?? []), ...games.map(({ id }) => id)])
    seenStore.set('ids', [...ids].slice(-200))
  } catch (error) {
    logWarning(['Could not look for free games:', error], LogPrefix.Backend)
  }
}

export function initFreeGames() {
  void checkFreeGames()
  setInterval(() => void checkFreeGames(), CHECK_MS)
  // Only games which appear from now on are news
  backendEvents.on('settingChanged', ({ key }) => {
    if (key === 'freeGameNotifications') void checkFreeGames(true)
  })
}

addHandler('getFreeGames', getFreeGames)
