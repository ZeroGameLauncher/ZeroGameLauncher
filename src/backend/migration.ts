import { readdir, cp, mkdir } from 'fs/promises'
import { existsSync } from 'graceful-fs'
import { parse, join } from 'path'
import { gamesConfigPath, userHome } from 'backend/constants/paths'
import { GameConfig } from 'backend/game_config'
import { logDebug, logError, logInfo } from 'backend/logger'
import { app } from 'electron'
import { isLinux } from 'backend/constants/environment'
import { portableRoot } from 'backend/constants/portable'
import { legendaryConfigPath } from 'backend/storeManagers/legendary/constants'
import { TypeCheckedStoreBackend } from './electron_store'

async function moveGlobalLegendaryConfig() {
  // Never pick up accounts of the computer the portable folder is used on, and
  // don't overwrite an existing configuration
  if (portableRoot || existsSync(legendaryConfigPath)) return

  const globalConfig = isLinux
    ? join(app.getPath('appData'), 'legendary')
    : join(userHome, '.config', 'legendary')
  if (!existsSync(globalConfig)) return

  await mkdir(legendaryConfigPath, { recursive: true })
  await cp(globalConfig, legendaryConfigPath, { recursive: true })
}

async function useUmuSteamRuntime() {
  if (!isLinux) return

  for (const entry of await readdir(gamesConfigPath, { withFileTypes: true })) {
    const { name: appName, ext } = parse(entry.name)
    if (!entry.isFile() || ext !== '.json') continue
    const config = GameConfig.get(appName)
    const settings = (await config.getSettings()) as {
      useSteamRuntime?: boolean
    }
    // NOTE: This will also set the option for non-native games, but the
    //       option is not actually used for them, so it should be fine
    if (settings.useSteamRuntime) {
      config.setSetting('steamRuntime', 'umu-scout')
      logDebug(['Enabled new Steam Runtime option for', appName])
    }
  }
}

/** The names are stored, so they have to stay */
const migrations: Record<string, () => Promise<void>> = {
  'legendary-move-global-config-folder': moveGlobalLegendaryConfig,
  'umu-steam-runtime': useUmuSteamRuntime
}

export async function applyMigrations() {
  const store = new TypeCheckedStoreBackend('migrationsStore', {
    cwd: 'settings',
    name: 'migrations'
  })
  const applied = store.get('appliedMigrations', [])
  const missing = Object.keys(migrations).filter(
    (name) => !applied.includes(name)
  )
  if (!missing.length) return

  // One after the other, to avoid race conditions
  for (const name of missing) {
    logInfo(['Applying migration', `"${name}"`])
    try {
      await migrations[name]()
      applied.push(name)
    } catch (error) {
      logError(['Migration', `"${name}"`, 'failed:', error])
    }
  }
  store.set('appliedMigrations', applied)
}
