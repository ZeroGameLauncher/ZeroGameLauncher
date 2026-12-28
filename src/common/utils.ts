import type {
  GameInfo,
  GameSettings,
  InstallPlatform,
  Runner,
  TagSize
} from './types'

export const REPO_URL = 'https://github.com/ZeroGameLauncher/ZeroGameLauncher'
export const COPYRIGHT =
  '(C) 2026 HattDroid, (C) Heroic Games Launcher contributors'
export const NEW_ISSUE_URL = `${REPO_URL}/issues/new`
export const EOS_OVERLAY = '98bc04bc842e4906993fd6d6644ffb8d'

/** The site of each store, by the name its pages are stored under */
export const STORE_DOMAINS: Record<string, string> = {
  epic: 'epicgames.com',
  gog: 'gog.com',
  amazon: 'gaming.amazon.com',
  zoom: 'zoom-platform.com',
  itchio: 'itch.io',
  steam: 'steampowered.com',
  'humble-bundle': 'humblebundle.com'
}

export const storeMap = {
  legendary: 'epic',
  gog: 'gog',
  nile: 'amazon',
  sideload: undefined,
  zoom: 'zoom',
  itchio: 'itchio',
  steam: 'steam',
  'humble-bundle': 'humble-bundle',
  ea: undefined,
  ubisoft: undefined
} as const satisfies Record<Runner, string | undefined>

/** For stores whose games always have a Windows version */
export const availablePlatforms = (
  linux: boolean,
  mac: boolean
): InstallPlatform[] => [
  ...(linux ? (['linux'] as const) : []),
  ...(mac ? (['Mac'] as const) : []),
  'Windows'
]

/** Older settings have paths in single quotes. The others belong to the path */
export const unquotePath = (path: string) => path.replace(/^'(.*)'$/, '$1')

/** Id of an installed Microsoft Store app, such as `Name_8wekyb3d8bbwe!App` */
export const isStoreApp = (target: string) =>
  /^[\w.-]+_[a-z\d]{13}!\S+$/i.test(target)

/** Whether something is started by its address instead of being a file */
export const isLink = (target: string) =>
  /^[a-z][\w+.-]+:/i.test(target) || isStoreApp(target)

/** Where the files of a game have to be, nothing when that is not known */
export function gamePaths({ runner, install, folder_name }: GameInfo) {
  const { executable, install_path } = install
  const file = executable && !isLink(executable) ? executable : undefined
  // Shortcuts and links have the folder of their game next to them
  const folder = !file || /\.lnk$/i.test(file) ? folder_name : undefined
  const paths = runner === 'sideload' ? [file, folder] : [install_path]
  return paths.filter((path): path is string => !!path)
}

// The folders of games are named with it. Nile does the same in its own source,
// so both have to be changed together
export const removeSpecialcharacters = (text: string) =>
  text.replace(/[:|/*?<>\\&{}%$@`!™+'"®]/g, '')

/** Only cuts what no disk accepts: 255 bytes with the ending of the file */
export const shortenFileName = (name: string) =>
  new Blob([name]).size > 240 ? [...name].slice(0, 60).join('') : name

/** The fallback is for names like "???", which leave nothing for a folder */
export const getGameFolderName = (title: string, fallback: string) => {
  const name = shortenFileName(removeSpecialcharacters(title))
  return /^[. ]*$/.test(name) ? fallback : name
}

// Sentinel `Reqs.title` values for rows that aren't a Minimum/Recommended spec
export const REQS_OTHER_TITLE = '__other__'
export const REQS_NOTES_TITLE = '__notes__'

export const getSavePathFingerprint = (
  gameInfo: Pick<GameInfo, 'install'>,
  settings: Pick<GameSettings, 'winePrefix' | 'wineVersion'>,
  includeWine = true
): string =>
  [
    gameInfo.install?.install_path ?? '',
    gameInfo.install?.platform ?? '',
    ...(includeWine
      ? [
          settings.winePrefix ?? '',
          settings.wineVersion?.type ?? '',
          settings.wineVersion?.name ?? ''
        ]
      : [])
  ].join('|')

export const parseBackupDate = (value: string): Date | undefined => {
  const iso = new Date(value)
  if (!Number.isNaN(iso.getTime())) {
    return iso
  }

  // Backups created before createdAt was stored as ISO keep the sanitized name.
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/.exec(value)
  if (!match) {
    return undefined
  }

  const [, year, month, day, hour, minute, second, ms] = match
  return new Date(
    Date.UTC(+year, +month - 1, +day, +hour, +minute, +second, +ms)
  )
}

export const toIntlLocale = (language: string): string => {
  const candidate = language.replace(/_/g, '-')
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([candidate]).length
      ? candidate
      : 'en'
  } catch {
    return 'en'
  }
}

// IPC-safe description of an install info failure. Keep it a string so it can
// cross the Electron boundary without relying on Error serialization.
export const serializeInstallInfoError = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message || error.name || 'Unknown error'
  }

  if (typeof error === 'string') {
    return error || 'Unknown error'
  }

  try {
    const serialized = JSON.stringify(error)
    return serialized && serialized !== '{}' ? serialized : 'Unknown error'
  } catch {
    return 'Unknown error'
  }
}

export type ExternalRunner = 'ea' | 'ubisoft'

/** The launcher of these stores installs, updates and removes the games */
export const isExternal = (runner?: Runner) =>
  runner === 'ea' || runner === 'ubisoft'

/** The size of the chosen optional parts of an Epic game */
export const sumTagSizes = (chosen: string[] = [], sizes: TagSize[] = []) =>
  sizes
    .filter(({ tag }) => chosen.includes(tag))
    .reduce((sum, { size }) => sum + size, 0)
