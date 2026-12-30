/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import Discounts from '..'

jest.mock('react-i18next', () => {
  const t = (key: string) => key
  const i18n = { language: 'en' }
  return { useTranslation: () => ({ t, i18n }) }
})
jest.mock('../FreeGames', () => ({
  __esModule: true,
  default: ({ kind }: { kind: string }) => `free ${kind}`
}))

const deals = {
  getGogDealsRegion: jest.fn(),
  getGogDiscounts: jest.fn(),
  getGmgDiscounts: jest.fn(),
  getHumbleDiscounts: jest.fn()
}
const asked = () =>
  Object.values(deals).map((request) => request.mock.calls.length)
const settle = async () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

async function open(state?: string) {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/', state }]}>
      <ContextProvider.Provider value={{ gog: {} } as unknown as ContextType}>
        <Discounts />
      </ContextProvider.Provider>
    </MemoryRouter>
  )
  await settle()
}
const choose = async (name: string) => {
  fireEvent.click(screen.getByText(name))
  await settle()
}
const deal = (title: string, store?: string) => ({
  id: title,
  title,
  store,
  price: {},
  storeLink: ''
})

beforeEach(() => {
  localStorage.clear()
  deals.getGogDealsRegion.mockResolvedValue(null)
  deals.getGogDiscounts.mockResolvedValue([deal('Gog deal')])
  deals.getGmgDiscounts.mockResolvedValue([deal('Gmg deal', 'gmg')])
  deals.getHumbleDiscounts.mockResolvedValue([])
  Object.assign(window, { api: { ...deals, logError: jest.fn() } })
})

it('loads the deals when they are looked at, and only once', async () => {
  await open()
  expect(document.body.textContent).toContain('free game')
  await choose('discounts.tabs.loot')
  expect(asked()).toEqual([0, 0, 0, 0])

  // Each store can be chosen before it is known which have deals
  expect(screen.getByText('Humble')).toBeTruthy()
  await choose('GMG')
  expect(asked()).toEqual([1, 1, 1, 1])
  expect(screen.getByText('Gmg deal')).toBeTruthy()
  expect(screen.queryByText('Gog deal')).toBeNull()
  expect(screen.queryByText('Humble')).toBeNull()

  await choose('discounts.tabs.free')
  await choose('discounts.tabs.all')
  expect(asked()).toEqual([1, 1, 1, 1])
  expect(screen.getByText('Gog deal')).toBeTruthy()
})

it('loads them at once when it is opened with them', async () => {
  await open('deals')
  expect(asked()).toEqual([1, 1, 1, 1])
  expect(screen.getByText('Gog deal')).toBeTruthy()
})
