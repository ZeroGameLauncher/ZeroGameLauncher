/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react'
import type { GameInfo } from 'common/types'
import type { ContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import { GameCheckResult, GameCheckWindow } from '../GameCheck'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values: object = {}) =>
      [key.split('.').at(-1), ...Object.values(values)].join(' ')
  })
}))

const game = (title: string, install_path?: string) =>
  ({
    runner: 'gog',
    app_name: title,
    title,
    install: { install_path }
  }) as GameInfo

it('blocks everything else until the games were checked', () => {
  const page = (isCheckingGames: boolean) => (
    <ContextProvider.Provider value={{ isCheckingGames } as ContextType}>
      <GameCheckWindow />
    </ContextProvider.Provider>
  )
  const root = document.body.appendChild(document.createElement('div'))
  root.id = 'root'
  const { rerender } = render(page(true), { container: root })
  expect(root.hasAttribute('inert')).toBe(true)

  const dialog = screen.getByRole('dialog')
  fireEvent.keyDown(dialog, { key: 'Escape' })
  fireEvent.mouseDown(dialog.parentElement!)
  fireEvent.click(dialog.parentElement!)
  expect(screen.queryByRole('dialog')).not.toBeNull()

  rerender(page(false))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(root.hasAttribute('inert')).toBe(false)
})

it('lists the missing games with the reason of each', () => {
  const games = [
    game('C', 'T:\\c'),
    game('B', '/b'),
    game('A', '/a'),
    game('D')
  ]
  const missing = [{ path: '/b' }, { path: 'T:\\c', drive: 'T:\\' }]
  const { container } = render(<GameCheckResult {...{ games, missing }} />)
  expect(
    Array.from(container.querySelectorAll('li, p'), (it) => it.textContent)
  ).toEqual(['except', 'BnotFound /b', 'CnoDrive T:\\', 'unknown D'])
})

it('says when nothing is missing, or where the only game is', () => {
  const all = render(
    <GameCheckResult games={[game('A', '/a'), game('B', '/b')]} missing={[]} />
  )
  expect(all.container.textContent).toBe('allFound')
  const one = render(<GameCheckResult games={[game('A', '/a')]} missing={[]} />)
  expect(one.container.textContent).toBe('A/a')
})
