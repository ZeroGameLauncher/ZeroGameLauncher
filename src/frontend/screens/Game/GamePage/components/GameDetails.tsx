import { useTranslation } from 'react-i18next'
import { GameInfo } from 'common/types'
import { formatRelative } from 'common/format'
import { type DetailItem } from 'frontend/components/UI/layout'
import { usePlaytime } from 'frontend/hooks/game'
import { toIntlLocale } from 'common/utils'
import { useContext } from 'react'
import { DetailList } from 'frontend/components/UI'
import { getPlatformLabel } from 'frontend/components/UI/basics'
import { getReleaseDate } from 'frontend/helpers/games'
import GameContext from '../../GameContext'

function usePlayStats(
  gameInfo: GameInfo,
  achievementPercentage?: number
): DetailItem[] {
  const { t, i18n } = useTranslation('gamepage')
  const { totalPlayed, firstPlayed, lastPlayed } = usePlaytime(gameInfo)
  const locale = toIntlLocale(i18n.language)

  const hours = totalPlayed ? Math.round((totalPlayed / 60) * 10) / 10 : 0
  // NaN when unknown
  const lastPlayedAt = Date.parse(lastPlayed ?? '')
  const firstPlayedAt = Date.parse(firstPlayed ?? '')

  const items: DetailItem[] = [
    {
      label: t('game.totalPlayed'),
      value: t('game.hoursPlayedShort', { hours }),
      title: firstPlayedAt
        ? `${t('game.firstPlayed')}: ${new Intl.DateTimeFormat(locale, {
            dateStyle: 'medium'
          }).format(firstPlayedAt)}`
        : undefined
    },
    {
      label: t('game.lastPlayed'),
      value: lastPlayedAt
        ? formatRelative(lastPlayedAt, locale)
        : t('game.neverPlayed'),
      title: lastPlayedAt
        ? new Intl.DateTimeFormat(locale, {
            dateStyle: 'medium',
            timeStyle: 'short'
          }).format(lastPlayedAt)
        : undefined
    }
  ]

  if (achievementPercentage !== undefined) {
    items.push({
      label: t('game.achievements'),
      value: new Intl.NumberFormat(locale, { style: 'percent' }).format(
        achievementPercentage / 100
      )
    })
  }

  return items
}

interface GameDetailsProps {
  gameInfo: GameInfo
  showPlayStats: boolean
  achievementPercentage?: number
}

const GameDetails = ({
  gameInfo,
  showPlayStats,
  achievementPercentage
}: GameDetailsProps) => {
  const { t, i18n } = useTranslation('gamepage')
  const playStats = usePlayStats(gameInfo, achievementPercentage)
  const { gameExtraInfo, wikiInfo, is } = useContext(GameContext)

  const releaseDate = getReleaseDate(
    wikiInfo?.pcgamingwiki?.releaseDate,
    gameExtraInfo?.releaseDate,
    is,
    toIntlLocale(i18n.language)
  )
  const installPlatform = gameInfo.install.platform

  const items: DetailItem[] = []

  if (gameInfo.developer) {
    items.push({
      label: t('info.developer'),
      value: gameInfo.developer
    })
  }

  if (releaseDate) {
    items.push({
      label: t('label.releaseDate'),
      value: releaseDate
    })
  }

  if (gameInfo.is_installed && installPlatform) {
    items.push({
      label: t('info.installedPlatform'),
      value: getPlatformLabel(installPlatform)
    })
  }

  if (showPlayStats) {
    items.push(...playStats)
  }

  return (
    <section className="gamePage__infoColumn">
      <h3 className="gamePage__infoTitle">{t('game.detailsSection')}</h3>
      <DetailList items={items} />
    </section>
  )
}

export default GameDetails
