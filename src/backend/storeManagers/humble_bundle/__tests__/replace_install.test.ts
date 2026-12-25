import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'graceful-fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { replaceInstall } from '../installers'

jest.mock('backend/launcher', () => ({}))
jest.mock('backend/utils', () => ({}))
jest.mock('backend/logger', () => ({
  LogPrefix: { HumbleBundle: 'HumbleBundle' },
  logWarning: jest.fn()
}))

describe('replaceInstall', () => {
  let root: string
  let game: string
  const read = (...path: string[]) => readFileSync(join(game, ...path), 'utf-8')

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zero-humble-'))
    game = join(root, 'Game')
    mkdirSync(join(game, 'saves'), { recursive: true })
    writeFileSync(join(game, 'game.exe'), 'old')
    writeFileSync(join(game, 'saves', 'slot1'), 'progress')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const install = async () => {
    // The installer gets an empty place
    expect(existsSync(game)).toBe(false)
    mkdirSync(game)
    writeFileSync(join(game, 'game.exe'), 'new')
    return 'game.exe'
  }

  it('replaces the game and keeps the saves', async () => {
    await expect(replaceInstall(game, install)).resolves.toBe('game.exe')
    expect(read('game.exe')).toBe('new')
    expect(read('saves', 'slot1')).toBe('progress')
    expect(existsSync(`${game}.old`)).toBe(false)
  })

  it('brings the old game back when the installation fails', async () => {
    const failing = async () => {
      await install()
      throw new Error('broken')
    }
    await expect(replaceInstall(game, failing)).rejects.toThrow('broken')
    expect(read('game.exe')).toBe('old')
    expect(read('saves', 'slot1')).toBe('progress')
    expect(existsSync(`${game}.old`)).toBe(false)
  })

  it('keeps the saves when Zero was closed in the middle', async () => {
    mkdirSync(join(`${game}.old`, 'saves'), { recursive: true })
    writeFileSync(join(`${game}.old`, 'saves', 'slot2'), 'more')
    await replaceInstall(game, install)
    expect(read('saves', 'slot1')).toBe('progress')
    expect(read('saves', 'slot2')).toBe('more')
  })
})
