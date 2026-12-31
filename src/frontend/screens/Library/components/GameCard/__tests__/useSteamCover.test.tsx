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

const fail = (card: Pick<ReturnType<typeof show>, 'result'>) =>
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

  it.each([{ art_cover: 'own.jpg' }, { art_square: 'own-square.jpg' }])(
    'does not ask the wiki for a game with %j',
    async (overrides) => {
      const cover = overrides.art_square ?? 'own-wide-missing.jpg'
      const wide = overrides.art_cover ?? 'wide.jpg'
      const card = renderHook(() =>
        useSteamCover(
          { app_name: '1', runner: 'steam', overrides } as GameInfo,
          cover,
          wide
        )
      )
      await fail(card)
      expect(card.result.current.replacement).toBe(wide)
      expect(getWikiGameInfo).not.toHaveBeenCalled()
    }
  )

  it('shows a wide cover the user chose after the wiki answered', async () => {
    getWikiGameInfo.mockResolvedValue({ pcgamingwiki: { cover: 'wiki.jpg' } })
    const card = renderHook(
      ({ own }: { own?: string }) =>
        useSteamCover(
          {
            app_name: '1',
            runner: 'steam',
            overrides: own ? { art_cover: own } : undefined
          } as GameInfo,
          'later-missing.jpg',
          own ?? 'wide.jpg'
        ),
      { initialProps: {} }
    )
    await fail(card)
    expect(card.result.current.replacement).toBe('wiki.jpg')
    card.rerender({ own: 'own.jpg' })
    await fail(card)
    expect(card.result.current.replacement).toBe('own.jpg')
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
