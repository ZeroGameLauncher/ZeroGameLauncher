/** @jest-environment jsdom */
import { act, render, screen } from '@testing-library/react'
import WindowControls, { MoveHandle, useMaximized } from '../WindowControls'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))

let onMaximized: () => void
let onUnmaximized: () => void

/** Like the app: the handle is only for a window which is not maximized */
function Bar() {
  const maximized = useMaximized()
  return (
    <>
      {maximized === false && <MoveHandle />}
      <WindowControls maximized={maximized} />
    </>
  )
}

async function show(isMaximized: boolean) {
  Object.assign(window, {
    api: {
      isMaximized: async () => Promise.resolve(isMaximized),
      handleMaximized: (listener: () => void) => {
        onMaximized = listener
        return () => {}
      },
      handleUnmaximized: (listener: () => void) => {
        onUnmaximized = listener
        return () => {}
      }
    }
  })
  render(<Bar />)
  await act(async () => Promise.resolve())
}

const handle = () => document.querySelector('.moveHandle')

test('the handle follows the state of the window', async () => {
  await show(false)
  expect(handle()).not.toBeNull()
  expect(screen.queryByTitle('window.maximize')).not.toBeNull()

  act(() => onMaximized())
  expect(handle()).toBeNull()
  expect(screen.queryByTitle('window.restore')).not.toBeNull()

  act(() => onUnmaximized())
  expect(handle()).not.toBeNull()
})

test('a window which starts maximized has no handle', async () => {
  await show(true)
  expect(handle()).toBeNull()
})
