/**
 * @jest-environment jsdom
 */
import { render } from '@testing-library/react'
import type { GameInfo } from 'common/types'
import type { ContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import { getLastGame } from 'frontend/helpers/gamepad'
import ConsoleMode from '..'

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }))
jest.mock('frontend/helpers/gamepad', () => ({ getLastGame: jest.fn() }))
jest.mock('frontend/helpers', () => ({ shortStoreNames: { gog: 'GOG' } }))
jest.mock('frontend/helpers/library', () => ({}))
jest.mock('frontend/helpers/electronStores', () => ({
  timestampStore: { get_nodefault: () => undefined }
}))
jest.mock('frontend/hooks', () => ({ useControllerBattery: () => [undefined] }))
jest.mock('frontend/hooks/game', () => ({ useGameStatus: () => ({}) }))
jest.mock('frontend/state/InstallProgress', () => ({ useProgress: jest.fn() }))
jest.mock('../overlays', () => ({}))
jest.mock('../hooks', () => ({
  useColumnCount: () => 2,
  useGamepadInfo: () => ({ connected: false, layout: 'xbox' }),
  useHold: () => [false, jest.fn()],
  useEscapeHold: jest.fn(),
  useQuitCombo: jest.fn(),
  useGamepadButtonPress: jest.fn(),
  useGamepadButtonRepeat: jest.fn()
}))

const scrollIntoView = jest.fn()
const allGames = ['a', 'b', 'c', 'd'].map(
  (name) =>
    ({
      app_name: name,
      title: `Game ${name}`,
      runner: 'gog',
      art_square: `${name}.jpg`,
      is_installed: name !== 'd'
    }) as GameInfo
)

function openAt(lastGame?: string) {
  jest.mocked(getLastGame).mockReturnValue(lastGame)
  HTMLElement.prototype.scrollIntoView = scrollIntoView
  render(
    <ContextProvider.Provider
      value={
        {
          allGames,
          libraryStatus: [],
          gameUpdates: [],
          hiddenGames: { list: [], shown: [] }
        } as unknown as ContextType
      }
    >
      <ConsoleMode />
    </ContextProvider.Provider>
  )
  return document.activeElement?.querySelector('img')?.alt
}

describe('ConsoleMode', () => {
  it.each([
    ['the last game', 'c', 'Game c'],
    ['the first game without a last one', undefined, 'Game a'],
    ['the first game when the last one is not installed', 'd', 'Game a']
  ])('opens at %s', (_name, lastGame, title) => {
    expect(openAt(lastGame)).toBe(title)
    expect(scrollIntoView).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: 'auto' })
    )
  })
})
