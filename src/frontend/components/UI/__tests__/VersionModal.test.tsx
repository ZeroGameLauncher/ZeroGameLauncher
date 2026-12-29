/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { AppUpdate } from 'common/types'
import { VersionModal } from '../Sidebar'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split('.').at(-1) })
}))
jest.mock('../RemoteHtml', () => ({
  RemoteHtml: ({ html }: { html: string }) => <div>{html}</div>
}))
jest.mock('frontend/helpers', () => ({}))
jest.mock('frontend/state/InstallProgress', () => ({}))
jest.mock('frontend/state/FreeGames', () => ({}))
jest.mock('frontend/components/Tour', () => ({}))
jest.mock('frontend/components/UI/ZeroIcon', () => () => null)

const open = async (isChecked: boolean, update?: AppUpdate) => {
  const api = {
    getAppUpdate: jest.fn().mockResolvedValue(update),
    onAppUpdate: () => () => undefined,
    checkForAppUpdate: jest.fn().mockResolvedValue(isChecked),
    installAppUpdate: jest.fn()
  }
  Object.assign(window, { api })
  render(<VersionModal version="0.7.0" onClose={jest.fn()} />)
  await act(async () => Promise.resolve())
  return api
}

it('shows and installs a newer version', async () => {
  const api = await open(true, {
    status: 'available',
    name: '0.7.1 (abc1234)',
    changes: 'Faster'
  })
  expect(screen.getByText('Zero 0.7.1 (abc1234)')).toBeTruthy()
  expect(screen.getByText('Faster')).toBeTruthy()
  // The space between the button and the links depends on this class
  expect(document.querySelector('.versionModal .Link')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'available' }))
  expect(api.installAppUpdate).toHaveBeenCalled()
})

it('shows how far the download is', async () => {
  await open(true, { status: 'downloading', name: '0.7.1', percent: 45 })
  const bar = screen.getByRole('progressbar', { name: 'downloading 45%' })
  expect(bar.getAttribute('aria-valuenow')).toBe('45')
  expect(screen.queryByRole('button', { name: /downloading/ })).toBeNull()
})

it.each<[string, boolean, AppUpdate | undefined]>([
  ['up-to-date', true, { status: 'current' }],
  ['unknown', false, undefined]
])('tells that it is %s', async (text, isChecked, update) => {
  await open(isChecked, update)
  expect(screen.getByRole('status').textContent).toBe(text)
  expect(screen.queryByRole('button', { name: 'available' })).toBeNull()
})
