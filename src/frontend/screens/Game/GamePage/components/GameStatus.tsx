import React, { useContext } from 'react'
import GameContext from '../../GameContext'
import { GameInfo, InstallProgress } from 'common/types'
import { formatSize } from 'common/format'
import { getProgress } from 'frontend/helpers'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ProgressBar } from 'frontend/components/UI'
import { useDisplayUnits } from 'frontend/state/DisplayUnits'

interface Props {
  gameInfo: GameInfo
  progress: InstallProgress
}

const GameStatus = ({ gameInfo, progress }: Props) => {
  const { t } = useTranslation('gamepage')
  const { runner, is, statusContext } = useContext(GameContext)

  const units = useDisplayUnits((state) => state.units)

  const { is_installed } = gameInfo

  function getInstallLabel(): React.ReactNode {
    const { eta, bytes, percent } = progress
    // The amount is in MiB
    const amount =
      percent !== undefined && bytes
        ? `${formatSize(bytes * 1024 ** 2, units)}${eta ? ` \u00b7 ETA ${eta}` : ''}`
        : ''

    if (runner === 'gog' && is.notInstallable) {
      return t('status.gog-goodie')
    }

    if (is.notSupportedGame) {
      return t('status.this-game-uses-third-party')
    }

    if (is.notAvailable) {
      return t('status.gameNotAvailable')
    }

    if (is.installingRedist) {
      return t('status.redist', { redist: statusContext || '' })
    }

    if (is.uninstalling) {
      return t('status.uninstalling')
    }

    if (is.reparing) {
      return `${t('status.reparing')} ${percent ? `${percent}%` : '...'}`
    }

    if (is.moving) {
      // Same shape as an install: amount done and time left, next to the bar.
      if (amount) return `${t('status.moving-short')} ${amount}`

      // Steam: sizing the install and closing Steam come before the copy.
      // Other stores report no progress, so they keep the long-running text.
      return runner === 'steam'
        ? `${t('status.moving-preparing')} ...`
        : `${t('status.moving')} ...`
    }

    const currentProgress = getProgress(progress) >= 99 ? '' : amount || '...'

    if (statusContext === 'paused') {
      return t('status.paused')
    }

    if (is.updating && is_installed) {
      if (!currentProgress) {
        return `${t('status.processing')}...`
      }
      return `${t('status.updating')} ${currentProgress}`
    }

    if (!is.updating && (is.installing || is.importing)) {
      if (!currentProgress) {
        return `${t('status.processing')}...`
      }
      const statusString = is.importing
        ? t('status.importing')
        : t('status.installing')
      return `${statusString} ${currentProgress}`
    }

    if (is.queued) {
      return t('status.queued')
    }

    if (is_installed) {
      return null
    }

    return t('status.notinstalled')
  }

  const label = getInstallLabel()
  const moveHasProgress = progress.percent !== undefined && !!progress.bytes
  // A Steam move shows the animated "preparing" bar until the copy reports.
  const preparingMove = is.moving && runner === 'steam' && !moveHasProgress
  const showProgress =
    is.installing ||
    is.updating ||
    (is.moving && (moveHasProgress || preparingMove))

  if (!label && !showProgress) {
    return null
  }

  return (
    <div className="gameStatus">
      {showProgress && (
        <ProgressBar
          tone={preparingMove ? 'warning' : 'success'}
          size="md"
          showValue
          className="installProgress"
          value={preparingMove ? undefined : getProgress(progress)}
          label={
            statusContext === 'paused'
              ? t('status.paused')
              : is.moving
                ? t('status.moving-short')
                : t('status.installing')
          }
        />
      )}
      <p className="gameStatus__label">
        {is.installing ? <Link to={'/download-manager'}>{label}</Link> : label}
      </p>
    </div>
  )
}

export default GameStatus
