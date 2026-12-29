import { Fragment, useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { sendKill, writeConfig } from 'frontend/helpers'
import { install, launch } from 'frontend/helpers/library'
import { useProgress } from 'frontend/state/InstallProgress'
import { useGameStatus } from 'frontend/hooks/game'
import ContextProvider from 'frontend/state/ContextProvider'
import type { GameInfo, InstallPlatform, WineInstallation } from 'common/types'
import {
  getActionButtonIndex,
  getActionButtonLabel,
  getBackButtonIndex,
  getBackButtonLabel,
  getR2ButtonLabel,
  getSelectButtonLabel
} from './controller'
import {
  useBodyClass,
  useDialogKeys,
  useEscapeHold,
  useGamepadButtonHold,
  useGamepadButtonPress,
  useGamepadInfo,
  useHold,
  useQuitCombo
} from './hooks'

interface OverlayProps {
  game: GameInfo
  onDismiss: () => void
}

export function BackHint({
  prefix,
  suffix,
  active,
  combo
}: {
  prefix: string
  suffix: string
  active?: boolean
  // Names View+R2 instead of the back button
  combo?: boolean
}) {
  const { connected, layout } = useGamepadInfo()
  const labels = !connected
    ? ['Esc']
    : combo
      ? [getSelectButtonLabel(layout), getR2ButtonLabel(layout)]
      : [getBackButtonLabel(layout)]

  return (
    <div className={classNames('consoleLaunchHint', { active })}>
      {prefix}{' '}
      {labels.map((label, i) => (
        <Fragment key={label}>
          {i > 0 && ' + '}
          <kbd>{label}</kbd>
        </Fragment>
      ))}{' '}
      {suffix}
    </div>
  )
}

interface Choice {
  label: string
  onClick: () => void
}

export function ConfirmDialog({
  title,
  message,
  gameTitle,
  choices
}: {
  title: string
  message: string
  gameTitle: string
  // The first one is focused, the last one is what Esc and B do
  choices: Choice[]
}) {
  const [focused, setFocused] = useState(0)
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  const { connected, layout } = useGamepadInfo()
  const last = choices.length - 1

  useBodyClass('console-modal-open', 'console-ignore-back')

  useEffect(() => {
    buttons.current[focused]?.focus({ preventScroll: true })
  }, [focused])

  useDialogKeys((key) => {
    switch (key) {
      case 'ArrowLeft':
        setFocused((focused + last) % choices.length)
        return true
      case 'ArrowRight':
        setFocused((focused + 1) % choices.length)
        return true
      case 'Enter':
      case ' ':
        choices[focused].onClick()
        return true
      case 'Escape':
      case 'Backspace':
        choices[last].onClick()
        return true
      default:
        return false
    }
  })
  useGamepadButtonPress(getActionButtonIndex(layout), () =>
    choices[focused].onClick()
  )
  useGamepadButtonPress(getBackButtonIndex(layout), () =>
    choices[last].onClick()
  )

  const hints: Record<number, string> = {
    0: connected ? getActionButtonLabel(layout) : 'Enter',
    [last]: connected ? getBackButtonLabel(layout) : 'Esc'
  }

  return (
    <div
      className="consoleLaunchOverlay"
      role="alertdialog"
      aria-live="assertive"
    >
      <div className="consoleLaunchText">{title}</div>
      <div className="consoleLaunchGameTitle">{gameTitle}</div>
      <p className="consoleUpdateNoticeBody">{message}</p>
      <div className="consoleUpdateNoticeButtons">
        {choices.map(({ label, onClick }, i) => (
          <button
            key={label}
            ref={(el) => {
              buttons.current[i] = el
            }}
            className={classNames('consoleChip', { active: focused === i })}
            onClick={onClick}
            onMouseEnter={() => setFocused(i)}
            onFocus={() => setFocused(i)}
          >
            {hints[i] && <kbd>{hints[i]}</kbd>} {label}
          </button>
        ))}
      </div>
    </div>
  )
}

const LAUNCH_STATUSES = [
  'syncing-saves',
  'redist',
  'winetricks',
  'launching',
  'playing'
]

export function LaunchOverlay({ game, onDismiss }: OverlayProps) {
  const { t } = useTranslation()
  const { status, label } = useGameStatus(game)
  const { showDialogModal } = useContext(ContextProvider)
  const { layout } = useGamepadInfo()
  const [launchError, setLaunchError] = useState('')
  const isPlaying = status === 'playing'

  useBodyClass('console-launching', 'console-ignore-back')

  // Held long enough, kills the game
  const [isHolding, setIsHolding] = useHold(!launchError, () => {
    void sendKill(game.app_name, game.runner)
    // prevent UX from hanging in "Launching" mode
    onDismiss()
  })
  useEscapeHold(setIsHolding)
  // Back hold only while launching (#5520), Select+R2 closes a running game
  // (#5577)
  useGamepadButtonHold(getBackButtonIndex(layout), setIsHolding, !isPlaying)
  useQuitCombo(setIsHolding, isPlaying)

  // Discard pending hold on phase change
  useEffect(() => setIsHolding(false), [isPlaying])

  // On success the overlay closes; on error it shows the failure and closes
  // after a short delay.
  useEffect(() => {
    // Another dialog may be open by the time a killed launch ends
    let isOpen = true
    const dismiss = () => {
      if (isOpen) onDismiss()
    }
    const showError = (error?: string) => {
      setLaunchError(
        !error
          ? t('console.launchError')
          : /not logged in|aurelia login/.test(error)
            ? t('console.launchErrorNotLoggedIn')
            : `${t('console.launchErrorPrefix')} ${error}`
      )
      setTimeout(dismiss, error ? 5000 : 3000)
    }

    launch({
      appName: game.app_name,
      t,
      runner: game.runner,
      hasUpdate: false,
      showDialogModal
    })
      .then((result) => {
        if (result.status === 'error') showError(result.error)
        else dismiss()
      })
      .catch((err) => showError(err instanceof Error ? err.message : `${err}`))
    return () => {
      isOpen = false
    }
  }, [])

  return (
    <div className="consoleLaunchOverlay" role="status" aria-live="polite">
      {launchError ? (
        <div className="consoleLaunchError">
          <div className="consoleLaunchErrorIcon">!</div>
          <div className="consoleLaunchErrorText">{launchError}</div>
        </div>
      ) : (
        <>
          <div
            className={classNames('consoleLaunchSpinner', { idle: isPlaying })}
          />
          <div className="consoleLaunchText">
            {status && LAUNCH_STATUSES.includes(status)
              ? label
              : t('console.launching')}
          </div>
          <div className="consoleLaunchGameTitle">{game.title}</div>
          <BackHint
            prefix={t('console.cancel.hintPrefix')}
            suffix={
              isPlaying
                ? t('console.close.hintSuffix')
                : t('console.cancel.hintSuffix')
            }
            combo={isPlaying}
            active={isHolding}
          />
        </>
      )}
    </div>
  )
}

type FocusKey = 'platform' | 'wine' | 'cancel' | 'install'

export function InstallOverlay({ game, onDismiss }: OverlayProps) {
  const { t } = useTranslation()
  const { platform, isLinuxArm } = useContext(ContextProvider)
  const progress = useProgress(game.app_name, game.runner)
  const { layout } = useGamepadInfo()

  const isWin = platform === 'win32'
  const isSideload = game.runner === 'sideload'

  // Windows is always installable (via Wine/Proton when not on Windows)
  const platforms: { value: InstallPlatform; label: string }[] = [
    { value: 'Windows', label: 'Windows' }
  ]
  if (platform === 'linux' && (isSideload || game.is_linux_native)) {
    platforms.unshift({ value: 'linux', label: 'Linux' })
  }
  if (platform === 'darwin' && (isSideload || game.is_mac_native)) {
    platforms.unshift({ value: 'Mac', label: 'macOS' })
  }

  const [platformIndex, setPlatformIndex] = useState(() =>
    (platform === 'darwin' && game.is_mac_native) ||
    (platform === 'linux' && !isLinuxArm && game.is_linux_native)
      ? 0
      : platforms.length - 1
  )
  const platformToInstall = platforms[platformIndex].value
  // Steam picks its own Proton on Linux
  const hasWine =
    platformToInstall === 'Windows' &&
    !isWin &&
    (game.runner !== 'steam' || platform === 'darwin')

  const [wineList, setWineList] = useState<WineInstallation[]>()
  const [wineIndex, setWineIndex] = useState(0)
  const wineVersion = hasWine ? wineList?.[wineIndex] : undefined

  const [installPath, setInstallPath] = useState('')
  const [focused, setFocused] = useState<FocusKey>('install')
  const buttons = useRef<Partial<Record<FocusKey, HTMLButtonElement | null>>>(
    {}
  )

  useBodyClass('console-modal-open', 'console-ignore-back')

  useEffect(() => {
    void window.api
      .requestAppSettings()
      .then((settings) => setInstallPath(settings.defaultInstallPath))
  }, [])

  useEffect(() => {
    if (!hasWine) return
    void window.api
      .getAlternativeWine()
      .catch(() => [])
      .then((list) => {
        setWineList(list)
        setWineIndex(0)
      })
  }, [hasWine])

  const rows: FocusKey[] = ['cancel', 'install']
  if (hasWine) rows.unshift('wine')
  if (platforms.length > 1) rows.unshift('platform')

  useEffect(() => {
    if (!rows.includes(focused)) setFocused('install')
    buttons.current[focused]?.focus({ preventScroll: true })
  }, [hasWine, focused])

  const step = (index: number, delta: number, length: number) =>
    length ? (index + delta + length) % length : index
  const stepPlatform = (delta: number) =>
    setPlatformIndex(step(platformIndex, delta, platforms.length))
  const stepWine = (delta: number) =>
    setWineIndex(step(wineIndex, delta, wineList?.length ?? 0))

  const canInstall = !hasWine || !!wineVersion

  const installGame = async () => {
    if (!canInstall) return
    try {
      if (wineVersion) {
        const config = await window.api.requestGameSettings(game.app_name)
        await writeConfig({
          appName: game.app_name,
          config: { ...config, wineVersion }
        })
      }
      void install({
        gameInfo: game,
        progress,
        installPath: installPath || 'default',
        isInstalling: false,
        platformToInstall,
        t,
        showDialogModal: () => null
      })
      onDismiss()
    } catch (err) {
      window.api.logError(`Console Mode install failed: ${String(err)}`)
    }
  }

  const confirm = () => {
    if (focused === 'install') void installGame()
    else if (focused === 'cancel') onDismiss()
    else return false
    return true
  }

  useDialogKeys((key) => {
    const isForward = key === 'ArrowDown' || key === 'ArrowRight'
    const delta = isForward ? 1 : -1
    switch (key) {
      case 'Escape':
      case 'Backspace':
        onDismiss()
        return true
      case 'ArrowUp':
      case 'ArrowDown':
        setFocused(rows[step(rows.indexOf(focused), delta, rows.length)])
        return true
      case 'ArrowLeft':
      case 'ArrowRight':
        if (focused === 'platform') stepPlatform(delta)
        else if (focused === 'wine') stepWine(delta)
        else setFocused(focused === 'install' ? 'cancel' : 'install')
        return true
      case 'Enter':
      case ' ':
        return confirm()
      default:
        return false
    }
  })
  useGamepadButtonPress(getActionButtonIndex(layout), confirm)
  useGamepadButtonPress(getBackButtonIndex(layout), onDismiss)

  const button = (
    id: FocusKey,
    label: string,
    onClick: () => void,
    disabled = false
  ) => (
    <button
      ref={(el) => {
        buttons.current[id] = el
      }}
      className={classNames('consoleChip', { active: focused === id })}
      onClick={onClick}
      onMouseEnter={() => setFocused(id)}
      onFocus={() => setFocused(id)}
      disabled={disabled}
    >
      {label}
    </button>
  )

  return (
    <div className="consoleInstallOverlay" role="dialog" aria-live="polite">
      <div className="consoleModal">
        <div className="consoleModalTitle">{t('console.install.title')}</div>
        <div className="consoleModalGameTitle">{game.title}</div>

        <div className="consoleInstallFields">
          {platforms.length > 1 && (
            <SelectorRow
              focused={focused === 'platform'}
              onFocus={() => setFocused('platform')}
              label={t('console.install.platform')}
              value={platforms[platformIndex].label}
              onStep={stepPlatform}
            />
          )}
          {hasWine && (
            <SelectorRow
              focused={focused === 'wine'}
              onFocus={() => setFocused('wine')}
              label={t('console.install.wine')}
              value={
                wineList
                  ? (wineVersion?.name ?? t('console.install.wineMissing'))
                  : t('console.install.wineLoading')
              }
              onStep={stepWine}
              disabled={!wineList || wineList.length <= 1}
            />
          )}
          <div className="consoleInstallRow">
            <span className="consoleInstallLabel">
              {t('console.install.path')}
            </span>
            <span className="consoleInstallPath" title={installPath}>
              {installPath || '…'}
            </span>
          </div>
        </div>

        <div className="consoleInstallButtons">
          {button('cancel', t('button.cancel'), onDismiss)}
          {button(
            'install',
            t('generic.install'),
            () => void installGame(),
            !canInstall
          )}
        </div>
      </div>
    </div>
  )
}

function SelectorRow({
  focused,
  onFocus,
  label,
  value,
  onStep,
  disabled
}: {
  focused: boolean
  onFocus: () => void
  label: string
  value: string
  onStep: (delta: number) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const arrow = (symbol: string, name: string, delta: number) => (
    <button
      type="button"
      className="consoleInstallArrow"
      onClick={() => onStep(delta)}
      disabled={disabled}
      aria-label={name}
      tabIndex={-1}
    >
      {symbol}
    </button>
  )

  return (
    <div
      className={classNames('consoleInstallRow consoleInstallSelector', {
        focused
      })}
      role="group"
      onMouseEnter={onFocus}
    >
      <span className="consoleInstallLabel">{label}</span>
      <div className="consoleInstallSelectorControl">
        {arrow('‹', t('button.back'), -1)}
        <span className="consoleInstallValue">{value}</span>
        {arrow('›', t('button.next'), 1)}
      </div>
    </div>
  )
}
