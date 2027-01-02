import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import LogWriter from '../logger/log_writer'
import { formatLogMessage } from '../logger/formatter'

jest.mock('../logger/index', () => ({
  getLogFilePath: () => '',
  logDebug: jest.fn()
}))

describe('LogWriter', () => {
  const folder = mkdtempSync(join(tmpdir(), 'zero-log-'))
  afterAll(() => rmSync(folder, { recursive: true }))

  it('writes in order, and nothing more once it is closed', async () => {
    const path = join(folder, 'new', 'game.log')
    const writer = new LogWriter(path, false, false)
    void writer.writeString(Promise.resolve('first'))
    void writer.writeString('second\n')
    await writer.close()
    await writer.writeString('late')
    expect(readFileSync(path, 'utf-8')).toBe(
      'first\nsecond\n============= End of log =============\n'
    )
  })

  it('stops at 10 MB and says so once', async () => {
    const path = join(folder, 'endless.log')
    const writer = new LogWriter(path, false, false)
    const megabyte = 'x'.repeat(1024 * 1024 - 1) + '\n'
    void writer.writeString(Promise.resolve('start'))
    await Promise.all(
      Array.from({ length: 50 }, () => writer.writeString(megabyte))
    )
    await writer.logError('late', { forceLog: true })
    await writer.close()

    const text = readFileSync(path, 'utf-8')
    expect(text.startsWith('start\nx')).toBe(true)
    expect(text.match(/x\n/g)).toHaveLength(10)
    expect(text.match(/Log stopped/g)).toHaveLength(1)
    expect(text.endsWith('reached 10 MB =====\n')).toBe(true)
  })

  it('counts messages which are made later too', async () => {
    const path = join(folder, 'later.log')
    const writer = new LogWriter(path, false, false)
    await writer.writeString(Promise.resolve('x'.repeat(10 * 1024 * 1024)))
    await writer.writeString('late')
    expect(readFileSync(path, 'utf-8')).toMatch(/x\n=+ Log stopped.*\n$/)
  })

  it('can be turned on and off while Zero runs', async () => {
    const path = join(folder, 'switched.log')
    const writer = new LogWriter(path, false, true)
    await writer.writeString('before')
    expect(existsSync(path)).toBe(false)
    writer.isDisabled = false
    await writer.writeString('now')
    writer.isDisabled = true
    await writer.writeString('after')
    expect(readFileSync(path, 'utf-8')).toBe('now\n')
  })

  it('never stops a game when the file cannot be written', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation()
    writeFileSync(join(folder, 'file'), '')
    const writer = new LogWriter(join(folder, 'file', 'a.log'), false, true)
    await writer.logWarning('disabled', { forceLog: true })
    await writer.close()
    expect(error).toHaveBeenCalledTimes(1)
  })
})

describe('formatLogMessage', () => {
  it('writes values without JSON too', async () => {
    const text = await formatLogMessage(
      ['Got', undefined, { a: 1 }],
      'INFO',
      ''
    )
    expect(text).toMatch(/Got undefined \{\s+"a": 1\s+\}$/)
  })
})
