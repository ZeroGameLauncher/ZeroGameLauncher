import { axiosClient } from 'backend/utils'
import { getArtwork, searchGame } from '../steamgrid'

jest.mock('backend/utils', () => ({ axiosClient: { get: jest.fn() } }))
const get = jest.mocked(axiosClient.get)

const apiKey = 'test-api-key'
const headers = { Authorization: `Bearer ${apiKey}` }
const answer = (data: object) =>
  get.mockResolvedValueOnce({ data: { success: true, ...data } })

describe('SteamGridDB', () => {
  it('finds games', async () => {
    const data = [{ id: 1, name: 'Game 1' }]
    answer({ data })

    await expect(searchGame(apiKey, 'query')).resolves.toEqual(data)
    expect(get).toHaveBeenCalledWith(
      'https://www.steamgriddb.com/api/v2/search/autocomplete/query',
      { headers, timeout: 15_000 }
    )
  })

  it('lists the artwork of a game', async () => {
    const data = [{ id: 10, url: 'url1', thumb: 'thumb1' }]
    answer({ data })

    await expect(
      getArtwork('grids', apiKey, {
        gameId: 123,
        dimensions: ['460x215', '920x430'],
        styles: ['alternate', 'blurred']
      })
    ).resolves.toEqual(data)
    expect(get).toHaveBeenCalledWith(
      'https://www.steamgriddb.com/api/v2/grids/game/123',
      {
        params: {
          dimensions: '460x215,920x430',
          styles: 'alternate,blurred'
        },
        headers,
        timeout: 15_000
      }
    )
  })

  it.each([
    [['Invalid API Key'], 'Invalid API Key'],
    [undefined, 'Failed to get search/autocomplete/query']
  ])('reports a refusal with the errors %p', async (errors, message) => {
    answer({ success: false, errors })
    await expect(searchGame(apiKey, 'query')).rejects.toThrow(message)
  })
})
