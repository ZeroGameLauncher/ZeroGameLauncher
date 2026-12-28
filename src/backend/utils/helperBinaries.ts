import { stat } from 'fs/promises'
import { join } from 'path'
import type { HelperName } from 'common/types'
import CacheStore from 'backend/cache'
import { getHelperBin } from 'backend/utils'
import { genericSpawnWrapper } from './processes'
import { libraryManagerMap } from '../storeManagers'

// Most of these unpack themselves on every start, only to print their version.
// It is asked again when the file changes.
const versionStore = new CacheStore<{ file: string; version: string }>(
  'helper_versions',
  null
)

/** These need the settings which their store starts them with */
const RUNNERS: Partial<
  Record<HelperName, 'legendary' | 'gog' | 'nile' | 'steam'>
> = {
  legendary: 'legendary',
  gogdl: 'gog',
  nile: 'nile',
  aurelia: 'steam'
}

const PARSERS: Partial<Record<HelperName, (output: string) => string>> = {
  legendary: (output) =>
    output
      .match(/"([\d.]*)".*"(.*)"$/m)
      ?.slice(1)
      .join(' ') ?? '',
  // "v15.32.0, built on ..."
  butler: (output) => output.split(',')[0].trim()
}

async function readVersion(name: HelperName, path: string) {
  const runner = RUNNERS[name]
  if (!runner) {
    const { stdout, stderr } = await genericSpawnWrapper(path, ['--version'])
    return name === 'butler' ? `${stdout}${stderr}` : stdout
  }
  const { stdout, error, abort } = await libraryManagerMap[
    runner
  ].runRunnerCommand(['--version'], { abortId: `${name}-version` })
  return error || abort ? '' : stdout
}

/** `invalid` if the program does not answer with one */
export async function getHelperVersion(name: HelperName): Promise<string> {
  const { dir, bin } = getHelperBin(name)
  const path = join(dir, bin)
  const stats = await stat(path).catch(() => null)
  const file = stats ? `${path}|${stats.size}|${stats.mtimeMs}` : ''

  const cached = versionStore.get(name)
  if (file && cached?.file === file) return cached.version

  const output = await readVersion(name, path).catch(() => '')
  const version = PARSERS[name]?.(output) ?? output.trim()
  if (file && version) versionStore.set(name, { file, version })
  return version || 'invalid'
}
