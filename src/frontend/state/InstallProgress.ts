import { useRef } from 'react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

import type { InstallProgress, Runner } from 'common/types'

type StoreType = Record<`${string}_${Runner}`, InstallProgress>

const useInstallProgressRaw = create<StoreType>()(() => ({}))

const storeKey = (appName: string, runner: Runner) =>
  `${appName}_${runner}` as const

/**
 * A resumed download reports its own counter, which can be lower than what was
 * already shown. Keep the highest percent until the install is cleared.
 */
export function mergeProgress(
  previous: InstallProgress | undefined,
  next: InstallProgress
): InstallProgress {
  if (previous?.percent === undefined || next.percent === undefined) {
    return next
  }
  return { ...next, percent: Math.max(previous.percent, next.percent) }
}

window.api.onProgressUpdate((e, { appName, progress, runner }) => {
  if (!progress || !runner) return
  const key = storeKey(appName, runner)
  useInstallProgressRaw.setState({
    [key]: mergeProgress(useInstallProgressRaw.getState()[key], progress)
  })
})

export function clearInstallProgress(appName: string, runner?: Runner) {
  if (!runner) return
  const key = storeKey(appName, runner)
  useInstallProgressRaw.setState((state) => {
    if (!(key in state)) return state
    const next = { ...state }
    delete next[key]
    return next
  }, true)
}

export const useInstallProgress = <T>(
  selector: Parameters<typeof useShallow<StoreType, T>>[0]
) => useInstallProgressRaw(useShallow(selector))

const NO_PROGRESS: InstallProgress = { eta: '00:00:00', percent: 0 }

/** The last known progress of an install, which stays while it is paused */
export function useProgress(appName: string, runner: Runner): InstallProgress {
  const live = useInstallProgress((state) => state[storeKey(appName, runner)])
  const last = useRef(NO_PROGRESS)
  if (live) last.current = live
  return last.current
}
