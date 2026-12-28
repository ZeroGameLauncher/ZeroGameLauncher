/**
 * @jest-environment jsdom
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import { GameInfo } from 'common/types'
import { ContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import { InstallGameWrapper } from '../index'

let mockModalState: Record<string, unknown> = {}

jest.mock('frontend/state/InstallGameModal', () => ({
  useInstallGameModal: () => mockModalState,
  closeInstallGameModal: jest.fn()
}))

const mockReact = React

jest.mock('frontend/components/UI/Modal', () => ({
  Modal: ({ children }: { children?: React.ReactNode }) =>
    mockReact.createElement('div', null, children)
}))

jest.mock('../DownloadDialog', () => ({
  __esModule: true,
  default: ({
    platformToInstall,
    availablePlatforms
  }: {
    platformToInstall: string
    availablePlatforms: Array<{ value: string }>
  }) =>
    mockReact.createElement('div', {
      'data-testid': 'download-dialog',
      'data-platform': platformToInstall,
      'data-platforms': availablePlatforms.map((p) => p.value).join(',')
    })
}))

jest.mock('../ImportDialog', () => ({
  __esModule: true,
  default: () => null
}))
jest.mock('../SideloadDialog', () => ({
  __esModule: true,
  default: () => null
}))
jest.mock('../ThirdPartyDialog', () => ({
  __esModule: true,
  default: () => null
}))
jest.mock('../WineSelector', () => ({
  __esModule: true,
  default: () => null
}))

jest.mock('frontend/components/UI', () => ({
  Alert: () => null,
  SelectField: ({ options }: { options: [string, React.ReactNode][] }) =>
    options.map(([value, label]) =>
      mockReact.createElement('div', { key: value }, label)
    )
}))

const gameInfo = {
  app_name: 'itchio-1',
  runner: 'itchio',
  title: 'Linux game',
  art_cover: '',
  art_square: '',
  install: {},
  is_installed: false,
  canRunOffline: true
} as GameInfo

const renderModal = (
  overrides: Partial<GameInfo>,
  runner: GameInfo['runner'],
  contextOverrides: Partial<ContextType>
) => {
  const context = {
    platform: 'linux',
    isLinuxArm: false,
    ...contextOverrides
  } as unknown as ContextType

  mockModalState = {
    isOpen: true,
    appName: 'itchio-1',
    runner,
    gameInfo: { ...gameInfo, ...overrides, runner },
    action: 'install'
  }

  return render(
    <ContextProvider.Provider value={context}>
      <InstallGameWrapper />
    </ContextProvider.Provider>
  )
}

beforeEach(() => {
  Object.assign(window, {
    api: {
      getAlternativeWine: jest.fn().mockResolvedValue([]),
      getExtraInfo: jest.fn().mockResolvedValue({})
    }
  })
})

describe('InstallModal default platform', () => {
  it.each<[string, GameInfo['runner'], boolean, boolean, string, string]>([
    ['Linux itch.io', 'itchio', true, false, 'linux', 'linux,Windows'],
    ['Linux GOG', 'gog', true, false, 'linux', 'linux,Windows'],
    ['Windows itch.io', 'itchio', false, false, 'Windows', 'Windows'],
    ['Windows Steam', 'steam', false, false, 'Windows', 'Windows'],
    ['Linux itch.io (on ARM)', 'itchio', true, true, 'Windows', 'linux,Windows']
  ])(
    'for a %s game',
    async (_name, runner, is_linux_native, isLinuxArm, platform, platforms) => {
      renderModal({ is_linux_native }, runner, { isLinuxArm })

      const { dataset } = await screen.findByTestId('download-dialog')
      expect(dataset.platform).toBe(platform)
      expect(dataset.platforms).toBe(platforms)
    }
  )
})
