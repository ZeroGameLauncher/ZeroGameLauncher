import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AntiCheatInfo, GameInfo, Runner, Status } from 'common/types'
import { timestampStore } from 'frontend/helpers/electronStores'
import ContextProvider from 'frontend/state/ContextProvider'
import { useProgress } from 'frontend/state/InstallProgress'
import {
  getStatusLabel,
  handleNonAvailableGames,
  isKnownAsNonAvailable
} from './constants'
import { useAwaited } from '.'

export function useGameStatus(gameInfo: GameInfo, gameSize?: string) {
  const { app_name: appName, runner, is_installed } = gameInfo
  const { thirdPartyManagedApp, isEAManaged, isUbisoftManaged } = gameInfo
  const { libraryStatus, allGames } = useContext(ContextProvider)
  const { percent } = useProgress(appName, runner)
  const { t } = useTranslation('gamepage')
  const [isAvailable, setIsAvailable] = useState(
    () => !isKnownAsNonAvailable(appName)
  )

  const { status, folder, context } =
    libraryStatus.find((game) => game.appName === appName) ?? {}
  const isActive = !!status && status !== 'done'
  const needsCheck = !isActive && is_installed && !thirdPartyManagedApp

  useEffect(() => {
    if (!needsCheck) return
    let isCurrent = true
    void handleNonAvailableGames(appName, runner).then((available) => {
      if (isCurrent) setIsAvailable(available)
    })
    return () => {
      isCurrent = false
    }
  }, [needsCheck, appName, runner, allGames])

  const getStatus = (): Status => {
    if (isActive) return status
    if (thirdPartyManagedApp) {
      return isEAManaged || isUbisoftManaged
        ? 'notInstalled'
        : 'notSupportedGame'
    }
    if (!is_installed) return 'notInstalled'
    return isAvailable ? 'installed' : 'notAvailable'
  }
  const shown = getStatus()

  return {
    status: shown,
    folder: isActive ? folder : undefined,
    statusContext: context,
    label: getStatusLabel({
      status: shown,
      t,
      runner,
      size: gameSize,
      statusContext: context,
      percent
    })
  }
}

export function usePlaytime(gameInfo: GameInfo) {
  const { app_name: appName, runner } = gameInfo
  const [tsInfo, setTsInfo] = useState(timestampStore.get_nodefault(appName))
  const { status } = useGameStatus(gameInfo)

  useEffect(() => {
    const storedInfo = timestampStore.get_nodefault(appName)
    setTsInfo(storedInfo)

    const fetchPlaytime = async () => {
      const playTime = await window.api.fetchPlaytimeFromServer(runner, appName)
      if (!playTime) return
      if (playTime <= (storedInfo?.totalPlayed ?? 0)) return
      const newInfo = {
        firstPlayed: '',
        lastPlayed: '',
        ...storedInfo,
        totalPlayed: playTime
      }
      timestampStore.set(appName, newInfo)
      setTsInfo(newInfo)
    }

    void fetchPlaytime()
  }, [status, appName, runner])

  return {
    totalPlayed: tsInfo?.totalPlayed,
    firstPlayed: tsInfo?.firstPlayed,
    lastPlayed: tsInfo?.lastPlayed
  }
}

export const useAnticheatInfo = (gameInfo: GameInfo) => {
  const [anticheatInfo, setAnticheatInfo] = useState<AntiCheatInfo | null>(null)

  useEffect(() => {
    if (
      gameInfo.runner !== 'sideload' &&
      gameInfo.title &&
      gameInfo.namespace !== undefined
    ) {
      window.api.getAnticheatInfo(gameInfo.namespace).then(setAnticheatInfo)
    }
  }, [gameInfo])

  return anticheatInfo
}

export const useKnownFixes = (appName: string, runner: Runner) =>
  useAwaited(window.api.getKnownFixes, appName, runner)
