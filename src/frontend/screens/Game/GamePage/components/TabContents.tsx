import {
  Flag,
  ListChecks,
  Trophy,
  CircleCheck,
  CircleHelp,
  CircleSlash,
  TriangleAlert,
  Wine,
  type LucideIcon,
  Ban,
  ExternalLink,
  ShoppingCart,
  CloudDownload,
  HardDrive,
  Package,
  Gauge
} from 'lucide-react'
import { StatCard, type DetailItem } from 'frontend/components/UI/layout'
import { GameAchievement, GameInfo } from 'common/types'
import { useMemo, useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createNewWindow, size } from 'frontend/helpers'
import {
  DetailList,
  Panel,
  CachedImage,
  Icon,
  Button
} from 'frontend/components/UI'
import GameContext from 'frontend/screens/Game/GameContext'
import { NavLink, useNavigate } from 'react-router-dom'
import { SteamDLCInfo } from 'common/types/steam'
import ContextProvider from 'frontend/state/ContextProvider'
import useGlobalState from 'frontend/state/GlobalStateV2'
import { ScoreValue } from 'frontend/components/UI/basics'

interface AchievementsProps {
  achievements: GameAchievement[]
}

const rarityFormatter = new Intl.NumberFormat(undefined, {
  style: 'percent',
  maximumFractionDigits: 2
})

export const Achievements = ({ achievements }: AchievementsProps) => {
  const { t } = useTranslation('gamepage')
  const sortedAchievements = useMemo(() => {
    const unlocked = achievements
      .filter((x) => x.date_unlocked !== null)
      .sort(
        (a, b) =>
          new Date(b.date_unlocked || '').getTime() -
          new Date(a.date_unlocked || '').getTime()
      )
    const locked = achievements
      .filter((x) => x.date_unlocked === null)
      .sort((a, b) => b.rarity - a.rarity)

    return [...unlocked, ...locked]
  }, [achievements])

  return (
    <div className="achievement-container">
      {sortedAchievements.map((x: GameAchievement) => {
        const isHiddenAchievement = !x.date_unlocked && !x.visible
        const name = isHiddenAchievement ? t('game.hiddenAchievement') : x.name
        return (
          <div
            className={`achievement-item ${x.date_unlocked ? 'unlocked' : 'locked'} ${isHiddenAchievement ? 'hidden-achievement' : ''}`}
            key={x.achievement_id}
          >
            <div className={`achievement-icon rarity-${x.rarity_level_slug}`}>
              <img
                src={
                  x.date_unlocked ? x.image_url_unlocked : x.image_url_locked
                }
                alt={name}
                loading="lazy"
              />
            </div>
            <div className="achievement-text">
              <span className="achievement-title">{name}</span>
              <span className="achievement-desc">
                {isHiddenAchievement ? '' : x.description}
              </span>
              <span className="achievement-rarity">
                {x.rarity_level_description} ·{' '}
                {rarityFormatter.format(x.rarity / 100)}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

interface CompatibilityInfoProps {
  gameInfo: GameInfo
}

const STEAM_DECK_LEVELS: { glyph: LucideIcon; color: string }[] = [
  { glyph: CircleHelp, color: '#a0a5a8' },
  { glyph: CircleSlash, color: '#a0a5a8' },
  { glyph: TriangleAlert, color: '#ffc82c' },
  { glyph: CircleCheck, color: '#58be42' }
]

export const CompatibilityInfo = ({ gameInfo }: CompatibilityInfoProps) => {
  const { t } = useTranslation('gamepage')
  const { wikiInfo } = useContext(GameContext)

  const steamInfo = wikiInfo?.steamInfo

  if (!steamInfo) {
    return null
  }

  const steamDeck = steamInfo.steamDeckCatagory
  const items: DetailItem[] = []

  if (steamInfo.compatibilityLevel) {
    const steamID =
      wikiInfo?.pcgamingwiki?.steamID || wikiInfo?.gamesdb?.steamID
    const protonDBurl = steamID
      ? `https://www.protondb.com/app/${steamID}`
      : `https://www.protondb.com/search?q=${encodeURIComponent(gameInfo.title)}`

    items.push({
      glyph: Wine,
      label: t('info.protondb-compatibility-info'),
      value:
        steamInfo.compatibilityLevel.charAt(0).toUpperCase() +
        steamInfo.compatibilityLevel.slice(1),
      title: t('info.clickToOpen'),
      onClick: () => createNewWindow(protonDBurl)
    })
  }

  if (typeof steamDeck === 'number') {
    const level = STEAM_DECK_LEVELS[steamDeck] ?? STEAM_DECK_LEVELS[0]
    const labels = [
      t('info.steamdeck.unknown'),
      t('info.steamdeck.unsupported'),
      t('info.steamdeck.playable'),
      t('info.steamdeck.verified')
    ]

    items.push({
      glyph: level.glyph,
      label: t('info.steamdeck-compatibility-info'),
      value: (
        <span style={{ color: level.color }}>
          {labels[steamDeck] ?? labels[0]}
        </span>
      )
    })
  }

  if (!items.length) {
    return null
  }

  return (
    <Panel tone="glass">
      <DetailList items={items} />
    </Panel>
  )
}

interface DlcListProps {
  dlcs: SteamDLCInfo[]
  onChange: () => Promise<void>
}

export const DlcList = ({ dlcs, onChange }: DlcListProps) => {
  const { t } = useTranslation('gamepage')
  const navigate = useNavigate()
  const [busy, setBusy] = useState<Set<string>>(new Set())

  const dlcStorePage = (storeUrl: string) =>
    `/store-page?store-url=${encodeURIComponent(storeUrl)}`

  const onStatusClick = async (dlc: SteamDLCInfo) => {
    if (!dlc.owned) {
      navigate(dlcStorePage(dlc.storeUrl))
      return
    }
    if (busy.has(dlc.appId)) {
      return
    }
    setBusy((prev) => new Set(prev).add(dlc.appId))
    try {
      await window.api.setSteamDlcEnabled(dlc.appId, dlc.disabled)
      await onChange()
    } catch (error) {
      window.api.logError(`Failed to toggle Steam DLC: ${String(error)}`)
    } finally {
      setBusy((prev) => {
        const next = new Set(prev)
        next.delete(dlc.appId)
        return next
      })
    }
  }

  // Resolve a DLC's state to an icon
  const statusFor = (dlc: SteamDLCInfo) => {
    if (!dlc.owned) {
      return {
        className: 'notBought',
        icon: <ShoppingCart />,
        label: t('info.dlc.notBought')
      }
    }
    if (dlc.disabled) {
      return {
        className: 'notInstalled',
        icon: <Ban />,
        label: t('info.dlc.disabled')
      }
    }
    return {
      className: 'installed',
      icon: <CircleCheck />,
      label: t('info.dlc.enabled')
    }
  }

  return (
    <div className="steamDlcInfo">
      <ul className="steamDlcList">
        {dlcs.map((dlc) => {
          const status = statusFor(dlc)
          return (
            <li key={dlc.appId} className="steamDlcRow">
              <CachedImage
                className="steamDlcImage"
                src={dlc.imageUrl}
                fallback={dlc.imageFallbackUrl}
              />
              <span className="steamDlcTitle">{dlc.title}</span>
              <button
                type="button"
                className={`steamDlcStatus ${status.className}`}
                onClick={() => onStatusClick(dlc)}
                disabled={busy.has(dlc.appId)}
                title={status.label}
                aria-label={status.label}
              >
                {status.icon}
              </button>
              <NavLink
                className="steamDlcStoreBtn"
                to={dlcStorePage(dlc.storeUrl)}
                title={t('button.steamStore')}
                aria-label={t('button.steamStore')}
              >
                <ExternalLink />
              </NavLink>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

interface DownloadSizeInfoProps {
  gameInfo: GameInfo
}

export const DownloadSizeInfo = ({ gameInfo }: DownloadSizeInfoProps) => {
  const { t } = useTranslation('gamepage')
  const { gameInstallInfo, runner } = useContext(GameContext)
  const { connectivity } = useContext(ContextProvider)

  if (
    connectivity.status !== 'online' ||
    gameInfo.is_installed ||
    runner === 'sideload'
  ) {
    return null
  }

  if (gameInfo.thirdPartyManagedApp) {
    return (
      <div>
        <DetailList
          items={[
            {
              glyph: Package,
              label: t('info.third-party-app'),
              value: gameInfo.isEAManaged
                ? 'EA app'
                : gameInfo.thirdPartyManagedApp
            }
          ]}
        />
      </div>
    )
  }

  const downloadSize = gameInstallInfo?.manifest?.download_size
  const installSize = gameInstallInfo?.manifest?.disk_size

  const items: DetailItem[] = [
    {
      glyph: CloudDownload,
      label: t('game.downloadSize'),
      value: downloadSize
        ? size(Number(downloadSize))
        : `${t('game.getting-download-size')}...`
    },
    {
      glyph: HardDrive,
      label: t('game.installSize'),
      value: installSize
        ? size(Number(installSize))
        : `${t('game.getting-install-size')}...`
    }
  ]

  return (
    <div>
      <DetailList items={items} columns={2} />
    </div>
  )
}

export const HLTB = () => {
  const { t } = useTranslation('gamepage')
  const info = useContext(GameContext).wikiInfo?.howlongtobeat
  if (!info) return null

  const { completionist, mainExtra, mainStory, gameWebLink } = info
  const card = (glyph: LucideIcon, label: string, hours: number) => (
    <StatCard
      glyph={glyph}
      label={label}
      value={`${hours} ${t('hours')}`}
      onClick={gameWebLink ? () => createNewWindow(gameWebLink) : undefined}
    />
  )

  return (
    <Panel tone="glass">
      <h3 className="extraTab__title">
        <Icon glyph={Gauge} size="sm" />
        {t('howLongToBeat')}
      </h3>
      <div className="howLongToBeat">
        {card(Flag, t('how-long-to-beat.main-story'), mainStory)}
        {card(ListChecks, t('how-long-to-beat.main-plus-extras'), mainExtra)}
        {card(Trophy, t('how-long-to-beat.completionist'), completionist)}
      </div>
    </Panel>
  )
}

interface ReportIssueProps {
  gameInfo: GameInfo
}

export const ReportIssue = ({ gameInfo }: ReportIssueProps) => {
  const { t } = useTranslation('gamepage')
  const { openGameSettingsModal } = useGlobalState.keys('openGameSettingsModal')

  if (!gameInfo.is_installed || gameInfo.install.platform === 'Browser') {
    return null
  }

  return (
    <Button
      variant="ghost"
      className="reportProblem"
      onClick={() => openGameSettingsModal(gameInfo, 'log')}
      icon={<Icon glyph={TriangleAlert} size="md" />}
    >
      {t('report_problem')}
    </Button>
  )
}

interface ScoresProps {
  gameInfo: GameInfo
}

export const Scores = ({ gameInfo }: ScoresProps) => {
  const { t } = useTranslation('gamepage')
  const { wikiInfo, gameExtraInfo, runner, is } = useContext(GameContext)

  const pcgamingwiki = wikiInfo?.pcgamingwiki
  const applegamingwiki = wikiInfo?.applegamingwiki

  const {
    metacritic: wikiMetacritic,
    opencritic: wikiOpenCritic,
    igdb
  } = pcgamingwiki ?? {}
  // Providers resolved outside PCGamingWiki win over whatever came from its
  // wikitext, which has been unreliable since the 2026 server migration.
  const metacritic = wikiInfo?.scores?.metacritic ?? wikiMetacritic
  const opencritic = wikiInfo?.scores?.opencritic ?? wikiOpenCritic
  const metacriticScore = metacritic?.score || gameExtraInfo?.score

  const title = gameInfo.overrides?.title || gameInfo.title
  const clickToOpen = t('info.clickToOpen')

  const query = encodeURIComponent(title)
  // The page of the game, or a search for it
  const row = (
    label: string,
    value: string | undefined,
    page: string | undefined,
    search: string
  ): DetailItem[] =>
    value
      ? [
          {
            label,
            value: <ScoreValue value={value} />,
            title: clickToOpen,
            onClick: () => createNewWindow(page ?? search)
          }
        ]
      : []
  const page = (site: string, id: string | undefined) =>
    id ? `https://${site}/${id}` : undefined

  const items = [
    ...row(
      'Open Critic',
      opencritic?.score,
      page('opencritic.com/game', opencritic?.urlid),
      `https://opencritic.com/search?criteria=${query}`
    ),
    ...row(
      'MetaCritic',
      metacriticScore,
      page('www.metacritic.com/game/pc', metacritic?.urlid),
      `https://www.metacritic.com/search/all/${query}/results`
    ),
    ...row(
      'IGDB',
      igdb?.score,
      page('www.igdb.com/games', igdb?.urlid),
      `https://www.igdb.com/search?type=1&q=${query}`
    ),
    ...row(
      'AppleGamingWiki',
      applegamingwiki?.crossoverRating,
      page(
        'www.codeweavers.com/compatibility/crossover',
        applegamingwiki?.crossoverLink
      ),
      `https://www.codeweavers.com/compatibility?name=${query}&search=app#results`
    )
  ]

  const notAvailable = t('info.scoreNotAvailable')
  const emptyItems: DetailItem[] = [
    { label: 'Open Critic', value: notAvailable },
    { label: 'MetaCritic', value: notAvailable }
  ]
  if (is.mac && runner !== 'steam') {
    emptyItems.push({ label: 'AppleGamingWiki', value: notAvailable })
  }

  return (
    <section className="gameScores gamePage__infoColumn">
      <h3 className="gamePage__infoTitle">{t('info.game-scores')}</h3>
      <DetailList items={items.length ? items : emptyItems} />
    </section>
  )
}
