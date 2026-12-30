import axios from 'axios'
import { getFreeGames, parseGiveaway } from '../discounts/free_games'

jest.mock('backend/ipc', () => ({
  addHandler: jest.fn(),
  addListener: jest.fn(),
  sendFrontendMessage: jest.fn()
}))

const giveaway = {
  id: 3887,
  title: 'Courier (of the Dead) (Epic Games) Giveaway',
  platforms: 'PC, Epic Games Store',
  image: 'https://www.gamerpower.com/offers/1b/6b21cfbee416f.jpg',
  open_giveaway_url: 'https://www.gamerpower.com/open/courier',
  end_date: '2027-01-03 23:59:00'
}

describe('parseGiveaway', () => {
  it('reads a game', () => {
    expect(parseGiveaway(giveaway)).toEqual([
      {
        id: '3887',
        store: 'epic',
        title: 'Courier (of the Dead)',
        url: 'https://www.gamerpower.com/open/courier',
        image: 'https://www.gamerpower.com/offers/1b/6b21cfbee416f.jpg',
        until: '2027-01-03'
      }
    ])
  })

  it('reads keys and games without an end', () => {
    const [game] = parseGiveaway({
      ...giveaway,
      title: 'Dwarven Realms (Steam) Key Giveaway',
      platforms: 'PC, Steam',
      end_date: 'N/A'
    })
    expect(game).toMatchObject({
      store: 'steam',
      title: 'Dwarven Realms',
      until: ''
    })
  })

  it('reads itch.io in every spelling, and other stores without a logo', () => {
    const storeOf = (title: string, platforms: string) =>
      parseGiveaway({ ...giveaway, title, platforms })[0].store
    expect(storeOf('Rulebound (itch.io) Giveaway', 'PC')).toBe('itchio')
    expect(storeOf('Dire Echo (itchio) Giveaway', 'PC')).toBe('itchio')
    expect(storeOf('Leaper (Itch) Giveaway', 'PC, Itch.io')).toBe('itchio')
    expect(storeOf('Last Room (IndieGala) Giveaway', 'PC')).toBeUndefined()
  })

  it('skips links which are not a web page', () => {
    const open_giveaway_url = 'file://courier'
    expect(parseGiveaway({ ...giveaway, open_giveaway_url })).toEqual([])
  })

  it('reads loot, also without a store', () => {
    const [loot] = parseGiveaway({
      ...giveaway,
      title: 'Warframe Igaro Syandana Key Giveaway',
      platforms: 'PC, Playstation 5'
    })
    expect(loot).toMatchObject({
      store: undefined,
      title: 'Warframe Igaro Syandana'
    })
    const title = 'Everwind AW-51 Pack Steam Key Giveaway'
    const [pack] = parseGiveaway({ ...giveaway, title, platforms: 'PC, Steam' })
    expect(pack).toMatchObject({ store: 'steam', title: 'Everwind AW-51 Pack' })
  })
})

it('asks for the link to the store until it is known', async () => {
  const time = jest.spyOn(Date, 'now')
  jest.spyOn(axios, 'get').mockResolvedValue({ data: [giveaway] })
  const head = jest.spyOn(axios, 'head').mockRejectedValueOnce(new Error('x'))
  const link = async (now: number) => {
    time.mockReturnValue(now)
    return (await getFreeGames('game', true)).games[0].url
  }
  const start = Date.UTC(2026, 11, 30, 12)
  const day = 24 * 60 * 60_000
  expect(await link(start)).toBe(giveaway.open_giveaway_url)
  const location = 'https://store.epicgames.com/p/courier'
  head.mockResolvedValue({ headers: { location } })
  expect(await link(start + day)).toBe(location)
  expect(await link(start + 2 * day)).toBe(location)
  expect(head).toHaveBeenCalledTimes(2)
})

describe('getFreeGames', () => {
  const MINUTE = 60_000
  let now = Date.UTC(2026, 11, 30, 12)
  const get = jest.spyOn(axios, 'get')
  const answer = (id: number) =>
    get.mockResolvedValue({ data: [{ ...giveaway, id }] })
  const ids = async (isRefresh?: boolean) => {
    const { games, at } = await getFreeGames('loot', isRefresh)
    return [games.map(({ id }) => id).join(), at]
  }

  it('asks once an hour, or after 5 minutes if it is told to', async () => {
    jest.spyOn(Date, 'now').mockImplementation(() => now)
    const start = now
    answer(1)
    expect(await ids()).toEqual(['1', start])
    answer(2)
    now = start + 5 * MINUTE - 1
    expect(await ids(true)).toEqual(['1', start])
    now = start + 5 * MINUTE
    expect(await ids()).toEqual(['1', start])
    expect(await ids(true)).toEqual(['2', now])

    // What was there stays if there is no new one
    const second = now
    now += 10 * MINUTE
    get.mockRejectedValue(new Error('offline'))
    await expect(ids(true)).rejects.toThrow('offline')
    expect(await ids()).toEqual(['2', second])

    answer(3)
    now = second + 60 * MINUTE
    expect(await ids()).toEqual(['3', now])
  })
})
