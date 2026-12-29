import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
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
