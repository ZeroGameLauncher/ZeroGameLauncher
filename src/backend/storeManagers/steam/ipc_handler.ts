import { addHandler } from 'backend/ipc'
import { SteamUser } from './user'
import { libraryManagerMap } from '..'
import {
  getSteamDownloadLimit,
  getAureliaIdleTimeout,
  setAureliaIdleTimeout,
  getAureliaExitWithApp,
  setAureliaExitWithApp,
  getSteamPlatformSwitchInstall,
  getSteamRuntimeStatus,
  runAurelia,
  setSteamDownloadLimit,
  setSteamPlatformSwitchInstall
} from './aurelia'
import { describeError, isSteamSupported } from './utils'
import {
  getSteamLinuxRuntimeSettings,
  setSteamLinuxRuntimeSetting,
  getSteamLinuxRuntime,
  setSteamLinuxRuntime
} from './linux_runtime'
import { logError, logWarning, LogPrefix } from 'backend/logger'
import { isLinux } from 'backend/constants/environment'
import {
  isGptkRunner,
  cancelSteamWineStop,
  ensureSteamWineRunner
} from './launch_options'

addHandler('getSteamUsers', () => SteamUser.getAccounts())

addHandler('isSteamSupported', () => isSteamSupported())

addHandler('getSteamDlcInfo', async (_e, appName, noCache) =>
  libraryManagerMap['steam'].getDLCInfo(appName, noCache)
)

addHandler('getSteamInstallLibraries', async (_e, platform) =>
  libraryManagerMap['steam'].getInstallLibraries(platform)
)

addHandler('getSteamDownloadLimit', async () => getSteamDownloadLimit())
addHandler('getAureliaIdleTimeout', async () => getAureliaIdleTimeout())
addHandler('setAureliaIdleTimeout', async (_e, minutes) =>
  setAureliaIdleTimeout(minutes)
)
addHandler('getAureliaExitWithApp', async () => getAureliaExitWithApp())
addHandler('setAureliaExitWithApp', async (_e, enabled) =>
  Promise.resolve(setAureliaExitWithApp(enabled))
)

addHandler('setSteamDownloadLimit', async (_e, kbit) =>
  setSteamDownloadLimit(kbit)
)

// Only Linux has two versions to switch between
addHandler('getSteamPlatformSwitchInstall', async () => {
  if (!isLinux) return undefined
  try {
    return await getSteamPlatformSwitchInstall()
  } catch (error) {
    logError(
      ['Unable to read the platform switch setting', describeError(error)],
      LogPrefix.Steam
    )
    return undefined
  }
})

addHandler('setSteamPlatformSwitchInstall', async (_e, mode) => {
  try {
    return await setSteamPlatformSwitchInstall(mode)
  } catch (error) {
    logError(
      ['Unable to set the platform switch setting', describeError(error)],
      LogPrefix.Steam
    )
    throw error
  }
})

addHandler('getSteamCloudSyncStatus', (_e, appName) =>
  libraryManagerMap['steam'].getGame(appName).getCloudSyncStatus()
)

addHandler('runSteamCloudSync', async (_e, appName, direction) =>
  libraryManagerMap['steam'].getGame(appName).runCloudSync(direction)
)

addHandler('resolveSteamCloudSync', async (_e, appName, resolve) =>
  libraryManagerMap['steam'].getGame(appName).resolveCloudSync(resolve)
)

addHandler('listSteamCloudFiles', async (_e, appName) =>
  libraryManagerMap['steam'].getGame(appName).listCloudFiles()
)

addHandler('setSteamDlcEnabled', async (_e, dlcAppId, enabled) =>
  // setDlcEnabled operates on the DLC's app id, not a specific game instance.
  libraryManagerMap['steam'].getGame(dlcAppId).setDlcEnabled(dlcAppId, enabled)
)

addHandler('getSteamLinuxRuntimeSettings', async () =>
  getSteamLinuxRuntimeSettings()
)

addHandler('setSteamLinuxRuntimeSetting', async (_e, key, value) =>
  setSteamLinuxRuntimeSetting(key, value)
)

addHandler('getSteamLinuxRuntime', async (_e, appName) =>
  getSteamLinuxRuntime(appName)
)

addHandler('setSteamLinuxRuntime', async (_e, appName, choice) =>
  setSteamLinuxRuntime(appName, choice)
)

addHandler('getSteamLaunchTargets', async (_e, appName) =>
  libraryManagerMap['steam'].getGame(appName).getLaunchTargets()
)

addHandler('setSteamLaunchTarget', (_e, appName, targetId) =>
  libraryManagerMap['steam'].getGame(appName).setLaunchTarget(targetId)
)

addHandler('applySteamLaunchTarget', (_e, appName) =>
  libraryManagerMap['steam'].getGame(appName).applyLaunchTarget()
)

addHandler('getSteamRuntimeStatus', async () => {
  let status = await getSteamRuntimeStatus()
  if (status.installed && !status.runnerConfigured) {
    await ensureSteamWineRunner(false).catch((error) => {
      logWarning(
        [
          'Could not configure the Windows Steam Wine runner',
          describeError(error)
        ],
        LogPrefix.Steam
      )
    })
    status = await getSteamRuntimeStatus()
  }
  return status
})

async function steamWineAction(
  failure: string,
  action: () => Promise<unknown>
) {
  try {
    await action()
    return { status: 'done' as const }
  } catch (error) {
    logError([failure, describeError(error)], LogPrefix.Steam)
    return { status: 'error' as const, error: describeError(error) }
  }
}

// Opens the Windows Steam installer under Wine
addHandler('installSteamWineRuntime', async () =>
  steamWineAction('Failed to install the in-Wine Steam runtime', async () => {
    cancelSteamWineStop()
    await ensureSteamWineRunner()
    await runAurelia(['steam-wine', 'install'])
  })
)

// Opens the Windows Steam client so the user can sign in
addHandler('loginSteamWineRuntime', async () =>
  steamWineAction('Failed to open the in-Wine Steam sign-in', async () => {
    cancelSteamWineStop()
    await ensureSteamWineRunner()
    await runAurelia(['steam-wine', 'login'])
  })
)

// Selected Wine used to install and run the Windows Steam client
addHandler('setSteamWineRunner', async (_e, bin) =>
  steamWineAction('Failed to set the Windows Steam Wine runner', async () => {
    if (bin && isGptkRunner(bin)) {
      throw new Error('Game Porting Toolkit cannot run Windows Steam.')
    }
    await runAurelia(['config', 'steam-wine-runner', bin || ''])
  })
)

// Stops the Windows Steam client, including one left running after sign-in
addHandler('stopSteamWineRuntime', async () =>
  steamWineAction('Failed to stop the in-Wine Steam client', async () => {
    cancelSteamWineStop()
    await runAurelia(['steam-wine', 'stop'])
  })
)

addHandler('logoutSteamAccount', async () => SteamUser.logout())
