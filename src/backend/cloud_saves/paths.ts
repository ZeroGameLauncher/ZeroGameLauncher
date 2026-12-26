import { existsSync, readdirSync } from 'graceful-fs'
import { isAbsolute, join, posix } from 'path'

const ANSI_ESCAPE = new RegExp(
  `${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`,
  'g'
)

const isWindowsPath = (value: string) => /^(?:[a-zA-Z]:[\\/]|\\\\)/.test(value)

export const extractWinePath = (
  stdout: string,
  variant: 'win' | 'unix'
): string => {
  const isValid = (value: string) =>
    variant === 'unix' ? isAbsolute(value) : isWindowsPath(value)

  const cleaned = stdout
    .replace(ANSI_ESCAPE, '')
    .replace(/Command exited with status: \d+/g, '')
    .trim()

  if (isValid(cleaned)) {
    return cleaned
  }

  const lines = cleaned.split(/\r?\n/).map((line) => line.trim())
  return lines.findLast(isValid) ?? ''
}

const getUserDirs = (winePrefix: string) => [
  join(winePrefix, 'drive_c', 'users'),
  join(winePrefix, 'pfx', 'drive_c', 'users')
]

export const findPrefixUserDir = (winePrefix: string): string | undefined => {
  for (const usersDir of getUserDirs(winePrefix)) {
    if (!existsSync(usersDir)) continue

    const users = readdirSync(usersDir).filter(
      (user) => user.toLowerCase() !== 'public'
    )
    const user = users.find((name) => name === 'steamuser') ?? users[0]
    if (user) {
      return join(usersDir, user)
    }
  }

  return undefined
}

const WINDOWS_VARIABLES: Record<string, (userDir: string) => string> = {
  userprofile: (userDir) => userDir,
  localappdata: (userDir) => join(userDir, 'AppData', 'Local'),
  appdata: (userDir) => join(userDir, 'AppData', 'Roaming')
}

export const resolveWindowsPathInPrefix = (
  windowsPath: string,
  winePrefix: string
): string | undefined => {
  const userDir = findPrefixUserDir(winePrefix)
  if (!userDir) {
    return undefined
  }

  let resolved = windowsPath
  for (const [variable, value] of Object.entries(WINDOWS_VARIABLES)) {
    // As a function, since `$` has a meaning in a text
    resolved = resolved.replace(new RegExp(`%${variable}%`, 'gi'), () =>
      value(userDir)
    )
  }

  if (/%[^%]+%/.test(resolved) || resolved.includes('<?')) {
    return undefined
  }

  const normalized = posix.normalize(resolved.replaceAll('\\', '/'))
  return isAbsolute(normalized) ? normalized : undefined
}

interface EpicTemplateVars {
  installPath: string
  accountId: string
  home: string
  appData: string
  documents: string
  windows: boolean
  localAppData?: string
  roaming?: string
  savedGames?: string
  localLow?: string
}

export const resolveEpicTemplate = (
  template: string,
  vars: EpicTemplateVars
): string =>
  template.replace(/\{(\w+)\}/g, (match, token: string) => {
    switch (token.toLowerCase()) {
      case 'installdir':
        return vars.installPath
      case 'epicid':
        return vars.accountId
      case 'appdata':
        return vars.windows
          ? '%LOCALAPPDATA%'
          : (vars.localAppData ?? vars.appData)
      case 'userdir':
        return vars.windows ? '%USERPROFILE%/Documents' : vars.documents
      case 'userprofile':
        return vars.windows ? '%USERPROFILE%' : vars.home
      case 'usersavedgames':
        return vars.windows
          ? '%USERPROFILE%/Saved Games'
          : (vars.savedGames ?? `${vars.home}/Saved Games`)
      case 'locallow':
        return vars.windows
          ? '%USERPROFILE%/AppData/LocalLow'
          : (vars.localLow ?? `${vars.home}/AppData/LocalLow`)
      case 'roaming':
        return vars.windows ? '%APPDATA%' : (vars.roaming ?? vars.appData)
      case 'userlibrary':
        return vars.windows ? '%USERPROFILE%' : `${vars.home}/Library`
      default:
        return match
    }
  })
