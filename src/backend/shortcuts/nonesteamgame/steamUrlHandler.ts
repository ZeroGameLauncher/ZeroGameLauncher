import { existsSync, mkdirSync, rmSync, writeFileSync } from 'graceful-fs'
import { dirname, join } from 'path'
import { tmpdir } from 'os'
import { logError, logInfo, logWarning, LogPrefix } from 'backend/logger'
import { execAsync } from 'backend/utils'
import { userHome } from 'backend/constants/paths'
import { isLinux } from 'backend/constants/environment'

/**
 * Fallback used when Steam is running but the SteamClient debugging
 * interface is not available: the running client exposes the
 * `steam://addnonsteamgame/<encoded-path>` url handler, which adds a
 * shortcut without a Steam restart. The handler does not allow setting
 * a title or launch options, so a persistent .desktop wrapper is
 * created and added instead, the same approach used by
 * https://github.com/GloriousEggroll/steam-add-nonsteam-game
 */

const applications = join(userHome, '.local/share/applications')

export function steamShortcutWrapperPath(gameInfo: {
  app_name: string
  runner: string
}): string {
  const name = `${gameInfo.runner}-${gameInfo.app_name}.desktop`
  // Steam still starts the ones Heroic made
  const heroicPath = join(applications, 'heroic-steam-shortcuts', name)
  return existsSync(heroicPath)
    ? heroicPath
    : join(applications, 'zero-steam-shortcuts', name)
}

function escapeDesktopValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
}

/**
 * Adds a non-steam game to a running Steam client via the
 * steam://addnonsteamgame url handler.
 * @returns true if the url was handed to Steam
 */
export async function addNonSteamGameViaUrlHandler(props: {
  gameInfo: { app_name: string; runner: string; title: string }
  exe: string
  startDir: string
  launchOptions: string
  icon?: string
}): Promise<boolean> {
  if (!isLinux) return false

  try {
    const wrapperFile = steamShortcutWrapperPath(props.gameInfo)
    mkdirSync(dirname(wrapperFile), { recursive: true })

    const iconLine = props.icon
      ? `Icon=${escapeDesktopValue(props.icon)}\n`
      : ''
    const content =
      '[Desktop Entry]\n' +
      'Type=Application\n' +
      `Name=${escapeDesktopValue(props.gameInfo.title)}\n` +
      `Exec=${props.exe} ${props.launchOptions}\n` +
      `Path=${escapeDesktopValue(props.startDir.replaceAll('"', ''))}\n` +
      iconLine +
      'Terminal=false\n' +
      'NoDisplay=true\n'
    writeFileSync(wrapperFile, content)

    // Steam's url handler only accepts local paths while this
    // sentinel file exists
    writeFileSync(join(tmpdir(), 'addnonsteamgamefile'), '')

    const url = `steam://addnonsteamgame/${encodeURIComponent(wrapperFile)}`
    await execAsync(`steam ${url}`, { timeout: 15000 })

    logInfo(
      `Added ${props.gameInfo.title} to Steam via the addnonsteamgame url handler.`,
      LogPrefix.Shortcuts
    )
    return true
  } catch (error) {
    logError(
      [
        `Failed to add ${props.gameInfo.title} to Steam via the url handler with:`,
        error
      ],
      LogPrefix.Shortcuts
    )
    return false
  }
}

export function removeSteamShortcutWrapper(gameInfo: {
  app_name: string
  runner: string
}) {
  const wrapperFile = steamShortcutWrapperPath(gameInfo)
  try {
    rmSync(wrapperFile, { force: true })
  } catch (error) {
    logWarning(
      [`Failed to remove ${wrapperFile} with:`, error],
      LogPrefix.Shortcuts
    )
  }
}
