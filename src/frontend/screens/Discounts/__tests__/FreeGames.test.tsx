/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import FreeGames from '../FreeGames'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } })
}))
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }))
jest.mock('frontend/state/FreeGames', () => ({ markFreeGamesSeen: jest.fn() }))
jest.mock('frontend/components/UI', () => ({
  CachedImage: () => null,
  UpdateComponent: () => null,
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

async function open() {
  const page = document.createElement('div')
  const root = createRoot(page)
  await act(async () => root.render(<FreeGames kind="loot" />))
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
    close: async () => act(async () => root.unmount())
  }
}

it('shows the chosen stores, also the next time', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, {
    api: {
      getFreeGames: async () =>
        Promise.resolve([game('a', 'epic'), game('b', 'steam'), game('c')])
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
