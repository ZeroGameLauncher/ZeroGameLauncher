import {
  DetectSavePathsResult,
  GameSettings,
  InstalledInfo,
  Runner
} from 'common/types'
import { GOGCloudSavesLocation, SaveFolderVariable } from 'common/types/gog'
import { getWinePath, setupWineEnvVars, verifyWinePrefix } from './launcher'
import { logDebug, LogPrefix, logInfo, logError, logWarning } from './logger'
import { GameConfig } from './game_config'
import { getSavePathFingerprint } from 'common/utils'
import {
  copyMissingSaveFiles,
  getSavePathMigrations,
  shouldPreserveSavePaths
} from './cloud_saves/migrate'
import { resolveEpicSavePath } from './cloud_saves/epic_resolver'
import { resolveWindowsPathInPrefix } from './cloud_saves/paths'
import { LegendaryUser } from './storeManagers/legendary/user'
import { parseLegendaryOutput } from './cloud_saves/parse'
import { isAbsolute, normalize } from 'path'
import {
  existsSync,
  readFileSync,
  realpathSync,
  writeFileSync
} from 'graceful-fs'
import { app } from 'electron'
import { libraryManagerMap } from 'backend/storeManagers'
import { legendaryInstalled } from './storeManagers/legendary/constants'

const migrateSavePaths = async (
  appName: string,
  runner: Runner,
  newPaths: string | GOGCloudSavesLocation[]
): Promise<void> => {
  const settings = await libraryManagerMap[runner]
    .getGame(appName)
    .getSettings()

  for (const [from, to] of getSavePathMigrations(runner, settings, newPaths)) {
    const copied = copyMissingSaveFiles(from, to)
    if (copied > 0) {
      logInfo(
        [
          'Copied',
          `${copied}`,
          'save files from the old location',
          from,
          'to',
          to
        ],
        LogPrefix.Backend
      )
    }
  }
}

export async function getDefaultSavePath(
  appName: string,
  runner: Runner,
  alreadyDefinedGogSaves: GOGCloudSavesLocation[]
): Promise<string | GOGCloudSavesLocation[]> {
  if (!supportsDetection(runner)) return ''

  const result =
    runner === 'gog'
      ? (await resolveGogSaveLocations(appName, alreadyDefinedGogSaves))
          .locations
      : await getDefaultLegendarySavePath(appName)

  await migrateSavePaths(appName, runner, result)
  return result
}

const supportsDetection = (runner: Runner): runner is 'gog' | 'legendary' =>
  runner === 'gog' || runner === 'legendary'

const isUsablePath = (path?: string) => !!path && isAbsolute(path)

async function getDefaultLegendarySavePath(appName: string): Promise<string> {
  const game = libraryManagerMap['legendary'].getGame(appName)
  const { save_folder, save_path } = game.getGameInfo()
  logInfo(
    ['Computing save path for save folder', save_folder],
    LogPrefix.Legendary
  )

  const accountId = LegendaryUser.getUserInfo()?.account_id
  const gameSettings = await game.getSettings()
  const resolvedSavePath = await resolveEpicSavePath({
    gameInfo: game.getGameInfo(),
    gameSettings,
    accountId,
    isNative: game.isNative()
  })
  if (resolvedSavePath) {
    logInfo(
      ['Resolved save path locally:', resolvedSavePath],
      LogPrefix.Legendary
    )
    return resolvedSavePath
  }

  if (save_path) {
    logDebug(
      ['Legendary has a save path stored, discarding it:', save_path],
      LogPrefix.Legendary
    )
    // FIXME: This isn't really that safe
    try {
      const installed = JSON.parse(readFileSync(legendaryInstalled, 'utf-8'))
      installed[appName].save_path = null
      writeFileSync(
        legendaryInstalled,
        JSON.stringify(installed, undefined, '  ')
      )
    } catch (e) {
      logError(['Failed to discard save path:', e], LogPrefix.Legendary)
      return save_path
    }
  }

  if (!game.isNative()) {
    await verifyWinePrefix(gameSettings)
  }

  logInfo(['Computing default save path for', appName], LogPrefix.Legendary)
  const res = await libraryManagerMap['legendary'].runRunnerCommand(
    [
      'sync-saves',
      appName,
      '--skip-upload',
      '--skip-download',
      '--accept-path'
    ],
    {
      abortId: appName + '-savePath',
      logMessagePrefix: 'Getting default save path',
      env: game.isNative() ? {} : setupWineEnvVars(gameSettings)
    }
  )

  const parsed = parseLegendaryOutput(res.stdout, res.stderr)

  if (parsed.state === 'failed') {
    logError(
      [
        'Unable to compute default save path for',
        appName,
        `(${parsed.reason})`
      ],
      LogPrefix.Legendary
    )
    return ''
  }

  // Legendary writes the path to `installed.json`, so refresh the cached copy
  // before reading it back.
  libraryManagerMap['legendary'].refreshInstalled()
  const newSavePath =
    parsed.computedPath ||
    libraryManagerMap['legendary'].getGameInfo(appName, true)?.save_path
  if (!newSavePath) {
    logError(
      ['Unable to compute default save path for', appName],
      LogPrefix.Legendary
    )
    return ''
  }
  logInfo(['Computed save path:', newSavePath], LogPrefix.Legendary)
  return newSavePath
}

async function resolveGogSaveLocations(
  appName: string,
  alreadyDefinedGogSaves: GOGCloudSavesLocation[],
  reuseDefined = true
): Promise<{ locations: GOGCloudSavesLocation[]; complete: boolean }> {
  const game = libraryManagerMap['gog'].getGame(appName)
  const gameSettings = await game.getSettings()
  const installInfo = game.getGameInfo().install as InstalledInfo | undefined

  if (!installInfo?.install_path) {
    logWarning(
      ['Unable to resolve save paths for', appName, 'without install data'],
      LogPrefix.Gog
    )
    return { locations: alreadyDefinedGogSaves, complete: false }
  }

  const saveInfo = await libraryManagerMap['gog']
    .getSaveSyncLocation(appName, installInfo)
    .catch((error) => {
      logError(
        ['Failed to get save locations for', appName, error],
        LogPrefix.Gog
      )
    })
  if (!saveInfo?.enabled) {
    logWarning(['Unable to get save locations for', appName], LogPrefix.Gog)
    return { locations: alreadyDefinedGogSaves, complete: false }
  }

  const { platform, install_path } = installInfo
  const locations = [...saveInfo.locations]

  // If no save locations are defined, assume the default
  if (!locations.length) {
    const clientId = libraryManagerMap['gog'].readInfoFile(appName)?.clientId
    locations.push({
      name: '__default',
      location:
        platform === 'windows'
          ? `%LocalAppData%/GOG.com/Galaxy/Applications/${clientId}/Storage/Shared/Files`
          : `$HOME/Library/Application Support/GOG.com/Galaxy/Applications/${clientId}/Storage`
    })
  }

  const gogVariableMap: Record<string, string> = {
    INSTALL: install_path,
    SAVED_GAMES: '%USERPROFILE%/Saved Games',
    APPLICATION_DATA_LOCAL: '%LOCALAPPDATA%',
    APPLICATION_DATA_LOCAL_LOW: '%APPDATA%\\..\\LocalLow',
    APPLICATION_DATA_ROAMING: '%APPDATA%',
    APPLICATION_SUPPORT: '$HOME/Library/Application Support',
    DOCUMENTS: game.isNative()
      ? app.getPath('documents')
      : '%USERPROFILE%\\Documents'
  } satisfies Record<SaveFolderVariable, string>
  const resolvedLocations: GOGCloudSavesLocation[] = []
  let complete = true
  for (const { name, location } of locations) {
    // If a location with the same name already has a path set,
    // skip doing all this work
    const defined = alreadyDefinedGogSaves.find((save) => save.name === name)
    if (reuseDefined && defined?.location.length) {
      resolvedLocations.push(defined)
      complete &&= isAbsolute(defined.location)
      continue
    }

    // Get all GOG-defined variables out of the path & resolve them
    let hasUnknownVariables = false
    const path = location.replace(
      /<\?(\w+)\?>/g,
      (_match, variable: string) => {
        if (gogVariableMap[variable]) return gogVariableMap[variable]
        hasUnknownVariables = true
        logWarning(
          [
            'Unknown save path variable:',
            `${variable},`,
            'User will have to manually set the path'
          ],
          LogPrefix.Gog
        )
        return variable
      }
    )

    // Path now contains no more GOG-defined variables, but might
    // still contain Windows (%NAME%) or Unix ($NAME) ones
    const absolutePath = hasUnknownVariables
      ? ''
      : game.isNative()
        ? resolveNativePath(path)
        : await resolveWinePath(path, gameSettings)

    if (isUsablePath(absolutePath)) {
      logInfo(['Resolved save location', name, absolutePath], LogPrefix.Gog)
      resolvedLocations.push({ name, location: absolutePath })
    } else {
      logWarning(
        ['Could not resolve save location', name, 'for', appName],
        LogPrefix.Gog
      )
      complete = false
      resolvedLocations.push({ name, location: defined?.location ?? '' })
    }
  }

  return { locations: resolvedLocations, complete }
}

/** Fills in the variables of a path: %NAME% on Windows, $NAME elsewhere */
const fillInVariables = (path: string) =>
  path.replace(
    process.platform === 'win32' ? /%([^%]+)%/g : /\$(\w+)/g,
    (match, name: string) => process.env[name] ?? match
  )

function resolveNativePath(path: string): string {
  const absolutePath = normalize(fillInVariables(path))
  try {
    return existsSync(absolutePath) ? realpathSync(absolutePath) : absolutePath
  } catch {
    logWarning(
      ['Failed to run `realpath` on', `"${absolutePath}"`],
      LogPrefix.Gog
    )
    return absolutePath
  }
}

async function resolveWinePath(
  path: string,
  gameSettings: GameSettings
): Promise<string> {
  // Wine already resolves symlinks and ./.. for us,
  // so no need to run `realpathSync` here
  const winePath = await getWinePath({ path, gameSettings })
  if (winePath) return winePath
  try {
    return resolveWindowsPathInPrefix(path, gameSettings.winePrefix) ?? ''
  } catch (error) {
    logWarning(
      ['Failed to resolve save location in the wine prefix', error],
      LogPrefix.Gog
    )
    return ''
  }
}

type PathDetectionOrigin = 'settings' | 'refresh'

const cancelledPathDetections = new Set<string>()

const pathDetectionKey = (
  appName: string,
  runner: Runner,
  origin: PathDetectionOrigin
) => `${origin}:${runner}:${appName}`

/** What the save paths were (or would now be) detected for */
async function readPathConfiguration(
  appName: string,
  runner: 'gog' | 'legendary'
) {
  const game = libraryManagerMap[runner].getGame(appName)
  const settings = await game.getSettings()
  const fingerprint = getSavePathFingerprint(
    game.getGameInfo(),
    settings,
    process.platform !== 'win32'
  )
  return { settings, fingerprint, gameConfig: GameConfig.get(appName) }
}

export async function detectAndPersistSavePaths(
  appName: string,
  runner: Runner,
  origin: PathDetectionOrigin = 'settings'
): Promise<DetectSavePathsResult> {
  if (!supportsDetection(runner)) {
    return { paths: '', updated: false }
  }

  const detectionKey = pathDetectionKey(appName, runner, origin)
  cancelledPathDetections.delete(detectionKey)

  const { settings, fingerprint, gameConfig } = await readPathConfiguration(
    appName,
    runner
  )

  try {
    let paths: string | GOGCloudSavesLocation[]
    let complete: boolean
    if (runner === 'gog') {
      const result = await resolveGogSaveLocations(
        appName,
        settings.gogSaves ?? [],
        false
      )
      paths = result.locations
      complete = result.complete
    } else {
      paths = await getDefaultLegendarySavePath(appName)
      complete = isUsablePath(paths)
    }

    if (!complete) {
      logWarning(
        ['Could not fully resolve save locations for', appName],
        LogPrefix.Backend
      )
      return { paths, updated: false }
    }
    if (cancelledPathDetections.delete(detectionKey)) {
      return { paths, updated: false, cancelled: true }
    }

    await migrateSavePaths(appName, runner, paths)
    gameConfig.setSetting(runner === 'gog' ? 'gogSaves' : 'savesPath', paths)
    gameConfig.setSetting('savesPathFingerprint', fingerprint)
    gameConfig.setSetting('savePathIsCustom', false)
    return { paths, updated: true }
  } catch (error) {
    cancelledPathDetections.delete(detectionKey)
    logError(
      ['Failed to detect save paths for', appName, `${error}`],
      LogPrefix.Backend
    )
    return { paths: '', updated: false }
  }
}

export const cancelSavePathsDetection = (appName: string, runner: Runner) => {
  if (!supportsDetection(runner)) {
    return
  }
  cancelledPathDetections.add(pathDetectionKey(appName, runner, 'settings'))
}

export async function refreshSavePathsIfConfigurationChanged(
  appName: string,
  runner: Runner
): Promise<boolean> {
  if (!supportsDetection(runner)) {
    return false
  }

  const { settings, fingerprint, gameConfig } = await readPathConfiguration(
    appName,
    runner
  )
  const usable =
    runner === 'gog'
      ? (settings.gogSaves ?? []).some(({ location }) => isUsablePath(location))
      : isUsablePath(settings.savesPath)

  // Existing installs have no fingerprint; adopt their configuration only when
  // it is usable, otherwise let the detection below try to resolve it.
  if (!settings.savesPathFingerprint && usable) {
    gameConfig.setSetting('savesPathFingerprint', fingerprint)
    gameConfig.setSetting('savePathIsCustom', true)
    logInfo(
      ['Adopted the current save path configuration for', appName],
      LogPrefix.Backend
    )
    return false
  }

  if (settings.savesPathFingerprint === fingerprint) {
    return false
  }

  if (shouldPreserveSavePaths(settings, fingerprint)) {
    gameConfig.setSetting('savesPathFingerprint', fingerprint)
    logInfo(
      [
        'Preserved custom save paths for',
        appName,
        'after configuration change'
      ],
      LogPrefix.Backend
    )
    return false
  }

  const result = await detectAndPersistSavePaths(appName, runner, 'refresh')
  if (result.updated) {
    logInfo(
      ['Wine configuration changed, recalculated save paths for', appName],
      LogPrefix.Backend
    )
  }
  return result.updated
}
