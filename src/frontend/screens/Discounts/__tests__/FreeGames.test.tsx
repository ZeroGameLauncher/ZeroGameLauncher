/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import FreeGames from '../FreeGames'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } })
}))
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }))
const mockSeen = jest.fn()
jest.mock('frontend/state/FreeGames', () => ({
  markFreeGamesSeen: (games: object[]) => {
    mockSeen(games)
  }
}))
jest.mock('frontend/components/UI', () => ({
  CachedImage: () => null,
  Icon: () => null,
  UpdateComponent: () => 'loading page',
  WebLink: jest.requireActual('frontend/components/UI/basics').WebLink,
  Chip: ({ children, active, onClick }: Record<string, never>) => (
    <button data-chip={active ? 'on' : 'off'} onClick={onClick}>
      {children}
    </button>
  )
}))

const game = (id: string, store?: string) => ({
  id,
  title: id,
  store,
  url: '',
  image: '',
  until: ''
})

async function open(kind: 'game' | 'loot' = 'loot') {
  const page = document.createElement('div')
  const root = createRoot(page)
  await act(async () => root.render(<FreeGames kind={kind} />))
  return {
    titles: () =>
      Array.from(page.querySelectorAll('.discountCard__title')).map(
        ({ textContent }) => textContent
      ),
    chips: () =>
      Array.from(page.querySelectorAll<HTMLElement>('[data-chip]')).map(
        ({ dataset, textContent }) => `${textContent} ${dataset.chip}`
      ),
    press: async (name: string) =>
      act(async () =>
        Array.from(page.querySelectorAll<HTMLElement>('[data-chip]'))
          .find(({ textContent }) => textContent?.startsWith(name))!
          .click()
      ),
    source: () =>
      page.querySelector<HTMLAnchorElement>('.discountsScreen__source')!,
    line: () =>
      page.querySelector('.discountsScreen__refresh')?.textContent ??
      page.textContent,
    refresh: async () =>
      act(async () =>
        page.querySelector<HTMLElement>('.discountsScreen__refresh')!.click()
      ),
    close: async () => act(async () => root.unmount())
  }
}

it('shows the chosen stores, also the next time', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, {
    api: {
      getFreeGames: async () =>
        Promise.resolve({
          games: [game('a', 'epic'), game('b', 'steam'), game('c')],
          at: Date.now()
        })
    }
  })
  const first = await open()
  expect(first.titles()).toEqual(['a', 'b', 'c'])
  expect(first.chips()).toEqual([
    'Epic Games 1 off',
    'Steam 1 off',
    'Other 1 off'
  ])
  await first.press('Steam')
  await first.press('Other')
  expect(first.titles()).toEqual(['b', 'c'])
  await first.close()

  const second = await open()
  expect(second.titles()).toEqual(['b', 'c'])
  await second.press('Steam')
  await second.press('Other')
  expect(second.titles()).toEqual(['a', 'b', 'c'])
})

describe('the button to refresh', () => {
  const getFreeGames = jest.fn()
  let now = 0
  const list = (name: string) => ({ games: [game(name)], at: now })

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    Object.assign(window, { api: { getFreeGames, logError: jest.fn() } })
    now = Date.UTC(2026, 11, 30, 12)
    jest.spyOn(Date, 'now').mockImplementation(() => now)
    localStorage.clear()
  })
  afterEach(() => jest.restoreAllMocks())

  it('asks for a new list, but not again within 5 minutes', async () => {
    getFreeGames.mockResolvedValueOnce(list('old'))
    const page = await open()
    expect(getFreeGames).toHaveBeenLastCalledWith('loot', false)
    expect(page.line()).toBe('discounts.free.updated')

    now += 5 * 60_000 - 1
    await page.refresh()
    expect(page.line()).toBe('discounts.free.wait')
    expect(getFreeGames).toHaveBeenCalledTimes(1)

    now += 1
    getFreeGames.mockResolvedValueOnce(list('new'))
    await page.refresh()
    expect(getFreeGames).toHaveBeenLastCalledWith('loot', true)
    expect(page.titles()).toEqual(['new'])
    expect(page.line()).toBe('discounts.free.updated')
  })

  it('keeps the old list while it loads and when it fails', async () => {
    getFreeGames.mockResolvedValueOnce(list('old'))
    const page = await open()
    now += 10 * 60_000
    let fail: (error: Error) => void = () => undefined
    getFreeGames.mockReturnValueOnce(
      new Promise((_resolve, reject) => (fail = reject))
    )
    await page.refresh()
    await page.refresh()
    expect(getFreeGames).toHaveBeenCalledTimes(2)
    expect(page.titles()).toEqual(['old'])
    await act(async () => fail(new Error('offline')))
    expect(page.titles()).toEqual(['old'])
    expect(page.line()).toBe('discounts.free.error')
  })

  it('comes with the first list, whose games are no news then', async () => {
    getFreeGames.mockReturnValueOnce(new Promise(() => undefined))
    expect((await open()).line()).toBe('loading page')

    getFreeGames.mockResolvedValue(list('new'))
    await open()
    expect(mockSeen).not.toHaveBeenCalled()
    await open('game')
    expect(mockSeen).toHaveBeenCalledWith(list('new').games)
  })

  it('is there when the first list could not be loaded', async () => {
    getFreeGames.mockRejectedValueOnce(new Error('offline'))
    const page = await open()
    expect(page.line()).toBe('discounts.free.refresh')
    getFreeGames.mockResolvedValueOnce(list('new'))
    await page.refresh()
    expect(page.titles()).toEqual(['new'])
  })
})

it('opens the source in the browser, its link can be copied', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const openExternalUrl = jest.fn()
  const getFreeGames = async () => Promise.resolve({ games: [], at: 0 })
  Object.assign(window, { api: { getFreeGames, openExternalUrl } })
  const source = (await open()).source()
  expect(source.getAttribute('href')).toBe('https://www.gamerpower.com')
  const click = new MouseEvent('click', { bubbles: true, cancelable: true })
  document.body.append(source.getRootNode())
  source.dispatchEvent(click)
  expect(click.defaultPrevented).toBe(true)
  expect(openExternalUrl).toHaveBeenCalledWith('https://www.gamerpower.com')
})
