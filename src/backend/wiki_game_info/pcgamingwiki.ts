import { logInfo, LogPrefix } from 'backend/logger'
import { GameScoreInfo, PCGamingWikiInfo } from 'common/types'
import { pcgwGet, wikiFailureLogger } from './wiki_client'

const metacriticRegEx = /game\/row\/reception\|Metacritic\|(\S+)\|([0-9]+)/m
const opencriticRegEx = /game\/row\/reception\|OpenCritic\|(\S+)\|([0-9]+)/m
const idgbRegEx = /game\/row\/reception\|IGDB\|(\S+)\|([0-9]+)/m
const steamIDRegEx = /steam appid {2}= ([0-9]+)/m
const coverRegEx = /\|\s*cover\s*=\s*([^\n<|]+)/m
const howLongToBeatIDRegEx = /hltb {9}= ([0-9]+)/m
const direct3DVersionsRegEx = /direct3d versions {6}= (.+)/m
const genresRegEx = /game\/row\/taxonomy\/genres\s*\|\s*(.*?)\s*}}/
const releaseDateRegEx = /game\/row\/date\|([^|]+)\|([^}]*)/g

const PCGW_BASE_URL = 'https://www.pcgamingwiki.com'
const API_URL = `${PCGW_BASE_URL}/w/api.php`
const GOG_REDIRECT_URL = `${PCGW_BASE_URL}/api/gog.php`

type SearchResponse = {
  query: { search: Array<{ pageid: string }> }
}

type ImageInfoResponse = {
  query?: {
    pages?: Record<string, { imageinfo?: Array<{ url?: string }> }>
  }
}

type ParseResponse = {
  parse: { wikitext?: { '*'?: string } }
}

/**
 * A PCGamingWiki page can be addressed either by its numeric id or by its
 * title. The GOG redirect API only gives us the title, while the search API
 * gives us the id.
 */
type PageRef = { pageId: string } | { pageTitle: string }

type PCGamingWikiResult =
  | { status: 'found'; info: PCGamingWikiInfo }
  | { status: 'notFound' }
  | { status: 'failed' }

export async function fetchPCGamingWikiInfo(
  title: string,
  gogID?: string
): Promise<PCGamingWikiResult> {
  try {
    // pcgamingwiki does not like "-" and mostly replaces it with ":"
    title = title.replace(' -', ':')

    logInfo(`Getting PCGamingWiki data for ${title}`, LogPrefix.ExtraGameInfo)

    const page = await resolvePage(title, gogID)

    if (!page) {
      return { status: 'notFound' }
    }

    const wikitext = await getWikiText(page)

    if (!wikitext) {
      return { status: 'notFound' }
    }

    const find = (pattern: RegExp) => wikitext.match(pattern)?.[1] ?? ''
    const list = (pattern: RegExp) =>
      find(pattern)
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
    const coverFile = find(coverRegEx).trim()
    const cover = coverFile ? await getImageUrl(coverFile) : undefined

    return {
      status: 'found',
      info: {
        steamID: find(steamIDRegEx),
        howLongToBeatID: find(howLongToBeatIDRegEx),
        metacritic: getGameScore(wikitext, metacriticRegEx),
        opencritic: getGameScore(wikitext, opencriticRegEx),
        igdb: getGameScore(wikitext, idgbRegEx),
        direct3DVersions: list(direct3DVersionsRegEx),
        genres: list(genresRegEx),
        releaseDate: getReleaseDates(wikitext),
        cover
      }
    }
  } catch (error) {
    logPCGamingWikiFailure(title, error)
    return { status: 'failed' }
  }
}

const logPCGamingWikiFailure = wikiFailureLogger(
  'PCGamingWiki',
  'wiki data and scores'
)

function getReleaseDates(wikitext: string) {
  return Array.from(
    wikitext.matchAll(releaseDateRegEx),
    ([, platform, date]) => `${platform}: ${date}`
  )
}

async function resolvePage(
  title: string,
  gogId?: string
): Promise<PageRef | null> {
  if (gogId) {
    const pageTitle = await getPageTitleFromGogId(gogId)
    if (pageTitle) {
      return { pageTitle }
    }
  }

  const pageId = await searchPageId(title)
  return pageId ? { pageId } : null
}

/**
 * Resolves a GOG product id to a wiki page using PCGamingWiki's redirect API.
 *
 * This replaces the old `cargoquery` lookup: since the August 2026 server
 * migration the Cargo endpoint requires an authenticated bot password (and the
 * `Infobox_game` table was renamed to `Game`), so it is not usable by an
 * unauthenticated launcher anymore.
 */
async function getPageTitleFromGogId(gogId: string): Promise<string | null> {
  try {
    const { headers } = await pcgwGet<unknown>(
      `${GOG_REDIRECT_URL}?page=${encodeURIComponent(gogId)}`,
      { maxRedirects: 0, validateStatus: () => true }
    )

    return pageTitleFromLocation(headers?.location)
  } catch {
    return null
  }
}

function pageTitleFromLocation(location: unknown): string | null {
  if (typeof location !== 'string') return null

  const match = /\/wiki\/([^?#]+)/.exec(location)
  if (!match) return null

  try {
    return decodeURIComponent(match[1]).replaceAll('_', ' ')
  } catch {
    return null
  }
}

async function searchPageId(title: string): Promise<string | null> {
  const { data } = await pcgwGet<SearchResponse>(
    `${API_URL}?action=query&list=search&srsearch=${encodeURIComponent(
      title
    )}&format=json`
  )

  const results: Array<{ pageid: string; title?: string }> = data.query.search
  const exactMatch = results.find(
    (result) => result.title?.toLowerCase() === title.toLowerCase()
  )

  return (exactMatch ?? results[0])?.pageid
}

async function getImageUrl(fileName: string): Promise<string | undefined> {
  try {
    const { data } = await pcgwGet<ImageInfoResponse>(
      `${API_URL}?action=query&format=json&prop=imageinfo&iiprop=url&titles=${encodeURIComponent(
        `File:${fileName}`
      )}`
    )
    return Object.values(data?.query?.pages ?? {})[0]?.imageinfo?.[0]?.url
  } catch {
    return undefined
  }
}

async function getWikiText(page: PageRef): Promise<string | null> {
  const pageParam =
    'pageId' in page
      ? `pageid=${page.pageId}`
      : `page=${encodeURIComponent(page.pageTitle)}`

  const { data } = await pcgwGet<ParseResponse>(
    `${API_URL}?action=parse&format=json&${pageParam}&redirects=true&prop=wikitext`
  )

  return data.parse.wikitext?.['*'] || null
}

function getGameScore(text: string, regex: RegExp): GameScoreInfo {
  const regexMatch = text.match(regex)

  return {
    score: regexMatch?.[2] ?? '',
    urlid: regexMatch?.[1] ?? ''
  }
}
