import React, {
  MouseEventHandler,
  ReactNode,
  useContext,
  useEffect,
  useRef,
  useState
} from 'react'
import { NavLink, Link, useLocation } from 'react-router-dom'
import {
  CircleArrowUp,
  Download,
  Power,
  Gamepad2,
  Settings as SettingsIcon,
  Store,
  Wine,
  Tag,
  Pin,
  PinOff
} from 'lucide-react'
import { getGameInfo, handleQuit } from 'frontend/helpers'
import { pressable } from 'frontend/helpers/pressable'
import { useNewFreeGames } from 'frontend/state/FreeGames'
import { useProgress, useInstallProgress } from 'frontend/state/InstallProgress'
import type {
  AppUpdate,
  DownloadManagerState,
  Runner,
  DMQueueElement
} from 'common/types'
import { commit } from 'common/build'
import { EOS_OVERLAY, REPO_URL } from 'common/utils'
import { Icon, Link as ExternalLink } from 'frontend/components/UI/basics'
import { Modal, ModalContent, ModalHeader } from 'frontend/components/UI/Modal'
import { ProgressBar } from 'frontend/components/UI/UpdateComponent'
import Button from 'frontend/components/UI/Button'
import { RemoteHtml } from 'frontend/components/UI/RemoteHtml'
import {
  TourButton,
  SIDEBAR_TOUR_ID,
  SidebarTour,
  useIsTourActive
} from 'frontend/components/Tour'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import ZeroIcon from 'frontend/components/UI/ZeroIcon'
import ContextProvider from 'frontend/state/ContextProvider'
import { WebviewTag } from 'electron'

interface SidebarItemProps {
  label: string
  url: string
  icon?: ReactNode
  badge?: ReactNode
  isActiveFallback?: boolean
  onClick?: MouseEventHandler
  dataTour?: string
}

function SidebarItem({
  icon,
  label,
  badge,
  url,
  isActiveFallback = false,
  onClick,
  dataTour
}: SidebarItemProps) {
  return (
    <NavLink
      className={({ isActive }) =>
        classNames('Sidebar__item', { active: isActive || isActiveFallback })
      }
      to={url}
      onClick={onClick}
      data-tour={dataTour}
    >
      {icon && <div className="Sidebar__itemIcon">{icon}</div>}
      <span>{label}</span>
      {badge !== undefined && (
        <span className="Sidebar__itemBadge">{badge}</span>
      )}
    </NavLink>
  )
}

type Props = {
  appName: string
  runner: Runner
  state?: DownloadManagerState
  /** A game being moved, not a download-queue entry. */
  moving?: boolean
}

const CurrentDownload = React.memo(function CurrentDownload({
  appName,
  runner,
  state,
  moving = false
}: Props) {
  const progress = useProgress(appName, runner)
  const liveProgress = useInstallProgress((s) => s[`${appName}_${runner}`])
  const isPaused = state ? ['idle', 'paused'].includes(state) : false
  const hasStarted =
    Boolean(liveProgress?.downSpeed) || Boolean(liveProgress?.percent)
  const isPreparing = !isPaused && !hasStarted
  const [gameTitle, setGameTitle] = useState('')
  const { libraryStatus } = useContext(ContextProvider)
  const { t } = useTranslation()

  useEffect(() => {
    // Not a game of the library
    if (appName === EOS_OVERLAY) return setGameTitle('EOS Overlay')
    void getGameInfo(appName, runner).then((info) =>
      setGameTitle(info?.title ?? '')
    )
  }, [appName])

  function getStatus() {
    if (isPaused) {
      return t('queue.label.paused')
    }
    if (isPreparing) {
      return t('status.preparing')
    }
    if (moving) {
      return t('gamepage:status.moving-short')
    }
    return progress.percent && progress.percent > 98
      ? t('status.processing')
      : t('status.installing')
  }

  if (!libraryStatus.length) {
    return null
  }

  return (
    <Link
      to={moving ? `/gamepage/${runner}/${appName}` : `/download-manager`}
      className="currentDownload"
    >
      <span className="statusIcon" title={`${getStatus()} - ${gameTitle}`}>
        <Icon glyph={Download} size="xl" />
        <span className="statusIcon__percent">
          {Math.round(progress.percent ?? 0)}%
        </span>
      </span>

      <div className="full-size">
        <span className="gameTitle">{gameTitle}</span>
        <span className="downloadStatus">{getStatus()}</span>
        <ProgressBar
          tone={isPreparing || isPaused ? 'warning' : 'success'}
          showValue
          value={isPreparing ? undefined : progress.percent}
          label={getStatus()}
        />
      </div>
    </Link>
  )
})

function useAppUpdate() {
  const [update, setUpdate] = useState<AppUpdate>()

  useEffect(() => {
    void window.api.getAppUpdate().then(setUpdate)
    return window.api.onAppUpdate((e, changed) => setUpdate(changed))
  }, [])

  return update
}

/** What a click on the update does next, or what it is doing */
const useUpdateLabel = (status?: AppUpdate['status']) => {
  const { t } = useTranslation()
  if (status === 'current') return t('app-update.up-to-date')
  if (status === 'available') return t('app-update.available')
  if (status === 'downloading') return t('app-update.downloading')
  if (status === 'ready') return t('app-update.restart')
  return ''
}

const versionName = (version = '', commit = '') =>
  [version, commit && `(${commit})`].filter(Boolean).join(' ')

export function VersionModal({
  version,
  onClose
}: {
  version: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const update = useAppUpdate()
  const label = useUpdateLabel(update?.status)
  // Undefined until the check has ended
  const [isChecked, setIsChecked] = useState<boolean>()

  useEffect(() => {
    void window.api.checkForAppUpdate().then(setIsChecked)
  }, [])

  const isNewer = !!update && update.status !== 'current'
  const newVersion = versionName(update?.version, update?.commit)

  return (
    <div className="versionModal">
      <Modal onClose={onClose} showCloseButton={true}>
        <ModalHeader>Zero {versionName(version, commit)}</ModalHeader>
        <ModalContent>
          <p role="status">
            {isNewer
              ? t('app-update.new-version')
              : isChecked === undefined
                ? t('app-update.checking')
                : isChecked
                  ? t('app-update.up-to-date')
                  : t('app-update.unknown')}
          </p>
          {isNewer && (
            <>
              {newVersion && <h3>Zero {newVersion}</h3>}
              {update.changes && (
                <div className="changelogModalContent">
                  <RemoteHtml html={update.changes} />
                </div>
              )}
              <Button
                disabled={update.status === 'downloading'}
                onClick={() => window.api.installAppUpdate()}
              >
                {label}
                {update.status === 'downloading' && ` ${update.percent}%`}
              </Button>
            </>
          )}
          <ExternalLink href={`${REPO_URL}#update`}>
            {t('app-update.manual')}
          </ExternalLink>
          <ExternalLink href={`${REPO_URL}/releases/tag/v${version}`}>
            {t('changelog.view_full')}
          </ExternalLink>
        </ModalContent>
      </Modal>
    </div>
  )
}

const storage = window.localStorage
const lastVersion = storage.getItem('last_version')?.replaceAll('"', '')

const AppVersion = React.memo(function AppVersion() {
  const { t } = useTranslation()
  const [appVersion, setAppVersion] = useState('')
  const update = useAppUpdate()
  const label = useUpdateLabel(update?.status)
  // Undefined until it was opened or closed by hand
  const [isOpen, setIsOpen] = useState<boolean>()

  const { hideChangelogsOnStartup, lastChangelogShown, setLastChangelogShown } =
    useContext(ContextProvider)

  useEffect(() => {
    void window.api.getAppVersion().then((version) => {
      // Only an update has news, a new copy of Zero does not
      if (!lastVersion) setLastChangelogShown(version)
      storage.setItem('last_version', JSON.stringify(version))
      setAppVersion(version)
    })
  }, [])

  const isNewVersion =
    !!appVersion &&
    !hideChangelogsOnStartup &&
    appVersion !== lastChangelogShown

  return (
    <div data-tour="sidebar-version">
      {(isOpen ?? isNewVersion) && (
        <VersionModal
          version={appVersion}
          onClose={() => {
            setIsOpen(false)
            setLastChangelogShown(appVersion)
          }}
        />
      )}
      {update && (
        <span
          className={classNames('appVersion', 'appVersion__update', {
            'appVersion__update--new': update.status !== 'current'
          })}
          title={t('app-update.check')}
          {...pressable(() => setIsOpen(true))}
        >
          {label}
          {update.status === 'downloading' && ` ${update.percent}%`}
          {update.status !== 'current' && update.version && (
            <span>{versionName(update.version, update.commit)}</span>
          )}
        </span>
      )}
      <div className="appVersionWrapper">
        <span
          className="appVersion"
          title={t('app-update.check')}
          {...pressable(() => setIsOpen(true))}
        >
          <span className="appVersion__title">
            <span>{t('info.app.version')}: </span>
          </span>
          <strong>{appVersion}</strong>
          {commit && <span>({commit})</span>}
        </span>
        <TourButton tourId={SIDEBAR_TOUR_ID} className="sidebar-tour-button" />
      </div>
    </div>
  )
})

/** Shown while there is a newer Zero: a click gets it, another one restarts */
function UpdateButton() {
  const update = useAppUpdate()
  const label = useUpdateLabel(update?.status)

  if (!update || update.status === 'current') return null
  const { status, percent } = update

  return (
    <button
      className="Sidebar__item"
      disabled={status === 'downloading'}
      onClick={() => window.api.installAppUpdate()}
    >
      <div className="Sidebar__itemIcon">
        <Icon glyph={CircleArrowUp} />
      </div>
      <span>{label}</span>
      <span className="Sidebar__itemBadge">
        {status === 'downloading' ? `${percent}%` : '!'}
      </span>
    </button>
  )
}

function QuitButton() {
  const { t } = useTranslation()
  const { showDialogModal } = useContext(ContextProvider)

  const handleQuitButton = () => {
    showDialogModal({
      title: t('userselector.quit'),
      message: t('userselector.quitMessage'),
      buttons: [
        {
          text: t('userselector.quit'),
          onClick: handleQuit
        },
        {
          text: t('button.cancel')
        }
      ]
    })
  }

  return (
    <button className="Sidebar__item" onClick={handleQuitButton}>
      <div className="Sidebar__itemIcon">
        <Power size={20} strokeWidth={1.75} aria-hidden />
      </div>
      <span>{t('userselector.quit')}</span>
    </button>
  )
}

function SidebarLinks() {
  const { t } = useTranslation()
  const location = useLocation() as { pathname: string }

  const {
    amazon,
    epic,
    gog,
    zoom,
    itchio,
    humbleBundle,
    platform,
    disableDiscounts,
    refreshLibrary,
    libraryStatus
  } = useContext(ContextProvider)

  const newFreeGames = useNewFreeGames(!disableDiscounts)
  const activeDownloads = libraryStatus.filter(
    (st) => st.status === 'installing' || st.status === 'queued'
  ).length

  const isSettings = location.pathname.includes('settings')
  const isWin = platform === 'win32'

  function handleRefresh() {
    localStorage.setItem('scrollPosition', '0')

    const shouldRefresh =
      (epic.username && !epic.library.length) ||
      (gog.username && !gog.library.length) ||
      (amazon.user_id && !amazon.library.length) ||
      (zoom.username && !zoom.library.length) ||
      (itchio.username && !itchio.library.length) ||
      (humbleBundle.email && !humbleBundle.library.length)
    if (shouldRefresh) void refreshLibrary({ runInBackground: true })
  }

  return (
    <div className="SidebarLinks Sidebar__section scrollbar--none">
      <div className="Sidebar__sectionLabel" data-tour="sidebar-general-label">
        {t('General')}
      </div>
      <SidebarItem
        isActiveFallback={location.pathname.includes('gamepage')}
        url="/"
        icon={<Icon glyph={Gamepad2} />}
        label={t('Library')}
        onClick={handleRefresh}
        dataTour="sidebar-library"
      />

      <SidebarItem
        isActiveFallback={
          location.pathname.includes('store') ||
          location.pathname.includes('login')
        }
        url="/login"
        icon={<Icon glyph={Store} />}
        label={t('stores')}
        dataTour="sidebar-stores"
      />
      {!disableDiscounts && (
        <SidebarItem
          url="/discounts"
          icon={<Icon glyph={Tag} />}
          label={t('discounts.sidebar')}
          badge={newFreeGames || undefined}
        />
      )}

      <SidebarItem
        url="/download-manager"
        icon={<Icon glyph={Download} />}
        label={t('download-manager.link')}
        badge={activeDownloads > 0 ? activeDownloads : undefined}
      />

      {!isWin && (
        <SidebarItem
          url="/wine-manager"
          icon={<Icon glyph={Wine} />}
          label={t('wine.manager.link')}
        />
      )}

      <SidebarItem
        isActiveFallback={isSettings}
        icon={<Icon glyph={SettingsIcon} />}
        label={t('Settings')}
        url="/settings/general"
      />

      <UpdateButton />
      <QuitButton />
    </div>
  )
}

const defaultWidth = 240
const minWidth = 160
const maxWidth = 400

const storedWidth = () => {
  const width = Number(localStorage.getItem('sidebar-width'))
  return width >= minWidth ? width : defaultWidth
}

export default React.memo(function Sidebar() {
  const { t } = useTranslation()
  const [isPinned, setIsPinned] = useState(
    () => localStorage.getItem('sidebar-pinned') === 'true'
  )
  const [width, setWidth] = useState(storedWidth)
  const [isHovered, setIsHovered] = useState(false)
  // Leaving it for a moment does not close it
  const closeTimer = useRef<ReturnType<typeof setTimeout>>()
  const [isFocused, setIsFocused] = useState(false)
  const [isResizing, setIsResizing] = useState(false)
  const isTourActive = useIsTourActive(SIDEBAR_TOUR_ID)
  const [currentDMElement, setCurrentDMElement] = useState<DMQueueElement>()
  const [dmState, setDmState] = useState<DownloadManagerState>('idle')

  const { pathname } = useLocation()

  // Only the icons take up space. The labels open over the page while the
  // sidebar is used with the mouse, the keyboard or a controller. Pinned, it
  // stays open next to the page.
  const isOpen =
    isPinned || isHovered || isFocused || isResizing || isTourActive

  const togglePin = () => {
    localStorage.setItem('sidebar-pinned', String(!isPinned))
    setIsPinned(!isPinned)
  }
  const pinLabel = isPinned ? t('sidebar.unpin') : t('sidebar.pin')

  // The focus stays on the link that was used, the page should be visible then
  useEffect(() => setIsFocused(false), [pathname])

  // A Steam move reports progress but is not in the download queue; show it in
  // the same spot when nothing is downloading.
  const { libraryStatus } = useContext(ContextProvider)
  const movingGame = libraryStatus.find(
    (game) => game.status === 'moving' && game.runner === 'steam'
  )

  useEffect(() => {
    window.api
      .getDMQueueInformation()
      .then(({ elements, state }) => {
        setCurrentDMElement(elements[0])
        setDmState(state)
      })
      .catch((error) => {
        console.error('Failed to get DM queue information:', error)
      })

    return window.api.handleDMQueueInformation((e, elements, state) => {
      setCurrentDMElement(elements[0])
      setDmState(state)
    })
  }, [])

  const handleDragStart = () => {
    const isRTL = document.getElementById('app')?.classList.contains('isRTL')
    // Otherwise it takes the mouse events
    const webview = document.querySelector<WebviewTag>('webview')
    if (webview) webview.style.pointerEvents = 'none'
    setIsResizing(true)

    let newWidth = width
    const onMouseMove = ({ clientX }: MouseEvent) => {
      const position = isRTL ? window.innerWidth - clientX : clientX
      newWidth = Math.min(Math.max(position, minWidth), maxWidth)
      setWidth(newWidth)
    }
    const finishDrag = () => {
      document.body.removeEventListener('mousemove', onMouseMove)
      document.body.removeEventListener('mouseup', finishDrag)
      document.body.removeEventListener('mouseleave', finishDrag)
      localStorage.setItem('sidebar-width', newWidth.toString())
      if (webview) webview.style.pointerEvents = 'auto'
      setIsResizing(false)
    }
    document.body.addEventListener('mousemove', onMouseMove)
    document.body.addEventListener('mouseup', finishDrag)
    document.body.addEventListener('mouseleave', finishDrag)
  }

  return (
    <div
      className={classNames('SidebarRail', { pinned: isPinned })}
      style={{ '--sidebar-width': `${width}px` } as React.CSSProperties}
    >
      <aside
        className={classNames('Sidebar', isOpen ? 'open' : 'collapsed')}
        // The checks leave out the windows that open from here, like the changelog
        onMouseEnter={({ currentTarget }) => {
          clearTimeout(closeTimer.current)
          setIsHovered(currentTarget.matches(':hover'))
        }}
        onMouseLeave={() => {
          clearTimeout(closeTimer.current)
          closeTimer.current = setTimeout(() => setIsHovered(false), 400)
        }}
        onFocus={({ target, currentTarget }) => {
          // Not after a click, or it would stay open
          const isInside = currentTarget.contains(target)
          if (isInside && target.matches(':focus-visible')) setIsFocused(true)
        }}
        onBlur={({ currentTarget, relatedTarget }) => {
          if (!currentTarget.contains(relatedTarget)) setIsFocused(false)
        }}
      >
        <div className="Sidebar__brand" data-tour="sidebar-brand">
          <ZeroIcon className="zeroIcon" />
          {isOpen && (
            <button
              type="button"
              className="Sidebar__pin"
              onClick={togglePin}
              title={pinLabel}
              aria-label={pinLabel}
              aria-pressed={isPinned}
            >
              <Icon glyph={isPinned ? PinOff : Pin} />
            </button>
          )}
        </div>
        <SidebarLinks />
        <div className="currentDownloads">
          {currentDMElement && (
            <CurrentDownload
              key={currentDMElement.params.appName}
              appName={currentDMElement.params.appName}
              runner={currentDMElement.params.runner}
              state={dmState}
            />
          )}
          {!currentDMElement && movingGame?.runner && (
            <CurrentDownload
              key={`moving-${movingGame.appName}`}
              appName={movingGame.appName}
              runner={movingGame.runner}
              moving
            />
          )}
        </div>
        <AppVersion />
        <div className="resizer" onMouseDown={handleDragStart} />
        <SidebarTour isCollapsed={!isOpen} />
      </aside>
    </div>
  )
})
