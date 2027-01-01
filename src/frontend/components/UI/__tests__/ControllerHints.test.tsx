/**
 * @jest-environment jsdom
 */
import { act, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from 'frontend/state/ContextProvider'
import type { ContextType } from 'frontend/types'
import ControllerHints from '../ControllerHints'

const show = (path: string, controller = 'Xbox') => {
  const { container } = render(
    <ContextProvider.Provider
      value={{ activeController: controller } as ContextType}
    >
      <MemoryRouter initialEntries={[path]}>
        <input id="search" />
        <button className="hg-button" />
        <ControllerHints />
      </MemoryRouter>
    </ContextProvider.Provider>
  )
  return () =>
    Array.from(container.querySelectorAll('.hint'), (hint) => [
      hint.textContent,
      ...Array.from(
        hint.querySelectorAll<HTMLElement>('.buttonImage'),
        (image) => Number(image.style.getPropertyValue('--button'))
      )
    ])
}

it('shows L3 and R3 in the library only', () => {
  const hints = show('/')
  expect(hints()).toContainEqual(['Toggle Installed', 10])
  expect(hints()).toContainEqual(['Sort', 11])
  act(() => document.querySelector<HTMLElement>('.hg-button')!.focus())
  expect(hints()).not.toContainEqual(['Sort', 11])
  expect(show('/settings')()).not.toContainEqual(['Sort', 11])
})

it('does not show them for a controller without these buttons', () => {
  expect(show('/', 'GameCube 0337')()).not.toContainEqual(['Sort', 11])
})
