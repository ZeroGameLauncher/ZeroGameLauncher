import { HTMLAttributes, ReactNode, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import classNames from 'classnames'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleX,
  Gamepad2,
  GripVertical,
  Loader,
  Pause,
  Play,
  Trash2,
  X
} from 'lucide-react'

import { formatSize } from 'common/format'
import { toIntlLocale } from 'common/utils'
import type { DMQueueElement, DownloadManagerState } from 'common/types'
import {
  Badge,
  Button,
  CachedImage,
  Icon,
  PlatformIcon,
  ProgressBar,
  StoreBadge,
  Tooltip
} from 'frontend/components/UI'
import { getStoreName } from 'frontend/helpers'
import { openStopInstallationDialog } from 'frontend/helpers/stopInstallation'
import { pressable } from 'frontend/helpers/pressable'
import ContextProvider from 'frontend/state/ContextProvider'
import { useDisplayUnits } from 'frontend/state/DisplayUnits'
import { useProgress, useInstallProgress } from 'frontend/state/InstallProgress'
import { getProgressSummary, rowAmountUnits } from './format'

interface Props {
  element: DMQueueElement
  /** The state of the queue, only for the download it works on */
  state?: DownloadManagerState
  position?: number
  /** Leading hero action, e.g. limiter. */
  extraAction?: ReactNode
  handleClearItem?: (appName: string) => void
  reorder?: {
    dragging: boolean
    dropSide: 'above' | 'below' | null
    moveUp?: () => void
    moveDown?: () => void
    dragHandlers: HTMLAttributes<HTMLDivElement>
  }
}

function convertToTime(time: number, language: string) {
  const date = time ? new Date(time) : new Date()
  const locale = toIntlLocale(language)
  return {
    hour: date.toLocaleTimeString(locale, {
      hour: 'numeric',
      minute: 'numeric'
    }),
    date: date.toLocaleDateString(locale),
    fullDate: date.toLocaleString(locale)
  }
}

/**
 * One game of the downloads: large for the current one, a row for the games
 * which wait or are done
 */
export default function DownloadItem({
  element,
  state,
  position,
  extraAction,
  handleClearItem,
  reorder
}: Props) {
  const { allGames, showDialogModal } = useContext(ContextProvider)
  const { t, i18n } = useTranslation('gamepage')
  const { t: t2 } = useTranslation('translation')
  const navigate = useNavigate()
  const units = useDisplayUnits((state) => state.units)

  const { params, addToQueueTime, endTime, type, startTime, status } = element
  const { appName, runner, path, size, sizeBytes, platformToInstall } = params
  const progress = useProgress(appName, runner)
  const hasStarted = useInstallProgress((state) => {
    const live = state[`${appName}_${runner}`]
    return !!live?.downSpeed || !!live?.percent
  })

  const gameInfo =
    allGames.find((g) => g.app_name === appName && g.runner === runner) ??
    params.gameInfo
  const title =
    gameInfo?.overrides?.title || gameInfo?.title || params.gameInfo?.title
  if (!title) return null

  const isCurrent = state !== undefined
  const isPaused = state === 'idle' || state === 'paused'
  const finished = status === 'done'
  const canceled = status === 'error' || (status === 'abort' && !isCurrent)
  // Paused game waiting in the queue.
  const waitingPaused = !isCurrent && !!element.pausedAt && !status
  const isPreparing =
    isCurrent && !isPaused && !finished && !canceled && !hasStarted
  // Empty for what the user did not change
  const art_cover = gameInfo.overrides?.art_cover || gameInfo.art_cover
  const art_square = gameInfo.overrides?.art_square || gameInfo.art_square
  const isDlc = gameInfo.install?.is_dlc

  const openGamePage = () =>
    void navigate(`/gamepage/${runner}/${appName}`, {
      state: { fromDM: true, gameInfo }
    })

  // using one element for the different states so it doesn't
  // lose focus from the button when using a game controller
  const onMainAction = () => {
    if (finished) return openGamePage()
    if (canceled && handleClearItem) return handleClearItem(appName)

    if (!isCurrent && !waitingPaused) {
      window.api.removeFromDMQueue(appName)
    } else {
      openStopInstallationDialog({
        appName,
        path,
        t,
        progress,
        showDialogModal,
        queued: waitingPaused,
        isUpdate: type === 'update'
      })
    }
  }

  const onPauseOrResume = () => {
    if (isPaused) window.api.resumeCurrentDownload()
    else if (state === 'running') window.api.pauseCurrentDownload()
  }

  const mainLabel = finished
    ? t('Open')
    : isCurrent || waitingPaused
      ? t('button.cancel')
      : t('queue.label.remove')
  const pauseLabel = isPaused ? t('queue.label.resume') : t('queue.label.pause')

  const getBadge = ():
    | ['warning' | 'success' | 'error', typeof Loader, string]
    | null => {
    if (isPreparing) {
      return ['warning', Loader, t2('queue.label.preparing')]
    }
    if (isCurrent ? isPaused : waitingPaused) {
      return ['warning', Pause, t2('queue.label.paused')]
    }
    if (isCurrent) return null
    if (finished) {
      return [
        'success',
        CircleCheck,
        type === 'update'
          ? t2('queue.label.updated')
          : t2('queue.label.downloaded')
      ]
    }
    if (status === 'error') {
      return ['error', CircleX, t2('queue.label.failed')]
    }
    return canceled ? ['error', CircleX, t('queue.label.canceled')] : null
  }
  const badge = getBadge()
  const statusBadge = badge && (
    <Badge variant={badge[0]} glyph={badge[1]}>
      {badge[2]}
    </Badge>
  )

  const { fullDate, hour, date } = convertToTime(
    finished || canceled ? endTime : isCurrent ? startTime : addToQueueTime,
    i18n.language
  )
  const platform = platformToInstall === 'osx' ? 'Mac' : platformToInstall
  const storeName = getStoreName(runner)
  const hasNumericSize = sizeBytes !== undefined
  const sizeText = (!hasNumericSize && size) || formatSize(sizeBytes, units)
  const openProps = isDlc ? {} : pressable(openGamePage)

  const actionButtons = (
    <span className="DownloadItem__actions">
      {reorder && (
        <span className="DownloadItem__reorder">
          <Button
            variant="ghost"
            size="sm"
            onClick={reorder.moveUp}
            aria-disabled={!reorder.moveUp}
            className="DownloadItem__reorderButton"
            aria-label={t2('download-manager.queue.move-up')}
            icon={<Icon glyph={ArrowUp} size="md" />}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={reorder.moveDown}
            aria-disabled={!reorder.moveDown}
            className="DownloadItem__reorderButton"
            aria-label={t2('download-manager.queue.move-down')}
            icon={<Icon glyph={ArrowDown} size="md" />}
          />
        </span>
      )}
      {isCurrent && (
        <Tooltip content={pauseLabel}>
          <Button
            variant="ghost"
            size="md"
            onClick={onPauseOrResume}
            aria-label={pauseLabel}
            icon={<Icon glyph={isPaused ? Play : Pause} size="lg" />}
          >
            {pauseLabel}
          </Button>
        </Tooltip>
      )}
      {finished && isDlc ? (
        <span className="DownloadItem__noAction">-</span>
      ) : (
        <Tooltip content={mainLabel}>
          <Button
            variant={
              finished
                ? 'secondary'
                : isCurrent || waitingPaused
                  ? 'dangerSubtle'
                  : 'ghost'
            }
            size={isCurrent ? 'md' : 'sm'}
            onClick={onMainAction}
            aria-label={mainLabel}
            icon={
              <Icon glyph={finished ? Play : canceled ? Trash2 : X} size="lg" />
            }
          >
            {isCurrent
              ? finished
                ? mainLabel
                : t2('button.cancel')
              : undefined}
          </Button>
        </Tooltip>
      )}
      {extraAction}
    </span>
  )

  const cover = isCurrent ? art_square || art_cover : art_cover || art_square
  const game = (
    <div className="DownloadItem__game">
      {reorder && (
        <span className="DownloadItem__grip" aria-hidden="true">
          <Icon glyph={GripVertical} size="sm" />
        </span>
      )}
      {position !== undefined && (
        <span className="DownloadItem__position">{position}</span>
      )}
      <span
        {...openProps}
        className={classNames('DownloadItem__cover', {
          'DownloadItem__cover--static': isDlc
        })}
        title={title}
      >
        {cover ? (
          <CachedImage src={cover} alt={title} />
        ) : (
          <Icon glyph={Gamepad2} size="lg" />
        )}
        {isCurrent && (
          <StoreBadge
            runner={runner}
            title={storeName}
            className="DownloadItem__coverStore"
          />
        )}
      </span>
      <div className="DownloadItem__text">
        <div className="DownloadItem__titleRow">
          <span
            {...openProps}
            className={classNames('DownloadItem__title', {
              'DownloadItem__title--static': isDlc
            })}
          >
            {title}
          </span>
          {isCurrent && platformToInstall && (
            <PlatformIcon platform={platformToInstall} />
          )}
          {!isCurrent && !handleClearItem && statusBadge}
        </div>
        <span className="DownloadItem__details" title={path}>
          {isCurrent
            ? `${date} ${hour}`
            : [sizeText, platform].filter(Boolean).join(' · ')}
        </span>
        {isCurrent && (
          <>
            {statusBadge}
            <div className="DownloadItem__progress">
              <span className="DownloadItem__progressSummary">
                {isPreparing
                  ? `${t2('queue.label.preparing')}…`
                  : `${sizeText} ${getProgressSummary(
                      progress,
                      rowAmountUnits(hasNumericSize, units)
                    )}`}
              </span>
              <ProgressBar
                size="md"
                tone={isPreparing || isPaused ? 'warning' : 'success'}
                value={isPreparing ? undefined : progress.percent}
                label={t2('queue.label.downloading')}
              />
            </div>
            {actionButtons}
          </>
        )}
      </div>
    </div>
  )

  if (isCurrent) {
    return <div className="DownloadItem DownloadItem--hero">{game}</div>
  }

  return (
    <div
      className={classNames('DownloadItem', 'DownloadItem--row', {
        'DownloadItem--canceled': canceled,
        'DownloadItem--dragging': reorder?.dragging,
        'DownloadItem--dropAbove': reorder?.dropSide === 'above',
        'DownloadItem--dropBelow': reorder?.dropSide === 'below'
      })}
      draggable={!!reorder || undefined}
      {...reorder?.dragHandlers}
    >
      {game}
      {handleClearItem && (
        <span className="DownloadItem__status">{statusBadge}</span>
      )}
      <span className="DownloadItem__type">
        <Badge variant="neutral">
          {type === 'update'
            ? t2('download-manager.install-type.update')
            : t2('download-manager.install-type.install')}
        </Badge>
      </span>
      <span className="DownloadItem__store">
        <StoreBadge runner={runner} title={storeName} />
      </span>
      <span className="DownloadItem__time" title={fullDate}>
        <span>{date}</span>
        <span>{hour}</span>
      </span>
      {actionButtons}
    </div>
  )
}
