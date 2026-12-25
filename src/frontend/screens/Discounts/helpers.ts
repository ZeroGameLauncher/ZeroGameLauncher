import type {
  CatalogLocaleSettings,
  CatalogProduct,
  DiscountStore,
  GogDealsRegion
} from 'common/types/discounts'

const LANGUAGE_COUNTRIES: Record<string, string> = {
  en: 'US',
  pt_BR: 'BR',
  pt: 'PT',
  de: 'DE',
  es: 'ES',
  fr: 'FR',
  it: 'IT',
  nl: 'NL',
  pl: 'PL',
  ru: 'RU',
  uk: 'UA',
  ja: 'JP',
  ko: 'KR',
  zh_Hans: 'CN',
  zh_Hant: 'TW',
  tr: 'TR',
  cs: 'CZ',
  hu: 'HU',
  sv: 'SE',
  da: 'DK',
  nb_NO: 'NO',
  fi: 'FI',
  el: 'GR',
  ro: 'RO',
  ar: 'SA',
  he: 'IL'
}

interface RegionOption {
  countryCode: string
  currencyCode: string
  label: string
}

// Deduplicated (countryCode+currencyCode) list for the Store override picker.
// Currencies are restricted to those GOG supports (AUD, BRL, CAD, CHF, CNY,
// CZK, DKK, EUR, GBP, HUF, NOK, PLN, RON, RUB, SEK, TRY, ZAR, USD); regions
// without a supported native currency use USD, which GOG accepts everywhere.
export const REGION_OPTIONS: RegionOption[] = [
  { countryCode: 'US', currencyCode: 'USD', label: 'United States' },
  { countryCode: 'AU', currencyCode: 'AUD', label: 'Australia' },
  { countryCode: 'BR', currencyCode: 'BRL', label: 'Brazil' },
  { countryCode: 'CA', currencyCode: 'CAD', label: 'Canada' },
  { countryCode: 'CN', currencyCode: 'CNY', label: 'China' },
  { countryCode: 'CZ', currencyCode: 'CZK', label: 'Czechia' },
  { countryCode: 'DK', currencyCode: 'DKK', label: 'Denmark' },
  { countryCode: 'FI', currencyCode: 'EUR', label: 'Finland' },
  { countryCode: 'FR', currencyCode: 'EUR', label: 'France' },
  { countryCode: 'DE', currencyCode: 'EUR', label: 'Germany' },
  { countryCode: 'GR', currencyCode: 'EUR', label: 'Greece' },
  { countryCode: 'HU', currencyCode: 'HUF', label: 'Hungary' },
  { countryCode: 'IL', currencyCode: 'USD', label: 'Israel' },
  { countryCode: 'IT', currencyCode: 'EUR', label: 'Italy' },
  { countryCode: 'JP', currencyCode: 'USD', label: 'Japan' },
  { countryCode: 'NL', currencyCode: 'EUR', label: 'Netherlands' },
  { countryCode: 'NO', currencyCode: 'NOK', label: 'Norway' },
  { countryCode: 'PL', currencyCode: 'PLN', label: 'Poland' },
  { countryCode: 'PT', currencyCode: 'EUR', label: 'Portugal' },
  { countryCode: 'RO', currencyCode: 'RON', label: 'Romania' },
  { countryCode: 'RU', currencyCode: 'RUB', label: 'Russia' },
  { countryCode: 'ZA', currencyCode: 'ZAR', label: 'South Africa' },
  { countryCode: 'KR', currencyCode: 'USD', label: 'South Korea' },
  { countryCode: 'ES', currencyCode: 'EUR', label: 'Spain' },
  { countryCode: 'SE', currencyCode: 'SEK', label: 'Sweden' },
  { countryCode: 'CH', currencyCode: 'CHF', label: 'Switzerland' },
  { countryCode: 'TW', currencyCode: 'USD', label: 'Taiwan' },
  { countryCode: 'TR', currencyCode: 'TRY', label: 'Turkey' },
  { countryCode: 'UA', currencyCode: 'USD', label: 'Ukraine' },
  { countryCode: 'GB', currencyCode: 'GBP', label: 'United Kingdom' }
]

/** Reads a choice saved earlier, unless it isn't offered anymore */
export const getSavedChoice = (key: string, offered: readonly string[]) => {
  const saved = localStorage.getItem(key)
  return saved && offered.includes(saved) ? saved : ''
}

/**
 * Only country and currency vary by language. GOG's catalog API rejects most
 * locale values, so we always send en-US: the locale doesn't affect the
 * discount listings, only the storeLink language path.
 */
export const getLocaleSettings = (
  language: string,
  regionOverride: string,
  gogRegion?: GogDealsRegion | null
): CatalogLocaleSettings => {
  const locale = 'en-US'
  if (!regionOverride && gogRegion) {
    const { countryCode, currencyCode } = gogRegion
    return { countryCode, currencyCode, locale }
  }
  const countryCode =
    regionOverride ||
    LANGUAGE_COUNTRIES[language] ||
    LANGUAGE_COUNTRIES[language.split(/[-_]/)[0]] ||
    'US'
  const currencyCode =
    REGION_OPTIONS.find((r) => r.countryCode === countryCode)?.currencyCode ??
    'USD'
  return { countryCode, currencyCode, locale }
}

const getStore = (product: CatalogProduct) => product.store ?? 'gog'

/** The game's page. Humble's catalog wraps it in a tracking link, as `u` */
export const getStoreLink = ({ storeLink }: CatalogProduct): string =>
  (URL.canParse(storeLink) && new URL(storeLink).searchParams.get('u')) ||
  storeLink

export const parseDiscountPercent = (discount: string) =>
  parseInt(/\d+/.exec(discount)?.[0] ?? '0', 10)

const getPrice = (product: CatalogProduct) =>
  parseFloat(product.price.finalMoney?.amount ?? '') || 0

const getReleaseYear = ({ releaseDate }: CatalogProduct) =>
  releaseDate ? new Date(releaseDate).getFullYear() : NaN

// GOG's reviewsRating is on a 0-50 scale; we display it as 0-10.
export const normalizeRating = (rating = 0) => Math.max(0, rating / 5)

export const PAGE_SIZE_OPTIONS = [20, 50, 100]
export const RATING_SCALE_MAX = 10

const OS_LABELS: Record<string, string> = {
  windows: 'Windows',
  linux: 'Linux',
  osx: 'macOS',
  xbox: 'Xbox'
}

// Display names for the store tabs. GOG/GMG are acronyms; Humble is not.
export const STORE_LABELS: Record<DiscountStore, string> = {
  gog: 'GOG',
  gmg: 'GMG',
  humble: 'Humble'
}
type StoreTab = 'all' | DiscountStore

// PEGI is the most granular of the rating systems GOG returns and covers most
// of its catalog. We key the age-rating filter off PEGI for simplicity.
export const PEGI_AGE_OPTIONS = [3, 7, 12, 16, 18]

const getPegiAge = ({ ratings }: CatalogProduct) =>
  parseInt(ratings?.find((r) => r.name === 'pegiRating')?.ageRating ?? '', 10)

// filter out sexual/adult content specifically
const EXPLICIT_TAG_SLUGS = new Set([
  'sexual-content',
  'nudity',
  'nsfw',
  'hentai',
  'erotic',
  'sexual-violence'
])

const isMatureProduct = ({ tags, ratings }: CatalogProduct) =>
  !!tags?.some((tag) => EXPLICIT_TAG_SLUGS.has(tag.slug)) &&
  !!ratings?.some((r) => parseInt(r.ageRating, 10) >= 18)

export type DiscountSort =
  | 'trending'
  | 'discount'
  | `${'price' | 'release' | 'rating'}-${'asc' | 'desc'}`

type Range = [number, number]

export interface Filters {
  sortBy: DiscountSort
  selectedGenres: string[]
  selectedFeatures: string[]
  selectedOS: string[]
  ratingRange: Range
  maxPegiAge: number | null
  searchQuery: string
  hideDlcs: boolean
  showMature: boolean
  hideOwned: boolean
  wishlistOnly: boolean
  // These two follow the loaded products (the tab, region and currency), so
  // they are not saved. `null` is everything.
  priceRange: Range | null
  releaseYearRange: Range | null
}

export const DEFAULT_FILTERS: Filters = {
  sortBy: 'trending',
  selectedGenres: [],
  selectedFeatures: [],
  selectedOS: [],
  ratingRange: [0, RATING_SCALE_MAX],
  maxPegiAge: null,
  searchQuery: '',
  hideDlcs: false,
  showMature: false,
  hideOwned: false,
  wishlistOnly: false,
  priceRange: null,
  releaseYearRange: null
}

/** What stays selected when the filters are reset */
export interface View {
  storeTab: StoreTab
  pageSize: number
}

const FILTERS_STORAGE_KEY = 'discounts.filters'

export const loadFilters = (): Filters & View => {
  const defaults = {
    ...DEFAULT_FILTERS,
    storeTab: 'all',
    pageSize: 50
  } as const
  try {
    const saved = localStorage.getItem(FILTERS_STORAGE_KEY) ?? '{}'
    return { ...defaults, ...(JSON.parse(saved) as Partial<Filters & View>) }
  } catch {
    return defaults
  }
}

export const saveFilters = (filters: Filters & View) =>
  localStorage.setItem(
    FILTERS_STORAGE_KEY,
    JSON.stringify({
      ...filters,
      priceRange: undefined,
      releaseYearRange: undefined
    })
  )

export interface Option {
  value: string
  label: string
}

const toKey = ({ name }: { name: string }) => name.trim().toLowerCase()

// GOG sometimes returns multiple slugs for the same display name (e.g.
// "Multi-player"), so the names are what tells them apart
function getNames(products: CatalogProduct[], kind: 'genres' | 'features') {
  const names = new Map<string, string>()
  for (const product of products) {
    for (const entry of product[kind] ?? []) {
      const key = toKey(entry)
      if (key && !names.has(key)) names.set(key, entry.name)
    }
  }
  return Array.from(names, ([value, label]): Option => ({ value, label })).sort(
    (a, b) => a.label.localeCompare(b.label)
  )
}

/** The products of a tab, with what they can be filtered by */
export function getTab(products: CatalogProduct[], storeTab: StoreTab) {
  const present = new Set(products.map(getStore))
  const stores = (Object.keys(STORE_LABELS) as DiscountStore[]).filter(
    (store) => present.has(store)
  )
  const hasOtherStores = stores.some((store) => store !== 'gog')
  const shown =
    storeTab === 'all'
      ? products
      : products.filter((p) => getStore(p) === storeTab)

  let maxPrice = 1
  let years: Range | undefined
  const systems = new Set<string>()
  for (const product of shown) {
    maxPrice = Math.max(maxPrice, getPrice(product))
    const year = getReleaseYear(product)
    if (year) {
      years = years
        ? [Math.min(years[0], year), Math.max(years[1], year)]
        : [year, year]
    }
    product.operatingSystems?.forEach((os) => systems.add(os))
  }
  const currentYear = new Date().getFullYear()

  return {
    products: shown,
    stores,
    // Rating/PEGI/genre/release-year/DLC data only exists on GOG items, so
    // those filters are hidden AND skipped unless the shown set is GOG-only
    isGogOnly: storeTab === 'gog' || !hasOtherStores,
    // The price range needs a single currency
    hasOneCurrency: storeTab !== 'all' || !hasOtherStores,
    maxPrice: Math.ceil(maxPrice),
    years: years ?? ([currentYear, currentYear] satisfies Range),
    genres: getNames(shown, 'genres'),
    features: getNames(shown, 'features'),
    systems: Object.entries(OS_LABELS)
      .filter(([os]) => systems.has(os))
      .map(([value, label]): Option => ({ value, label }))
  }
}

export type Tab = ReturnType<typeof getTab>

const isNarrowed = (range: Range | null, [min, max]: Range) =>
  !!range && (range[0] > min || range[1] < max)

const isWithin = (value: number, [min, max]: Range) =>
  value >= min && value <= max

export const hasActiveFilters = (
  filters: Filters,
  tab: Tab,
  isLoggedIn: boolean
) =>
  filters.selectedFeatures.length > 0 ||
  filters.selectedOS.length > 0 ||
  filters.sortBy !== 'trending' ||
  filters.searchQuery.trim() !== '' ||
  filters.showMature ||
  (tab.hasOneCurrency && isNarrowed(filters.priceRange, [0, tab.maxPrice])) ||
  (tab.isGogOnly &&
    (filters.selectedGenres.length > 0 ||
      isNarrowed(filters.ratingRange, DEFAULT_FILTERS.ratingRange) ||
      isNarrowed(filters.releaseYearRange, tab.years) ||
      filters.maxPegiAge !== null ||
      filters.hideDlcs ||
      (isLoggedIn && (filters.hideOwned || filters.wishlistOnly))))

// What each order compares. Games for which it's unknown (NaN) come last in
// either direction.
const SORT_KEYS: Record<string, (product: CatalogProduct) => number> = {
  discount: ({ price }) => parseDiscountPercent(price.discount),
  price: getPrice,
  release: ({ releaseDate }) => Date.parse(releaseDate ?? ''),
  rating: ({ reviewsRating }) =>
    reviewsRating && reviewsRating > 0 ? reviewsRating : NaN
}

/** Applies the filters. `wishlist` has the ids of the games to keep, if any. */
export function filterProducts(
  filters: Filters,
  tab: Tab,
  wishlist?: Set<string>
) {
  const { priceRange, ratingRange, releaseYearRange, maxPegiAge } = filters
  const search = filters.searchQuery.trim().toLowerCase()
  const genres = tab.isGogOnly ? filters.selectedGenres : []

  // Only constrain by OS/feature values the active tab actually offers: a
  // selection carried over from another tab (e.g. Linux, absent from GMG)
  // must be ignored, not silently empty the grid.
  const features = filters.selectedFeatures.filter((feature) =>
    tab.features.some(({ value }) => value === feature)
  )
  const systems = filters.selectedOS.filter((os) =>
    tab.systems.some(({ value }) => value === os)
  )
  const byRating = isNarrowed(ratingRange, DEFAULT_FILTERS.ratingRange)
  const byYear = isNarrowed(releaseYearRange, tab.years)

  const filtered = tab.products.filter((p) => {
    if (search && !p.title.toLowerCase().includes(search)) return false
    if (!filters.showMature && isMatureProduct(p)) return false
    if (wishlist && getStore(p) === 'gog' && !wishlist.has(p.id)) return false
    if (tab.hasOneCurrency && priceRange && !isWithin(getPrice(p), priceRange))
      return false

    if (tab.isGogOnly) {
      if (filters.hideDlcs && p.productType === 'dlc') return false
      if (byRating && !isWithin(normalizeRating(p.reviewsRating), ratingRange))
        return false
      if (byYear && !isWithin(getReleaseYear(p), releaseYearRange!))
        return false
      if (maxPegiAge !== null && !(getPegiAge(p) <= maxPegiAge)) return false
    }

    if (genres.length) {
      const has = new Set(p.genres?.map(toKey))
      if (!genres.some((genre) => has.has(genre))) return false
    }
    if (features.length) {
      const has = new Set(p.features?.map(toKey))
      if (!features.every((feature) => has.has(feature))) return false
    }
    return (
      !systems.length || systems.some((os) => p.operatingSystems?.includes(os))
    )
  })

  const [kind, order] = filters.sortBy.split('-')
  // The stores' own order is by trending
  const getKey = SORT_KEYS[kind]
  if (!getKey) return filtered

  const direction = order === 'asc' ? 1 : -1
  return filtered
    .map((product) => ({ product, key: getKey(product) }))
    .sort((a, b) =>
      isNaN(a.key) || isNaN(b.key)
        ? Number(isNaN(a.key)) - Number(isNaN(b.key))
        : (a.key - b.key) * direction
    )
    .map(({ product }) => product)
}
