/**
 * @jest-environment jsdom
 */
import React, { useContext } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import type { SideloadPreset } from 'common/sideload_presets'
import ContextProvider from 'frontend/state/ContextProvider'
import type { ContextType } from 'frontend/types'
import SideloadDialog from '../index'

const mockReact = React
const mockNavigate = jest.fn()

function mockNothing() {
  return { __esModule: true, default: () => null }
}

function mockChildren({ children }: { children?: React.ReactNode }) {
  return mockReact.createElement('div', null, children)
}

const mockGameInfo = { app_name: 'added-app', runner: 'sideload' }

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate
}))

jest.mock('frontend/helpers', () => ({
  getGameInfo: () => Promise.resolve(null),
  getGameSettings: () => Promise.resolve({}),
  writeConfig: () => Promise.resolve(undefined)
}))

jest.mock('frontend/components/UI', () => ({
  Alert: mockChildren,
  Stepper: mockChildren,
  ToggleSwitch: () => null
}))

jest.mock('frontend/components/UI/Modal', () => ({
  ModalContent: mockChildren,
  ModalFooter: mockChildren
}))

jest.mock('frontend/components/UI/Button', () => ({
  __esModule: true,
  default: ({
    children,
    onClick,
    disabled
  }: {
    children?: React.ReactNode
    onClick?: () => void
    disabled?: boolean
  }) =>
    mockReact.createElement(
      'button',
      { type: 'button', onClick, disabled },
      children
    )
}))

jest.mock('frontend/components/UI/Winetricks', () => mockNothing())
jest.mock('../../SideloadAdvanced', () => mockNothing())
jest.mock('../steps/MetadataStep', () => mockNothing())
jest.mock('../steps/ImagesStep', () => mockNothing())
jest.mock('../steps/InstallationStep', () => mockNothing())
jest.mock('../steps/PresetInstallStep', () => mockNothing())
jest.mock('../steps/FinishStep', () => ({
  __esModule: true,
  default: ({ setSelectedExe }: { setSelectedExe: (value: string) => void }) =>
    mockReact.createElement(
      'button',
      {
        type: 'button',
        onClick: () => setSelectedExe('/tmp/Test.app')
      },
      'Select executable'
    )
}))

type DialogProps = React.ComponentProps<typeof SideloadDialog>

function renderDialog(
  overrides: Partial<DialogProps> = {},
  refreshLibrary = jest.fn(() => Promise.resolve())
) {
  const backdropClick = jest.fn()

  function Wrapper() {
    const ctx = useContext(ContextProvider)
    return (
      <ContextProvider.Provider
        value={{
          ...ctx,
          platform: 'darwin',
          refreshLibrary:
            refreshLibrary as unknown as ContextType['refreshLibrary']
        }}
      >
        <SideloadDialog
          availablePlatforms={[
            {
              name: 'macOS',
              available: true,
              value: 'Mac'
            }
          ]}
          winePrefix="/tmp/prefix"
          crossoverBottle=""
          wineVersion={undefined}
          wineSelectionValid={true}
          platformToInstall="Mac"
          platformSelection={null}
          backdropClick={backdropClick}
          title="Test Game"
          setTitle={jest.fn()}
          {...overrides}
        />
      </ContextProvider.Provider>
    )
  }

  render(<Wrapper />)
  return { backdropClick, refreshLibrary }
}

const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }))

function clickToFinish() {
  for (const name of ['Next', 'Next', 'Select executable']) click(name)
}

describe('SideloadDialog Finish', () => {
  let addNewApp: jest.Mock
  let writeConfig: jest.Mock
  let checkGameUpdates: jest.Mock
  let getGameInfo: jest.Mock
  let scanSideloadPresetGames: jest.Mock

  beforeEach(() => {
    addNewApp = jest.fn()
    writeConfig = jest.fn(() => Promise.resolve(undefined))
    checkGameUpdates = jest.fn(() => Promise.resolve([]))
    getGameInfo = jest.fn(() => Promise.resolve(mockGameInfo))
    scanSideloadPresetGames = jest.fn(() => Promise.resolve({ games: [] }))

    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        steamgriddb: { hasApiKey: jest.fn(() => Promise.resolve(false)) },
        addNewApp,
        writeConfig,
        checkGameUpdates,
        getGameInfo,
        scanSideloadPresetGames,
        getSideloadPresetArtwork: jest.fn(() =>
          Promise.resolve({ square: '', hero: '' })
        ),
        downloadSideloadPresetInstaller: jest.fn(() =>
          Promise.resolve(undefined)
        ),
        runSideloadPresetInstaller: jest.fn(() =>
          Promise.resolve({ status: 'success' })
        ),
        detectSideloadPresetExecutable: jest.fn(() =>
          Promise.resolve('/tmp/launcher.exe')
        ),
        logError: jest.fn(),
        onPresetDownloadProgress: jest.fn(() => () => undefined)
      }
    })
    Object.defineProperty(window, 'platform', {
      configurable: true,
      value: 'darwin'
    })
  })

  it('closes and navigates to the added game without waiting for refresh or checking updates', async () => {
    const never = jest.fn(() => new Promise<void>(() => undefined))

    const { backdropClick, refreshLibrary } = renderDialog({}, never)

    clickToFinish()
    click('Finish')

    await waitFor(() => expect(backdropClick).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1))

    const addedAppName = (
      addNewApp.mock.calls[0][0] as unknown as { app_name: string }
    ).app_name

    expect(addNewApp).toHaveBeenCalledTimes(1)
    expect(writeConfig).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenCalledWith(
      `/gamepage/sideload/${addedAppName}`,
      { state: { gameInfo: mockGameInfo } }
    )
    expect(refreshLibrary).not.toHaveBeenCalled()
    expect(checkGameUpdates).not.toHaveBeenCalled()
  })

  it('navigates a launcher preset with autoScanGames when the scan finds games', async () => {
    const never = jest.fn(() => new Promise<void>(() => undefined))
    const preset: SideloadPreset = {
      id: 'test-launcher',
      kind: 'launcher',
      title: 'Test Launcher',
      artwork: { square: '', hero: '' },
      launcher: {
        installer: {
          url: 'https://example.com/installer.exe',
          fileName: 'installer.exe'
        },
        exeCandidates: ['launcher.exe']
      }
    }

    scanSideloadPresetGames.mockResolvedValue({ games: [{ id: 'game-1' }] })

    const { backdropClick, refreshLibrary } = renderDialog(
      {
        preset,
        title: 'Test Launcher',
        platformToInstall: 'Windows',
        availablePlatforms: [
          { name: 'Windows', available: true, value: 'Windows' }
        ]
      },
      never
    )

    click('Next')

    const finishButton = await screen.findByRole('button', {
      name: 'Finish'
    })

    click('Select executable')
    fireEvent.click(finishButton)

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1))

    expect(backdropClick).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenCalledWith(
      '/gamepage/sideload/preset-test-launcher',
      { state: { gameInfo: mockGameInfo, autoScanGames: true } }
    )
    expect(refreshLibrary).not.toHaveBeenCalled()
    expect(checkGameUpdates).not.toHaveBeenCalled()
  })

  it('allows finishing in edit mode without a valid wine selection', async () => {
    const { backdropClick } = renderDialog({
      appName: 'existing-app',
      wineSelectionValid: false,
      platformToInstall: 'Windows'
    })

    click('Select executable')

    const finishButton = screen.getByRole('button', { name: 'Finish' })
    expect(finishButton.hasAttribute('disabled')).toBe(false)

    fireEvent.click(finishButton)
    fireEvent.click(finishButton)

    await waitFor(() => expect(backdropClick).toHaveBeenCalledTimes(1))

    expect(addNewApp).toHaveBeenCalledTimes(1)
    expect(writeConfig).not.toHaveBeenCalled()
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('closes without navigating in edit mode', async () => {
    const { backdropClick, refreshLibrary } = renderDialog({
      appName: 'existing-app'
    })

    click('Select executable')
    click('Finish')

    await waitFor(() => expect(backdropClick).toHaveBeenCalledTimes(1))

    expect(addNewApp).toHaveBeenCalledTimes(1)
    expect(writeConfig).not.toHaveBeenCalled()
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(refreshLibrary).not.toHaveBeenCalled()
    expect(checkGameUpdates).not.toHaveBeenCalled()
  })
})
