import { existsSync } from 'graceful-fs'
import path from 'node:path'
import { InstalledInfo, WineCommandArgs } from 'common/types'
import { sendGameStatusUpdate, startWindowsProcess } from '../../utils'
import { getGameSettings } from '../../game_config'
import { logError, logInfo, LogPrefix, logWarning } from 'backend/logger'
import { getWinePath, runWineCommand, prepareWineSetup } from '../../launcher'
import { libraryManagerMap } from '..'
import { readFile } from 'node:fs/promises'
import { splitArguments } from 'backend/utils/arguments'
import {
  GOGRedistManifest,
  GOGv1Manifest,
  GOGv2Manifest
} from 'common/types/gog'
import { gogdlConfigPath, gogRedistPath, gogSupportPath } from './constants'
import {
  getManifestDependencies,
  isRedistNeeded,
  rememberRedist,
  removeUsedRedists,
  updateRedist
} from './redist'
import { isWindows } from 'backend/constants/environment'

/** Older manifests have names like `English` in place of codes like `en-US` */
function languageName(language?: string): string {
  if (!language) return 'English'
  try {
    const names = new Intl.DisplayNames(['en'], { type: 'language' })
    return names.of(language.split('-')[0]) ?? language
  } catch {
    return language
  }
}

/** Done, a newer one is there already, and done after a restart (twice) */
const INSTALLED_CODES: unknown[] = [0, 1638, 1641, 3010]

/** Asks for administrator rights on Windows, uses Wine elsewhere */
async function runSetupCommand(wineArgs: WineCommandArgs) {
  if (isWindows) {
    const [exe, ...args] = wineArgs.commandParts
    return startWindowsProcess(exe, args, {
      asAdmin: true,
      cwd: wineArgs.startFolder
    })
  }
  return runWineCommand(wineArgs)
}

/**
 * Handles setup instructions like create folders, move files, run exe, create registry entry etc...
 * For Galaxy games only (Windows)
 * As long as wine menu builder is disabled we shouldn't have trash application
 * menu entries
 * @param appName
 * @param installInfo Allows passing install instructions directly
 */
async function setup(
  appName: string,
  installInfo?: InstalledInfo,
  installRedist = true
): Promise<void> {
  const gameInfo = libraryManagerMap['gog'].getGameInfo(appName)
  if (installInfo && gameInfo) {
    gameInfo.install = installInfo
  }
  if (!gameInfo || gameInfo.install.platform !== 'windows') {
    return
  }

  const gameSettings = getGameSettings(appName)
  if (!isWindows && !(await prepareWineSetup(gameInfo, gameSettings))) return

  // Read game manifest
  const manifestPath = path.join(gogdlConfigPath, 'manifests', appName)

  if (!existsSync(manifestPath)) {
    logWarning(
      [
        'SETUP: no manifest for',
        gameInfo.title,
        "unable to continue setup, this shouldn't cause much issues with modern games, but some older titles may need special registry keys"
      ],
      LogPrefix.Gog
    )
    return
  }

  const manifestDataRaw = await readFile(manifestPath, { encoding: 'utf8' })

  let manifestData: GOGv1Manifest | GOGv2Manifest
  try {
    manifestData = JSON.parse(manifestDataRaw)
  } catch (e) {
    logError(['SETUP: Failed to parse game manifest', e], LogPrefix.Gog)
    return
  }

  const { install } = gameInfo
  const lang = languageName(install.language)

  const dependencies = new Set(getManifestDependencies(manifestData))

  const supportDir = path.join(gogSupportPath, appName)
  let gameSupportDir = supportDir // This doesn't need to exist, scriptinterpreter.exe will handle it gracefully
  let gameDirectoryPath = install.install_path!

  // When there is no scummvm in dependencies, proceed with windows paths
  if (
    !isWindows &&
    ![...dependencies].some((dep) => dep.toLowerCase() === 'scummvm')
  ) {
    const toWindowsPath = async (unixPath: string) =>
      getWinePath({ path: unixPath, gameSettings, variant: 'win' })
    gameSupportDir = await toWindowsPath(gameSupportDir)
    gameDirectoryPath = await toWindowsPath(gameDirectoryPath)
  }

  const sendRedistStatus = (context: string) =>
    sendGameStatusUpdate({ appName, runner: 'gog', status: 'redist', context })

  const runCommand = async (commandParts: string[], startFolder?: string) =>
    runSetupCommand({
      commandParts,
      gameSettings,
      wait: false,
      protonVerb: 'run',
      gameInstallPath: install.install_path,
      // The prefix was checked above
      skipPrefixCheckIKnowWhatImDoing: true,
      startFolder: startFolder ?? install.install_path
    })

  const runInstallScript = async (
    executable: string,
    productId: string,
    language: string,
    buildId: string | number | undefined,
    extraArgs: string[] = []
  ) =>
    runCommand([
      executable,
      '/VERYSILENT',
      `/DIR=${gameDirectoryPath}`,
      `/Language=${language}`,
      `/LANG=${language}`,
      `/ProductId=${productId}`,
      `/galaxyclient`,
      `/buildId=${buildId}`,
      `/versionName=${install.version}`,
      ...extraArgs,
      '/nodesktopshorctut', // YES THEY MADE A TYPO
      '/nodesktopshortcut'
    ])

  sendRedistStatus('GOG')
  if (manifestData.version === 1) {
    const { support_commands, timestamp } = manifestData.product
    const commands = existsSync(supportDir) ? (support_commands ?? []) : []
    for (const { languages, gameID, executable } of commands) {
      if (
        !languages.includes(install.language ?? 'English') &&
        !languages.includes(lang) &&
        !languages.includes('Neutral')
      ) {
        continue
      }
      await runInstallScript(
        path.join(supportDir, gameID, executable),
        gameID,
        lang.toLowerCase(),
        timestamp
      )
    }
  } else {
    const products = manifestData.products.filter(
      ({ productId }) =>
        productId === appName || install.installedDLCs?.includes(productId)
    )
    const langCode = `/lang-code=${install.language || 'en-US'}`
    const isiPath = path.join(
      gogRedistPath,
      '__redist/ISI/scriptinterpreter.exe'
    )
    if (!manifestData.scriptInterpreter) {
      for (const { productId, temp_executable } of products) {
        if (!temp_executable?.length) continue
        await runInstallScript(
          path.join(supportDir, productId, temp_executable),
          productId,
          lang.toLowerCase(),
          install.buildId,
          [langCode]
        )
      }
    } else if (existsSync(isiPath)) {
      // Run scriptinterpreter for every installed product
      for (const { productId } of products) {
        await runInstallScript(isiPath, productId, lang, install.buildId, [
          langCode,
          `/supportDir=${gameSupportDir}`
        ])
      }
    } else {
      logError(
        [
          "Script interpreter couldn't be found",
          isiPath,
          'to try again restart Zero and',
          isWindows ? 'reinstall the game' : 'delete wine prefix of the game'
        ],
        LogPrefix.Gog
      )
    }
  }

  // Install redistributables according to redist manifest
  const gogRedistManifestPath = path.join(
    gogRedistPath,
    '.gogdl-redist-manifest'
  )

  if (existsSync(gogRedistManifestPath) && installRedist) {
    const gogRedistManifestDataRaw = await readFile(gogRedistManifestPath, {
      encoding: 'utf-8'
    })
    let gogRedistManifestData: GOGRedistManifest
    try {
      gogRedistManifestData = JSON.parse(gogRedistManifestDataRaw)
    } catch (e) {
      logError(['SETUP: Failed to parse redist manifest:', e], LogPrefix.Gog)
      return
    }

    const redists: GOGRedistManifest['depots'] = []
    for (const dep of dependencies) {
      const foundDep = gogRedistManifestData.depots.find(
        (depot) => depot.dependencyId === dep
      )
      if (!foundDep) {
        logWarning(
          ['SETUP: Was not able to find redist data for', dep],
          LogPrefix.Gog
        )
        continue
      }

      if (!foundDep.executable.path.length) {
        logInfo(['SETUP: skipping redist', dep], LogPrefix.Gog)
        continue
      }
      if (isRedistNeeded(dep, foundDep.manifest)) redists.push(foundDep)
    }

    const isMissing = ({ executable }: (typeof redists)[number]) =>
      executable.path.startsWith('__redist') &&
      !existsSync(path.join(gogRedistPath, executable.path))
    if (isWindows && redists.some(isMissing)) {
      await updateRedist(['ISI', ...redists.map((dep) => dep.dependencyId)])
    }

    for (const foundDep of redists) {
      const dep = foundDep.dependencyId
      const exePath = path.join(gogRedistPath, foundDep.executable.path)
      const commandParts = [
        exePath,
        ...splitArguments(foundDep.executable.arguments, false)
      ]

      // HACKS zone

      // Force hands-free setup for PHYSXLEGACY
      if (dep === 'PHYSXLEGACY') {
        commandParts.unshift('msiexec', '/i')
        commandParts.push('/qb')
      }

      logInfo(
        ['SETUP: Installing redist', foundDep.readableName],
        LogPrefix.Gog
      )

      sendRedistStatus(foundDep.readableName)
      const { code } = await runCommand(commandParts, gogRedistPath)
      if (isWindows && INSTALLED_CODES.includes(code)) {
        rememberRedist(dep, foundDep.manifest)
      }
    }
    if (isWindows && redists.length) await removeUsedRedists(appName)
  }

  logInfo('Setup: Finished', LogPrefix.Gog)
}

export default setup
