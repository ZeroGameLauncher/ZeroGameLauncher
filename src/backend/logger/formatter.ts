import { homedir } from 'os'
import { join } from 'path'
import { isMac, isWindows } from '../constants/environment'
import { portableTools } from '../constants/portable'
import type { Runner } from 'common/types'

/**
 * Returns the base directory to store all logs
 */
function getBaseLogPath(): string {
  if (portableTools) return join(portableTools, 'logs')
  if (isWindows) {
    const localAppData =
      process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
    return join(localAppData, 'Zero', 'logs')
  }
  if (isMac) {
    return join(homedir(), 'Library', 'Logs', 'Zero Game Launcher')
  }
  const stateHome =
    process.env.XDG_STATE_HOME ?? join(homedir(), '.local', 'state')
  return join(stateHome, 'Zero', 'logs')
}

// Which game log to return. By default, the launch log is returned.
export type GameLogType =
  | 'launch'
  | 'install'
  | 'import'
  | 'repair'
  | 'update'
  | 'setup'
export type GetLogFileArgs =
  // Our own log
  | { appName?: undefined; runner?: undefined }
  // Runner log
  | { appName?: undefined; runner: RunnerOrComet }
  // Game log
  | { appName: string; runner: Runner; type?: GameLogType }

/**
 * Returns the path to the log file of a game / runner / Zero
 * @param args Parameters to find the log file. See {@link GetLogFileArgs}
 */
export function getLogFilePath(args: GetLogFileArgs): string {
  let relativeFilePath: string
  if (!(args?.appName || args?.runner)) {
    relativeFilePath = 'zero'
  } else if (args.runner && !args.appName) {
    relativeFilePath = join('runners', args.runner)
  } else {
    const { appName, runner, type = 'launch' } = args
    relativeFilePath = join('games', `${appName}_${runner}`, type)
  }

  return join(getBaseLogPath(), relativeFilePath + '.log')
}

export async function formatLogMessage(
  message: unknown,
  logLevel: LogLevel,
  logPrefix: LogPrefix
): Promise<string> {
  const prefixes: string[] = []

  const now = new Date()
  const timePrefix = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((n) => n.toString().padStart(2, '0'))
    .join(':')
  prefixes.push(`(${timePrefix})`)

  const logLevelPrefix = `[${logLevel}]:`.padEnd(MaxLogLevelLength + 3, ' ')
  prefixes.push(logLevelPrefix)

  if (logPrefix)
    prefixes.push(`[${logPrefix}]:`.padEnd(MaxLogPrefixLength + 3, ' '))

  const joinedPrefixes = prefixes.join(' ')
  const messageStr = await convertUnknownToString(message)
  // HACK: Return an empty string if `messageStr` is empty. This is done to skip
  //       logging completely if we only have (usually hardcoded) prefixes
  if (!messageStr.length) return ''
  return `${joinedPrefixes} ${messageStr}`
}

async function convertUnknownToString(message: unknown): Promise<string> {
  if (Array.isArray(message)) {
    const messageParts = await Promise.all(message.map(convertUnknownToString))
    return messageParts.join(' ')
  }

  if (
    typeof message === 'string' ||
    typeof message === 'number' ||
    typeof message === 'boolean'
  )
    return message.toString()

  if (message instanceof Promise) return convertUnknownToString(await message)
  if (message instanceof Error) return message.stack ?? message.message

  // Some values, such as `undefined`, have no JSON
  return JSON.stringify(message, null, 2) ?? String(message)
}

export type RunnerOrComet = Runner | 'comet'

interface FullLogOptions {
  prefix?: LogPrefix
  forceLog?: boolean
}
export type LogOptions = FullLogOptions | LogPrefix

export const LogPrefix = {
  General: '',
  Legendary: 'Legendary',
  Gog: 'Gog',
  Nile: 'Nile',
  Zoom: 'Zoom',
  Itchio: 'Itchio',
  Steam: 'Steam',
  WineDownloader: 'WineDownloader',
  ToolInstaller: 'ToolInstaller',
  GlobalConfig: 'GlobalConfig',
  ProtocolHandler: 'ProtocolHandler',
  Frontend: 'Frontend',
  Backend: 'Backend',
  Runtime: 'Runtime',
  Shortcuts: 'Shortcuts',
  WineTricks: 'Winetricks',
  Connection: 'Connection',
  DownloadManager: 'DownloadManager',
  ExtraGameInfo: 'ExtraGameInfo',
  Sideload: 'Sideload',
  LogUploader: 'LogUploader',
  ImportExport: 'ImportExport',
  HumbleBundle: 'HumbleBundle',
  EA: 'EA',
  Ubisoft: 'Ubisoft'
}
export type LogPrefix = (typeof LogPrefix)[keyof typeof LogPrefix]

const MaxLogPrefixLength = Math.max(
  ...Object.values(LogPrefix).map((prefix) => prefix.length)
)

export const RunnerToLogPrefixMap: Record<Runner, LogPrefix> = {
  legendary: LogPrefix.Legendary,
  gog: LogPrefix.Gog,
  nile: LogPrefix.Nile,
  sideload: LogPrefix.Sideload,
  zoom: LogPrefix.Zoom,
  itchio: LogPrefix.Itchio,
  steam: LogPrefix.Steam,
  'humble-bundle': LogPrefix.HumbleBundle,
  ea: LogPrefix.EA,
  ubisoft: LogPrefix.Ubisoft
}

export const LogLevel = ['DEBUG', 'INFO', 'WARNING', 'ERROR'] as const
export type LogLevel = (typeof LogLevel)[number]

const MaxLogLevelLength = Math.max(...LogLevel.map((level) => level.length))
