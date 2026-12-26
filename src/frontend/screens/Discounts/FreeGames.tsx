import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import {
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
import { CachedImage, UpdateComponent } from 'frontend/components/UI'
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

export default function FreeGames({ kind }: { kind: FreeGameKind }) {
  const { t } = useTranslation()
  const [games, setGames] = useState<FreeGame[]>()
  const [failed, setFailed] = useState(false)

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

  return (
    <div className="discountsScreen__body discountsScreen__body--free">
      <div className="discountsScreen__main">
        {games?.length ? (
          <div className="discountsScreen__grid">
            {games.map((game) => (
              <FreeGameCard key={game.id} game={game} />
            ))}
          </div>
        ) : (
          <p className="discountsScreen__message">
            {failed
              ? t('discounts.free.error')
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
