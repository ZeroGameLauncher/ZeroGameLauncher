import type LogWriter from 'backend/logger/log_writer'
import { logInfo, logWarning, LogPrefix } from 'backend/logger'
import { sendGameStatusUpdate } from 'backend/utils'
import type { CallRunnerOptions, OutputStream } from 'common/types'
import type {
  SteamLinuxRuntimeChoice,
  SteamLinuxRuntimeGame,
  SteamLinuxRuntimeSettings
} from 'common/types/steam'
import { runAurelia } from './aurelia'
import { onJsonLines } from './helpers'
import type {
  AureliaGameLinuxRuntimeResponse,
  AureliaLinuxRuntimeAutoInstallResponse,
  AureliaLinuxRuntimeEvent,
  AureliaLinuxRuntimeResponse
} from './aurelia_types'

/**
 * Follows `aurelia play --json` output for Steam Linux Runtime events:
 * logs the runtime in use and shows a runtime download as a pre-launch step.
 */
export function linuxRuntimeOutputHandler(
  appName: string,
  logWriter: LogWriter
): (output: string, stream?: OutputStream) => void {
  const show = (context?: string) =>
    sendGameStatusUpdate({
      appName,
      runner: 'steam',
      status: context === undefined ? 'playing' : 'redist',
      context
    })

  const handle = (event: Partial<AureliaLinuxRuntimeEvent>) => {
    if (event.event !== 'linux_runtime' || !event.name) return
    switch (event.state) {
      case 'applied':
        void logWriter.logInfo(`Running in ${event.name}`)
        break
      case 'installing':
        void logWriter.logInfo(`Installing ${event.name}`)
        show(event.name)
        break
      case 'progress':
        show(
          event.percent === undefined
            ? event.name
            : `${event.name} · ${Math.round(event.percent)}%`
        )
        break
      case 'installed':
        void logWriter.logInfo(`Installed ${event.name}`)
        show()
        break
      case 'install_failed':
        void logWriter.logWarning(
          `Could not install ${event.name}: ${event.error ?? 'unknown error'}`
        )
        show()
        break
    }
  }

  // Streams interleave, so each has its own lines
  const streams = { stdout: onJsonLines(handle), stderr: onJsonLines(handle) }
  return (output: string, stream: OutputStream = 'stderr') =>
    streams[stream](output)
}

/** Adds runtime events to `play` output. */
export function withLinuxRuntimeEvents(
  commandParts: string[],
  options: CallRunnerOptions = {}
): CallRunnerOptions {
  const { abortId, logWriters, onOutput } = options
  // Play runs use the app id
  if (commandParts[0] !== 'play' || !abortId || !logWriters?.length) {
    return options
  }
  const handleRuntime = linuxRuntimeOutputHandler(abortId, logWriters[0])
  return {
    ...options,
    onOutput: (output, child, stream) => {
      handleRuntime(output, stream)
      onOutput?.(output, child, stream)
    }
  }
}

/** Aurelia's Steam Linux Runtime switches, undefined when it cannot tell */
export async function getSteamLinuxRuntimeSettings(): Promise<
  SteamLinuxRuntimeSettings | undefined
> {
  try {
    const [runtime, autoInstall] = await Promise.all([
      runAurelia<AureliaLinuxRuntimeResponse>(['config', 'linux-runtime']),
      runAurelia<AureliaLinuxRuntimeAutoInstallResponse>([
        'config',
        'linux-runtime-auto-install'
      ])
    ])
    return {
      enabled: runtime.linux_runtime ?? true,
      autoInstall: autoInstall.linux_runtime_auto_install ?? true
    }
  } catch (error) {
    logWarning(
      ['Unable to read Steam Linux Runtime settings', error],
      LogPrefix.Steam
    )
    return undefined
  }
}

/** Set one Steam Linux Runtime switch. */
export async function setSteamLinuxRuntimeSetting(
  key: 'enabled' | 'autoInstall',
  value: boolean
): Promise<SteamLinuxRuntimeSettings | undefined> {
  const command =
    key === 'enabled' ? 'linux-runtime' : 'linux-runtime-auto-install'
  await runAurelia(['config', command, value ? 'on' : 'off'])
  logInfo(['Steam Linux Runtime', command, 'set to', value], LogPrefix.Steam)
  return getSteamLinuxRuntimeSettings()
}

/** The runtime of a game, with a choice it is changed first */
export async function steamLinuxRuntimeOf(
  appId: string,
  choice?: SteamLinuxRuntimeChoice
): Promise<SteamLinuxRuntimeGame> {
  const result = await runAurelia<AureliaGameLinuxRuntimeResponse>([
    'config',
    'game',
    appId,
    ...(choice ? ['--linux-runtime', choice] : [])
  ])
  return {
    choice: result.linux_runtime,
    effective: result.linux_runtime_effective
  }
}
