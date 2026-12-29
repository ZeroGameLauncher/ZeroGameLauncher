import { existsSync, rmSync } from 'graceful-fs'
import { join } from 'path'

import { AppSettings, GameSettings } from 'common/types'
import {
  GlobalConfig,
  migrateLegacyBooleans,
  readConfigFile,
  writeConfigFile
} from './config'
import { logError, logInfo, LogPrefix } from 'backend/logger'
import { isMac, isWindows } from './constants/environment'
import { sharedWinePrefix, gamesConfigPath, userHome } from './constants/paths'

/** Settings a game takes from the global ones until it has its own */
const INHERITED_SETTINGS = [
  'autoInstallDxvk',
  'autoInstallDxvkNvapi',
  'autoInstallVkd3d',
  'DXVKFpsCap',
  'preferSystemLibs',
  'autoSyncSaves',
  'enableEsync',
  'enableMsync',
  'enableFSR',
  'enableFsync',
  'enableWineWayland',
  'enableHDR',
  'hdrMode',
  'nvapiMode',
  'disableNTSync',
  'fsr4Upgrade',
  'dlssUpgrade',
  'useOptiScaler',
  'umuGameId',
  'disableProtonFixes',
  'enableWoW64',
  'enableDXVKFpsLimit',
  'maxSharpness',
  'launcherArgs',
  'nvidiaPrime',
  'offlineMode',
  'enviromentOptions',
  'wrapperOptions',
  'savesPath',
  'showFps',
  'showMangohud',
  'targetExe',
  'useGameMode',
  'battlEyeRuntime',
  'eacRuntime',
  'beforeLaunchScriptPath',
  'afterLaunchScriptPath',
  'gamescope',
  'verboseLogs',
  'advertiseAvxForRosetta'
] as const satisfies (keyof AppSettings)[]

const settingsPath = (appName: string) =>
  join(gamesConfigPath, `${appName}.json`)

/**
 * The settings of a game. They always come from its file and the current global
 * ones, a copy in the memory would miss later changes of those.
 */
export function getGameSettings(appName: string): GameSettings {
  const globalSettings = GlobalConfig.get().getSettings()

  const defaults = {
    ...Object.fromEntries(
      INHERITED_SETTINGS.map((key) => [key, globalSettings[key]])
    ),
    enviromentOptions: [...globalSettings.enviromentOptions],
    language: '', // we want to fallback to '' always here, fallback lang for games should be ''
    steamRuntime: globalSettings.defaultSteamRuntime ?? false
  } as GameSettings

  // only set the `disableUMU` default value when getting settings for a new game
  // we want it to be `undefined` for games that were installed already
  const path = settingsPath(appName)
  if (!existsSync(path)) defaults.disableUMU = false

  const { data, error } = readConfigFile(path)
  if (error) {
    logError(
      [`Settings file is damaged, please check ${path}:`, error],
      LogPrefix.Backend
    )
  }
  const gameSettings = (data[appName] ?? {}) as GameSettings
  migrateLegacyBooleans(gameSettings)

  if (!isWindows) {
    defaults.wineVersion = globalSettings.wineVersion
    defaults.winePrefix = globalSettings.winePrefix || sharedWinePrefix
    if (isMac) {
      defaults.wineCrossoverBottle = globalSettings.wineCrossoverBottle
    }
    if (gameSettings.winePrefix) {
      gameSettings.winePrefix = gameSettings.winePrefix.replace(/^~/, userHome)
    }
  }

  return { ...defaults, ...gameSettings }
}

/** Values are written as they are, also when they match the global ones. */
export function saveGameSettings(appName: string, config: GameSettings) {
  const settings: Partial<GameSettings> = { ...config }
  const { defaultSteamRuntime } = GlobalConfig.get().getSettings()
  if (settings.steamRuntime === defaultSteamRuntime) {
    delete settings.steamRuntime
  }
  writeConfigFile(settingsPath(appName), {
    [appName]: settings,
    version: 'v0',
    explicit: true
  })
}

export function setGameSetting(appName: string, key: string, value: unknown) {
  logInfo(`${appName}: Setting ${key} to ${JSON.stringify(value)}`)
  saveGameSettings(appName, { ...getGameSettings(appName), [key]: value })
}

/** A later installation starts with the default ones */
export const removeGameSettings = (appName: string) =>
  rmSync(settingsPath(appName), { force: true })
