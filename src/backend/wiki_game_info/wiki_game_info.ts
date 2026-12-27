import { getInfoFromGamesDB } from 'backend/wiki_game_info/gamesdb'
import { getInfoFromProtonDB, getSteamDeckComp } from './steamRatings'
import { wikiGameInfoStore } from './electronStore'
import { removeSpecialcharacters } from 'common/utils'
import { PCGamingWikiInfo, SteamInfo, WikiInfo } from 'common/types'
import { logError, logInfo, LogPrefix } from 'backend/logger'
import { getInfoFromAppleGamingWiki } from './applegamingwiki'
import { getHowLongToBeat } from './howlongtobeat'
import { fetchPCGamingWikiInfo } from './pcgamingwiki'
import { getUmuId } from './umu'
import { getGameScores } from './scores'
import { isLinux, isMac } from 'backend/constants/environment'
import type { Game } from 'common/types/game_manager'

/** How well a game runs on Linux, by its id on Steam */
async function getSteamInfo(steamID?: string): Promise<SteamInfo | null> {
  if (!isLinux) return null
  const [protondb, steamdeck] = await Promise.all([
    getInfoFromProtonDB(steamID),
    getSteamDeckComp(steamID)
  ])
  if (!protondb && !steamdeck) return null
  return {
    compatibilityLevel: protondb?.level ?? null,
    steamDeckCatagory: steamdeck?.category ?? null
  }
}

async function getSteamWikiInfo(
  title: string,
  appName: string,
  game: Game
): Promise<{ info: WikiInfo; cacheable: boolean }> {
  const pcgwResult = await fetchPCGamingWikiInfo(title)
  const pcgw = pcgwResult.status === 'found' ? pcgwResult.info : null

  const pcgamingwiki: PCGamingWikiInfo = {
    steamID: pcgw?.steamID || appName,
    howLongToBeatID: pcgw?.howLongToBeatID || '',
    metacritic: pcgw?.metacritic ?? { score: '', urlid: '' },
    opencritic: pcgw?.opencritic ?? { score: '', urlid: '' },
    igdb: pcgw?.igdb ?? { score: '', urlid: '' },
    direct3DVersions: pcgw?.direct3DVersions ?? [],
    genres: pcgw?.genres ?? [],
    releaseDate: pcgw?.releaseDate ?? [],
    cover: pcgw?.cover || undefined
  }

  const [howlongtobeat, steamInfo] = await Promise.all([
    getHowLongToBeat(game, pcgamingwiki.howLongToBeatID || undefined),
    getSteamInfo(appName)
  ])

  return {
    info: {
      pcgamingwiki,
      applegamingwiki: null,
      howlongtobeat,
      gamesdb: null,
      steamInfo,
      umuId: null
    },
    cacheable: pcgwResult.status !== 'failed'
  }
}

export async function getWikiGameInfo(game: Game): Promise<WikiInfo | null> {
  const gameInfo = game.getGameInfo()
  const appName = gameInfo.app_name
  const runner = gameInfo.runner

  try {
    const title = removeSpecialcharacters(gameInfo.title)
    // Scores have their own providers and cache, so start them right away and
    // only await them at the end. Otherwise a slow Metacritic lookup delays the
    // whole wiki info (HowLongToBeat, compatibility, genres, ...).
    const scoresPromise = getGameScores(title)

    // Steam titles can collide across apps
    const cacheKey = runner === 'steam' ? `steam:${appName}` : title

    // check if we have a cached response
    const cachedResponse = wikiGameInfoStore.get(cacheKey)
    if (cachedResponse) {
      logInfo(
        [`Using cached ExtraGameInfo data for ${title}`],
        LogPrefix.ExtraGameInfo
      )
      // Scores are resolved on every read: they have their own cache and must
      // not be frozen by the 30 day wiki cache.
      return { ...cachedResponse, scores: await scoresPromise }
    }

    logInfo(`Getting ExtraGameInfo data for ${title}`, LogPrefix.ExtraGameInfo)

    if (runner === 'steam') {
      const { info, cacheable } = await getSteamWikiInfo(title, appName, game)
      if (cacheable) {
        wikiGameInfoStore.set(cacheKey, info)
      }
      return { ...info, scores: await scoresPromise }
    }

    const [pcgwResult, gamesdb, applegamingwiki, umuId] = await Promise.all([
      fetchPCGamingWikiInfo(title, runner === 'gog' ? appName : undefined),
      getInfoFromGamesDB(title, appName, runner),
      isMac ? getInfoFromAppleGamingWiki(title) : null,
      isLinux ? getUmuId(appName, runner) : null
    ])
    const pcgamingwiki = pcgwResult.status === 'found' ? pcgwResult.info : null

    const [howlongtobeat, steamInfo] = await Promise.all([
      // Uses gog.com for GOG games, and the ID from PCGamingWiki if available
      getHowLongToBeat(game, pcgamingwiki?.howLongToBeatID),
      // gamesdb is more accurate since we always query by appName
      // pcgamingwiki is queried by title in most cases
      getSteamInfo(gamesdb?.steamID || pcgamingwiki?.steamID)
    ])

    const wikiGameInfo = {
      pcgamingwiki,
      applegamingwiki,
      howlongtobeat,
      gamesdb,
      steamInfo,
      umuId
    }

    if (pcgwResult.status !== 'failed') {
      wikiGameInfoStore.set(cacheKey, wikiGameInfo)
    }

    return { ...wikiGameInfo, scores: await scoresPromise }
  } catch (error) {
    logError(
      [`Was not able to get ExtraGameInfo data for ${gameInfo.title}`, error],
      LogPrefix.ExtraGameInfo
    )
    return null
  }
}
