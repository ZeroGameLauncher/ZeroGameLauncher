import fallbackImage from 'frontend/assets/fallback_card.png'
import type {
  AntiCheatInfo,
  GameInfo,
  HiddenGame,
  Runner,
  WikiInfo
} from 'common/types'
import { toIntlLocale } from 'common/utils'
import type { ContextType, StoresFilters } from 'frontend/types'

type GameOverride = NonNullable<GameInfo['overrides']>

export const attachGameOverrides = (
  games: GameInfo[],
  overrides: Record<string, GameOverride>
): GameInfo[] => {
  if (!games) return []
  return games.map((game) => {
    const override = overrides[game.app_name]
    if (!override) {
      if (!game.overrides) return game
      const copy = { ...game }
      delete copy.overrides
      return copy
    }
    return { ...game, overrides: override }
  })
}

// Hidden unless "Hidden" filter ticked
export const isHiddenByDefault = (game: GameInfo) =>
  !!game.licenseOnly || game.storeStatus === 'removed'

const appNames = new WeakMap<HiddenGame[], Set<string>>()

/** Hidden by user or by default. */
export const isGameHidden = (
  game: GameInfo,
  hidden: Pick<ContextType['hiddenGames'], 'list' | 'shown'>
) => {
  const has = (list: HiddenGame[]) => {
    let names = appNames.get(list)
    if (!names) {
      names = new Set(list.map(({ appName }) => appName))
      appNames.set(list, names)
    }
    return names.has(game.app_name)
  }
  return has(hidden.list) || (isHiddenByDefault(game) && !has(hidden.shown))
}

function convertDate(date: string, locale: string) {
  const match = date.match(/(\w+ \d{1,2}, \d{4})/)
  if (match) {
    date = match[1]
  }
  // The day as the store has it, whatever the time zone
  date = date.replace(/^(\d{4}-\d{2}-\d{2}).*/, '$1T00:00')

  const dateObj = new Date(date)

  if (isNaN(dateObj.getTime())) {
    return null
  }

  return dateObj.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  })
}

interface NativePlatform {
  linux: boolean
  linuxNative: boolean
  mac: boolean
  macNative: boolean
}

export function getReleaseDate(
  wikiDates: string[] | undefined,
  runnerDate: string | undefined,
  is: NativePlatform,
  locale: string
) {
  if (runnerDate) {
    return convertDate(runnerDate, locale)
  }

  if (!wikiDates || wikiDates[0] === '' || wikiDates.length === 0) {
    return null
  }

  let windowsReleaseDate: string | undefined

  for (const entry of wikiDates) {
    const [platformName, releaseDate] = entry.split(': ')

    if (platformName === 'Windows') {
      windowsReleaseDate = releaseDate
    }

    if (
      (platformName === 'Linux' && is.linuxNative && is.linux) ||
      (platformName === 'OS X' && is.macNative && is.mac)
    ) {
      return convertDate(releaseDate, locale)
    }
  }

  return windowsReleaseDate ? convertDate(windowsReleaseDate, locale) : null
}

export const defaultStoresFilters: StoresFilters = {
  legendary: true,
  gog: true,
  nile: true,
  sideload: true,
  zoom: true,
  itchio: true,
  steam: true,
  'humble-bundle': true,
  ea: true,
  ubisoft: true
}

export function normalizeStoresFilters(
  stored: Partial<StoresFilters> | null | undefined
): StoresFilters {
  return { ...defaultStoresFilters, ...stored }
}

export function withStoreEnabled(
  stored: Partial<StoresFilters> | null | undefined,
  runner: Runner
): StoresFilters {
  return { ...normalizeStoresFilters(stored), [runner]: true }
}

const FORTNITE_APP_NAME = 'fortnite'
const UNSAFE_STATUSES = ['Denied', 'Broken', 'Unknown']

type Target = {
  appName?: string
  runner?: Runner
}

export function isFortniteOnLinux(
  platform: NodeJS.Platform | undefined,
  { appName, runner }: Target
) {
  return (
    platform === 'linux' &&
    runner === 'legendary' &&
    appName?.toLowerCase() === FORTNITE_APP_NAME
  )
}

export function anticheatConfirmationFor(
  anticheatInfo: AntiCheatInfo | null,
  platform: NodeJS.Platform | undefined,
  target: Target
): 'fortnite' | 'generic' | null {
  if (isFortniteOnLinux(platform, target)) {
    return 'fortnite'
  }

  const isUnsafe =
    !!anticheatInfo && UNSAFE_STATUSES.includes(anticheatInfo.status)

  return isUnsafe ? 'generic' : null
}

export function formatReleaseDate(date: string, locale: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return date

  const [, year, month, day] = match
  return new Date(
    Number(year),
    Number(month) - 1,
    Number(day)
  ).toLocaleDateString(toIntlLocale(locale), {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  })
}

/** Epic and GOG have the name of some games as a picture of its own */
export const getLogo = ({ art_logo, runner }: GameInfo) =>
  art_logo && runner !== 'nile' ? `${art_logo}?h=400&resize=1&w=300` : undefined

/** Covers of the user have the name on them already */
export const showsLogo = (game: GameInfo) =>
  !!getLogo(game) && (game.overrides?.show_logo ?? !game.overrides?.art_square)

export function getImageFormatting(cover: string, runner: Runner) {
  if (!cover || cover === 'fallback') return fallbackImage
  // Not for pictures from the computer
  return runner === 'legendary' && cover.startsWith('http')
    ? `${cover}?h=400&resize=1&w=300`
    : cover
}

/** The page of a game on ProtonDB, or a search for it */
export function protonDbUrl(wikiInfo: WikiInfo | null, title: string) {
  const steamID = wikiInfo?.pcgamingwiki?.steamID || wikiInfo?.gamesdb?.steamID
  return steamID
    ? `https://www.protondb.com/app/${steamID}`
    : `https://www.protondb.com/search?q=${encodeURIComponent(title)}`
}
