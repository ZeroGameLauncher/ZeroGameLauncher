import axios from 'axios'
import { app } from 'electron'
import i18next from 'i18next'
import CacheStore from 'backend/cache'
import { addHandler } from 'backend/ipc'
import { logError, logInfo, LogPrefix } from 'backend/logger'
import { GMG_CURRENCIES, type CatalogProduct } from 'common/types/discounts'

type FeedStore = 'gmg' | 'humble'

const FEED_URL =
  'https://raw.githubusercontent.com/Heroic-Games-Launcher/deals-listing'
const FALLBACK_CURRENCY = 'USD'
const CACHE_LIFESPAN_MINUTES = 24 * 60

interface ImpactCatalogItem {
  CatalogItemId?: string
  Id?: string
  Name?: string
  Url?: string
  ImageUrl?: string
  CurrentPrice?: string
  OriginalPrice?: string
  Currency?: string
  Text1?: string
}

interface ImpactCatalogFeed {
  Items?: ImpactCatalogItem[]
}

// Platform comes from GMG's SKU suffix ("<title> - PC", "... - Xbox
// Series XS", "... - MAC").
const platformFromSku = (sku: string): string[] | undefined => {
  const match = / - ([A-Za-z0-9 +()]+)$/.exec(sku)
  if (!match) return undefined
  const suffix = match[1].toLowerCase()
  if (suffix.startsWith('xbox')) return ['xbox']
  if (suffix === 'mac') return ['osx']
  if (suffix === 'pc' || suffix.startsWith('windows')) return ['windows']
  return undefined
}

const SUPPORTED_CURRENCIES = new Set(Intl.supportedValuesOf('currency'))

const formatPrice = (amount: number, currency: string): string => {
  if (!SUPPORTED_CURRENCIES.has(currency)) {
    return `${currency} ${amount.toFixed(2)}`
  }
  return new Intl.NumberFormat(i18next.language?.replace('_', '-') || 'en-US', {
    style: 'currency',
    currency
  }).format(amount)
}

const normalizeItem = (
  item: ImpactCatalogItem,
  store: FeedStore
): CatalogProduct | null => {
  const id = item.CatalogItemId ?? item.Id
  if (!id || !item.Name || !item.Url) return null

  const current = parseFloat(item.CurrentPrice ?? '')
  const original = parseFloat(item.OriginalPrice ?? '')
  if (!Number.isFinite(current) || current < 0) return null

  const base = Number.isFinite(original) && original > 0 ? original : current
  if (base <= current) return null

  const discountPercent = Math.round((1 - current / base) * 100)
  const currency = item.Currency ?? 'USD'

  return {
    id: `${store}-${id}`,
    title: item.Name,
    coverHorizontal: item.ImageUrl,
    price: {
      final: formatPrice(current, currency),
      base: formatPrice(base, currency),
      discount: `-${discountPercent}%`,
      finalMoney: { amount: current.toFixed(2) }
    },
    productType: 'game',
    operatingSystems:
      store === 'gmg' ? platformFromSku(item.CatalogItemId ?? '') : ['windows'],
    // Text1 holds the key's redemption DRM ('steam', 'uplay', ...)
    features:
      store === 'gmg' && item.Text1
        ? [{ name: item.Text1.charAt(0).toUpperCase() + item.Text1.slice(1) }]
        : undefined,
    storeLink: item.Url,
    store
  }
}

const fetchFeed = async (
  url: string,
  store: FeedStore
): Promise<CatalogProduct[]> => {
  const { data } = await axios.get<ImpactCatalogFeed>(url, {
    timeout: 30000,
    headers: { 'User-Agent': `ZeroGameLauncher/${app.getVersion()}` }
  })
  const products = new Map<string, CatalogProduct>()
  for (const item of data.Items ?? []) {
    const product = normalizeItem(item, store)
    if (product && !products.has(product.id)) products.set(product.id, product)
  }
  return [...products.values()]
}

const createFeed = (store: FeedStore, name: string, currencies: string[]) => {
  const cache = new CacheStore<CatalogProduct[]>(
    `${store}_deals`,
    CACHE_LIFESPAN_MINUTES
  )
  const inflight = new Map<string, Promise<CatalogProduct[]>>()

  const refresh = async (currency: string) => {
    const products = await fetchFeed(
      `${FEED_URL}/${store}-feed/${store}-discounts-${currency}.json`,
      store
    )
    cache.set(currency, products)
    logInfo(
      `Fetched ${products.length} ${name} discounts (${currency})`,
      LogPrefix.Backend
    )
    return products
  }

  return async (currencyCode?: string): Promise<CatalogProduct[]> => {
    const requested = (currencyCode ?? '').toUpperCase()
    const currency = currencies.includes(requested)
      ? requested
      : FALLBACK_CURRENCY
    const cached = cache.get(currency)
    if (cached) return cached

    let pending = inflight.get(currency)
    if (!pending) {
      pending = refresh(currency).finally(() => inflight.delete(currency))
      inflight.set(currency, pending)
    }
    try {
      return await pending
    } catch (err) {
      logError(
        `Failed to fetch ${name} discounts (${currency}): ${String(err)}`,
        LogPrefix.Backend
      )
      throw err
    }
  }
}

const getGmgDiscounts = createFeed('gmg', 'GMG', GMG_CURRENCIES)
// Humble's catalog only publishes USD
const getHumbleDiscounts = createFeed('humble', 'Humble', ['USD'])

addHandler('getGmgDiscounts', async (_event, currencyCode) =>
  getGmgDiscounts(currencyCode)
)

addHandler('getHumbleDiscounts', async (_event, currencyCode) =>
  getHumbleDiscounts(currencyCode)
)
