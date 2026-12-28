import { LogPrefix, logDebug, logError, logInfo } from 'backend/logger'
import { libraryManagerMap } from '..'
import { GameConfig } from 'backend/game_config'
import { sendGameStatusUpdate, startWindowsProcess } from 'backend/utils'
import { runWineCommand, prepareWineSetup } from 'backend/launcher'
import { isWindows } from 'backend/constants/environment'

/**
 * Handles installing dependencies for games that include PostInstall scripts
 */
export default async function setup(
  appName: string,
  installedPath?: string
): Promise<void> {
  const gameInfo = libraryManagerMap['nile'].getGameInfo(appName)
  if (!gameInfo) {
    logError([`Could not find game info for ${appName}. Skipping setup`])
    return
  }

  const { title, install } = gameInfo
  const basePath = installedPath ?? install.install_path
  if (!basePath) {
    logError(`Could not find install path for ${title}. Skipping setup`)
    return
  }

  const fuel = libraryManagerMap['nile'].fetchFuelJSON(appName, basePath)
  if (!fuel) {
    logError(
      ['Cannot install dependencies for', title, 'without a fuel.json'],
      LogPrefix.Nile
    )
    return
  }

  if (!fuel.PostInstall?.length) {
    logInfo(['No PostInstall instructions for', title], LogPrefix.Nile)
    return
  }

  logInfo('Running setup instructions', LogPrefix.Nile)

  const gameSettings = GameConfig.get(appName).config
  if (!isWindows && !(await prepareWineSetup(gameInfo, gameSettings))) return

  logDebug(['PostInstall:', fuel.PostInstall], LogPrefix.Nile)

  sendGameStatusUpdate({
    appName,
    runner: 'nile',
    status: 'redist',
    context: 'AMAZON'
  })

  // Actual setup logic
  for (const { Command, Args } of fuel.PostInstall) {
    const args = Args ?? []
    logInfo(['Setup: Executing', Command, ...args], LogPrefix.Nile)

    if (isWindows) {
      await startWindowsProcess(Command, args, { cwd: basePath })
      continue
    }

    await runWineCommand({
      gameSettings,
      gameInstallPath: basePath,
      commandParts: [Command, ...args],
      wait: true,
      protonVerb: 'run',
      startFolder: basePath
    })
  }
}
