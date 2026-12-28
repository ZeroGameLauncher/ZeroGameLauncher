import { useCallback, useEffect, useState, useRef } from 'react'
import { LaunchOption, Runner, type GameInfo } from 'common/types'
import type { SteamLaunchTarget } from 'common/types/steam'

/** Ways to start a game, asked again once it gets installed */
export const useLaunchOptions = (
  appName: string,
  runner?: Runner,
  isInstalled?: boolean
) => {
  const [launchOptions, setLaunchOptions] = useState<LaunchOption[]>([])
  const [reloads, setReloads] = useState(0)

  // A Steam game's options depend on the version picked to launch
  useEffect(() => {
    const onTargetChanged = (event: CustomEvent<{ appName: string }>) => {
      if (event.detail.appName === appName) setReloads((count) => count + 1)
    }
    window.addEventListener('steam-launch-target-changed', onTargetChanged)
    return () => {
      window.removeEventListener('steam-launch-target-changed', onTargetChanged)
    }
  }, [appName])

  useEffect(() => {
    if (!appName || !runner) return
    let cancelled = false
    window.api
      .getLaunchOptions(appName, runner)
      .then((options) => {
        if (!cancelled) setLaunchOptions(options)
      })
      .catch((error) => console.error('Error fetching launch options:', error))
    return () => {
      cancelled = true
    }
  }, [appName, runner, isInstalled, reloads])

  return launchOptions
}

export const isSameLaunchOption = (a: LaunchOption, b: LaunchOption) => {
  if (a.type === 'dlc') {
    return b.type === 'dlc' && a.dlcAppName === b.dlcAppName
  }
  if (a.type === 'altExe') {
    return b.type === 'altExe' && a.executable === b.executable
  }
  return (
    b.type !== 'dlc' &&
    b.type !== 'altExe' &&
    a.name === b.name &&
    a.parameters === b.parameters
  )
}

export interface SteamLaunchTargetsState {
  targets: SteamLaunchTarget[]
  // Chosen id, empty for automatic
  selected: string
  select: (targetId: string) => Promise<void>
  refresh: () => Promise<void>
  // Chosen target, else the default
  effective?: SteamLaunchTarget
  // Launch platform, known offline too
  platform?: string
}

/**
 * The game versions Aurelia can launch a Steam game with, and the user's pick.
 */
export function useSteamLaunchTargets(
  appName: string,
  gameInfo: GameInfo | null | undefined,
  enabled: boolean
): SteamLaunchTargetsState {
  const [targets, setTargets] = useState<SteamLaunchTarget[]>([])
  const [selected, setSelected] = useState('')
  // Pick when settings opened
  const initial = useRef<string>()
  const latest = useRef<string>()

  const active =
    enabled && gameInfo?.runner === 'steam' && !!gameInfo.is_installed
  const installPath = gameInfo?.install?.install_path

  const refresh = useCallback(async () => {
    if (!active) {
      setTargets([])
      return
    }
    const result = await window.api.getSteamLaunchTargets(appName)
    setTargets(result.targets)
    setSelected(result.selected ?? '')
    initial.current ??= result.selected ?? ''
    latest.current ??= result.selected ?? ''
  }, [appName, active])

  useEffect(() => {
    void refresh()
  }, [refresh, installPath])

  // Changed pick applies on settings close
  useEffect(() => {
    initial.current = undefined
    latest.current = undefined
    return () => {
      if (latest.current !== initial.current) {
        void window.api.applySteamLaunchTarget(appName)
      }
    }
  }, [appName])

  const select = useCallback(
    async (targetId: string) => {
      setSelected(targetId)
      latest.current = targetId
      await window.api.setSteamLaunchTarget(appName, targetId)
      // Launch options follow the platform
      window.dispatchEvent(
        new CustomEvent('steam-launch-target-changed', { detail: { appName } })
      )
    },
    [appName]
  )

  const effective =
    targets.find((target) => target.id === selected) ??
    targets.find((target) => target.isDefault)

  // Aurelia lists targets only online
  const platform = active
    ? (effective?.platform ??
      targetIdPlatform(selected) ??
      String(gameInfo?.install?.platform ?? '').toLowerCase())
    : undefined

  return {
    targets,
    selected,
    select,
    refresh,
    effective,
    platform
  }
}

/** Platform encoded in a target id. */
const targetIdPlatform = (targetId: string) =>
  ['linux', 'macos', 'windows'].find((name) => targetId.startsWith(name))
