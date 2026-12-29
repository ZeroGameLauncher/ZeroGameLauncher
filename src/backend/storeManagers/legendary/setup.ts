import { join } from 'path'
import { libraryManagerMap } from '..'
import { sendGameStatusUpdate } from 'backend/utils'
import { enable, getStatus, isEnabled } from './eos_overlay'
import { splitArguments } from 'backend/utils/arguments'
import { logError, LogPrefix } from 'backend/logger'
import { runWineCommand } from 'backend/launcher'
import { getGameSettings } from 'backend/game_config'
import { epicRedistPath } from './constants'
import { isLinux } from 'backend/constants/environment'
import LogWriter from 'backend/logger/log_writer'

export const legendarySetup = async (appName: string, logWriter: LogWriter) => {
  const gameInfo = libraryManagerMap['legendary'].getGame(appName).getGameInfo()
  if (!gameInfo) {
    return
  }

  sendGameStatusUpdate({
    appName,
    runner: 'legendary',
    status: 'redist',
    context: 'EPIC'
  })

  const gameSettings = getGameSettings(appName)

  // Fixes games like Fallout New Vegas and Dishonored: Death of the Outsider
  await runWineCommand({
    gameSettings,
    commandParts: [
      'reg',
      'add',
      'HKEY_CLASSES_ROOT\\com.epicgames.launcher',
      '/f'
    ],
    wait: true,
    protonVerb: 'run'
  })

  const { platform, install_path = '' } = gameInfo.install
  if (
    platform &&
    ['Windows', 'Win32', 'windows'].includes(platform) &&
    !gameInfo.isEAManaged &&
    !gameInfo.isUbisoftManaged
  ) {
    try {
      const { manifest } = await libraryManagerMap['legendary'].getInstallInfo(
        appName,
        platform
      )
      const { path, args } = manifest.prerequisites ?? {}
      if (path) {
        await runWineCommand({
          gameSettings,
          gameInstallPath: install_path,
          commandParts: [
            join(install_path, path),
            ...splitArguments(args, false)
          ],
          wait: true,
          protonVerb: 'run'
        })
      }
    } catch (error) {
      logError(`getInstallInfo failed with ${error}`)
    }
  }

  const installer = gameInfo.isEAManaged
    ? ['EAappInstaller.exe', 'EAX_LAUNCH_CLIENT=0', 'IGNORE_INSTALLED=1']
    : gameInfo.isUbisoftManaged
      ? ['UbisoftConnectInstaller.exe', '/S']
      : undefined
  if (installer) {
    const [exe, ...args] = installer
    try {
      await runWineCommand({
        gameSettings,
        commandParts: [join(epicRedistPath, exe), ...args],
        wait: true,
        protonVerb: 'run'
      })
    } catch (e) {
      logError(`Failed to run ${exe}: ${e}`, LogPrefix.Legendary)
    }
  }

  // We only want to enable the EOS Overlay on linux
  // On windows, the overlay is installed globally
  // On mac, the overlay doesn't work
  if (isLinux) {
    if (!getStatus().isInstalled) {
      void logWriter.logInfo('EOS Overlay: Not Installed')
    } else if (!(await isEnabled(appName))) {
      void logWriter.logInfo('EOS Overlay: Enabling')
      await enable(appName)
    }
  }
}
