import axios from 'axios'
import { app } from 'electron'
import { addHandler } from 'backend/ipc'
import { logError, logInfo, LogPrefix, logWarning } from 'backend/logger'
import { GOGUser } from 'backend/storeManagers/gog/user'
import type {
  CatalogLocaleSettings,
  CatalogProduct,
  GogDealsRegion
} from 'common/types/discounts'
import './feeds'

interface CatalogResponse {
  pages: number
  products: CatalogProduct[]
}

const CATALOG_URL = 'https://catalog.gog.com/v1/catalog'
const WISHLIST_URL = 'https://embed.gog.com/user/wishlist.json'
const PAGE_LIMIT = 48
const MAX_PAGES = 30

const FALLBACK_LOCALE: CatalogLocaleSettings = {
  countryCode: 'US',
  locale: 'en-US',
  currencyCode: 'USD'
}

const isFallbackLocale = (locale: CatalogLocaleSettings) =>
  Object.entries(FALLBACK_LOCALE).every(
    ([key, value]) => locale[key as keyof CatalogLocaleSettings] === value
  )

async function getJson<T>(url: string, token?: string, timeout = 15000) {
  const { data } = await axios.get<T>(url, {
    timeout,
    headers: {
      'User-Agent': `ZeroGameLauncher/${app.getVersion()}`,
      ...(token && { Authorization: `Bearer ${token}` })
    }
  })
  return data
}

const buildUrl = (
  page: number,
  locale: CatalogLocaleSettings,
  hideOwned: boolean
) => {
  const params = new URLSearchParams({
    limit: String(PAGE_LIMIT),
    order: 'desc:trending',
    discounted: 'eq:true',
    productType: 'in:game,pack,dlc',
    page: String(page),
    countryCode: locale.countryCode,
    locale: locale.locale,
    currencyCode: locale.currencyCode
  })

  if (hideOwned) {
    params.append('hideOwned', 'true')
  }

  return `${CATALOG_URL}?${params.toString()}`
}

/** Leaves out the screenshots and everything else that is not shown */
const pickShown = ({
  id,
  title,
  coverHorizontal,
  coverVertical,
  price,
  productType,
  storeLink,
  releaseDate,
  operatingSystems,
  genres,
  features,
  tags,
  reviewsRating,
  ratings
}: CatalogProduct): CatalogProduct => ({
  id,
  title,
  coverHorizontal,
  coverVertical,
  price,
  productType,
  storeLink,
  releaseDate,
  operatingSystems,
  genres,
  features,
  tags,
  reviewsRating,
  ratings
})

const fetchPage = async (
  page: number,
  locale: CatalogLocaleSettings,
  hideOwned: boolean,
  token: string | undefined
) => {
  const { pages, products } = await getJson<CatalogResponse>(
    buildUrl(page, locale, hideOwned),
    hideOwned ? token : undefined
  )
  return { pages, products: products.map(pickShown) }
}

const fetchAllDiscounts = async (
  locale: CatalogLocaleSettings,
  hideOwned: boolean,
  token: string | undefined
) => {
  const first = await fetchPage(1, locale, hideOwned, token)
  const totalPages = Math.min(first.pages, MAX_PAGES)
  if (totalPages <= 1) return first.products

  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, i) =>
      fetchPage(i + 2, locale, hideOwned, token)
        .then((d) => d.products)
        .catch((err: unknown) => {
          logError(
            `Failed to fetch discounts page ${i + 2}: ${String(err)}`,
            LogPrefix.Backend
          )
          return [] as CatalogProduct[]
        })
    )
  )

  // GOG's catalog is ordered by dynamic trending, so the same product can
  // appear on multiple pages if ranking shifts mid-fetch. Dedupe by id to
  // avoid duplicate React keys in the grid.
  const all = [first.products, ...rest].flat()
  return [...new Map(all.map((product) => [product.id, product])).values()]
}

const USER_DATA_URL = 'https://embed.gog.com/userData.json'

interface GogUserDataResponse {
  country?: string
  selectedCurrency?: { code?: string }
}

const fetchUserDataRegion = async (
  token?: string
): Promise<GogDealsRegion | null> => {
  const data = await getJson<GogUserDataResponse>(USER_DATA_URL, token, 10000)

  const countryCode = data?.country
  const currencyCode = data?.selectedCurrency?.code
  if (typeof countryCode !== 'string' || typeof currencyCode !== 'string') {
    return null
  }
  return {
    countryCode: countryCode.toUpperCase(),
    currencyCode: currencyCode.toUpperCase()
  }
}

addHandler('getGogDealsRegion', async (): Promise<GogDealsRegion | null> => {
  let token: string | undefined = undefined
  if (GOGUser.isLoggedIn()) {
    const credentials = await GOGUser.getCredentials().catch(() => undefined)
    token = credentials?.access_token
  }

  try {
    return await fetchUserDataRegion(token)
  } catch (err) {
    if (token) {
      try {
        return await fetchUserDataRegion()
      } catch {
        // ignore, fall back to the warning below
      }
    }
    logWarning(
      `Failed to fetch GOG region info: ${String(err)}`,
      LogPrefix.Backend
    )
    return null
  }
})

addHandler('getGogDiscounts', async (_event, locale, hideOwned = false) => {
  try {
    let token: string | undefined = undefined

    if (hideOwned) {
      const credentials = await GOGUser.getCredentials()
      if (credentials) {
        token = credentials.access_token
      } else {
        hideOwned = false
        logWarning(
          'Not logged into GOG, owned games are shown as well',
          LogPrefix.Backend
        )
      }
    }

    const products = await fetchAllDiscounts(locale, hideOwned, token)
    if (products.length > 0 || isFallbackLocale(locale)) {
      return products
    }

    logInfo(
      `No discounts for ${locale.countryCode}/${locale.currencyCode}, retrying with US/USD`,
      LogPrefix.Backend
    )
    return await fetchAllDiscounts(FALLBACK_LOCALE, hideOwned, token)
  } catch (err) {
    logError(`Failed to fetch GOG discounts: ${String(err)}`, LogPrefix.Backend)
    throw err
  }
})

addHandler('getGogWishlist', async (): Promise<string[]> => {
  const credentials = await GOGUser.getCredentials()
  if (!credentials) return []
  try {
    const data = await getJson<{ wishlist?: Record<string, number> }>(
      WISHLIST_URL,
      credentials.access_token
    )
    return Object.keys(data.wishlist ?? {})
  } catch (err) {
    logError(`Failed to fetch GOG wishlist: ${String(err)}`, LogPrefix.Backend)
    return []
  }
})
