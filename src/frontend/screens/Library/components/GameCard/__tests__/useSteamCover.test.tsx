/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react'
import type { GameInfo } from 'common/types'
import { useSteamCover } from '../useSteamCover'

const getWikiGameInfo = jest.fn()

const show = (cover: string, runner = 'steam') =>
  renderHook(() =>
    useSteamCover({ app_name: '1', runner } as GameInfo, cover, 'wide.jpg')
  )

const fail = (card: ReturnType<typeof show>) =>
  act(async () => {
    card.result.current.onError()
    card.result.current.onError()
  })

describe('useSteamCover', () => {
  beforeEach(() => {
    getWikiGameInfo.mockReset()
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { getWikiGameInfo }
    })
  })

  it.each([
    ['wiki', { pcgamingwiki: { cover: 'wiki.jpg' } }, 'wiki.jpg'],
    ['wide', null, 'wide.jpg']
  ])('looks for the %s cover only once', async (name, info, expected) => {
    getWikiGameInfo.mockResolvedValue(info)
    const card = show(`${name}-missing.jpg`)
    expect(card.result.current.replacement).toBeUndefined()
    await fail(card)
    expect(card.result.current.replacement).toBe(expected)
    card.unmount()

    const again = show(`${name}-missing.jpg`)
    expect(again.result.current.replacement).toBe(expected)
    await fail(again)
    expect(getWikiGameInfo).toHaveBeenCalledTimes(1)
  })

  it('leaves other stores alone', async () => {
    const card = show('gog.jpg', 'gog')
    await fail(card)
    act(() => card.result.current.onFinalError())
    expect(card.result.current.replacement).toBeUndefined()
    expect(getWikiGameInfo).not.toHaveBeenCalled()
  })
})
