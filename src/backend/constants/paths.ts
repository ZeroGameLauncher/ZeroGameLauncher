import { app } from 'electron'
import { existsSync } from 'fs'
import { homedir } from 'os'
import { join, resolve } from 'path'
import { env } from 'process'

import { isFlatpak } from './environment'
import { portableData, portableRoot, portableTools } from './portable'

export const userHome = homedir()
export const flatpakHome =
  (isFlatpak && env.XDG_DATA_HOME?.replace('/data', '')) || userHome

export const appFolder = portableData ?? join(app.getPath('appData'), 'heroic')
export const storesPath = join(appFolder, 'stores')
export const userDataPath = app.getPath('userData')
export const toolsPath = portableTools ?? join(appFolder, 'tools')
/** For programs on Linux and macOS, which use the home folder otherwise */
export const toolsCachePath = join(toolsPath, 'cache')
export const runtimePath = join(toolsPath, 'runtimes')
export const defaultUmuPath = join(runtimePath, 'umu', 'umu_run.py')
export const configPath = join(appFolder, 'config.json')
export const gamesConfigPath = join(appFolder, 'settings', 'GamesConfig')
export const shortcutIconsFolder = join(appFolder, 'icons')
export const defaultInstallFolder = portableRoot
  ? join(portableRoot, 'Games')
  : join(userHome, 'Games', 'Zero')
// The games of an imported Heroic setup keep using its prefixes
const heroicPrefixDir = join(userHome, 'Games', 'Heroic', 'Prefixes')
export const defaultWinePrefixDir = existsSync(heroicPrefixDir)
  ? heroicPrefixDir
  : join(
      portableRoot ? defaultInstallFolder : join(userHome, 'Games', 'Zero'),
      'Prefixes'
    )
export const sharedWinePrefix = join(defaultWinePrefixDir, 'shared')
export const defaultWinePrefix = join(defaultWinePrefixDir, 'default')

export const publicDir = resolve(
  __dirname,
  '..',
  app.isPackaged ? '' : '../public'
)

// Built preload scripts live next to the main process bundle
// (`build/preload/`). The webview preload is built from
// `src/webviewPreload/index.ts`, see `electron.vite.config.ts`.
const preloadDir = resolve(__dirname, '..', 'preload')

export const mainPreloadPath = join(preloadDir, 'index.js')

export const fakeEpicExePath = fixAsarPath(
  join(publicDir, 'bin', 'x64', 'win32', 'EpicGamesLauncher.exe')
)

export const galaxyCommunicationExePath = fixAsarPath(
  join(publicDir, 'bin', 'x64', 'win32', 'GalaxyCommunication.exe')
)

export const webviewPreloadPath = fixAsarPath(
  join('file://', preloadDir, 'webviewPreload.js')
)

/**
 * Fix path for packed files with asar, else will do nothing.
 * @param origin  original path
 * @returns fixed path
 */
export function fixAsarPath(origin: string): string {
  if (!origin.includes('app.asar.unpacked')) {
    return origin.replace('app.asar', 'app.asar.unpacked')
  }
  return origin
}

export const windowIcon = fixAsarPath(join(publicDir, 'icon.png'))
