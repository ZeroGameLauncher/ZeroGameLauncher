/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { GameInfo, GameStatus, Runner } from 'common/types'
import type { ContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import ImportDialog from '../ImportDialog'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))
jest.mock('frontend/helpers', () => ({ writeConfig: jest.fn() }))
jest.mock('frontend/helpers/electronStores', () => ({
  configStore: {
    get_nodefault: () => ({ defaultInstallPath: '/games' }),
    get: (_key: string, fallback: unknown) => fallback
  }
}))

const importGame = jest.fn()
const close = jest.fn()
const openDialog = jest.fn()
const wineVersion = { name: 'Wine', bin: '/wine', type: 'wine' } as const

function open(
  runner: Runner = 'gog',
  platform: 'Windows' | 'Mac' = 'Windows',
  libraryStatus: Partial<GameStatus>[] = []
) {
  render(
    <ContextProvider.Provider
      value={{ libraryStatus } as unknown as ContextType}
    >
      <ImportDialog
        backdropClick={close}
        appName="game"
        runner={runner}
        platformToInstall={platform}
        availablePlatforms={[]}
        winePrefix="/prefix"
        crossoverBottle="bottle"
        wineVersion={wineVersion}
        gameInfo={{ title: 'Game', overrides: { title: 'Mine' } } as GameInfo}
      >
        <p>choices</p>
      </ImportDialog>
    </ContextProvider.Provider>
  )
}
const button = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'button.import' })
const choose = async () => {
  fireEvent.click(document.querySelector('.PathSelectionBox button, svg')!)
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
}

beforeEach(() => {
  openDialog.mockResolvedValue('/found')
  Object.assign(window, { api: { importGame, openDialog } })
})

it('imports the folder which was chosen', () => {
  open()
  expect(screen.queryByText('Mine')).not.toBeNull()
  expect(screen.queryByText('choices')).not.toBeNull()
  expect(button().disabled).toBe(true)
  fireEvent.change(document.getElementById('setimportpath')!, {
    target: { value: '/found' }
  })
  fireEvent.blur(document.getElementById('setimportpath')!)
  fireEvent.click(button())
  expect(close).toHaveBeenCalledTimes(1)
  expect(importGame).toHaveBeenCalledWith({
    appName: 'game',
    path: '/found',
    runner: 'gog',
    platform: 'Windows',
    winePrefix: '/prefix',
    wineVersion,
    wineCrossoverBottle: 'bottle'
  })
})

it('does not import the same game twice', () => {
  open('gog', 'Windows', [{ appName: 'game', status: 'importing' }])
  fireEvent.change(document.getElementById('setimportpath')!, {
    target: { value: '/found' }
  })
  fireEvent.blur(document.getElementById('setimportpath')!)
  expect(button().disabled).toBe(true)
})

it.each([
  ['Windows', 'openDirectory'],
  ['Mac', 'openFile']
] as const)('asks for what games of %s are', async (platform, kind) => {
  open('gog', platform)
  await choose()
  expect(openDialog).toHaveBeenCalledWith(
    expect.objectContaining({ properties: [kind] })
  )
})

it('warns about itch.io only', () => {
  open('itchio')
  expect(screen.queryByText('itchio.import.warning')).not.toBeNull()
})
