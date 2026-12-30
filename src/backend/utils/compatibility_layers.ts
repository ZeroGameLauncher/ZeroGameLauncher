import { GlobalConfig } from 'backend/config'
import { logError, LogPrefix } from 'backend/logger'
import { execAsync, getSteamLibraries } from 'backend/utils'
import { execSync } from 'child_process'
import { GameSettings, WineInstallation } from 'common/types'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'graceful-fs'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { searchForExecutableOnPath } from './path'
import {
  configPath,
  defaultUmuPath,
  toolsPath,
  userHome
} from 'backend/constants/paths'
import { isLinux } from 'backend/constants/environment'
import { unquotePath } from 'common/utils'

const firstLine = (text: string) => text.split('\n')[0]

const listDir = (path: string) => (existsSync(path) ? readdirSync(path) : [])

/** The Wine found on the PATH */
export function getDefaultWine(): WineInstallation {
  try {
    const bin = firstLine(execSync('which wine').toString())
    const name = firstLine(execSync('wine --version').toString())
    return { bin, name, type: 'wine', ...getWineExecs(bin) }
  } catch {
    return { bin: '', name: 'Default Wine - Not Found', type: 'wine' }
  }
}

function getCustomWines(): WineInstallation[] {
  // skips this on new installations to avoid infinite loops
  if (!existsSync(configPath)) return []

  const { customWinePaths = [] } = GlobalConfig.get().getSettings()
  return customWinePaths.map((path) =>
    path.endsWith('proton')
      ? { bin: path, name: `Custom Proton - ${path}`, type: 'proton' }
      : {
          bin: path,
          name: `Custom Wine - ${path}`,
          type: 'wine',
          ...getWineExecs(path)
        }
  )
}

/**
 * Checks if a Wine version has the Wineserver executable and returns the path to it if it's present
 * @param wineBin The unquoted path to the Wine binary ('wine')
 * @returns The quoted path to wineserver, if present
 */
export function getWineExecs(wineBin: string): { wineserver: string } {
  const wineserver = join(dirname(wineBin), 'wineserver')
  return { wineserver: existsSync(wineserver) ? wineserver : '' }
}

/**
 * Checks if a Wine version has lib/lib32 folders and returns the path to those if they're present
 * @param wineBin The unquoted path to the Wine binary ('wine')
 * @returns The paths to lib and lib32, if present
 */
export function getWineLibs(wineBin: string): { lib: string; lib32: string } {
  const find = (folder: string) => {
    const path = join(dirname(wineBin), '..', folder)
    return existsSync(path) ? path : ''
  }
  return { lib: find('lib64'), lib32: find('lib') }
}

export async function getLinuxWines(
  scanCustom?: boolean
): Promise<WineInstallation[]> {
  const wineTools = join(toolsPath, 'wine')
  const protonTools = join(toolsPath, 'proton')
  mkdirSync(wineTools, { recursive: true })
  mkdirSync(protonTools, { recursive: true })

  const lutrisWine = join(homedir(), '.local/share/lutris/runners/wine')
  const wines = [wineTools, lutrisWine].flatMap((folder) =>
    listDir(folder).map((version): WineInstallation => {
      const bin = join(folder, version, 'bin', 'wine')
      return {
        bin,
        name: version,
        type: 'wine',
        ...getWineLibs(bin),
        ...getWineExecs(bin)
      }
    })
  )

  const { showValveProton } = GlobalConfig.get().getSettings()
  const protonFolders = [
    protonTools,
    ...(await getSteamLibraries()).flatMap((path) => [
      ...(showValveProton
        ? [`${path}/steam/steamapps/common`, `${path}/steamapps/common`]
        : []),
      `${path}/root/compatibilitytools.d`,
      `${path}/compatibilitytools.d`
    ])
  ]
  const protons = protonFolders.flatMap((folder) =>
    listDir(folder)
      // Only relevant to Lutris
      .filter((version) => !version.startsWith('UMU-Latest'))
      // Proton ships neither Wineboot nor Wineserver
      .map(
        (version): WineInstallation => ({
          bin: join(folder, version, 'proton'),
          name: version,
          type: 'proton'
        })
      )
      .filter(({ bin }) => existsSync(bin))
  )

  const defaultWine = getDefaultWine()
  return [
    ...protons,
    ...wines,
    ...(defaultWine.bin ? [defaultWine] : []),
    ...(scanCustom ? getCustomWines() : [])
  ]
}

/// --------------- MACOS ------------------

const macWine = (
  bin: string,
  name: string,
  type: WineInstallation['type'],
  lib?: string
): WineInstallation => ({
  bin,
  name,
  type,
  ...(lib && { lib, lib32: lib }),
  ...getWineExecs(bin)
})

/** Reads texts and numbers of a property list, by their names */
function readPlist(path: string, ...keys: string[]) {
  const content = readFileSync(path, 'utf-8')
  return keys.map((key) => {
    const value = RegExp(
      `<key>${key}</key>\\s*<(string|integer|real)>([^<]*)</\\1>`
    ).exec(content)
    return (value?.[2] ?? '')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&')
  })
}

const readWineVersion = async (bin: string) =>
  firstLine((await execAsync(`'${bin}' --version`)).stdout)

const findMacFiles = async (query: string) =>
  (await execAsync(`mdfind ${query}`)).stdout.split('\n').filter(Boolean)

const findMacApps = async (bundleId: string) =>
  findMacFiles(`kMDItemCFBundleIdentifier = "${bundleId}"`)

/** Wine in Zero's tools folder or installed around the system */
async function getWineOnMac(): Promise<WineInstallation[]> {
  const wineTools = join(toolsPath, 'wine')
  const apps = new Set([
    ...listDir(wineTools).map((name) => join(wineTools, name)),
    ...(await findMacApps('*.wine'))
  ])

  return [...apps].flatMap((app) => {
    const infoFile = join(app, 'Contents/Info.plist')
    const wineFolder = join(app, 'Contents/Resources/wine')
    const bin = ['wine64', 'wine']
      .map((name) => join(wineFolder, 'bin', name))
      .find((path) => existsSync(path))
    if (!bin || !existsSync(infoFile)) return []

    const [version, name] = readPlist(
      infoFile,
      'CFBundleShortVersionString',
      'CFBundleName'
    )
    return [
      macWine(bin, `${name} - ${version}`, 'wine', join(wineFolder, 'lib'))
    ]
  })
}

async function getWineskinWine(): Promise<WineInstallation[]> {
  const folder = join(userHome, 'Applications/Wineskin')
  const wines: WineInstallation[] = []
  for (const app of listDir(folder)) {
    const wineFolder = join(folder, app, 'Contents/SharedSupport/wine')
    const bin = join(wineFolder, 'bin/wine64')
    if (!app.includes('.app') || !existsSync(bin)) continue
    const version = await readWineVersion(bin)
    wines.push(
      macWine(bin, `Wineskin - ${version}`, 'wine', join(wineFolder, 'lib'))
    )
  }
  return wines
}

async function getCrossover(): Promise<WineInstallation[]> {
  const apps = new Set([
    '/Applications/CrossOver.app',
    '/Applications/CrossOver Preview.app',
    ...(await findMacApps('com.codeweavers.CrossOver'))
  ])
  return [...apps].flatMap((app) => {
    const infoFile = join(app, 'Contents/Info.plist')
    if (!existsSync(infoFile)) return []
    const [version] = readPlist(infoFile, 'CFBundleShortVersionString')
    const bin = join(app, 'Contents/SharedSupport/CrossOver/bin/wine')
    return [macWine(bin, `CrossOver - ${version}`, 'crossover')]
  })
}

/** Game Porting Toolkit builds in Zero's tools folder */
async function getGamePortingToolkitWine(): Promise<WineInstallation[]> {
  const folder = join(toolsPath, 'game-porting-toolkit')
  return listDir(folder).flatMap((name) => {
    const contents = join(folder, name, 'Contents')
    const bin = join(contents, 'Resources/wine/bin/wine64')
    return existsSync(join(contents, 'Info.plist')) && existsSync(bin)
      ? [macWine(bin, name, 'toolkit', join(contents, 'Resources/wine/lib'))]
      : []
  })
}

async function getSystemGamePortingToolkitWine(): Promise<WineInstallation[]> {
  const bin = (await findMacFiles('wine64')).find(
    (path) =>
      !path.startsWith(toolsPath) &&
      /game-porting-toolkit.*\/wine64$/.test(path)
  )
  if (!bin || !existsSync(bin)) return []

  const version = await readWineVersion(bin)
  const name = `GPTK System (DX11/DX12 Only) - ${version}`
  return [macWine(bin, name, 'toolkit', join(dirname(bin), '../lib'))]
}

async function getWhisky(): Promise<WineInstallation[]> {
  const folder = join(
    userHome,
    'Library/Application Support/com.isaacmarovitz.Whisky/Libraries'
  )
  const versionFile = join(folder, 'WhiskyWineVersion.plist')
  const bin = join(folder, 'Wine/bin/wine64')
  if (!existsSync(versionFile) || !existsSync(bin)) return []

  const [major, minor, patch, build] = readPlist(
    versionFile,
    'major',
    'minor',
    'patch',
    'build'
  )
  const name = `Whisky - ${major}.${minor}.${patch}-${build}`
  return [macWine(bin, name, 'toolkit', join(folder, 'Wine/lib'))]
}

/** A kind of Wine that can't be read must not hide the others. */
export async function getMacWines(): Promise<WineInstallation[]> {
  const wines: WineInstallation[] = []
  for (const find of [
    getGamePortingToolkitWine,
    getSystemGamePortingToolkitWine,
    getCrossover,
    getWineOnMac,
    getWineskinWine,
    getWhisky
  ]) {
    try {
      wines.push(...(await find()))
    } catch (error) {
      logError([`${find.name} failed:`, error], LogPrefix.GlobalConfig)
    }
  }
  return wines
}

/**
 * The flags of legendary, gogdl and nile for a Wine version
 * @param wineBin The full path to the Wine binary (`wine`/`wine64`/`proton`)
 * @param wineType The type of the Wine version
 * @param wrapper Any wrappers to be used, may be `''`
 */
export async function getWineFlags(
  gameSettings: GameSettings,
  wrapper: string
): Promise<string[]> {
  const { type: wineType, bin: wineExec } = gameSettings.wineVersion

  // Fix for people with old config
  const wineBin =
    wineExec.startsWith("'") && wineExec.endsWith("'")
      ? unquotePath(wineExec)
      : wineExec

  if (wineType === 'proton') {
    // We only need to add the `proton` binary if we're not running with umu
    // If umu is used, it will automatically do this for us
    const addProtonBin = !(await isUmuSupported(gameSettings))
    return [
      '--no-wine',
      '--wrapper',
      addProtonBin ? `${wrapper} "${wineBin}" waitforexitandrun` : wrapper
    ]
  }

  return ['--wine', wineBin, ...(wrapper ? ['--wrapper', wrapper] : [])]
}

export const getUmuPath = async () =>
  searchForExecutableOnPath('umu-run').then((path) => path ?? defaultUmuPath)

export async function isUmuSupported(
  gameSettings: GameSettings,
  checkUmuInstalled = true
): Promise<boolean> {
  if (!isLinux || gameSettings.disableUMU) return false
  if (gameSettings.wineVersion.type !== 'proton') return false
  return !checkUmuInstalled || existsSync(await getUmuPath())
}
