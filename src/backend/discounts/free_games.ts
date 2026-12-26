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
  type FreeGame,
  type FreeGameKind
} from 'common/types/discounts'

// The official list for programs, https://www.gamerpower.com/api-read
const LIST_URL = 'https://www.gamerpower.com/api/giveaways?platform=pc&type='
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
export function parseGiveaway(
  giveaway: Giveaway,
  kind: FreeGameKind
): FreeGame[] {
  const { id, title, platforms, image, open_giveaway_url, end_date } = giveaway
  const source = `${title.slice(title.lastIndexOf('('))} ${platforms}`
  const name = /\b(epic|gog|humble|steam)\b/i.exec(source)?.[1].toLowerCase()
  const store = FREE_GAME_STORES.find((known) => known === name)
  if (!store && kind === 'game') return []
  if (!open_giveaway_url.startsWith('https://')) return []
  return [
    {
      id: `${id}`,
      store,
      url: open_giveaway_url,
      title: title
        .replace(/ \([^()]*\)[^()]*$/, '')
        .replace(/( Steam)?( Keys?| Codes?)? Giveaway$/, ''),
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

const cached: {
  [kind in FreeGameKind]?: { at: number; games: Promise<FreeGame[]> }
} = {}

async function fetchGames(kind: FreeGameKind) {
  const { data } = await axios.get<Giveaway[]>(
    LIST_URL + kind,
    requestOptions()
  )
  // Without any giveaway it is a message
  const giveaways = Array.isArray(data) ? data : []
  const games = giveaways.flatMap((giveaway) => parseGiveaway(giveaway, kind))
  // There is a lot of loot, its links are only followed when they are opened
  return kind === 'loot' ? games : Promise.all(games.map(withStoreLink))
}

async function getFreeGames(kind: FreeGameKind): Promise<FreeGame[]> {
  let list = cached[kind]
  if (!list || Date.now() - list.at > CACHE_MS) {
    list = { at: Date.now(), games: fetchGames(kind) }
    cached[kind] = list
    list.games.catch(() => delete cached[kind])
  }
  const today = new Date().toISOString().slice(0, 10)
  return (await list.games).filter(({ until }) => !until || until >= today)
}

const seenStore = new CacheStore<string[]>('free_giveaways', null, {
  isUserData: true
})

/** Shows a notification for every game which was not there the last time */
async function checkFreeGames(isSilent = false) {
  const stores = GlobalConfig.get().getSettings().freeGameNotifications
  if (!stores?.length) return
  try {
    const games = await getFreeGames('game')
    const seen = seenStore.get('ids')
    if (seen && !isSilent) {
      for (const game of games) {
        const { id, store, title } = game
        if (seen.includes(id) || !store || !stores.includes(store)) continue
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

addHandler('getFreeGames', async (event, kind) => getFreeGames(kind))
