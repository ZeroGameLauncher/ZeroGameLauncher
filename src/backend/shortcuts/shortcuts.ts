import sanitize from 'sanitize-filename'
import { app, nativeImage, shell } from 'electron'
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rm,
  writeFileSync
} from 'graceful-fs'
import { IconIcns } from '@shockpkg/icon-encoder'
import { dirname, isAbsolute, join } from 'path'
import { logError, logInfo, LogPrefix, logWarning } from 'backend/logger'
import { GlobalConfig } from '../config'
import { GameInfo } from 'common/types'
import { getIcon } from './utils'
import { addNonSteamGame } from './nonesteamgame/nonesteamgame'
import { libraryManagerMap } from 'backend/storeManagers'
import { isMac } from 'backend/constants/environment'
import { portableRoot, zeroExe } from 'backend/constants/portable'
import { userHome } from 'backend/constants/paths'
import type { Game } from 'common/types/game_manager'

function saveShortcut(file: string, content: string, mode?: number) {
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content, { mode })
    logInfo(`Shortcut saved on ${file}`, LogPrefix.Backend)
  } catch (error) {
    logError([`Could not save the shortcut ${file}:`, error], LogPrefix.Backend)
  }
}

/**
 * Adds a desktop shortcut to $HOME/Desktop and to /usr/share/applications
 * so that the game can be opened from the start menu and the desktop folder.
 * Both can be disabled with addDesktopShortcuts and addStartMenuShortcuts
 * @async
 * @public
 */
export async function addShortcuts(game: Game, fromMenu?: boolean) {
  const gameInfo = game.getGameInfo()
  if (gameInfo.install.is_dlc) return

  const { app_name, runner, title } = gameInfo

  logInfo(`Adding shortcuts for ${title}`, LogPrefix.Backend)
  const { addDesktopShortcuts, addStartMenuShortcuts, addSteamShortcuts } =
    GlobalConfig.get().getSettings()

  if (addSteamShortcuts && runner !== 'steam') {
    addNonSteamGame(game)
  }

  const launchWithProtocol = `heroic://launch?appName=${app_name}&runner=${runner}`
  const [desktopFile, menuFile] = shortcutFiles(gameInfo.title)
  if (!desktopFile || !menuFile) {
    return
  }

  switch (process.platform) {
    case 'linux': {
      const icon = await getIcon(gameInfo.app_name, gameInfo)
      // No protocol registration needed on this computer
      const opener = portableRoot
        ? `"${zeroExe()
            .replace(/["`$\\]/g, '\\\\$&')
            .replaceAll('%', '%%')}"`
        : 'xdg-open'
      const shortcut = `[Desktop Entry]
Name=${gameInfo.title}
Exec=${opener} "${launchWithProtocol}"
Terminal=false
Type=Application
Icon=${icon}
Categories=Game;
`

      if (addDesktopShortcuts || fromMenu) {
        //777 = -rwxrwxrwx
        saveShortcut(desktopFile, shortcut, 0o777)
      }
      if (addStartMenuShortcuts || fromMenu) {
        saveShortcut(menuFile, shortcut)
      }
      break
    }
    case 'win32': {
      const shortcutOptions: Electron.ShortcutDetails = {
        // No protocol registration needed on this computer
        target: zeroExe(),
        args: `"${launchWithProtocol}"`
      }
      let executable = gameInfo.install.executable
      if (gameInfo.runner === 'gog') {
        try {
          executable = libraryManagerMap['gog'].getExecutable(app_name)
        } catch (error) {
          // The shortcut works without the icon of the game
          executable = undefined
          logWarning([`No icon for ${title}:`, error], LogPrefix.Backend)
        }
      }
      if (executable) {
        shortcutOptions.icon = isAbsolute(executable)
          ? executable
          : join(gameInfo.install.install_path ?? '', executable)
        shortcutOptions.iconIndex = 0
      }

      if (addDesktopShortcuts || fromMenu) {
        shell.writeShortcutLink(desktopFile, shortcutOptions)
      }

      if (addStartMenuShortcuts || fromMenu) {
        shell.writeShortcutLink(menuFile, shortcutOptions)
      }
      break
    }
    case 'darwin': {
      if (addStartMenuShortcuts || fromMenu) {
        await generateMacOsApp(gameInfo)
      }
      break
    }
  }
}

/**
 * Removes a desktop shortcut from $HOME/Desktop and to $HOME/.local/share/applications
 * @async
 * @public
 */
export async function removeShortcuts(game: Game) {
  const gameInfo = game.getGameInfo()
  if (gameInfo.install.is_dlc) return

  const [desktopFile, menuFile] = shortcutFiles(gameInfo.title)

  for (const file of new Set([desktopFile, menuFile])) {
    if (!file) continue
    rm(file, { recursive: isMac, force: true }, () =>
      logInfo(`Shortcut ${file} removed`, LogPrefix.Backend)
    )
  }
}

export function shortcutFiles(gameTitle: string): [string?, string?] {
  const name = sanitize(gameTitle)

  switch (process.platform) {
    case 'linux':
      return [
        `${app.getPath('desktop')}/${name}.desktop`,
        `${userHome}/.local/share/applications/${name}.desktop`
      ]
    case 'win32':
      return [
        `${app.getPath('desktop')}\\${name}.lnk`,
        `${app.getPath('appData')}\\Microsoft\\Windows\\Start Menu\\Programs\\${name}.lnk`
      ]
    case 'darwin': {
      const appFolder = join(userHome, 'Applications', `${name}.app`)
      return [appFolder, appFolder]
    }
    default:
      return []
  }
}

async function generateMacOsApp(gameInfo: GameInfo) {
  const { app_name, runner } = gameInfo

  logInfo('Generating macOS shortcut', LogPrefix.Backend)

  // shortcutFiles => [desktop, menu] on mac, we don't add desktop shortcut
  const appShortcut = shortcutFiles(gameInfo.title)[1]
  const macOSFolder = `${appShortcut}/Contents/MacOS`
  const resourcesFolder = `${appShortcut}/Contents/Resources`
  const plistFile = `${appShortcut}/Contents/Info.plist`

  mkdirSync(resourcesFolder, { recursive: true })

  // convert the icon to icns
  const isIconIcns = await convertPngToICNS(app_name, gameInfo, resourcesFolder)

  // if the icon was converted, we can continue
  if (isIconIcns) {
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
	<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
	<plist version="1.0">
	<dict>
		<key>CFBundleExecutable</key>
		<string>run.sh</string>
		<key>CFBundleIconFile</key>
		<string>shortcut.icns</string>
		<key>CFBundleInfoDictionaryVersion</key>
		<string>1.0</string>
		<key>CFBundlePackageType</key>
		<string>APPL</string>
		<key>CFBundleSignature</key>
		<string>????</string>
		<key>CFBundleVersion</key>
		<string>1.0</string>
	</dict>
	</plist>
  `
    // create the macOS folder
    mkdirSync(macOSFolder, { recursive: true })

    // write plist file
    writeFileSync(plistFile, plist)

    // write the run.sh file
    const launchCommand = buildMacOsShortcutLaunchCommand(
      app.getPath('exe'),
      app_name,
      runner
    )
    const shortcut = `#!/bin/bash
    # autogenerated file - do not edit

      ${launchCommand}
    `
    writeFileSync(`${macOSFolder}/run.sh`, shortcut)

    // make the run.sh file executable
    chmodSync(`${macOSFolder}/run.sh`, '755')
  } else {
    logError('Error generating MacOS App', LogPrefix.Backend)
    // remove the .app folder
    if (appShortcut) {
      rm(appShortcut, { recursive: true }, () =>
        logInfo('Temporary MacOS App removed', LogPrefix.Backend)
      )
    }
  }
}

async function convertPngToICNS(
  app_name: string,
  gameInfo: GameInfo,
  dest: string
) {
  try {
    const iconPath = await getIcon(app_name, gameInfo)
    const png = nativeImage
      .createFromBuffer(readFileSync(iconPath))
      .resize({ width: 512 })
      .crop({ x: 0, y: 0, width: 512, height: 512 })
      .toPNG()

    const icns = new IconIcns()
    icns.addFromPng(png, ['ic11'], true)
    writeFileSync(`${dest}/shortcut.icns`, icns.encode())

    return true
  } catch (error) {
    logError(['Error converting icon to icns:', error], LogPrefix.Backend)
    return false
  }
}

export function buildMacOsShortcutLaunchCommand(
  executable: string,
  appName: string,
  runner: string
) {
  const launchUrl = `heroic://launch?appName=${appName}&runner=${runner}`
  return `"${executable}" --no-gui "${launchUrl}"`
}
