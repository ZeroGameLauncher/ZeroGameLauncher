import {
  CircleCheck,
  LoaderCircle,
  MonitorDown,
  Search,
  TriangleAlert,
  type LucideIcon
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Alert, Icon, LogPanel, ProgressBar } from 'frontend/components/UI'
import Button from 'frontend/components/UI/Button'

import useInstallerLog from '../useInstallerLog'

export type PresetInstallPhase =
  | 'idle'
  | 'downloading'
  | 'running'
  | 'detecting'
  | 'done'
  | 'error'

type Props = {
  appName: string
  presetTitle: string
  phase: PresetInstallPhase
  downloadProgress: number
  error?: string
  onContinue: () => void
  onRetry: () => void
  onCheckAgain: () => void
  onSelectManually: () => void
  onCancel: () => void
  canRetryInteractive: boolean
  onRetryInteractive: () => void
  showInstallerNotice?: boolean
}

export default function PresetInstallStep({
  appName,
  presetTitle,
  phase,
  downloadProgress,
  error,
  onContinue,
  onRetry,
  onCheckAgain,
  onSelectManually,
  onCancel,
  canRetryInteractive,
  onRetryInteractive,
  showInstallerNotice = false
}: Props) {
  const { t } = useTranslation('gamepage')
  const logContent = useInstallerLog(appName, phase === 'running')
  const cancelButton = (
    <Button variant="ghost" onClick={onCancel}>
      {t('button.cancel')}
    </Button>
  )

  const status = (glyph: LucideIcon, text: string, className?: string) => (
    <div className="sideloadPresetInstall__status">
      <Icon glyph={glyph} size="lg" className={className} />
      <span>{text}</span>
    </div>
  )

  if (phase === 'done') {
    return (
      <div className="sideloadPresetInstall">
        {status(CircleCheck, t('sideload.presets.done'))}
        <p className="sideloadPresetInstall__hint">
          {t('sideload.presets.next-steps', { title: presetTitle })}
        </p>
      </div>
    )
  }

  if (phase === 'error') {
    const notFound = error === 'not-found'
    return (
      <div className="sideloadPresetInstall">
        <Alert
          variant="error"
          title={
            notFound
              ? t('sideload.presets.not-found.title')
              : t('sideload.presets.error.title')
          }
        >
          {notFound
            ? t('sideload.presets.not-found.description', {
                title: presetTitle
              })
            : t('sideload.presets.error.description', { title: presetTitle })}
          {!notFound && error ? (
            <span className="sideloadPresetInstall__errorDetail">{error}</span>
          ) : null}
        </Alert>
        <div className="sideloadPresetInstall__actions">
          {notFound ? (
            <Button variant="primary" onClick={onCheckAgain}>
              {t('sideload.presets.check-again')}
            </Button>
          ) : (
            <Button variant="secondary" onClick={onRetry}>
              {t('sideload.presets.retry')}
            </Button>
          )}
          <Button
            variant={notFound ? 'secondary' : 'primary'}
            onClick={onSelectManually}
          >
            {t('sideload.presets.select-manually')}
          </Button>
          {canRetryInteractive && (
            <Button variant="ghost" onClick={onRetryInteractive}>
              {t('sideload.presets.retry-interactive')}
            </Button>
          )}
          {cancelButton}
        </div>
      </div>
    )
  }

  if (phase === 'downloading') {
    const label = t('sideload.presets.downloading')
    return (
      <div className="sideloadPresetInstall">
        {status(MonitorDown, label)}
        <ProgressBar
          value={downloadProgress}
          showValue
          size="md"
          label={label}
        />
        <p className="sideloadPresetInstall__hint">
          {t('sideload.presets.downloading-hint', { title: presetTitle })}
        </p>
        <div className="sideloadPresetInstall__actions">{cancelButton}</div>
      </div>
    )
  }

  if (phase === 'running') {
    return (
      <div className="sideloadPresetInstall sideloadPresetInstall--running">
        {status(
          LoaderCircle,
          t('sideload.presets.running.title', { title: presetTitle }),
          'lucide-spin'
        )}
        <p className="sideloadPresetInstall__hint">
          {t('sideload.presets.running.description', { title: presetTitle })}
        </p>
        {showInstallerNotice && (
          <Alert variant="warning" className="sideloadPresetNote">
            {t('sideload.presets.macos-installer-notice', {
              title: presetTitle
            })}
          </Alert>
        )}
        <div className="sideloadPresetInstall__actions">
          <Button variant="secondary" onClick={onContinue}>
            {t('sideload.presets.continue')}
          </Button>
          {cancelButton}
        </div>
        <div className="sideloadPresetInstall__log">
          {logContent ? (
            <LogPanel content={logContent} />
          ) : (
            <span className="sideloadPresetInstall__logPlaceholder">
              {t('sideload.presets.running.waiting-log')}
            </span>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="sideloadPresetInstall">
      {phase === 'detecting'
        ? status(Search, t('sideload.presets.detecting'))
        : status(TriangleAlert, t('sideload.presets.preparing'))}
      <div className="sideloadPresetInstall__actions">{cancelButton}</div>
    </div>
  )
}
