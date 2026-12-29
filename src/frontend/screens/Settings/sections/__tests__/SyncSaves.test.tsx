/**
 * @jest-environment jsdom
 */
import { act, render, screen } from '@testing-library/react'
import { useState } from 'react'
import type { AppSettings, GameInfo } from 'common/types'
import type { ContextType, SettingsContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import SettingsContext from '../../SettingsContext'
import SyncSaves from '../SyncSaves'

jest.mock('frontend/helpers', () => ({ syncSaves: jest.fn() }))
jest.mock('frontend/components/UI', () => ({
  ...Object.fromEntries(
    ['Alert', 'Button', 'SelectField', 'SettingRow', 'ToggleSwitch'].map(
      (name) => [name, () => null]
    )
  ),
  PathSelectionBox: ({ path }: { path: string }) => <p>{path}</p>
}))
jest.mock('frontend/components/UI/ProgressDialog', () => ({}))
jest.mock('frontend/components/UI/basics', () => ({
  TextWithProgress: () => null
}))
jest.mock('frontend/components/UI/CloudSyncStatus', () => ({}))
jest.mock('../SaveBackups', () => () => null)

const detectSavePaths = jest.fn()
let settings: Partial<AppSettings>
let change: (changes: Partial<AppSettings>) => void

function Dialog({ isOpen }: { isOpen: boolean }) {
  const [current, setCurrent] = useState<Partial<AppSettings>>({
    winePrefix: '/a'
  })
  settings = current
  change = (changes) => setCurrent((before) => ({ ...before, ...changes }))
  const value = {
    appName: 'game',
    runner: 'legendary',
    gameInfo: {
      runner: 'legendary',
      cloud_save_enabled: true,
      install: { platform: 'Windows', install_path: '/games/game' }
    } as GameInfo,
    getSetting: (key: keyof AppSettings, fallback: unknown) =>
      current[key] ?? fallback,
    setSetting: (key: keyof AppSettings, value: unknown) =>
      change({ [key]: value })
  } as unknown as SettingsContextType
  return (
    <ContextProvider.Provider value={{ platform: 'linux' } as ContextType}>
      <SettingsContext.Provider value={value}>
        {isOpen && <SyncSaves />}
      </SettingsContext.Provider>
    </ContextProvider.Provider>
  )
}

it('remembers for what it found the folder', async () => {
  Object.assign(window, { api: { detectSavePaths } })
  const answer = (paths: string) =>
    detectSavePaths.mockResolvedValueOnce({ paths, updated: true })
  answer('/a/saves')
  const { rerender } = render(<Dialog isOpen />)
  const showTab = async (isOpen: boolean) =>
    act(async () => rerender(<Dialog isOpen={isOpen} />))
  await screen.findByText('/a/saves')

  // Another tab and back
  await showTab(false)
  await showTab(true)
  expect(settings.savePathIsCustom).toBe(false)
  expect(detectSavePaths).toHaveBeenCalledTimes(1)

  // Another prefix, and back
  answer('/b/saves')
  await act(async () => change({ winePrefix: '/b' }))
  await screen.findByText('/b/saves')
  answer('/a/saves')
  await act(async () => change({ winePrefix: '/a' }))
  await screen.findByText('/a/saves')
  expect(detectSavePaths).toHaveBeenCalledTimes(3)

  // A folder chosen by hand stays
  await act(async () => change({ savesPath: '/own', savePathIsCustom: true }))
  await showTab(false)
  await showTab(true)
  expect(screen.getByText('/own')).toBeTruthy()
  expect(detectSavePaths).toHaveBeenCalledTimes(3)
})
