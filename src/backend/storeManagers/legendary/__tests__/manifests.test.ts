import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const mockQueue: { params: { runner: string; appName: string } }[] = []
jest.mock('backend/downloadmanager/downloadqueue', () => ({
  getQueueInformation: () => ({ elements: mockQueue })
}))
jest.mock('backend/logger', () => ({
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: {}
}))
const mockPaths = { legendaryConfigPath: '', legendaryInstalled: '' }
jest.mock('../constants', () => mockPaths)

import { removeOldManifests } from '../manifests'

const files = () =>
  readdirSync(join(mockPaths.legendaryConfigPath, 'manifests'))

beforeEach(() => {
  const folder = mkdtempSync(join(tmpdir(), 'zero-manifests-'))
  mockPaths.legendaryConfigPath = folder
  mockPaths.legendaryInstalled = join(folder, 'installed.json')
  mockQueue.length = 0
  mkdirSync(join(folder, 'manifests'))
  for (const name of ['A_Windows_1', 'A_Windows_2+x', 'B_1', 'C_Windows_1']) {
    writeFileSync(join(folder, 'manifests', `${name}.manifest`), '')
  }
  const game = (app_name: string, version: string) => ({
    app_name,
    version,
    platform: 'Windows'
  })
  writeFileSync(
    mockPaths.legendaryInstalled,
    JSON.stringify({ A: game('A', '2:+x'), B: game('B', '1') })
  )
})

afterEach(() => rmSync(mockPaths.legendaryConfigPath, { recursive: true }))

it('only keeps the file lists of installed versions', async () => {
  await removeOldManifests('A')
  expect(files()).toEqual(['A_Windows_2+x.manifest', 'B_1.manifest'])
})

it('keeps all while another game of Epic is in the queue', async () => {
  mockQueue.push({ params: { runner: 'legendary', appName: 'C' } })
  await removeOldManifests('A')
  expect(files()).toHaveLength(4)
})

it('keeps all when the list of installed games cannot be read', async () => {
  writeFileSync(mockPaths.legendaryInstalled, '{')
  await removeOldManifests('A')
  expect(files()).toHaveLength(4)
})
