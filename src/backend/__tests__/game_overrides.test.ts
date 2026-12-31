import { getAllGameOverrides, setGameOverrides } from '../game_overrides'

jest.mock('../logger')

const unchanged = { title: '', art_cover: '', art_square: '' }

describe('setGameOverrides', () => {
  it('keeps a game while anything differs from the store', () => {
    setGameOverrides('a', { ...unchanged, show_logo: false })
    setGameOverrides('b', { ...unchanged, art_square: 'own' })
    expect(getAllGameOverrides()).toEqual({
      a: { ...unchanged, show_logo: false },
      b: { ...unchanged, art_square: 'own' }
    })

    setGameOverrides('a', { ...unchanged, show_logo: undefined })
    setGameOverrides('b', unchanged)
    expect(getAllGameOverrides()).toEqual({})
  })
})
