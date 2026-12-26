import { parseGiveaway } from '../discounts/free_games'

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
