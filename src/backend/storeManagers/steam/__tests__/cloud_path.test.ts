import { spawnSync } from 'child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const mockRoot = mkdtempSync(join(tmpdir(), 'zero-cloud-'))

jest.mock('child_process', () => ({
  ...jest.requireActual('child_process'),
  spawnSync: jest.fn()
}))
jest.mock('backend/launcher', () => ({ callRunner: jest.fn() }))
jest.mock('backend/utils', () => ({}))
jest.mock('backend/logger', () => ({
  logWarning: jest.fn(),
  LogPrefix: { Steam: 'Steam' }
}))
jest.mock('backend/constants/environment', () => ({ isWindows: true }))
jest.mock('backend/constants/paths', () => ({
  get storesPath() {
    return join(mockRoot, 'stores')
  },
  get userHome() {
    return join(mockRoot, 'home')
  }
}))

import { steamCloudPathArgs } from '../aurelia'

const steam = join(mockRoot, 'Steam')
const aurelia = join(mockRoot, 'stores', 'aurelia')
const record = join(aurelia, 'cloud_sync', '10.json')
const wrongFolder = join(mockRoot, 'home/.local/share/Steam/userdata/22202')

describe('steamCloudPathArgs', () => {
  const home = process.env.HOME

  beforeEach(() => {
    delete process.env.HOME
    mkdirSync(steam, { recursive: true })
    mkdirSync(join(aurelia, 'cloud_sync'), { recursive: true })
    writeFileSync(record, '{}')
    writeFileSync(
      join(aurelia, 'session.json'),
      '{ "steam_id": 76561197960287930 }'
    )
    jest.mocked(spawnSync).mockReturnValue({
      stdout: `\r\n    SteamPath    REG_SZ    ${steam}\r\n`
    } as never)
  })

  afterEach(() => {
    process.env.HOME = home
    rmSync(mockRoot, { recursive: true, force: true })
  })

  it('names the folder of the account in Steam', () => {
    expect(steamCloudPathArgs('10')).toEqual([
      '--path',
      join(steam, 'userdata', '22202', '10', 'remote')
    ])
    expect(existsSync(record)).toBe(true)
  })

  it('forgets what was in step with the wrong folder, but keeps its files', () => {
    mkdirSync(join(wrongFolder, '10', 'remote'), { recursive: true })
    writeFileSync(join(wrongFolder, '10', 'remote', 'save'), 'x')

    expect(steamCloudPathArgs('10')).toHaveLength(2)

    expect(existsSync(record)).toBe(false)
    const [kept, ...others] = readdirSync(wrongFolder)
    expect(others).toEqual([])
    expect(kept).toMatch(/^10\.unused-\d+$/)
    expect(existsSync(join(wrongFolder, kept, 'remote', 'save'))).toBe(true)
  })

  it('leaves it to Aurelia without Steam or a login', () => {
    jest.mocked(spawnSync).mockReturnValue({ stdout: '' } as never)
    expect(steamCloudPathArgs('10')).toEqual([])
    rmSync(join(aurelia, 'session.json'))
    expect(steamCloudPathArgs('10')).toEqual([])
  })
})
