import { readFileSync } from 'graceful-fs'
import { libraryManagerMap } from '../..'
import { LegendaryUser } from '../user'

jest.mock('graceful-fs', () => ({
  ...jest.requireActual<object>('graceful-fs'),
  readFileSync: jest.fn()
}))
jest.mock('backend/logger')
jest.mock('../../../utils', () => ({}))
jest.mock('../../../constants/key_value_stores', () => ({}))
jest.mock('../..', () => ({
  libraryManagerMap: { legendary: { runRunnerCommand: jest.fn() } }
}))

it('keeps the new token out of the log', async () => {
  const user = { access_token: 'secret-token', account_id: 'secret-id' }
  jest.mocked(readFileSync).mockReturnValue(JSON.stringify(user))
  const run = jest.mocked(libraryManagerMap.legendary.runRunnerCommand)
  run.mockResolvedValue({ stdout: '', stderr: '' })

  await expect(LegendaryUser.getAuthToken(true)).resolves.toEqual({
    accessToken: 'secret-token',
    accountId: 'secret-id'
  })
  // What legendary prints
  const logged = run.mock.calls[0][1]?.logSanitizer?.(
    `${JSON.stringify({ token_type: 'bearer', expires_in: 28800, ...user })}\n`
  )
  expect(logged).toContain('28800')
  expect(logged).not.toContain('secret')
})
