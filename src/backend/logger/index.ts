import { getGameSettings } from 'backend/game_config'
import { GlobalConfig } from 'backend/config'
import { formatSystemInfo, getSystemInfo } from 'backend/utils/systeminfo'
import { backendEvents } from 'backend/backend_events'

import {
  LogPrefix,
  RunnerToLogPrefixMap,
  type RunnerOrComet,
  GameLogType,
  getLogFilePath
} from './formatter'
import LogWriter from './log_writer'

import type { Runner } from 'common/types'

export { LogPrefix, RunnerToLogPrefixMap, getLogFilePath }

let appLogWriter: LogWriter
const runnerLogWriters = new Map<RunnerOrComet, LogWriter>()

export const logDebug = (...params: Parameters<LogWriter['logDebug']>) => {
  appLogWriter.logDebug(...params)
}
export const logInfo = (...params: Parameters<LogWriter['logInfo']>) => {
  appLogWriter.logInfo(...params)
}
export const logWarning = (...params: Parameters<LogWriter['logWarning']>) => {
  appLogWriter.logWarning(...params)
}
export const logError = (...params: Parameters<LogWriter['logError']>) => {
  appLogWriter.logError(...params)
}

export function getRunnerLogWriter(runner: RunnerOrComet) {
  const writer = runnerLogWriters.get(runner)
  if (writer) return writer

  const globalConfig = GlobalConfig.get().getSettings()
  const newWriter = new LogWriter(
    getLogFilePath({ runner }),
    false,
    globalConfig.disableLogs
  )
  runnerLogWriters.set(runner, newWriter)
  return newWriter
}

export async function createGameLogWriter(
  appName: string,
  runner: Runner,
  type: GameLogType = 'launch'
): Promise<LogWriter> {
  const logsDisabledGlobally = GlobalConfig.get().getSettings().disableLogs
  const logsDisabledPerGame =
    type === 'launch' ? !getGameSettings(appName).verboseLogs : false

  return new LogWriter(
    getLogFilePath({ appName, runner, type }),
    false,
    logsDisabledGlobally || logsDisabledPerGame
  )
}

function logSystemInfo() {
  appLogWriter.logInfo(
    ['System Information:', getSystemInfo().then(formatSystemInfo)],
    LogPrefix.Backend
  )
}

export function init() {
  // Add a basic error handler to our stdout/stderr. If we don't do this,
  // the main `process.on('uncaughtException', ...)` handler catches them (and
  // presents an error message to the user, which is hardly necessary for
  // "just" failing to write to the streams)
  for (const channel of ['stdout', 'stderr'] as const) {
    process[channel].once('error', (error: Error) => {
      appLogWriter.writeString(`Error writing to ${channel}: ${error.stack}`)

      process[channel].on('error', () => {
        // Silence further write errors
      })
    })
  }

  const globalConfig = GlobalConfig.get()
  const globalSettings = globalConfig.getSettings()
  appLogWriter = new LogWriter(
    getLogFilePath({}),
    true,
    globalSettings.disableLogs
  )

  if (globalSettings.disableLogs)
    appLogWriter.logWarning(
      'IMPORTANT: Logs are disabled. Enable logs before reporting any issue',
      { forceLog: true }
    )

  if (globalConfig.loadError)
    appLogWriter.logError(
      [
        'config.json was damaged, using the default settings:',
        globalConfig.loadError
      ],
      LogPrefix.Backend
    )

  // Reading it starts a few programs
  if (!globalSettings.disableLogs) logSystemInfo()

  backendEvents.on('settingChanged', ({ key, oldValue, newValue }) => {
    if (key === 'disableLogs') {
      for (const writer of [appLogWriter, ...runnerLogWriters.values()])
        writer.isDisabled = Boolean(newValue)
      if (!newValue) logSystemInfo()
    }
    appLogWriter.logInfo([
      'Settings key',
      key,
      'changed from',
      oldValue,
      'to',
      newValue
    ])
  })
}
