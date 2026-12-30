/**
 * A download can be stopped at any moment, also while the store still asks for
 * something and its download did not begin.
 */
jest.mock('backend/logger')
jest.mock('backend/dialog')
jest.mock('backend/online_monitor', () => ({ isOnline: () => true }))
jest.mock('backend/utils', () => ({
  isEpicServiceOffline: async () => Promise.resolve(false),
  sendGameStatusUpdate: jest.fn()
}))

const mockGame = {
  getGameInfo: () => ({ title: 'Game' }),
  install: jest.fn()
}
jest.mock('backend/storeManagers', () => ({
  libraryManagerMap: { zoom: { getGame: () => mockGame } }
}))

import type { InstallParams } from 'common/types'
import { logError } from 'backend/logger'
import { sendGameStatusUpdate } from 'backend/utils'
import {
  callAbortController,
  createAbortController,
  deleteAbortController
} from 'backend/utils/aborthandler'
import { installQueueElement } from '../utils'

const install = async () =>
  installQueueElement({
    appName: 'game',
    path: '/games',
    runner: 'zoom'
  } as InstallParams)

const statuses = () =>
  jest.mocked(sendGameStatusUpdate).mock.calls.map(([{ status }]) => status)

test('a download which begins after the stop is stopped too', async () => {
  let isStopped: boolean | undefined
  mockGame.install.mockImplementation(async () => {
    // The info of the game, which also has a controller for a while
    createAbortController('game')
    deleteAbortController('game')
    callAbortController('game')
    await Promise.resolve()
    isStopped = createAbortController('game').signal.aborted
    return { status: 'abort' }
  })

  expect(await install()).toEqual({ status: 'abort' })

  expect(isStopped).toBe(true)
  expect(statuses()).toEqual(['installing'])
  expect(logError).not.toHaveBeenCalled()
})

test.each([
  ['an error', async () => Promise.resolve({ status: 'error' })],
  ['an exception', async () => Promise.reject(new Error('no answer'))]
])('%s because of the stop is no failure', async (_name, end) => {
  mockGame.install.mockImplementation(async () => {
    callAbortController('game')
    return end()
  })
  expect(await install()).toEqual({ status: 'abort' })
  expect(statuses()).toEqual(['installing'])
})

test('a game which was already installed stays so', async () => {
  mockGame.install.mockImplementation(async () => {
    callAbortController('game')
    return Promise.resolve({ status: 'done' })
  })
  expect(await install()).toEqual({ status: 'done' })
  expect(statuses()).toEqual(['installing', 'done'])
})

test('the next try is not stopped', async () => {
  mockGame.install.mockImplementationOnce(async () => {
    callAbortController('game')
    return Promise.resolve({ status: 'error' })
  })
  await install()

  mockGame.install.mockImplementation(async () =>
    Promise.resolve({
      status: createAbortController('game').signal.aborted ? 'abort' : 'done'
    })
  )
  expect(await install()).toEqual({ status: 'done' })
})

test.each([
  ['an error', async () => Promise.resolve({ status: 'error', error: 'full' })],
  ['an exception', async () => Promise.reject(new Error('full'))]
])('%s without a stop is a failure', async (_name, end) => {
  mockGame.install.mockImplementation(end)
  expect(await install()).toEqual({ status: 'error' })
  expect(statuses()).toEqual(['installing', 'done'])
  expect(jest.mocked(logError).mock.calls.flat(2).join(' ')).toContain('full')
})
