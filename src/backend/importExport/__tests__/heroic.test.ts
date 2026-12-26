import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'

const root = mkdtempSync(join(tmpdir(), 'zero-heroic-test-'))
const mockData = join(root, 'data')
const mockAppData = join(root, 'appData')
const heroic = join(mockAppData, 'heroic')
const answers: Record<string, string> = {}
const mockStore = {
  get_nodefault: (key: string) => answers[key],
  set: (key: string, value: string) => (answers[key] = value)
}
const mockHandleExit = jest.fn()
const mockSpawnSync = jest.fn()

jest.mock('electron', () => ({ app: { getPath: () => mockAppData } }))
jest.mock('child_process', () => ({ spawnSync: () => mockSpawnSync() }))
jest.mock('backend/logger', () => ({
  logError: jest.fn(),
  logInfo: jest.fn(),
  LogPrefix: {}
}))
jest.mock('backend/constants/environment', () => ({
  isLinux: false,
  isWindows: false
}))
jest.mock('backend/constants/key_value_stores', () => ({
  configStore: mockStore
}))
jest.mock('backend/constants/paths', () => ({ userHome: '' }))
jest.mock('backend/constants/portable', () => ({
  ...jest.requireActual('backend/constants/portable'),
  portableData: mockData
}))
jest.mock('backend/downloadmanager/downloadqueue', () => ({
  isRunning: () => false,
  pauseCurrentDownload: jest.fn()
}))
jest.mock('backend/utils', () => ({ handleExit: () => mockHandleExit() }))

const write = (path: string, content: unknown = '') => {
  const file = join(heroic, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(content))
}
const load = () => {
  jest.resetModules()
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../heroic') as typeof import('../heroic')
}

beforeEach(() => {
  mockSpawnSync.mockReturnValue({ status: 1 })
  mkdirSync(mockData, { recursive: true })
  write('config.json', { icon: join(heroic, 'icons', 'a.png') })
  write('store/config.json', { theme: 'dark' })
  write('Cache/a')
  write('images-cache/1/cover')
  write('Partitions/gog/Cookies')
  write('Partitions/gog/Code Cache/a')
})
afterEach(() => {
  rmSync(root, { recursive: true })
  for (const key in answers) delete answers[key]
  mockHandleExit.mockClear()
})

it('copies the data, points it at Zero and restarts', async () => {
  await load().importHeroic(heroic)

  expect(readdirSync(mockData)).toEqual(['heroic'])
  const copy = join(mockData, 'heroic')
  const read = (path: string): unknown =>
    JSON.parse(readFileSync(join(copy, path), 'utf-8'))
  expect(read('config.json')).toEqual({ icon: join(copy, 'icons', 'a.png') })
  expect(read('store/config.json')).toEqual({
    theme: 'dark',
    heroicImport: 'done'
  })
  expect(existsSync(join(copy, 'images-cache/1/cover'))).toBe(true)
  expect(readdirSync(join(copy, 'Partitions/gog'))).toEqual(['Cookies'])
  expect(existsSync(join(copy, 'Cache'))).toBe(false)
  expect(mockHandleExit).toHaveBeenCalledTimes(1)
  // Heroic itself stays as it was
  expect(existsSync(join(heroic, 'Cache/a'))).toBe(true)
  expect(readFileSync(join(heroic, 'store/config.json'), 'utf-8')).toBe(
    '{"theme":"dark"}'
  )
})

it('changes nothing while Heroic runs, or when the copy fails', async () => {
  const { importHeroic } = load()
  mockSpawnSync.mockReturnValueOnce({ status: 0 })
  expect(await importHeroic(heroic)).toBe('running')

  writeFileSync(join(heroic, 'store/config.json'), 'damaged')
  expect(await importHeroic(heroic)).toHaveProperty('error')
  expect(await importHeroic(join(root, 'other'))).toHaveProperty('error')
  expect(readdirSync(mockData)).toEqual([])
  expect(mockHandleExit).not.toHaveBeenCalled()
})

it('asks once per start, tells once about the import, and can be stopped', () => {
  const { findHeroic } = load()
  const question = { folders: [heroic], isImported: false }
  const nothing = { folders: [], isImported: false }
  expect(findHeroic(true)).toEqual(question)
  expect(findHeroic(true)).toEqual(nothing)
  expect(load().findHeroic(true)).toEqual(question)

  answers.heroicImport = 'done'
  expect(load().findHeroic(true)).toEqual({ ...question, isImported: true })
  expect(load().findHeroic(true)).toEqual(nothing)
  // The settings always show it
  expect(findHeroic(false)).toEqual(question)
})
