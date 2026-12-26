import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import {
  FREE_GAME_STORE_NAMES,
  FREE_GAME_STORES,
  freeGamePage,
  type FreeGame,
  type FreeGameKind
} from 'common/types/discounts'
import fallbackImage from 'frontend/assets/fallback_card.png'
import EpicLogo from 'frontend/assets/epic-logo.svg?react'
import GOGLogo from 'frontend/assets/gog-logo.svg?react'
import HumbleLogo from 'frontend/assets/humble-logo.svg?react'
import ItchioLogo from 'frontend/assets/itchio-logo.svg?react'
import SteamLogo from 'frontend/assets/steam-logo.svg?react'
import { CachedImage, Chip, UpdateComponent } from 'frontend/components/UI'
import { markFreeGamesSeen } from 'frontend/state/FreeGames'

const SOURCE = 'https://www.gamerpower.com'
const LOGOS = {
  epic: EpicLogo,
  gog: GOGLogo,
  humble: HumbleLogo,
  itchio: ItchioLogo,
  steam: SteamLogo
}

function FreeGameCard({ game }: { game: FreeGame }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { title, image, store, until, url } = game
  const Logo = store && LOGOS[store]

  return (
    <button
      type="button"
      className="discountCard discountCard--landscape"
      onClick={() =>
        store
          ? void navigate(freeGamePage(game))
          : window.api.openExternalUrl(url)
      }
      title={title}
    >
      <div className="discountCard__cover">
        <CachedImage
          className="discountCard__image"
          src={image || fallbackImage}
          fallback={fallbackImage}
          alt={title}
        />
        {Logo && (
          <span className="discountCard__storeIcon">
            <Logo />
          </span>
        )}
      </div>
      <div className="discountCard__info">
        <span className="discountCard__title">{title}</span>
        {until && (
          <span className="discountCard__until">
            {t('discounts.free.until', {
              date: new Date(until).toLocaleDateString(
                i18n.language.replace('_', '-'),
                { dateStyle: 'medium', timeZone: 'UTC' }
              )
            })}
          </span>
        )}
      </div>
    </button>
  )
}

const STORES_KEY = 'freeGames.stores'
/** The last one has all the games Zero has no store for */
const STORES = [...FREE_GAME_STORES, 'other'] as const
type Store = (typeof STORES)[number]

const storeOf = ({ store }: FreeGame): Store => store ?? 'other'

/** The stores to show, all if there are none. Both tabs share them. */
function useStores() {
  const [stores, setStores] = useState(() => {
    const saved = localStorage.getItem(STORES_KEY)?.split(',')
    return STORES.filter((store) => saved?.includes(store))
  })
  const toggle = (store: Store) => {
    const changed = stores.includes(store)
      ? stores.filter((other) => other !== store)
      : [...stores, store]
    setStores(changed)
    localStorage.setItem(STORES_KEY, changed.join())
  }
  return [stores, toggle] as const
}

export default function FreeGames({ kind }: { kind: FreeGameKind }) {
  const { t } = useTranslation()
  const [games, setGames] = useState<FreeGame[]>()
  const [failed, setFailed] = useState(false)
  const [stores, toggleStore] = useStores()

  useEffect(() => {
    window.api
      .getFreeGames(kind)
      .then((found) => {
        setGames(found)
        if (kind === 'game') markFreeGamesSeen(found)
      })
      .catch((error) => {
        window.api.logError(`${error}`)
        setFailed(true)
      })
  }, [kind])

  if (!games && !failed) {
    return (
      <UpdateComponent
        message={kind === 'game' ? t('discounts.free.loading') : undefined}
      />
    )
  }

  const shown = games?.filter(
    (game) => !stores.length || stores.includes(storeOf(game))
  )
  const counts = STORES.map((store) => ({
    store,
    count: games?.filter((game) => storeOf(game) === store).length ?? 0
  }))

  return (
    <div className="discountsScreen__body discountsScreen__body--free">
      <div className="discountsScreen__main">
        {!!games?.length && (
          <div
            className="discountsScreen__stores"
            role="group"
            aria-label={t('discounts.tabs.label')}
          >
            {counts
              .filter(({ store, count }) => count || stores.includes(store))
              .map(({ store, count }) => (
                <Chip
                  key={store}
                  active={stores.includes(store)}
                  onClick={() => toggleStore(store)}
                >
                  {store === 'other'
                    ? t('Other')
                    : FREE_GAME_STORE_NAMES[store]}{' '}
                  {count}
                </Chip>
              ))}
          </div>
        )}
        {shown?.length ? (
          <div className="discountsScreen__grid">
            {shown.map((game) => (
              <FreeGameCard key={game.id} game={game} />
            ))}
          </div>
        ) : (
          <p className="discountsScreen__message">
            {failed
              ? t('discounts.free.error')
              : games?.length
                ? t('discounts.noMatches')
                : kind === 'game'
                  ? t('discounts.free.empty')
                  : t('discounts.free.emptyLoot')}
          </p>
        )}
        <button
          type="button"
          className="discountsScreen__source"
          onClick={() => window.api.openExternalUrl(SOURCE)}
        >
          {kind === 'game' ? t('discounts.free.source') : 'GamerPower.com'}
        </button>
      </div>
    </div>
  )
}
