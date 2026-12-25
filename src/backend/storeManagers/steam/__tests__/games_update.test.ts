import SteamGame from '../games'
import { libraryManagerMap } from '../..'

const denied =
  '{"error":"operation failed: Steam denies every required depot","type":"unknown"}'

jest.mock('backend/logger')
jest.mock('backend/config', () => ({
  GlobalConfig: { get: () => ({ getSettings: () => ({}) }) }
}))

describe('SteamGame.update', () => {
  const run = (stdout: string) => {
    const steam = libraryManagerMap['steam']
    jest.spyOn(steam, 'refresh').mockResolvedValue(null)
    jest
      .spyOn(steam, 'runRunnerCommand')
      .mockResolvedValue({ stdout, stderr: '' })
    return new SteamGame('415880').update()
  }

  it('reports what Aurelia refused as failed', async () => {
    expect(await run(denied)).toMatchObject({
      status: 'error',
      error: 'operation failed: Steam denies every required depot'
    })
  })

  it('is done once Aurelia says so', async () => {
    expect(await run('{"app_id":415880,"status":"updated"}')).toEqual({
      status: 'done'
    })
  })
})
