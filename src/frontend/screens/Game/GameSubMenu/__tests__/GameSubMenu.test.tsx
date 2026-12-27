/**
 * @jest-environment jsdom
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import { GameInfo, Runner } from 'common/types'
import { ContextType, GameContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import GameContext from '../../GameContext'
import GamesSubmenu from '../index'

jest.mock('frontend/helpers', () => ({
  createNewWindow: jest.fn()
}))

jest.mock('frontend/helpers/library', () => ({
  repair: jest.fn()
}))

jest.mock('common/steamPrefix', () => ({
  steamCompatdataPrefix: jest.fn(() => '/tmp/prefix')
}))

jest.mock('frontend/components/UI/UninstallModal', () => () => null)
jest.mock('../SteamMoveModal', () => () => null)

const mockReact = React

jest.mock('frontend/components/UI', () => ({
  MenuItem: ({
    children,
    onClick
  }: {
    children?: React.ReactNode
    onClick?: () => void
  }) =>
    mockReact.createElement(
      'button',
      { type: 'button', role: 'menuitem', onClick },
      children
    ),
  Icon: () => null
}))

const gameInfo = {
  app_name: 'test-game',
  runner: 'gog',
  title: 'Test game',
  art_cover: '',
  art_square: '',
  install: {},
  is_installed: false,
  canRunOffline: true,
  is_linux_native: false
} as GameInfo

const renderMenu = (
  isInstalled: boolean,
  isNative: boolean,
  wineType: 'wine' | 'crossover',
  runner: Runner = 'gog'
) => {
  const context = {
    refreshLibrary: jest.fn(),
    platform: 'linux',
    libraryStatus: [],
    showDialogModal: jest.fn()
  } as unknown as ContextType

  const gameContext = {
    is: { linux: true, native: isNative },
    gameSettings: {
      winePrefix: '/tmp/wine-prefix',
      wineVersion: {
        bin: '/usr/bin/wine',
        name: 'Wine',
        type: wineType
      }
    }
  } as unknown as GameContextType

  return render(
    <ContextProvider.Provider value={context}>
      <GameContext.Provider value={gameContext}>
        <GamesSubmenu
          appName={gameInfo.app_name}
          isInstalled={isInstalled}
          title={gameInfo.title}
          storeUrl=""
          runner={runner}
          handleUpdate={jest.fn()}
          handleChangeLog={jest.fn()}
          disableUpdate={false}
          gameInfo={gameInfo}
        />
      </GameContext.Provider>
    </ContextProvider.Provider>
  )
}

beforeEach(() => {
  Object.assign(window, {
    api: {
      isAddedToSteam: jest.fn().mockResolvedValue(false),
      shortcutsExists: jest.fn().mockResolvedValue(false),
      getWikiGameInfo: jest.fn().mockResolvedValue(null)
    }
  })
})

describe('GamesSubmenu Wine prefix entry', () => {
  it.each([
    ['hidden', 'a game that is not installed', false, false, 'wine'],
    ['shown', 'an installed non-native game', true, false, 'wine'],
    ['hidden', 'an installed native game', true, true, 'wine'],
    ['hidden', 'an installed CrossOver game', true, false, 'crossover']
  ] as const)('is %s for %s', (state, _game, installed, native, wineType) => {
    renderMenu(installed, native, wineType)
    expect(screen.queryAllByText('Browse Wine prefix')).toHaveLength(
      state === 'shown' ? 1 : 0
    )
  })
})

test.each([
  ['shown', 'GOG', 'gog'],
  ['hidden', 'the EA app', 'ea'],
  ['hidden', 'Ubisoft Connect', 'ubisoft']
] as const)('what only a store can do is %s for %s', (state, _, runner) => {
  renderMenu(true, true, 'wine', runner)
  for (const label of [
    'Uninstall',
    'Force update if available',
    'Move game',
    'Change install path',
    'Verify and repair'
  ]) {
    expect(screen.queryAllByText(label)).toHaveLength(state === 'shown' ? 1 : 0)
  }
  expect(screen.getByText('Browse files')).toBeTruthy()
})
