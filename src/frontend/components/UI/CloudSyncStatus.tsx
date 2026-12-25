import {
  Cloud,
  CloudAlert,
  CloudCheck,
  CloudOff,
  RefreshCw,
  type LucideIcon,
  ArrowLeft,
  CloudDownload,
  CloudUpload,
  FolderOpen
} from 'lucide-react'
import type {
  SteamCloudSyncState,
  SteamCloudFile,
  SteamCloudSyncDirection,
  SteamCloudSyncStatus
} from 'common/types/steam'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { formatRelative, formatSize } from 'common/format'
import { useDisplayUnits } from 'frontend/state/DisplayUnits'
import { Alert, type AlertVariant, Badge, Icon, Tooltip } from './basics'
import Button from './Button'
import {
  EmptyState,
  SettingRow,
  SettingsCard,
  Table,
  type TableColumn
} from './layout'
import { toIntlLocale } from 'common/utils'
import type { GameInfo } from 'common/types'
import useGlobalState from 'frontend/state/GlobalStateV2'

/** Tone and icon of each sync outcome */
const STATES: Record<
  SteamCloudSyncState,
  { variant: AlertVariant; glyph: LucideIcon }
> = {
  unknown: { variant: 'neutral', glyph: Cloud },
  ok: { variant: 'success', glyph: CloudCheck },
  // A plain circling arrow, a spinning cloud reads as odd
  syncing: { variant: 'info', glyph: RefreshCw },
  conflicts: { variant: 'error', glyph: CloudAlert },
  incomplete: { variant: 'warning', glyph: CloudAlert },
  failed: { variant: 'error', glyph: CloudOff }
}

/** Whether the state needs attention */
const hasIssue = (state: SteamCloudSyncState) =>
  ['error', 'warning'].includes(STATES[state].variant)

/** One human-readable line per state, used as tooltip and modal heading. */
function getStateLabel(t: TFunction, state: SteamCloudSyncState) {
  return {
    unknown: t('cloudSync.state.unknown'),
    ok: t('cloudSync.state.ok'),
    syncing: t('cloudSync.state.syncing'),
    conflicts: t('cloudSync.state.conflicts'),
    incomplete: t('cloudSync.state.incomplete'),
    failed: t('cloudSync.state.failed')
  }[state]
}

interface SteamCloudSyncPanelProps {
  appName: string
  status: SteamCloudSyncStatus
}

interface ActionProps {
  glyph: LucideIcon
  label: string
  /** Second line: the timestamp or size context for this action. */
  hint?: string
  button: string
  primary?: boolean
  disabled?: boolean
  onClick: () => void
}

function CloudSyncAction({
  glyph,
  label,
  hint,
  button,
  primary,
  disabled,
  onClick
}: ActionProps) {
  return (
    <SettingRow label={label} description={hint}>
      <Button
        variant={primary ? 'primary' : 'secondary'}
        size="sm"
        className="cloudSyncActionButton"
        icon={<Icon glyph={glyph} size="sm" />}
        disabled={disabled}
        onClick={onClick}
      >
        {button}
      </Button>
    </SettingRow>
  )
}

/**
 * Steam Cloud status, sync actions and file list, shared by the game-page
 * dialog and the per-game Cloud Saves settings tab.
 */
export function SteamCloudSyncPanel({
  appName,
  status
}: SteamCloudSyncPanelProps) {
  const { t, i18n } = useTranslation()
  const units = useDisplayUnits((state) => state.units)

  const [current, setCurrent] = useState(status)
  const [busy, setBusy] = useState(false)
  const [files, setFiles] = useState<SteamCloudFile[] | null>(null)
  const [loadingFiles, setLoadingFiles] = useState(false)
  const [showFiles, setShowFiles] = useState(false)

  // Keep in step with syncs triggered elsewhere.
  useEffect(() => setCurrent(status), [status])

  const loadFiles = useCallback(async () => {
    setLoadingFiles(true)
    try {
      setFiles(await window.api.listSteamCloudFiles(appName))
    } catch (error) {
      window.api.logError(`Could not list the Steam Cloud files: ${error}`)
    } finally {
      setLoadingFiles(false)
    }
  }, [appName])

  // The listing also feeds the timestamps on the buttons, so fetch it up front.
  useEffect(() => {
    void loadFiles()
  }, [loadFiles])

  const run = async (sync: Promise<SteamCloudSyncStatus>) => {
    setBusy(true)
    try {
      setCurrent(await sync)
    } catch (error) {
      window.api.logError(`Steam Cloud sync failed: ${error}`)
    } finally {
      setBusy(false)
    }
    await loadFiles()
  }
  const runSync = (direction: SteamCloudSyncDirection) =>
    run(window.api.runSteamCloudSync(appName, direction))
  const resolve = (side: 'cloud' | 'local') =>
    run(window.api.resolveSteamCloudSync(appName, side))

  // Newest first
  const sortedFiles = useMemo(
    () => (files ? [...files].sort((a, b) => b.timestamp - a.timestamp) : null),
    [files]
  )

  const cloudStats = useMemo(() => {
    if (!files?.length) return undefined
    return {
      count: files.length,
      size: files.reduce((total, file) => total + file.size, 0),
      // Aurelia reports seconds, `Date` wants milliseconds.
      newest: Math.max(...files.map((file) => file.timestamp)) * 1000
    }
  }, [files])

  const language = toIntlLocale(i18n.language)
  const lastSyncExact = current.lastSync
    ? new Date(current.lastSync).toLocaleString()
    : undefined
  const lastSyncLabel = current.lastSync
    ? formatRelative(current.lastSync, language)
    : t('cloudSync.never')

  const cloudAge = cloudStats
    ? formatRelative(cloudStats.newest, language)
    : undefined
  const stillChecking = loadingFiles && !files

  // Hints about the copy in the cloud, once it is known
  const cloudHint = (known: string | undefined, without: string) =>
    known ?? (stillChecking ? t('cloudSync.hint.checking') : without)
  const cloudEmptyHint = t('cloudSync.hint.cloudEmpty')

  const cloudCopyHint = cloudHint(
    cloudAge && t('cloudSync.hint.cloudCopy', { when: cloudAge }),
    cloudEmptyHint
  )
  const replaceCloudHint = cloudHint(
    cloudAge && t('cloudSync.hint.replaceCloud', { when: cloudAge }),
    t('cloudSync.hint.firstUpload')
  )
  const discardCloudHint = cloudHint(
    cloudAge && t('cloudSync.hint.discardCloud', { when: cloudAge }),
    cloudEmptyHint
  )
  const fileCountHint = cloudHint(
    cloudStats &&
      t('cloudSync.hint.fileCount', {
        count: cloudStats.count,
        size: formatSize(cloudStats.size, units)
      }),
    cloudEmptyHint
  )

  const stateAlert = STATES[current.state]

  const fileColumns: TableColumn<SteamCloudFile>[] = [
    {
      key: 'name',
      header: t('cloudSync.column.file'),
      render: (file) => (
        <span className="cloudSyncFileName">{file.filename}</span>
      )
    },
    {
      key: 'size',
      header: t('cloudSync.column.size'),
      align: 'end',
      render: (file) => formatSize(file.size, units)
    },
    {
      key: 'modified',
      header: t('cloudSync.column.modified'),
      align: 'end',
      render: (file) => (
        <span title={new Date(file.timestamp * 1000).toLocaleString()}>
          {formatRelative(file.timestamp * 1000, language)}
        </span>
      )
    }
  ]

  return (
    <div className="cloudSyncPanel">
      {showFiles ? (
        <SettingsCard
          glyph={FolderOpen}
          title={t('cloudSync.section.files')}
          meta={fileCountHint}
          actions={
            <Button
              variant="ghost"
              size="sm"
              icon={<Icon glyph={ArrowLeft} size="sm" />}
              onClick={() => setShowFiles(false)}
            >
              {t('cloudSync.back')}
            </Button>
          }
        >
          <Table
            className="cloudSyncFileTable"
            density="compact"
            columns={fileColumns}
            rows={sortedFiles ?? []}
            rowKey={(file) => file.filename}
            loading={loadingFiles}
            loadingRows={4}
            empty={<EmptyState glyph={Cloud} title={t('cloudSync.noFiles')} />}
          />
        </SettingsCard>
      ) : (
        <>
          <Alert
            variant={stateAlert.variant}
            glyph={stateAlert.glyph}
            title={getStateLabel(t, current.state)}
            className={`cloudSyncSummary state-${current.state}`}
          >
            <span title={lastSyncExact}>
              {t('cloudSync.lastSync', { when: lastSyncLabel })}
            </span>
            {hasIssue(current.state) && (
              <span className="cloudSyncIssueText">
                {current.message ?? t('cloudSync.genericIssue')}
              </span>
            )}
            {!!(current.conflicts || current.failed || current.skipped) && (
              <span className="cloudSyncCounts">
                {!!current.conflicts && (
                  <Badge variant="error">
                    {t('cloudSync.count.conflicts', {
                      count: current.conflicts
                    })}
                  </Badge>
                )}
                {!!current.failed && (
                  <Badge variant="error">
                    {t('cloudSync.count.failed', { count: current.failed })}
                  </Badge>
                )}
                {!!current.skipped && (
                  <Badge variant="warning">
                    {t('cloudSync.count.skipped', { count: current.skipped })}
                  </Badge>
                )}
              </span>
            )}
          </Alert>

          <SettingsCard
            className="cloudSyncActions"
            glyph={Cloud}
            title={t('cloudSync.section.actions')}
          >
            {current.state === 'conflicts' && (
              <>
                <CloudSyncAction
                  primary
                  glyph={CloudDownload}
                  label={t('cloudSync.keepCloud')}
                  hint={cloudCopyHint}
                  button={t('cloudSync.button.keep')}
                  disabled={busy}
                  onClick={() => resolve('cloud')}
                />
                <CloudSyncAction
                  primary
                  glyph={CloudUpload}
                  label={t('cloudSync.keepLocal')}
                  hint={discardCloudHint}
                  button={t('cloudSync.button.keep')}
                  disabled={busy}
                  onClick={() => resolve('local')}
                />
              </>
            )}

            <CloudSyncAction
              glyph={CloudDownload}
              label={t('cloudSync.pull')}
              hint={cloudCopyHint}
              button={t('cloudSync.button.download')}
              disabled={busy}
              onClick={() => runSync('down')}
            />
            <CloudSyncAction
              glyph={CloudUpload}
              label={t('cloudSync.push')}
              hint={replaceCloudHint}
              button={t('cloudSync.button.upload')}
              disabled={busy}
              onClick={() => runSync('up')}
            />
            <CloudSyncAction
              glyph={RefreshCw}
              label={t('cloudSync.sync')}
              hint={
                current.lastSync
                  ? t('cloudSync.hint.lastSync', { when: lastSyncLabel })
                  : t('cloudSync.hint.neverSynced')
              }
              button={t('cloudSync.button.sync')}
              disabled={busy}
              onClick={() => runSync('both')}
            />
            <CloudSyncAction
              glyph={FolderOpen}
              label={t('cloudSync.viewFiles')}
              hint={fileCountHint}
              button={t('cloudSync.button.view')}
              disabled={busy}
              onClick={() => setShowFiles(true)}
            />
          </SettingsCard>

          {busy && (
            <p className="cloudSyncBusy">
              <Icon glyph={RefreshCw} size="sm" className="lucide-spin" />
              {t('cloudSync.syncing')}
            </p>
          )}
        </>
      )}
    </div>
  )
}

interface CloudSyncStatusProps {
  gameInfo: GameInfo
  className?: string
}

/** Shown when the last Steam Cloud sync of an installed game had an issue */
export function CloudSyncStatus(props: CloudSyncStatusProps) {
  const { runner, is_installed } = props.gameInfo
  // Every card of the library has one, so do nothing for the other stores
  return runner === 'steam' && is_installed ? (
    <SteamCloudBadge {...props} />
  ) : null
}

/** Also follows the syncs started elsewhere */
export function useSteamCloudSyncStatus(appName: string) {
  const [status, setStatus] = useState<SteamCloudSyncStatus | null>(null)

  useEffect(() => {
    let cancelled = false
    window.api
      .getSteamCloudSyncStatus(appName)
      .then((result) => {
        if (!cancelled) setStatus(result)
      })
      .catch((error) => window.api.logError(`${error}`))

    const removeListener = window.api.handleSteamCloudSyncStatusChanged(
      (_e, incoming) => {
        if (incoming.appId === appName) setStatus(incoming)
      }
    )
    return () => {
      cancelled = true
      removeListener()
    }
  }, [appName])

  return status
}

function SteamCloudBadge({ gameInfo, className }: CloudSyncStatusProps) {
  const { t } = useTranslation()
  const status = useSteamCloudSyncStatus(gameInfo.app_name)
  const { openGameSettingsModal } = useGlobalState.keys('openGameSettingsModal')

  // Open settings on the saves tab
  const openSettings = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      openGameSettingsModal(gameInfo, 'saves')
    },
    [openGameSettingsModal, gameInfo]
  )

  if (!status || !hasIssue(status.state)) return null

  const { glyph: Glyph, variant } = STATES[status.state]
  const label = getStateLabel(t, status.state)

  return (
    <Tooltip content={label} asChild>
      <button
        type="button"
        className={classNames(
          `cloudSyncStatusButton state-${status.state}`,
          className
        )}
        aria-label={label}
        onClick={openSettings}
      >
        <Glyph />
        <span
          className={classNames('cloudSyncStatusDot', {
            warning: variant === 'warning'
          })}
        />
      </button>
    </Tooltip>
  )
}
