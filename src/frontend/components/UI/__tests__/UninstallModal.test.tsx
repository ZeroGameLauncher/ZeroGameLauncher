/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { GameInfo, GameStatus, Runner } from 'common/types'
import type { ContextType } from 'frontend/types'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ContextProvider from 'frontend/state/ContextProvider'
import UninstallModal from '../UninstallModal'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.replace('gamepage:', '') })
}))

const uninstall = jest.fn()
const close = jest.fn()
let game: Partial<GameInfo> | null
let prefix: string

const settle = async () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

async function open({
  runner = 'gog' as Runner,
  isDlc = false,
  libraryStatus = [] as Partial<GameStatus>[],
  installingEpicGame = false
} = {}) {
  render(
    <MemoryRouter initialEntries={['/gamepage/x']}>
      <ContextProvider.Provider
        value={{ libraryStatus, installingEpicGame } as unknown as ContextType}
      >
        <Routes>
          <Route path="/" element="library" />
          <Route
            path="/gamepage/x"
            element={
              <UninstallModal
                appName="a"
                runner={runner}
                onClose={close}
                isDlc={isDlc}
              />
            }
          />
        </Routes>
      </ContextProvider.Provider>
    </MemoryRouter>
  )
  await settle()
}
const box = (id: string) =>
  document.getElementById(id) as HTMLInputElement | null
const answer = async (name: string) => {
  fireEvent.click(screen.getByText(name))
  await settle()
}

beforeEach(() => {
  localStorage.setItem('a', 'progress')
  game = { title: 'A', install: { platform: 'Windows' } }
  prefix = '/own'
  Object.assign(window, {
    api: {
      uninstall,
      getGameInfo: async () => Promise.resolve(game),
      isNative: async () => Promise.resolve(false),
      getGameSettings: async () => Promise.resolve({ winePrefix: prefix }),
      requestGameSettings: async () =>
        Promise.resolve({ winePrefix: '/default' })
    }
  })
})

it('keeps the prefix and the settings if nothing is chosen', async () => {
  await open()
  await answer('box.yes')
  expect(uninstall).toHaveBeenCalledWith('a', 'gog', false, false)
  expect(close).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem('a')).toBeNull()
})

it('removes what is chosen', async () => {
  await open()
  fireEvent.click(box('uninstallCheckbox')!)
  fireEvent.click(box('uninstallsettingCheckbox')!)
  await answer('box.yes')
  expect(uninstall).toHaveBeenCalledWith('a', 'gog', true, true)
})

it('removes nothing after a no', async () => {
  await open()
  await answer('box.no')
  expect(uninstall).not.toHaveBeenCalled()
  expect(localStorage.getItem('a')).toBe('progress')
})

it.each([
  ['the prefix of all games', () => (prefix = '/default'), 'prefix_warning'],
  [
    'the prefix of a launcher',
    () => (game!.sourcePresetId = 'x' as never),
    'shared_prefix_warning'
  ]
])('never removes %s', async (_name, change, warning) => {
  change()
  await open()
  expect(box('uninstallCheckbox')!.disabled).toBe(true)
  expect(screen.queryByText(`box.uninstall.${warning}`)).not.toBeNull()
})

it('offers no prefix for native games', async () => {
  Object.assign(window.api, { isNative: async () => Promise.resolve(true) })
  await open()
  expect(box('uninstallCheckbox')).toBeNull()
  expect(box('uninstallsettingCheckbox')).not.toBeNull()
})

it('offers nothing for a DLC', async () => {
  await open({ isDlc: true })
  expect(box('uninstallCheckbox')).toBeNull()
  expect(box('uninstallsettingCheckbox')).toBeNull()
  expect(screen.queryByText('box.uninstall.dlc')).not.toBeNull()
})

it.each<[string, Parameters<typeof open>[0], boolean]>([
  [
    'a game which runs',
    { libraryStatus: [{ appName: 'a', runner: 'gog', status: 'playing' }] },
    true
  ],
  [
    'a game while its name runs in another store',
    { libraryStatus: [{ appName: 'a', runner: 'nile', status: 'playing' }] },
    false
  ],
  [
    'an Epic game while another is installed',
    { runner: 'legendary', installingEpicGame: true },
    true
  ],
  ['another game meanwhile', { installingEpicGame: true }, false]
])('%s is blocked', async (_name, options, isBlocked) => {
  await open(options)
  expect(screen.queryByText('box.yes') === null).toBe(isBlocked)
})

it('leaves the page of an own game, which is gone', async () => {
  await open({ runner: 'sideload' })
  await answer('box.yes')
  expect(screen.queryByText('library')).not.toBeNull()
})

it('stays on the page of the game of a store', async () => {
  await open()
  await answer('box.yes')
  expect(screen.queryByText('library')).toBeNull()
})
