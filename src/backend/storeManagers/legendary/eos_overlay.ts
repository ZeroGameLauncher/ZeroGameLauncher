import { dialog } from 'electron'
import { existsSync, readFileSync } from 'graceful-fs'
import { t } from 'i18next'
import { join } from 'path'

import { logError, LogPrefix, logWarning } from 'backend/logger'
import { callAbortController } from 'backend/utils/aborthandler'
import { sendGameStatusUpdate } from 'backend/utils'
import { libraryManagerMap } from '..'
import { LegendaryCommand, ValidWinePrefix } from './commands'
import { Path } from 'backend/schemas'
import { toolsPath } from 'backend/constants/paths'
import { legendaryConfigPath } from './constants'
import { isLinux } from 'backend/constants/environment'

import { EOS_OVERLAY } from 'common/utils'
import type { CallRunnerOptions, GameStatus } from 'common/types'

const currentVersionPath = () =>
  join(legendaryConfigPath, 'overlay_version.json')
const installedVersionPath = () =>
  join(legendaryConfigPath, 'overlay_install.json')
const defaultInstallPath = () => join(toolsPath, 'eos_overlay')

type OverlayCommand = Extract<LegendaryCommand, { subcommand: 'eos-overlay' }>

const runLegendary = async (
  command: LegendaryCommand,
  options: Omit<CallRunnerOptions, 'abortId'> = {}
) =>
  libraryManagerMap['legendary'].runRunnerCommand(command, {
    ...options,
    abortId: EOS_OVERLAY
  })

const isInstalled = () => existsSync(installedVersionPath())

const sendStatus = (status: GameStatus['status']) =>
  sendGameStatusUpdate({
    appName: EOS_OVERLAY,
    runner: 'legendary',
    status
  })

export function getStatus(): {
  isInstalled: boolean
  version?: string
  install_path?: string
} {
  if (!isInstalled()) {
    return { isInstalled: false }
  }

  const { version, install_path } = JSON.parse(
    readFileSync(installedVersionPath(), 'utf-8')
  )

  if (install_path !== defaultInstallPath()) {
    logWarning(
      'EOS Overlay is not installed in default location, permission issues might arise',
      LogPrefix.Legendary
    )
  }

  return { isInstalled: true, version, install_path }
}

export async function getLatestVersion(): Promise<string> {
  if (!existsSync(currentVersionPath())) {
    // HACK: `overlay_version.json` isn't created when the overlay isn't installed
    if (!isInstalled()) {
      return ''
    }
    await updateInfo()
    if (!existsSync(currentVersionPath())) {
      logError(
        'EOS Overlay information not found after manual update. User is probably not logged in anymore',
        LogPrefix.Legendary
      )
      return ''
    }
  }
  const { buildVersion }: { buildVersion: string } = JSON.parse(
    readFileSync(currentVersionPath(), 'utf-8')
  ).data
  return buildVersion
}

export async function updateInfo() {
  // Without the overlay being installed, this will do nothing at all.
  // So we can just skip running the command if that's the case
  if (!isInstalled()) {
    return
  }

  await runLegendary(
    { subcommand: 'status' },
    { logMessagePrefix: 'Updating EOS Overlay information' }
  )
}

/**
 * Installs the EOS overlay
 * @returns The error encountered when installing, if any
 */
export async function install() {
  sendStatus(isInstalled() ? 'updating' : 'installing')

  const command: OverlayCommand = {
    subcommand: 'eos-overlay',
    action: 'install',
    '--path': Path.parse(defaultInstallPath())
  }

  let downloadSize = 0
  // Run download without -y to get the install size
  await runLegendary(command, {
    logMessagePrefix: 'Getting EOS Overlay install size',
    onOutput: (output: string) => {
      const size = output.match(/Download size: ([\d.]+) MiB/)?.[1]
      if (size) {
        downloadSize = parseFloat(size)
        callAbortController(EOS_OVERLAY)
      }
    }
  })

  const game = libraryManagerMap['legendary'].getGame(EOS_OVERLAY)
  game.setCurrentDownloadSize(downloadSize)

  // And now actually install it
  const { error } = await runLegendary(
    { ...command, '-y': true },
    {
      logMessagePrefix: 'Installing EOS Overlay',
      onOutput: (output: string) => {
        game.onInstallOrUpdateOutput(
          'installing',
          output,
          downloadSize * 1024 ** 2
        )
      }
    }
  )

  sendStatus('done')

  return error
}

/**
 * Removes the EOS overlay
 * Asks the user to confirm the removal
 * @returns True if the overlay was removed, False if it wasn't
 */
export async function remove(): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    title: t('setting.eosOverlay.removeConfirmTitle'),
    message: t('setting.eosOverlay.removeConfirm'),
    buttons: [t('box.yes'), t('box.no')]
  })
  if (response === 1) {
    return false
  }

  await runLegendary({
    '-y': true,
    subcommand: 'eos-overlay',
    action: 'remove'
  })
  return true
}

export async function enable(
  appName: string
): Promise<{ wasEnabled: boolean; installNow?: boolean }> {
  if (!isInstalled()) {
    const { response } = await dialog.showMessageBox({
      title: t('setting.eosOverlay.notInstalledTitle'),
      message: t('setting.eosOverlay.notInstalledMsg'),
      buttons: [t('box.yes'), t('box.no')]
    })
    // Installing the overlay requires some frontend work, so we can't just do it in the backend alone
    return { wasEnabled: false, installNow: response === 0 }
  }

  // Can't install the overlay if we don't have a valid prefix
  // FIXME: Notify the user about this
  const wasEnabled = await runForGame('enable', appName, {
    logMessagePrefix: 'Enabling EOS Overlay'
  })
  return { wasEnabled }
}

/**
 * Windows and Wine prefixes know where the overlay is, which has to follow Zero
 * @param appName required on Linux, does nothing on Windows
 */
export async function followMovedOverlay(appName?: string) {
  if (!isInstalled() || !(await isAtOldPlace(appName))) return
  await runForGame('enable', appName, {
    logMessagePrefix: 'Enabling the EOS Overlay at its new place'
  })
}

/** False if it is not enabled at all */
async function isAtOldPlace(appName?: string): Promise<boolean> {
  const prefix = await getWinePrefixFolder(appName)
  if (prefix) {
    // Faster than asking Legendary, as this is for every start of a game
    const registry = readFileSync(join(prefix, 'user.reg'), 'utf-8')
    const path = registry.match(/"OverlayPath"="Z:([^"]+)"/)?.[1]
    return !!path && !existsSync(path)
  }

  let info = ''
  await runForGame('info', appName, {
    logMessagePrefix: 'Checking where the EOS Overlay is',
    onOutput: (output) => (info += output)
  })
  return (
    info.includes('Overlay enabled: No') &&
    /Enabled Overlay path: (?!None)\S/.test(info)
  )
}

// If we don't have a valid prefix anymore, we have nothing to disable
export const disable = async (appName: string) => {
  await runForGame('disable', appName, {
    logMessagePrefix: 'Disabling EOS Overlay'
  })
}

/** Returns false, running nothing, if the game's prefix is not valid */
async function runForGame(
  action: 'enable' | 'disable' | 'info',
  appName: string | undefined,
  options: Omit<CallRunnerOptions, 'abortId'>
): Promise<boolean> {
  const prefix = await getWinePrefixFolder(appName)
  if (prefix === false) return false

  const command: OverlayCommand = { subcommand: 'eos-overlay', action }
  if (prefix) command['--prefix'] = prefix

  await runLegendary(command, options)
  return true
}

/**
 * Checks if the EOS Overlay is enabled (either for a specific game on Linux or globally on Windows)
 * @param appName required on Linux, does nothing on Windows
 */
export async function isEnabled(appName?: string): Promise<boolean> {
  let enabled = false
  await runForGame('info', appName, {
    logMessagePrefix: 'Checking if EOS Overlay is enabled',
    onOutput: (data: string) => {
      if (data.includes('Overlay enabled')) {
        enabled = data.includes('Yes')
        callAbortController(EOS_OVERLAY)
      }
    }
  })
  return enabled
}

/**
 * Returns the path to the "real" Wineprefix folder (where "drive_c" and "user.reg" is) for a game
 * @returns null if a prefix can't be returned (we're not on Linux / don't have an AppName)
 * @returns false if parsing the prefix path failed (in other words there is a prefix path set, but it doesn't contain a valid prefix)
 * @returns ValidWinePrefix (a folder that is verified to contain a Wineprefix) otherwise
 */
async function getWinePrefixFolder(
  appName?: string
): Promise<ValidWinePrefix | null | false> {
  if (!isLinux || !appName) return null

  const { winePrefix, wineVersion } = await libraryManagerMap['legendary']
    .getGame(appName)
    .getSettings()
  const prefixPath =
    wineVersion.type === 'proton' ? join(winePrefix, 'pfx') : winePrefix
  const maybePrefix = ValidWinePrefix.safeParse(prefixPath)
  return maybePrefix.success ? maybePrefix.data : false
}
