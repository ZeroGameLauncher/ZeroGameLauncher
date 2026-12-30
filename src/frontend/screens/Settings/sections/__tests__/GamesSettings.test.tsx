/**
 * @jest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createPortal } from 'react-dom'
import type { GameInfo } from 'common/types'
import type { ContextType, SettingsContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import SettingsContext from '../../SettingsContext'
import GamesSettings from '../GamesSettings'

// Every setting of the module
function mockSettings() {
  return new Proxy(
    {},
    {
      get: (_, name) =>
        name === 'then'
          ? undefined
          : () => (name === 'AlternativeExe' ? 'other program' : null)
    }
  )
}
jest.mock('../../components/wine', () => mockSettings())
jest.mock('../../components/launch', () => mockSettings())
jest.mock('../../components/toggles', () => mockSettings())
jest.mock('../../components/general', () => mockSettings())
jest.mock('../../components/Tools', () => () => null)
jest.mock('../../components/Gamescope', () => () => null)
jest.mock('../../components/WineVersionSelector', () => () => null)
jest.mock('../../components/SteamLaunchTarget', () => () => null)
jest.mock('../../components/EnvVariablesTable', () => () => null)
jest.mock('frontend/hooks', () => ({ useSetting: () => [undefined] }))
jest.mock('frontend/hooks/launchOptions', () => ({
  useSteamLaunchTargets: () => ({ targets: [] })
}))
jest.mock('frontend/state/GlobalStateV2', () => ({
  __esModule: true,
  default: { keys: () => ({ closeSettingsModal: jest.fn() }) }
}))
jest.mock(
  'frontend/components/UI/EditGame',
  () =>
    function EditGame({ finishSlot }: { finishSlot: HTMLElement | null }) {
      return (
        <>
          <input aria-label="name" />
          {finishSlot && createPortal(<button>Finish</button>, finishSlot)}
        </>
      )
    }
)
jest.mock('../', () => ({ FooterInfo: () => null }))
jest.mock('../SyncSaves', () => () => null)
jest.mock('../LogSettings', () => () => 'log content')
jest.mock('../CategorySettings', () => () => null)

function open(gameInfo?: Partial<GameInfo>, tab?: string) {
  const context = { platform: 'win32' } as unknown as ContextType
  const settings = {
    isDefault: !gameInfo,
    appName: gameInfo ? 'game' : 'default',
    gameInfo: gameInfo && { app_name: 'game', install: {}, ...gameInfo }
  } as unknown as SettingsContextType
  render(
    <ContextProvider.Provider value={context}>
      <SettingsContext.Provider value={settings}>
        <GamesSettings initialTab={tab} />
      </SettingsContext.Provider>
    </ContextProvider.Provider>
  )
  return screen.getAllByRole('tab').map(({ id }) => id.split('-').pop())
}
const selected = () => screen.getByRole('tab', { selected: true }).id

describe('GamesSettings', () => {
  beforeEach(() => {
    localStorage.clear()
    Object.assign(window, {
      api: { isNative: jest.fn().mockResolvedValue(false) }
    })
  })

  it.each([
    [
      'an installed game',
      { is_installed: true, runner: 'gog' },
      ['details', 'categories', 'advanced', 'saves', 'log']
    ],
    [
      'a game that is not installed',
      { is_installed: false, runner: 'gog' },
      ['details', 'categories']
    ],
    [
      'a browser game',
      {
        is_installed: true,
        runner: 'sideload',
        install: { platform: 'Browser' }
      },
      ['details', 'categories']
    ],
    ['the defaults', undefined, ['advanced']]
  ] as [string, Partial<GameInfo> | undefined, string[]][])(
    'has the tabs of %s and starts with the first',
    (_name, gameInfo, tabs) => {
      expect(open(gameInfo)).toEqual(tabs)
      expect(selected()).toBe(`settings-games-${tabs[0]}`)
    }
  )

  it('opens on the details again after another tab was used', () => {
    open({ is_installed: true, runner: 'gog' })
    fireEvent.click(document.getElementById('settings-games-advanced')!)
    cleanup()
    open({ is_installed: true, runner: 'gog' })
    expect(selected()).toBe('settings-games-details')
  })

  it('has the button to save next to the tabs, on every tab', () => {
    const tabs = open({ is_installed: true, runner: 'gog' })
    for (const tab of tabs) {
      fireEvent.click(document.getElementById(`settings-games-${tab}`)!)
      const button = screen.getByRole('button', { name: 'Finish' })
      expect(button.closest('.settingsTabsRow')).toBeTruthy()
    }
  })

  it('offers another program, except for Amazon games', () => {
    open({ is_installed: true, runner: 'gog' }, 'advanced')
    expect(screen.queryByText('other program')).toBeTruthy()
    cleanup()
    open({ is_installed: true, runner: 'nile' }, 'advanced')
    expect(screen.queryByText('other program')).toBeNull()
  })

  it('opens on the log when asked to', () => {
    open({ is_installed: true, runner: 'gog' }, 'log')
    expect(screen.getByText('log content')).toBeTruthy()
  })

  it('keeps a name that is not saved yet when the tab changes', () => {
    open({ is_installed: true, runner: 'gog' })
    const name = () => screen.getByLabelText<HTMLInputElement>('name')
    fireEvent.change(name(), { target: { value: 'New name' } })
    fireEvent.click(document.getElementById('settings-games-advanced')!)
    fireEvent.click(document.getElementById('settings-games-details')!)
    expect(name().value).toBe('New name')
  })
})
