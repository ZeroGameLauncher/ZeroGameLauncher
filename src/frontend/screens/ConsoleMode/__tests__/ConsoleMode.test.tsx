/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { GameInfo } from 'common/types'
import type { ContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import ConsoleMode from '..'

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }))
jest.mock('frontend/helpers', () => ({ shortStoreNames: { gog: 'GOG' } }))
jest.mock('frontend/helpers/library', () => ({}))
jest.mock('frontend/helpers/electronStores', () => ({
  timestampStore: { get_nodefault: () => undefined }
}))
jest.mock('frontend/hooks', () => ({ useControllerBattery: () => [undefined] }))
jest.mock('frontend/hooks/game', () => ({ useGameStatus: () => ({}) }))
jest.mock('frontend/state/InstallProgress', () => ({ useProgress: jest.fn() }))
const mockButtons: Record<number, () => void> = {}
jest.mock('../overlays', () => ({}))
jest.mock('../hooks', () => ({
  useColumnCount: () => 2,
  useGamepadInfo: () => ({ connected: true, layout: 'xbox' }),
  useHold: () => [false, jest.fn()],
  useEscapeHold: jest.fn(),
  useQuitCombo: jest.fn(),
  useGamepadButtonPress: (button: number, onPress: () => void) => {
    mockButtons[button] = onPress
  },
  useGamepadButtonRepeat: jest.fn()
}))

const allGames = ['a', 'b', 'c'].map(
  (name) =>
    ({
      app_name: name,
      title: `Game ${name}`,
      runner: 'gog',
      art_square: `${name}.jpg`,
      is_installed: true
    }) as GameInfo
)

function open(games = allGames) {
  HTMLElement.prototype.scrollIntoView = jest.fn()
  return render(
    <ContextProvider.Provider
      value={
        {
          allGames: games,
          libraryStatus: [],
          gameUpdates: [],
          hiddenGames: { list: [], shown: [] }
        } as unknown as ContextType
      }
    >
      <ConsoleMode />
    </ContextProvider.Provider>
  )
}
const titles = () =>
  screen.getAllByRole('img').map((img) => (img as HTMLImageElement).alt)
const sortButton = () => screen.getByRole('button', { name: 'Sort' })

it('keeps the sorting for the next time', () => {
  const first = open()
  expect(titles()).toEqual(['Game a', 'Game b', 'Game c'])
  fireEvent.click(sortButton())
  fireEvent.click(sortButton())
  expect(titles()).toEqual(['Game c', 'Game b', 'Game a'])
  first.unmount()
  open()
  expect(titles()).toEqual(['Game c', 'Game b', 'Game a'])
})

it('hides the bar with Y, also the next time, and shows it again', () => {
  const Y = 3
  const bar = () => document.querySelector('.consoleFooter')
  const first = open()
  expect(bar()).not.toBeNull()
  act(() => mockButtons[Y]())
  expect(bar()).toBeNull()
  first.unmount()
  open()
  expect(bar()).toBeNull()
  act(() => mockButtons[Y]())
  expect(bar()).not.toBeNull()
})

it('shows the logo of a game like the library does', () => {
  const [a, b] = allGames.map((game) => ({ ...game, art_logo: 'logo.png' }))
  open([a, { ...b, overrides: { art_square: 'own.jpg' } }])
  const logos = document.querySelectorAll('.consoleCardLogo')
  expect(logos).toHaveLength(1)
  expect(logos[0].parentElement?.querySelector('img')?.alt).toBe('Game a')
})

it('starts with the last played ones after an unknown sorting', () => {
  localStorage.setItem('consoleSort', 'other')
  open()
  expect(localStorage.getItem('consoleSort')).toBe('last_played')
})
