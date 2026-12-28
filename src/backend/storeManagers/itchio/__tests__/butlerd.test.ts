import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

import { getClient, keepButler } from '../butlerd'

const mockFolder = mkdtempSync(join(tmpdir(), 'zero-butler-'))
const log = join(mockFolder, 'log')

jest.mock('electron', () => ({ app: { getVersion: () => '0' } }))
jest.mock('../constants', () => ({ butlerDbPath: 'butler.db' }))
jest.mock('backend/utils', () => ({
  getHelperBin: () => ({ dir: mockFolder, bin: 'butler' })
}))
jest.mock('backend/logger', () => ({
  getRunnerLogWriter: () => ({
    logError: jest.fn(),
    logInfo: jest.fn(),
    logWarning: jest.fn()
  }),
  logDebug: jest.fn(),
  logError: jest.fn(),
  logInfo: jest.fn(),
  logWarning: jest.fn(),
  LogPrefix: { Itchio: 'Itchio' }
}))

/** A program which talks like butler and writes down what it was asked */
const butler = `#!${process.execPath}
const { appendFileSync } = require('fs')
const note = (text) => appendFileSync(${JSON.stringify(log)}, text + '\\n')
note('start ' + process.pid)
process.on('SIGTERM', () => {})
const server = require('net').createServer((socket) => {
  let rest = ''
  socket.on('error', () => {})
  socket.on('data', (data) => {
    const lines = (rest + data).split('\\n')
    rest = lines.pop()
    for (const line of lines) {
      const { id, method } = JSON.parse(line)
      note(method)
      if (method === 'Crash') process.exit(1)
      const answer = method === 'Fail'
        ? { error: { code: 1, message: 'no' } }
        : { result: method }
      setTimeout(() => socket.write(JSON.stringify({ id, ...answer }) + '\\n'), 20)
    }
  })
})
server.listen(0, '127.0.0.1', () =>
  console.log(JSON.stringify({
    type: 'butlerd/listen-notification',
    secret: 'secret',
    tcp: { address: '127.0.0.1:' + server.address().port }
  }))
)
`

const asked = () => readFileSync(log, 'utf-8').trim().split('\n')
const pids = () =>
  asked().flatMap((line) =>
    line.startsWith('start ') ? [Number(line.slice(6))] : []
  )
const runs = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
const allEnded = async () => {
  while (pids().some(runs)) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

beforeEach(() => {
  writeFileSync(log, '')
  writeFileSync(join(mockFolder, 'butler'), butler, { mode: 0o755 })
})
afterAll(() => rmSync(mockFolder, { recursive: true, force: true }))

test('butler does not start before something is asked', async () => {
  await keepButler(async () => Promise.resolve(getClient()))
  expect(asked()).toEqual([''])
})

test('butler ends after a single call', async () => {
  expect(await getClient().call('A')).toBe('A')
  await allEnded()
  expect(pids()).toHaveLength(1)
})

test('one butler does a whole job, also with jobs inside', async () => {
  await keepButler(async () => {
    await getClient().call('A')
    await keepButler(async () => getClient().call('B'))
    expect(runs(pids()[0])).toBe(true)
    await getClient().call('C')
  })
  await allEnded()
  expect(asked().slice(1)).toEqual(['Meta.Authenticate', 'A', 'B', 'C'])
})

test('jobs at the same time share one butler', async () => {
  const client = getClient()
  await Promise.all([client.call('A'), client.call('B'), client.call('C')])
  await allEnded()
  expect(pids()).toHaveLength(1)
})

test('the next butler waits until the last one ended', async () => {
  for (const method of ['A', 'B', 'C']) {
    const before = pids()
    const answer = getClient().call(method)
    await answer
    expect(before.some(runs)).toBe(false)
  }
  await allEnded()
  expect(pids()).toHaveLength(3)
})

test('butler ends after a failed call', async () => {
  await expect(getClient().call('Fail')).rejects.toThrow('no')
  await allEnded()
})

test('a crash fails the call, and the job can go on', async () => {
  await keepButler(async () => {
    await expect(getClient().call('Crash')).rejects.toThrow('butlerd')
    expect(await getClient().call('A')).toBe('A')
  })
  await allEnded()
  expect(pids()).toHaveLength(2)
})

test('a butler which does not start fails the call every time', async () => {
  rmSync(join(mockFolder, 'butler'))
  await expect(getClient().call('A')).rejects.toThrow('ENOENT')
  await expect(getClient().call('A')).rejects.toThrow('ENOENT')
})
