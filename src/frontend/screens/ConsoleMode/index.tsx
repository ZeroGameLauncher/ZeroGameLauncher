import './index.scss'

import {
  memo,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject
} from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import {
  BatteryCharging,
  BatteryFull,
  BatteryLow,
  BatteryMedium
} from 'lucide-react'

import type { GameInfo, Runner, Status } from 'common/types'
import ZeroIcon from 'frontend/components/UI/ZeroIcon'
import { ButtonGlyph, CachedImage, Icon } from 'frontend/components/UI'
import { getProgress, sendKill, shortStoreNames } from 'frontend/helpers'
import { timestampStore } from 'frontend/helpers/electronStores'
import {
  getImageFormatting,
  getLogo,
  isGameHidden,
  showsLogo
} from 'frontend/helpers/games'
import { updateGame } from 'frontend/helpers/library'
import { useProgress } from 'frontend/state/InstallProgress'
import { useGameStatus } from 'frontend/hooks/game'
import { useControllerBattery } from 'frontend/hooks'
import ContextProvider from 'frontend/state/ContextProvider'

import {
  BTN_L1,
  BTN_L2,
  BTN_L3,
  BTN_R1,
  BTN_R2,
  BTN_R3,
  BTN_SELECT,
  BTN_Y,
  type ControllerLayout
} from './controller'
import {
  isGamepadButtonHeld,
  useColumnCount,
  useEscapeHold,
  useGamepadButtonPress,
  useGamepadButtonRepeat,
  useGamepadInfo,
  useHold,
  useQuitCombo
} from './hooks'
import {
  BackHint,
  ConfirmDialog,
  InstallOverlay,
  LaunchOverlay
} from './overlays'

const SORT_MODES = ['last_played', 'alpha_asc', 'alpha_desc'] as const
const SORT_KEY = 'consoleSort'
const HIDE_BAR_KEY = 'consoleBarHidden'

// Statuses that we surface as an overlay on the card. Anything outside this set
// (e.g. `installed`, `notInstalled`, `done`) is treated as idle.
const ACTIVE_STATUSES = new Set<Status>([
  'installing',
  'updating',
  'queued',
  'launching',
  'playing',
  'uninstalling',
  'moving',
  'repairing',
  'syncing-saves',
  'extracting',
  'redist',
  'winetricks'
])

interface CardProps {
  game: GameInfo
  index: number
  cards: RefObject<Array<HTMLButtonElement | null>>
  focused: boolean
  needsUpdate: boolean
  onFocus: (index: number) => void
  onActivate: (game: GameInfo) => void
}

const ConsoleCard = memo(function ConsoleCard({
  game,
  index,
  cards,
  focused,
  needsUpdate,
  onFocus,
  onActivate
}: CardProps) {
  const { t } = useTranslation()
  const { status, label } = useGameStatus(game)
  const progress = useProgress(game.app_name, game.runner)
  const isAbove = useRef(false)

  const isProgressing = status === 'installing' || status === 'updating'
  const showStatus = !!status && ACTIVE_STATUSES.has(status)

  return (
    <button
      ref={(el) => {
        if (cards.current) cards.current[index] = el
      }}
      className={classNames('consoleCard', { focused })}
      tabIndex={focused ? 0 : -1}
      onClick={() => (focused ? onActivate(game) : onFocus(index))}
      onMouseMove={() => {
        // only when moving, the page scrolling below the pointer enters
        // cards too
        if (isAbove.current) onFocus(index)
      }}
      onMouseEnter={() => (isAbove.current = true)}
      onMouseLeave={() => (isAbove.current = false)}
      onFocus={() => onFocus(index)}
    >
      <CachedImage
        src={getImageFormatting(game.art_square, game.runner)}
        fallback={game.art_cover}
        alt={game.title}
        className="consoleCardArt"
        loading="lazy"
      />
      {showsLogo(game) && (
        <CachedImage src={getLogo(game)!} alt="" className="consoleCardLogo" />
      )}
      {needsUpdate && !showStatus && (
        <span className="consoleCardBadge">
          {t('console.card.needsUpdate')}
        </span>
      )}
      {showStatus && (
        <div className="consoleCardStatus">
          <span className="consoleCardStatusText">{label}</span>
          {isProgressing && (
            <div className="consoleCardProgress" aria-hidden>
              <div
                className="consoleCardProgressFill"
                style={{
                  width: `${Math.max(0, Math.min(100, Math.round(getProgress(progress))))}%`
                }}
              />
            </div>
          )}
        </div>
      )}
    </button>
  )
})

function ControllerHints({ layout }: { layout: ControllerLayout }) {
  const { t } = useTranslation()
  const hints: [label: string, ...buttons: number[]][] = [
    [t('console.hints.launch'), 0],
    [t('console.hints.hold_quit'), 8, 7],
    [t('console.hints.change_store'), 4, 5],
    [t('console.hints.change_page'), 6, 7],
    [t('console.hints.toggle_installed'), 10],
    [t('console.hints.sort'), 11],
    [t('console.hints.navigate'), 12, 13],
    [t('console.hints.hide_bar'), BTN_Y]
  ]

  return (
    <div className={`consoleButtonGlyphs consoleControllerHints ${layout}`}>
      {hints.map(([label, ...buttons]) => (
        <div className="hint" key={label}>
          {buttons.map((button) => (
            <ButtonGlyph key={button} button={button} />
          ))}
          {label}
        </div>
      ))}
    </div>
  )
}

function Battery({ connected }: { connected: boolean }) {
  const [battery] = useControllerBattery(connected)
  if (!battery) return null

  const charging = battery.status === 'Charging'
  const low = battery.capacity <= 20
  return (
    <span
      className={classNames('consoleBattery', {
        charging,
        low: low && !charging
      })}
    >
      <Icon
        glyph={
          charging
            ? BatteryCharging
            : low
              ? BatteryLow
              : battery.capacity <= 60
                ? BatteryMedium
                : BatteryFull
        }
        size="sm"
      />
      {battery.approximate && '~'}
      {battery.capacity}%
    </span>
  )
}

// What is shown above the games
interface Dialog {
  kind: 'launch' | 'install' | 'update' | 'updating' | 'installing' | 'queued'
  game: GameInfo
}

export default function ConsoleMode() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const {
    allGames,
    libraryStatus,
    refreshLibrary,
    refreshing,
    gameUpdates,
    hiddenGames,
    disableAnimations
  } = useContext(ContextProvider)

  const [activeStore, setActiveStore] = useState<Runner | 'all'>('all')
  const [sortMode, setSortMode] = useState(
    () =>
      SORT_MODES.find((mode) => mode === localStorage.getItem(SORT_KEY)) ??
      'last_played'
  )
  useEffect(() => localStorage.setItem(SORT_KEY, sortMode), [sortMode])
  const [isBarHidden, setIsBarHidden] = useState(
    () => localStorage.getItem(HIDE_BAR_KEY) === 'true'
  )
  const toggleBar = () => {
    localStorage.setItem(HIDE_BAR_KEY, `${!isBarHidden}`)
    setIsBarHidden(!isBarHidden)
  }
  const [onlyInstalled, setOnlyInstalled] = useState(true)
  const [focusedIndex, setFocusedIndex] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const idle = !dialog
  const isLaunching = dialog?.kind === 'launch'

  const { connected, layout } = useGamepadInfo()
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([])
  const topBarRef = useRef<HTMLDivElement | null>(null)
  // A smooth scroll would fall behind while pages are turned
  const isTurningPage = useRef(false)

  useEffect(() => {
    if (!refreshing && allGames.every(({ runner }) => runner === 'sideload')) {
      void refreshLibrary({ runInBackground: true })
    }
  }, [])

  const shownGames = useMemo(() => {
    return allGames
      .filter(
        (g) =>
          !g.install?.is_dlc &&
          !isGameHidden(g, hiddenGames) &&
          (!g.thirdPartyManagedApp || g.isEAManaged || g.isUbisoftManaged)
      )
      .map((g) =>
        g.overrides
          ? {
              ...g,
              title: g.overrides.title || g.title,
              art_square: g.overrides.art_square || g.art_square,
              art_cover: g.overrides.art_cover || g.art_cover
            }
          : g
      )
  }, [allGames, hiddenGames])

  const visibleGames = useMemo(() => {
    const games = shownGames.filter(
      (g) =>
        (g.is_installed || !onlyInstalled) &&
        (activeStore === 'all' || g.runner === activeStore)
    )
    const lastPlayed = new Map<GameInfo, string>()
    if (sortMode === 'last_played') {
      for (const g of games) {
        const played = timestampStore.get_nodefault(g.app_name)?.lastPlayed
        lastPlayed.set(g, played ?? '')
      }
    }
    const direction = sortMode === 'alpha_desc' ? -1 : 1
    return games.sort(
      (a, b) =>
        (lastPlayed.get(b) ?? '').localeCompare(lastPlayed.get(a) ?? '') ||
        (a.title || '').localeCompare(b.title || '') * direction
    )
  }, [shownGames, onlyInstalled, activeStore, sortMode])

  const stores = useMemo(() => {
    if (!shownGames.length) return []
    const present = new Set(shownGames.map((game) => game.runner))
    const labels = Object.entries({
      ...shortStoreNames,
      sideload: t('console.filter.sideload')
    }) as [Runner, string][]
    return [
      ['all', t('console.filter.all')] as const,
      ...labels.filter(([runner]) => present.has(runner))
    ]
  }, [t, shownGames])

  // if the active store runs out of games, fall back to all stores
  useEffect(() => {
    if (!stores.some(([key]) => key === activeStore)) setActiveStore('all')
  }, [stores, activeStore])

  const columns = useColumnCount(cardRefs, visibleGames.length)

  useEffect(() => {
    // always make sane focused index, but we could be temporarily setting
    // the focused index to be negative if the user is in the top bar
    if (focusedIndex >= visibleGames.length) {
      // 0 for an empty list, so that the next one starts at its first game
      setFocusedIndex(Math.max(0, visibleGames.length - 1))
    }
  }, [visibleGames.length, focusedIndex])

  useEffect(() => {
    // also runs when `idle` flips back to true so focus returns to the grid
    // after an overlay/dialog closes
    const card = cardRefs.current[focusedIndex]
    if (!idle || !card) return
    if (document.activeElement !== card) card.focus({ preventScroll: true })
    card.scrollIntoView({
      block: 'nearest',
      behavior: disableAnimations || isTurningPage.current ? 'auto' : 'smooth'
    })
    isTurningPage.current = false
  }, [focusedIndex, visibleGames.length, idle, disableAnimations, isBarHidden])

  const cycleStore = (delta: 1 | -1) => {
    const index = stores.findIndex(([key]) => key === activeStore)
    const next = stores[(index + delta + stores.length) % stores.length]
    if (next) setActiveStore(next[0])
  }

  const cycleSort = () =>
    setSortMode(
      (mode) => SORT_MODES[(SORT_MODES.indexOf(mode) + 1) % SORT_MODES.length]
    )

  const turnPage = (direction: 1 | -1) => {
    // It is negative in the top bar
    const index = Math.max(0, focusedIndex)
    const card = cardRefs.current[index]
    if (!card) return
    const { clientHeight } = card.closest('.consoleStage')!
    const rows = Math.max(1, Math.floor(clientHeight / card.offsetHeight))
    const next = index + direction * rows * columns
    isTurningPage.current = true
    setFocusedIndex(Math.max(0, Math.min(next, visibleGames.length - 1)))
  }

  const toggleInstalled = () => setOnlyInstalled((value) => !value)

  const getDialogFor = (game: GameInfo): Dialog['kind'] => {
    const status = libraryStatus.find(
      ({ appName }) => appName === game.app_name
    )?.status
    if (status === 'queued' || status === 'installing' || status === 'updating')
      return status
    if (!game.is_installed) return 'install'
    return gameUpdates.includes(game.app_name) ? 'update' : 'launch'
  }

  const activateGame = (game: GameInfo) => {
    if (idle) setDialog({ kind: getDialogFor(game), game })
  }

  // The cards are only drawn again when something about them changes
  const activateRef = useRef(activateGame)
  activateRef.current = activateGame
  const onActivate = useRef((game: GameInfo) =>
    activateRef.current(game)
  ).current

  const closeDialog = () => setDialog(null)
  const quit = () => navigate('/')

  const onTopBarKeyDown = (e: React.KeyboardEvent) => {
    if (!idle || !topBarRef.current) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      e.stopPropagation()
      // we should be between [-columns and -1] at this point,
      // make the focused index be somewhere in the middle
      const index = Math.min(focusedIndex + columns, visibleGames.length - 1)
      cardRefs.current[index]?.focus()
      setFocusedIndex(index)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const buttons = Array.from(
        topBarRef.current.querySelectorAll<HTMLButtonElement>(
          'button:not(:disabled)'
        )
      )
      const index = buttons.findIndex((b) => b === document.activeElement)
      if (index === -1) return
      e.preventDefault()
      e.stopPropagation()
      const delta = e.key === 'ArrowRight' ? 1 : -1
      buttons[(index + delta + buttons.length) % buttons.length].focus()
    }
  }

  const onGridKeyDown = (e: React.KeyboardEvent) => {
    if (!idle) return
    const move = (delta: number) => {
      e.preventDefault()
      e.stopPropagation()
      setFocusedIndex((i) =>
        Math.max(0, Math.min(i + delta, visibleGames.length - 1))
      )
    }

    switch (e.key) {
      case 'ArrowRight':
        return move(1)
      case 'ArrowLeft':
        return move(-1)
      case 'ArrowDown':
        return move(columns)
      case 'ArrowUp':
        if (focusedIndex >= columns) return move(-columns)
        e.preventDefault()
        e.stopPropagation()
        // make the focused index negative to not focus on any card
        setFocusedIndex(focusedIndex - columns)
        topBarRef.current
          ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
          ?.focus()
        return
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (visibleGames[focusedIndex]) activateGame(visibleGames[focusedIndex])
    }
  }

  // Quitting requires a deliberate hold of Esc or View+R2
  const [isQuitting, setIsQuitting] = useHold(idle, quit)
  useEscapeHold(setIsQuitting, idle)
  useQuitCombo(setIsQuitting, idle)

  useGamepadButtonPress(BTN_L1, () => cycleStore(-1), idle)
  useGamepadButtonPress(BTN_R1, () => cycleStore(1), idle)
  useGamepadButtonPress(BTN_L3, toggleInstalled, idle)
  useGamepadButtonPress(BTN_R3, cycleSort, idle)
  useGamepadButtonPress(BTN_Y, toggleBar, idle)
  useGamepadButtonRepeat(BTN_L2, () => turnPage(-1), idle)
  // Not during the quit combo
  useGamepadButtonRepeat(
    BTN_R2,
    () => !isGamepadButtonHeld(BTN_SELECT) && turnPage(1),
    idle
  )

  return (
    <div className={classNames('ConsoleMode', { launching: isLaunching })}>
      <div
        className="consoleTopBar"
        ref={topBarRef}
        onKeyDown={onTopBarKeyDown}
      >
        <div className="consoleTopLeft">
          <ZeroIcon className="consoleLogo" />
          <Battery connected={connected} />
        </div>
        <div className="consoleFilters">
          <button
            className={classNames('consoleChip', {
              active: onlyInstalled
            })}
            onClick={toggleInstalled}
          >
            {t('status.installed')}
          </button>
          <div className="consoleDividerVertical" />
          {stores.map(([key, label]) => (
            <button
              key={key}
              className={classNames('consoleChip', {
                active: activeStore === key
              })}
              onClick={() => setActiveStore(key)}
              disabled={isLaunching}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="consoleTopRight">
          <button
            className="consoleChip"
            onClick={cycleSort}
            aria-label={t('console.sort.label')}
            disabled={isLaunching}
          >
            {sortMode === 'last_played'
              ? t('console.sort.last_played')
              : sortMode === 'alpha_asc'
                ? t('console.sort.alpha_asc')
                : t('console.sort.alpha_desc')}
          </button>
          <button
            className="consoleQuitButton"
            onClick={quit}
            disabled={isLaunching}
          >
            {t('console.quit')}
            {connected && (
              <span
                className={`consoleButtonGlyphs consoleQuitCombo ${layout}`}
              >
                <ButtonGlyph button={8} />
                <ButtonGlyph button={7} />
              </span>
            )}
          </button>
          <button
            className="consoleQuitButton danger"
            onClick={() => window.api.quit()}
            disabled={isLaunching}
          >
            {t('console.quitApp')}
          </button>
        </div>
      </div>

      <div className="consoleTitleBar">
        {visibleGames[focusedIndex] && (
          <h1 className="consoleFocusTitle">
            {visibleGames[focusedIndex].title}
          </h1>
        )}
      </div>

      <div className="consoleStage">
        {visibleGames.length === 0 ? (
          <div className="consoleEmpty">
            {refreshing ? t('console.loading') : t('console.empty')}
          </div>
        ) : (
          <div
            className="consoleGridScroller"
            role="listbox"
            aria-label={t('console.games')}
            onKeyDown={onGridKeyDown}
          >
            <div className="consoleGrid">
              {visibleGames.map((game, i) => (
                <ConsoleCard
                  key={`${game.runner}-${game.app_name}`}
                  game={game}
                  index={i}
                  cards={cardRefs}
                  focused={i === focusedIndex}
                  needsUpdate={gameUpdates.includes(game.app_name)}
                  onFocus={setFocusedIndex}
                  onActivate={onActivate}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {connected && !isBarHidden && (
        <div className="consoleFooter">
          <ControllerHints layout={layout} />
        </div>
      )}

      {isQuitting && (
        <div className="consoleLaunchOverlay" role="status" aria-live="polite">
          <div className="consoleLaunchSpinner" />
          <div className="consoleLaunchText">{t('console.quitting')}</div>
          {connected && (
            <BackHint
              prefix={t('console.cancel.hintPrefix')}
              suffix={t('console.quitHold.hintSuffix')}
              combo
              active
            />
          )}
        </div>
      )}

      {dialog && (
        <GameDialog
          {...dialog}
          onLaunch={() => setDialog({ ...dialog, kind: 'launch' })}
          onDismiss={closeDialog}
        />
      )}
    </div>
  )
}

function GameDialog({
  kind,
  game,
  onLaunch,
  onDismiss
}: Dialog & { onLaunch: () => void; onDismiss: () => void }) {
  const { t } = useTranslation()

  if (kind === 'launch') {
    return <LaunchOverlay game={game} onDismiss={onDismiss} />
  }
  if (kind === 'install') {
    return <InstallOverlay game={game} onDismiss={onDismiss} />
  }

  const yes = t('gamepage:box.yes')
  const no = t('gamepage:box.no')
  // Closes the dialog as well
  const confirm = (action: () => unknown) => ({
    label: yes,
    onClick: () => {
      onDismiss()
      void action()
    }
  })

  if (kind === 'update') {
    return (
      <ConfirmDialog
        title={t('gamepage:box.update.title')}
        message={t('gamepage:box.update.message')}
        gameTitle={game.title}
        choices={[
          confirm(() => {
            const { app_name: appName, runner } = game
            if (runner !== 'sideload') {
              return updateGame({ appName, runner, gameInfo: game })
            }
            return undefined
          }),
          { label: no, onClick: onLaunch },
          { label: t('button.cancel'), onClick: onDismiss }
        ]}
      />
    )
  }

  if (kind === 'queued') {
    return (
      <ConfirmDialog
        title={t('gamepage:button.queue.remove')}
        message={t('console.removeFromQueue.message')}
        gameTitle={game.title}
        choices={[
          confirm(() => {
            window.localStorage.removeItem(game.app_name)
            return window.api.removeFromDMQueue(game.app_name)
          }),
          { label: no, onClick: onDismiss }
        ]}
      />
    )
  }

  const isUpdate = kind === 'updating'
  return (
    <ConfirmDialog
      title={
        isUpdate
          ? t('console.cancelUpdate.title')
          : t('console.cancelInstall.title')
      }
      message={
        isUpdate
          ? t('console.cancelUpdate.message')
          : t('console.cancelInstall.message')
      }
      gameTitle={game.title}
      choices={[
        confirm(() => sendKill(game.app_name, game.runner)),
        { label: no, onClick: onDismiss }
      ]}
    />
  )
}
