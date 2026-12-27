import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { runtimePath } from 'backend/constants/paths'
import { axiosClient } from 'backend/utils'
import { isInstalled } from '../runtimes'

jest.mock('backend/logger')
jest.mock('backend/constants/paths', () => ({
  ...jest.requireActual<object>('backend/constants/paths'),
  runtimePath: mockCreateFolder()
}))

function mockCreateFolder() {
  return mkdtempSync(join(tmpdir(), 'zero-runtimes-'))
}
afterAll(() => rmSync(runtimePath, { recursive: true }))

it('reads the list of runtimes once, and again after an error', async () => {
  mkdirSync(join(runtimePath, 'umu'))
  writeFileSync(join(runtimePath, 'umu', 'current_version'), 'old')
  const get = jest
    .spyOn(axiosClient, 'get')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ data: [{ name: 'umu', created_at: 'new' }] })

  // Better an old one than none
  expect(await isInstalled('umu')).toBe(true)
  expect(await isInstalled('umu')).toBe(false)
  expect(await isInstalled('umu')).toBe(false)
  expect(get).toHaveBeenCalledTimes(2)
})
