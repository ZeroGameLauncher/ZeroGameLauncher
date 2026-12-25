import { useContext, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { GameInfo } from 'common/types'
import { Carousel, StoreBadge } from 'frontend/components/UI'
import type { CarouselImage } from 'frontend/components/UI/Carousel'
import ZeroIcon from 'frontend/components/UI/ZeroIcon'
import { getStoreName } from 'frontend/helpers'
import GameContext from '../../GameContext'

interface Props {
  gameInfo: GameInfo
}

const GameMedia = ({ gameInfo }: Props) => {
  const { t } = useTranslation('gamepage')
  const navigate = useNavigate()
  const { gameExtraInfo, runner } = useContext(GameContext)

  const title = gameInfo.overrides?.title || gameInfo.title
  const screenshots = gameExtraInfo?.screenshots
  const background = gameExtraInfo?.background || gameInfo.art_background
  const cover =
    gameInfo.overrides?.art_cover || gameInfo.art_cover || gameExtraInfo?.cover
  const logo = gameInfo.art_logo
  const storeUrl = gameExtraInfo?.storeUrl || gameInfo.store_url
  const openStorePage = t('game.openStorePage')

  const images = useMemo<CarouselImage[]>(() => {
    if (screenshots?.length) {
      return screenshots.map(({ full, thumbnail }, index) => ({
        src: full,
        thumbnail,
        alt: t('game.screenshotAlt', { title, index: index + 1 })
      }))
    }

    const artwork: (Omit<CarouselImage, 'src'> & { src?: string })[] = [
      {
        alt: t('game.backgroundAlt', { title }),
        src: background
      },
      {
        alt: t('game.coverAlt', { title }),
        fit: 'contain',
        src: cover
      },
      {
        alt: t('game.logoAlt', { title }),
        fit: 'contain',
        src: logo
      }
    ]
    return artwork.filter(
      (image, index): image is CarouselImage =>
        !!image.src &&
        artwork.findIndex(({ src }) => src === image.src) === index
    )
  }, [screenshots, background, cover, logo, title, t])

  const storeBadge = storeUrl ? (
    <button
      type="button"
      className="gamePage__storeLink"
      title={openStorePage}
      aria-label={openStorePage}
      onClick={() =>
        navigate(`/store-page?store-url=${encodeURIComponent(storeUrl)}`)
      }
    >
      <StoreBadge runner={runner} />
    </button>
  ) : (
    <StoreBadge runner={runner} title={getStoreName(runner)} />
  )

  return (
    <Carousel
      className="gamePage__media"
      images={images}
      label={t('game.screenshots')}
      placeholder={<ZeroIcon role="img" aria-label={t('game.appLogoAlt')} />}
      badge={storeBadge}
    />
  )
}

export default GameMedia
