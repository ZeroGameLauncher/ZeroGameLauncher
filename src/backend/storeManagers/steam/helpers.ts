import type { DLCInfo } from 'common/types'
import { tmpdir } from 'os'
import { join } from 'path'
import type { SteamInstallLanguages } from 'common/types/steam'
import type { AureliaDryRunResponse } from './aurelia_types'

/** Aurelia's Windows marker: temp, pipe-named. */
export function windowsDaemonInfoPath(
  pipe: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  // Rust's temp_dir checks TMP first
  const temp = env.TMP || env.TEMP || tmpdir()
  return join(temp, `${pipe.replace(/[^A-Za-z0-9.-]/gu, '-')}.info`)
}

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001b\[[0-9;]*[A-Za-z]/g

/** Strips ANSI escape sequences (Aurelia's tracing logger colourises output). */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, '')
}

/** `onOutput` handler which passes on each JSON line Aurelia prints */
export function onJsonLines<T extends object>(
  handle: (event: Partial<T>) => void
): (data: string) => void {
  // The start of a line whose end comes with the next data
  let rest = ''
  return (data) => {
    const lines = (rest + stripAnsi(data)).split('\n')
    rest = ''
    for (const [index, line] of lines.entries()) {
      if (!line.trimStart().startsWith('{')) continue
      let event: Partial<T>
      try {
        event = JSON.parse(line)
      } catch {
        if (index === lines.length - 1) rest = line
        continue
      }
      handle(event)
    }
  }
}

/** Zero sync command to Aurelia direction. */
export function syncDirectionFromArg(arg: string): 'up' | 'down' | undefined {
  if (/skip-upload|force-download/i.test(arg)) return 'down'
  if (/skip-download|force-upload/i.test(arg)) return 'up'
  if (/download/i.test(arg)) return 'down'
  if (/upload/i.test(arg)) return 'up'
  return undefined
}

// Owned DLCs the install can pick
export function dryRunDlcs(
  dryRun: Pick<AureliaDryRunResponse, 'dlcs'>
): DLCInfo[] {
  return (dryRun.dlcs ?? [])
    .filter((dlc) => dlc.owned !== false)
    .map((dlc) => ({
      app_name: String(dlc.app_id),
      title: dlc.name || String(dlc.app_id),
      download_size: dlc.download_size,
      disk_size: dlc.disk_size
    }))
}

// Install flags for a DLC choice
export function dlcSelectionArgs(
  installDlcs: string[] = [],
  skippedDlcs: string[] = []
): string[] {
  const skipped = new Set(skippedDlcs)
  if (!skipped.size) return []
  const kept = installDlcs.filter((id) => !skipped.has(id))
  return kept.length ? ['--dlcs', kept.join(',')] : ['--skip-dlcs']
}

// Zero locales versus Steam language names

// Steam name to display locale
const STEAM_LANG_LOCALES: Record<string, string> = {
  arabic: 'ar',
  bulgarian: 'bg',
  schinese: 'zh-Hans',
  tchinese: 'zh-Hant',
  czech: 'cs',
  danish: 'da',
  dutch: 'nl',
  english: 'en',
  finnish: 'fi',
  french: 'fr',
  german: 'de',
  greek: 'el',
  hungarian: 'hu',
  indonesian: 'id',
  italian: 'it',
  japanese: 'ja',
  koreana: 'ko',
  norwegian: 'no',
  polish: 'pl',
  portuguese: 'pt',
  brazilian: 'pt-BR',
  romanian: 'ro',
  russian: 'ru',
  spanish: 'es',
  latam: 'es-419',
  swedish: 'sv',
  thai: 'th',
  turkish: 'tr',
  ukrainian: 'uk',
  vietnamese: 'vi'
}

// Lowercase locales, and the ones Steam has no own language for
const STEAM_LANG_BY_LOCALE: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(STEAM_LANG_LOCALES).map(([name, locale]) => [
      locale.toLowerCase(),
      name
    ])
  ),
  zh: 'schinese',
  'zh-cn': 'schinese',
  'zh-sg': 'schinese',
  'zh-tw': 'tchinese',
  'zh-hk': 'tchinese',
  'es-mx': 'latam',
  nb: 'norwegian'
}

// Locale code to Steam name
export function toSteamApiLanguage(lang: string): string {
  const locale = lang.toLowerCase().replace('_', '-')
  return (
    STEAM_LANG_BY_LOCALE[locale] ??
    STEAM_LANG_BY_LOCALE[locale.split('-')[0]] ??
    'english'
  )
}

// Unknown names map to themselves
function steamLanguageLocales(languages: string[]): Record<string, string> {
  return Object.fromEntries(
    languages.map((name) => [name, STEAM_LANG_LOCALES[name] ?? name])
  )
}

// Rejects locale codes like en-US
export function isSteamLanguageName(
  value: string | undefined
): value is string {
  // Steam names: four+ lowercase letters
  return !!value && /^[a-z]{4,}$/.test(value)
}

// Dry-run language fields for the manifest
export function dryRunLanguages(
  dryRun: Pick<
    AureliaDryRunResponse,
    'languages' | 'default_language' | 'installed_language'
  >
): SteamInstallLanguages | undefined {
  const languages = [...new Set(dryRun.languages ?? [])]
    .filter((name) => typeof name === 'string' && name)
    .sort()
  if (!languages.length) return undefined
  const known = (name?: string | null) =>
    name && languages.includes(name) ? name : undefined
  return {
    languages,
    default_language: known(dryRun.default_language),
    installed_language: known(dryRun.installed_language),
    language_locales: steamLanguageLocales(languages)
  }
}

// Install flag for a picked language
export function installLanguageArgs(installLanguage?: string): string[] {
  return isSteamLanguageName(installLanguage)
    ? ['--language', installLanguage]
    : []
}
