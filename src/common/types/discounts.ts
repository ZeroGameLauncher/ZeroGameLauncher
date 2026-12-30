interface CatalogPrice {
  final: string
  base: string
  discount: string
  finalMoney?: { amount: string }
}

interface CatalogRating {
  name: string
  ageRating: string
}

// The feeds published by the deals-listing repo. 'TRL' is GMG's (dated) code
// for the Turkish lira.
// prettier-ignore
export const GMG_CURRENCIES = [
  'AUD', 'BRL', 'CAD', 'CNY', 'EUR', 'GBP', 'KRW', 'TRL', 'USD'
]

export type DiscountStore = 'gog' | 'gmg' | 'humble'

export const FREE_GAME_STORES = [
  'epic',
  'gog',
  'humble',
  'itchio',
  'steam'
] as const
export type FreeGameStore = (typeof FREE_GAME_STORES)[number]

export const FREE_GAME_STORE_NAMES: Record<FreeGameStore, string> = {
  epic: 'Epic Games',
  gog: 'GOG',
  humble: 'Humble Bundle',
  itchio: 'itch.io',
  steam: 'Steam'
}

/** Loot is something for a game, like an outfit or a key for a DLC */
export type FreeGameKind = 'game' | 'loot'

export interface FreeGame {
  id: string
  title: string
  /** Not set for stores that Zero does not know */
  store?: FreeGameStore
  url: string
  image: string
  /** Last day like 2027-01-03, empty if the end is not known */
  until: string
}

export interface FreeGameList {
  games: FreeGame[]
  /** When it was asked for */
  at: number
}

/** A list is not asked for again before this time, to spare the site */
export const FREE_GAMES_REFRESH_MS = 5 * 60_000

/** The store page inside Zero, with the login of that store */
export const freeGamePage = ({ url, store }: FreeGame) =>
  `/store-page?store-url=${encodeURIComponent(url)}&store=${store}`

export interface CatalogProduct {
  id: string
  title: string
  // Absent on GOG catalog responses; the frontend treats undefined as 'gog'
  store?: DiscountStore
  coverHorizontal?: string
  coverVertical?: string
  price: CatalogPrice
  productType: string
  storeLink: string
  releaseDate?: string
  operatingSystems?: string[]
  genres?: { name: string }[]
  features?: { name: string }[]
  tags?: { slug: string }[]
  reviewsRating?: number
  ratings?: CatalogRating[]
}

export interface CatalogLocaleSettings {
  countryCode: string
  locale: string
  currencyCode: string
}

export interface GogDealsRegion {
  countryCode: string
  currencyCode: string
}
