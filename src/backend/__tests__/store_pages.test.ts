import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const mockClearData = jest.fn()
jest.mock('backend/logger', () => ({ logWarning: jest.fn(), LogPrefix: {} }))
jest.mock('electron', () => ({
  app: { getPath: () => process.env.TEST_SESSION_FOLDER },
  session: {
    fromPartition: (partition: string) => ({
      clearData: async (options: object) => mockClearData(partition, options),
      clearCodeCaches: async () => undefined
    })
  }
}))

import { cleanStorePages } from '../store_pages'

describe('store pages', () => {
  const folder = mkdtempSync(join(tmpdir(), 'zero-pages-'))

  beforeAll(() => {
    process.env.TEST_SESSION_FOLDER = folder
    for (const name of ['steam', 'other', 'play.example.com']) {
      mkdirSync(join(folder, 'Partitions', name), { recursive: true })
    }
  })
  afterAll(() => {
    delete process.env.TEST_SESSION_FOLDER
    rmSync(folder, { recursive: true, force: true })
  })

  it('keeps only the cookies of the store, and leaves browser games alone', async () => {
    await cleanStorePages()

    const calls = mockClearData.mock.calls
    expect(new Set(calls.map(([partition]) => partition))).toEqual(
      new Set(['persist:steam', 'persist:other'])
    )
    expect(
      calls.filter(([, { dataTypes }]) => dataTypes.includes('cookies'))
    ).toEqual([
      [
        'persist:steam',
        {
          dataTypes: ['cookies'],
          excludeOrigins: [
            'https://steampowered.com',
            'https://steamcommunity.com'
          ]
        }
      ],
      ['persist:other', { dataTypes: ['cookies'] }]
    ])
  })
})
