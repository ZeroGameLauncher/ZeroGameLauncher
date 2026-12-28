import { stat } from 'fs/promises'
import { join } from 'path'
import CacheStore from 'backend/cache'
import {
  getAureliaBin,
  getButlerBin,
  getCometBin,
  getGOGdlBin,
  getLegendaryBin,
  getNileBin
} from 'backend/utils'
import { genericSpawnWrapper } from './processes'
import { libraryManagerMap } from '../storeManagers'

// Most of these unpack themselves on every start, only to print their version.
// It is asked again when the file changes.
const versionStore = new CacheStore<{ file: string; version: string }>(
  'helper_versions',
  null
)

async function cachedVersion(
  name: string,
  { dir, bin }: { dir: string; bin: string },
  readVersion: () => Promise<string>
): Promise<string> {
  const path = join(dir, bin)
  const stats = await stat(path).catch(() => null)
  const file = stats ? `${path}|${stats.size}|${stats.mtimeMs}` : ''

  const cached = versionStore.get(name)
  if (file && cached?.file === file) return cached.version

  const version = await readVersion().catch(() => 'invalid')
  if (file && version && version !== 'invalid')
    versionStore.set(name, { file, version })
  return version
}

export const getLegendaryVersion = async () =>
  cachedVersion('legendary', getLegendaryBin(), async () => {
    const { stdout, error, abort } = await libraryManagerMap[
      'legendary'
    ].runRunnerCommand(['--version'], { abortId: 'legendary-version' })
    if (error ?? abort) return 'invalid'

    const [, version, codename] = stdout.match(/"([\d.]*)".*"(.*)"$/m) ?? []
    return version && codename ? `${version} ${codename}` : 'invalid'
  })

const runnerVersion = async (
  name: string,
  runner: 'gog' | 'nile' | 'steam',
  binary: { dir: string; bin: string }
) =>
  cachedVersion(name, binary, async () => {
    const { stdout, error } = await libraryManagerMap[runner].runRunnerCommand(
      ['--version'],
      { abortId: `${name}-version` }
    )
    return error ? 'invalid' : stdout.trimEnd()
  })

export const getGogdlVersion = async () =>
  runnerVersion('gogdl', 'gog', getGOGdlBin())
export const getNileVersion = async () =>
  runnerVersion('nile', 'nile', getNileBin())
export const getAureliaVersion = async () =>
  runnerVersion('aurelia', 'steam', getAureliaBin())

export const getCometVersion = async () => {
  const binary = getCometBin()
  return cachedVersion('comet', binary, async () => {
    const { stdout } = await genericSpawnWrapper(join(binary.dir, binary.bin), [
      '--version'
    ])
    return stdout.trimEnd() || 'invalid'
  })
}

export const getButlerVersion = async () => {
  const binary = getButlerBin()
  return cachedVersion('butler', binary, async () => {
    const { stdout, stderr } = await genericSpawnWrapper(
      join(binary.dir, binary.bin),
      ['--version']
    )
    // "v15.32.0, built on ..."
    return `${stdout}${stderr}`.split(',')[0].trim() || 'invalid'
  })
}
