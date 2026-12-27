import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { backendEvents } from 'backend/backend_events'
import { toolsPath } from 'backend/constants/paths'
import type { ReleasesInfo, WineVersionInfo } from 'common/types'
import { installOrUpdateTool } from '..'
import '../dxmt'

jest.mock('backend/logger', () => ({
  LogPrefix: {},
  logDebug: jest.fn(),
  logError: jest.fn(),
  logWarning: jest.fn()
}))
jest.mock('backend/constants/environment', () => ({
  isMac: true,
  isIntelMac: false
}))
jest.mock('backend/constants/paths', () => ({ toolsPath: mockCreateFolder() }))
jest.mock('backend/online_monitor', () => ({ isOnline: () => true }))
jest.mock('backend/wine/manager', () => ({
  wineDownloaderInfoStore: { get: () => [] }
}))
jest.mock('..', () => ({
  installOrUpdateTool: jest.fn(),
  readVersion: () => 'dxmt-v1'
}))

function mockCreateFolder() {
  return mkdtempSync(join(tmpdir(), 'zero-dxmt-'))
}
afterAll(() => rmSync(toolsPath, { recursive: true }))

const write = (path: string, text = '') => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
const waitFor = async (condition: () => boolean) => {
  for (let i = 0; i < 100 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

it('downloads nothing without a Wine that uses it', async () => {
  backendEvents.emit('releasesInfoReady', {
    dxmt: { tag: 'v2' }
  } as ReleasesInfo)
  await new Promise(setImmediate)
  expect(installOrUpdateTool).not.toHaveBeenCalled()
})

it('makes a copy of Wine which can be moved', async () => {
  const wine = join(toolsPath, 'wine', 'Wine-1')
  const lib = 'Contents/Resources/wine/lib/wine'
  write(
    join(wine, 'Contents/Info.plist'),
    '<key>CFBundleVersion</key>\n<string>1</string>'
  )
  for (const folder of ['x86_64-windows', 'x86_64-unix', 'i386-windows']) {
    write(join(wine, lib, folder, 'old'))
    for (const name of [
      'd3d10core.dll',
      'd3d11.dll',
      'dxgi.dll',
      'nvapi64.dll',
      'nvngx.dll',
      'winemetal.dll',
      'winemetal.so'
    ]) {
      write(join(toolsPath, 'dxmt/dxmt-v1', folder, name), 'dxmt')
    }
  }
  symlinkSync('old', join(wine, lib, 'x86_64-unix', 'link'))

  backendEvents.emit(
    'wineVersionInstalled',
    { type: 'Wine-Staging-macOS', version: 'Wine-1' } as WineVersionInfo,
    dirname(wine)
  )
  const info = join(`${wine}-DXMT`, 'Contents/Info.plist')
  const isDone = () =>
    existsSync(info) && readFileSync(info, 'utf-8').includes('1-DXMT')
  await waitFor(isDone)

  expect(isDone()).toBe(true)
  expect(readlinkSync(join(`${wine}-DXMT`, lib, 'x86_64-unix', 'link'))).toBe(
    'old'
  )
  expect(
    readFileSync(join(`${wine}-DXMT`, lib, 'x86_64-windows/d3d11.dll'), 'utf-8')
  ).toBe('dxmt')
})
