import {
  ComponentProps,
  CSSProperties,
  memo,
  useContext,
  useEffect,
  useRef,
  useState
} from 'react'

import { GameInfo } from 'common/types'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowUpCircle,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Heart,
  HeartOff,
  List,
  ListX,
  MoreVertical,
  Pencil,
  Play,
  Settings,
  Trash2,
  Users,
  X
} from 'lucide-react'
import { getProgress, getStoreName, sendKill } from 'frontend/helpers'
import { install, launch, updateGame } from 'frontend/helpers/library'
import {
  getImageFormatting,
  isGameHidden,
  isHiddenByDefault
} from 'frontend/helpers/games'
import { useTranslation } from 'react-i18next'
import ContextProvider from 'frontend/state/ContextProvider'
import {
  Badge,
  CachedImage,
  GameActionButton,
  Icon,
  StoreBadge,
  SvgButton,
  Tooltip
} from 'frontend/components/UI'
import ContextMenu, { Item } from '../ContextMenu'

import classNames from 'classnames'
import { CloudSyncStatus } from 'frontend/components/UI/CloudSyncStatus'
import UninstallModal from 'frontend/components/UI/UninstallModal'
import { useProgress } from 'frontend/state/InstallProgress'
import { useGameStatus } from 'frontend/hooks/game'
import { useIsNearViewport } from 'frontend/hooks'
import fallBackImage from 'frontend/assets/fallback_card.png'
import { formatSize } from 'common/format'
import { useDisplayUnits } from 'frontend/state/DisplayUnits'
import useGlobalState from 'frontend/state/GlobalStateV2'
import { openEditGame } from 'frontend/components/UI/EditGameDialog'
import { openInstallGameModal } from 'frontend/state/InstallGameModal'

interface Card {
  hasUpdate: boolean
  isRecent: boolean
  gameInfo: GameInfo
  grid: boolean
  dataTour?: string
}

const STATUSES_ON_CARD = [
  'installing',
  'updating',
  'extracting',
  'repairing',
  'moving',
  'playing',
  'queued',
  'uninstalling',
  'notAvailable',
  'notSupportedGame',
  'syncing-saves',
  'launching',
  'winetricks',
  'redist'
]
const PENDING_STATUSES = ['launching', 'syncing-saves', 'uninstalling']

/**
 * Only holds the place of a game until it gets close to the screen, since the
 * full card needs backend calls, images and a lot of elements.
 */
const GameCard = (props: Card) => {
  const { grid, gameInfo, dataTour } = props
  const wrapperRef = useRef<HTMLDivElement>(null)
  const { isNear, height } = useIsNearViewport(wrapperRef)
  return (
    <div className="gameCardWrapper" ref={wrapperRef}>
      {isNear ? (
        <FullGameCard {...props} />
      ) : (
        <div
          className={classNames(grid ? 'gameCard' : 'gameListItem', {
            installed: gameInfo.is_installed
          })}
          style={{ minHeight: height }}
          data-app-name={gameInfo.app_name}
          data-invisible={true}
          data-tour={dataTour}
        ></div>
      )}
    </div>
  )
}

const FullGameCard = ({
  hasUpdate,
  grid,
  isRecent,
  gameInfo,
  dataTour
}: Card) => {
  const [showUninstallModal, setShowUninstallModal] = useState(false)
  const [isLaunching, setIsLaunching] = useState(false)
  // A cover fetched from the store API to replace a missing/unreachable Steam
  // library image (see handleCoverError).
  const [steamCover, setSteamCover] = useState<string>()
  const triedSteamCover = useRef(false)
  const coverErrorCount = useRef(0)

  const { t } = useTranslation('gamepage')
  const { t: t2 } = useTranslation()

  const navigate = useNavigate()

  const {
    hiddenGames,
    favouriteGames,
    showDialogModal,
    activeController,
    connectivity
  } = useContext(ContextProvider)
  const { openGameSettingsModal, openGameLogsModal, openGameCategoriesModal } =
    useGlobalState.keys(
      'openGameSettingsModal',
      'openGameLogsModal',
      'openGameCategoriesModal'
    )

  const {
    art_logo: logo = undefined,
    app_name: appName,
    runner,
    is_installed: isInstalled,
    install: gameInstallInfo
  } = gameInfo
  const title = gameInfo.overrides?.title || gameInfo.title
  const art_cover = gameInfo.overrides?.art_cover || gameInfo.art_cover
  const cover = gameInfo.overrides?.art_square || gameInfo.art_square

  // Steam's library_600x900 portrait is often missing
  // only after its real CDN URL fails fetch a wiki portrait.
  const handleCoverError = (): void => {
    if (runner !== 'steam' || triedSteamCover.current) return
    coverErrorCount.current += 1
    if (coverErrorCount.current < 2) return
    triedSteamCover.current = true
    if (cover?.startsWith('http')) {
      void window.api.removeImageFromCache(cover)
    }
    window.api
      .getWikiGameInfo(appName, runner)
      .then((info) => {
        // No art anywhere: Zero's card
        setSteamCover(info?.pcgamingwiki?.cover || fallBackImage)
      })
      .catch(() => setSteamCover(fallBackImage))
  }

  // No art anywhere: Zero's card
  const handleCoverGone = (): void => {
    if (runner === 'steam' && steamCover !== fallBackImage) {
      setSteamCover(fallBackImage)
    }
  }

  const isInstallable = gameInfo.installable ?? true

  const itchioStatus = gameInfo.itchio_status
  // Owned games need no tag; only hint when the game is free or not owned.
  const showItchioStatus =
    !!gameInfo.itchio_source &&
    (itchioStatus === 'free' || itchioStatus === 'unowned')
  const itchioLocked = itchioStatus === 'unowned' && !isInstalled

  const progress = useProgress(appName, runner)
  const units = useDisplayUnits((state) => state.units)
  const installSizeBytes = gameInstallInfo?.install_size_bytes
  const size =
    installSizeBytes !== undefined
      ? formatSize(installSizeBytes, units)
      : (gameInstallInfo?.install_size ?? '0')

  const { status, folder, label } = useGameStatus(gameInfo, size)

  const isBrowserGame = gameInfo.install.platform === 'Browser'

  useEffect(() => setIsLaunching(false), [status])

  const handleUpdate = () => {
    if (gameInfo.runner !== 'sideload')
      void updateGame({ appName, runner, gameInfo })
  }

  const itchioBundle = gameInfo.itchio_source === 'bundle'

  function openGameDetails() {
    if (itchioLocked) {
      openItchioLockedModal()
      return
    }
    void navigate(`/gamepage/${runner}/${appName}`, { state: { gameInfo } })
  }

  async function addItchioGameToCatalog() {
    const result = await window.api.itchioAddGameToCatalog(appName)
    if (result.status === 'done') {
      showDialogModal({
        title: t('itchio.catalog.added.title'),
        message: t('itchio.catalog.added.message'),
        buttons: [{ text: t2('box.ok') }]
      })
      return
    }
    showDialogModal({
      title: t('itchio.catalog.failed.title'),
      message: result.error ?? '',
      buttons: [{ text: t2('box.ok') }]
    })
  }

  function openItchioLockedModal() {
    showDialogModal({
      title: t('itchio.locked.title'),
      message: t('itchio.locked.message'),
      buttons: [
        {
          text: t('itchio.locked.add'),
          onClick: () => void addItchioGameToCatalog()
        },
        {
          text: t('itchio.locked.open'),
          onClick: () => {
            if (!gameInfo.store_url) return
            const url = encodeURIComponent(gameInfo.store_url)
            void navigate(`/store-page?store-url=${url}`)
          }
        },
        { text: t2('box.cancel') }
      ]
    })
  }

  const isInstalling = ['installing', 'updating', 'extracting'].includes(status)
  const isUpdating = status === 'updating'
  const isPlaying = status === 'playing'
  const isQueued = status === 'queued'
  const isUninstalling = status === 'uninstalling'
  const notAvailable = status === 'notAvailable'
  const haveStatus = STATUSES_ON_CARD.includes(status)

  // A move fills the cover in like an install does.
  const installingGrayscale =
    isInstalling || status === 'moving'
      ? `${125 - getProgress(progress)}%`
      : '100%'

  const handleRemoveFromQueue = () => {
    window.api.removeFromDMQueue(appName)
  }

  const openInstall = () => {
    if (runner !== 'sideload')
      openInstallGameModal({ appName, runner, gameInfo })
  }

  const play = () => void handlePlay()

  const getAction = (): ComponentProps<typeof GameActionButton> => {
    if (!isInstallable) {
      return {
        action: 'unavailable',
        label: t('label.game.not-installable-game')
      }
    }
    if (status === 'notSupportedGame') {
      return {
        action: 'unavailable',
        label: t('label.game.third-party-game')
      }
    }
    if (isUninstalling) {
      return { action: 'busy', label: t('status.uninstalling') }
    }
    if (isQueued) {
      return {
        action: 'queue',
        label: t('button.queue.remove'),
        onClick: handleRemoveFromQueue
      }
    }
    if (isPlaying) {
      return {
        action: 'stop',
        label: t('label.playing.stop'),
        title: `${t('label.playing.stop')} (${title})`,
        onClick: play
      }
    }
    if (isInstalling) {
      return {
        action: 'cancel',
        label: t('button.cancel'),
        title: `${t('button.cancel')} (${title})`,
        onClick: play
      }
    }
    if (isInstalled) {
      return {
        action: notAvailable ? 'unavailable' : 'play',
        label: notAvailable ? t('status.unavailable') : t('button.play'),
        title: notAvailable
          ? t('status.unavailable')
          : `${t('label.playing.start')} (${title})`,
        disabled:
          isLaunching ||
          ['syncing-saves', 'launching', 'winetricks', 'redist'].includes(
            status
          ),
        onClick: play
      }
    }
    return {
      action: 'install',
      variant: grid ? undefined : 'ghost',
      label: t('button.install'),
      title: `${t('button.install')} (${title})`,
      onClick: openInstall
    }
  }

  const isHiddenGame = isGameHidden(gameInfo, hiddenGames)

  const isFavouriteGame = favouriteGames.list.some(
    (game) => game.appName === appName
  )

  const isSideloaded = runner === 'sideload'

  const getItems = (): Item[] => [
    {
      // remove from install queue
      label: t('button.queue.remove'),
      onclick: handleRemoveFromQueue,
      show: isQueued && !isInstalling,
      icon: <Icon glyph={X} size="md" />
    },
    {
      // stop if running
      label: t('label.playing.stop'),
      onclick: play,
      show: isPlaying,
      icon: <Icon glyph={X} size="md" />
    },
    {
      // launch game
      label: t('label.playing.start'),
      onclick: play,
      show: isInstalled && !isPlaying && !isUpdating && !isQueued,
      icon: <Icon glyph={Play} size="md" />
    },
    {
      // update
      label: t('button.update'),
      onclick: handleUpdate,
      show: hasUpdate && !isUpdating && !isQueued,
      icon: <Icon glyph={ArrowUpCircle} size="md" />
    },
    {
      // install
      label: t('button.install'),
      onclick: openInstall,
      show: !isInstalled && !isQueued && isInstallable,
      icon: <Icon glyph={Download} size="md" />
    },
    {
      // cancel installation/update
      label: t('button.cancel'),
      onclick: play,
      show: isInstalling,
      icon: <Icon glyph={X} size="md" />
    },
    {
      // open the game page
      label: t('button.details'),
      onclick: openGameDetails,
      show: true,
      icon: <Icon glyph={ExternalLink} size="md" />
    },
    {
      // settings
      label: t('submenu.settings'),
      onclick: () => openGameSettingsModal(gameInfo),
      show: isInstalled && !isUninstalling && !isBrowserGame,
      icon: <Icon glyph={Settings} size="md" />
    },
    {
      label: t('submenu.logs'),
      onclick: () => openGameLogsModal(gameInfo),
      show: isInstalled && !isUninstalling && !isBrowserGame,
      icon: <Icon glyph={FileText} size="md" />
    },
    {
      label: isSideloaded ? t('button.sideload.edit') : t('edit-game.title'),
      onclick: () => openEditGame(gameInfo, showDialogModal, t),
      show: true,
      icon: <Icon glyph={Pencil} size="md" />
    },
    {
      // hide
      label: t('button.hide_game'),
      onclick: () => hiddenGames.add(appName, title),
      show: !isHiddenGame,
      icon: <Icon glyph={EyeOff} size="md" />
    },
    {
      // unhide
      label: t('button.unhide_game'),
      onclick: () =>
        hiddenGames.remove(
          appName,
          isHiddenByDefault(gameInfo) ? title : undefined
        ),
      show: isHiddenGame,
      icon: <Icon glyph={Eye} size="md" />
    },
    {
      label: t('button.add_to_favourites'),
      onclick: () => favouriteGames.add(appName, title),
      show: !isFavouriteGame,
      icon: <Icon glyph={Heart} size="md" />
    },
    {
      label: t('submenu.categories'),
      onclick: () => openGameCategoriesModal(gameInfo),
      show: true,
      icon: <Icon glyph={List} size="md" />
    },
    {
      label: t('button.remove_from_favourites'),
      onclick: () => favouriteGames.remove(appName),
      show: isFavouriteGame,
      icon: <Icon glyph={HeartOff} size="md" />
    },
    {
      label: t('button.remove_from_recent'),
      onclick: async () => window.api.removeRecentGame(appName),
      show: isRecent,
      icon: <Icon glyph={ListX} size="md" />
    },
    {
      // uninstall
      label: t('button.uninstall'),
      onclick: () => setShowUninstallModal(true),
      show: isInstalled && !isUpdating && !isPlaying,
      icon: <Icon glyph={Trash2} size="md" />,
      tone: 'danger'
    }
  ]

  const wrapperClasses = classNames(grid ? 'gameCard' : 'gameListItem', {
    installed: isInstalled,
    hidden: isHiddenGame,
    notAvailable,
    gamepad: activeController
  })

  const showStatus = haveStatus && !notAvailable
  const showUpdateButton =
    hasUpdate && !isUpdating && !isQueued && !notAvailable

  return (
    <>
      {showUninstallModal && (
        <UninstallModal
          appName={appName}
          runner={runner}
          isDlc={Boolean(gameInfo.install.is_dlc)}
          onClose={() => setShowUninstallModal(false)}
        />
      )}
      <ContextMenu items={getItems} className="gameCardMenu">
        <div
          className={wrapperClasses}
          data-app-name={appName}
          data-tour={dataTour}
        >
          {showStatus ? (
            <Badge
              variant="success"
              onOverlay
              className={classNames('gameCardStatus', {
                'gameCardStatus--pending': PENDING_STATUSES.includes(status)
              })}
            >
              {label}
            </Badge>
          ) : (
            gameInfo.storeStatus && (
              <Badge
                variant="warning"
                onOverlay
                className="gameCardStatus gameCardStatus--store"
              >
                {gameInfo.storeStatus === 'removed'
                  ? t('status.removed')
                  : t('status.delisted')}
              </Badge>
            )
          )}
          <Link
            to={`/gamepage/${runner}/${appName}`}
            state={{ gameInfo }}
            onClick={(event) => {
              if (!itchioLocked) return
              event.preventDefault()
              openItchioLockedModal()
            }}
            style={
              { '--installing-effect': installingGrayscale } as CSSProperties
            }
          >
            {!(grid && showStatus) && <StoreBadge runner={runner} />}
            {grid && gameInfo.isFamilyShare && (
              <Tooltip content={t('label.steam-family-share')} asChild>
                <span className="family-share-icon">
                  <Users />
                </span>
              </Tooltip>
            )}
            <CachedImage
              src={
                grid
                  ? steamCover || getImageFormatting(cover, runner)
                  : art_cover || getImageFormatting(cover, runner)
              }
              fallback={art_cover}
              className={classNames('gameImg', { installed: isInstalled })}
              alt={title}
              onError={handleCoverError}
              onFinalError={handleCoverGone}
            />
            {grid && logo && runner !== 'nile' && (
              <CachedImage
                alt=""
                src={`${logo}?h=400&resize=1&w=300`}
                className="gameLogo"
              />
            )}
          </Link>
          <div className="gameCardCaption">
            <span className="gameTitle">{title}</span>
            {(itchioBundle || showItchioStatus) && (
              <div className="itchioTags">
                {itchioBundle && (
                  <Badge variant="neutral">{t('itchio.status.bundle')}</Badge>
                )}
                {showItchioStatus && (
                  <Badge
                    variant={itchioStatus === 'unowned' ? 'warning' : 'info'}
                  >
                    {itchioStatus === 'free'
                      ? t('itchio.status.free')
                      : t('itchio.status.unowned')}
                  </Badge>
                )}
              </div>
            )}
            {!grid && <span className="runner">{getStoreName(runner)}</span>}
          </div>
          {grid && !activeController && (
            <CloudSyncStatus gameInfo={gameInfo} className="cloud-sync-icon" />
          )}
          <span className="icons">
            {showUpdateButton && (
              <GameActionButton
                action="update"
                label={t('button.update')}
                title={`${t('button.update')} (${title})`}
                iconOnly
                onClick={handleUpdate}
              />
            )}
            <SvgButton
              title={`${t('submenu.settings')} (${title})`}
              className="settingsIcon"
              onClick={(event) =>
                event.currentTarget.dispatchEvent(
                  new MouseEvent('contextmenu', {
                    bubbles: true,
                    clientX: event.clientX,
                    clientY: event.clientY
                  })
                )
              }
            >
              <Icon glyph={MoreVertical} strokeWidth={2} />
            </SvgButton>
            <GameActionButton iconOnly={grid} {...getAction()} />
          </span>
        </div>
      </ContextMenu>
    </>
  )

  async function handlePlay() {
    if (!isInstalled && gameInfo.runner !== 'sideload') {
      return install({
        gameInfo,
        installPath: folder || 'default',
        isInstalling,
        progress,
        t,
        showDialogModal
      })
    }

    if (isPlaying || isUpdating) {
      return sendKill(appName, runner)
    }

    if (isInstalled) {
      setIsLaunching(true)
      const isOffline = connectivity.status !== 'online'
      const notPlayableOffline = isOffline && !gameInfo.canRunOffline
      try {
        await launch({
          appName,
          t,
          runner,
          hasUpdate,
          showDialogModal,
          notPlayableOffline
        })
      } finally {
        setIsLaunching(false)
      }
    }
    return
  }
}

export default memo(GameCard)
