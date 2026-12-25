/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react'

import LogSettings from '..'

jest.mock('frontend/state/GlobalStateV2', () => ({
  __esModule: true,
  default: {
    keys: () => ({ setUploadLogFileProps: jest.fn() }),
    setState: jest.fn()
  }
}))

jest.mock('frontend/state/ContextProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react')
  return React.createContext({
    zoom: { username: '' },
    itchio: { username: '' },
    steam: { enabled: false },
    allGames: []
  })
})

const api = {
  getLogContent: jest.fn(),
  showLogFileInFolder: jest.fn()
}

describe('LogSettings', () => {
  beforeEach(() => {
    api.getLogContent.mockResolvedValue('first line\nsecond line')
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: api
    })
  })

  it('toggles wrapping on the log box from the floating button', async () => {
    render(<LogSettings />)

    const toggle = await screen.findByRole('button', {
      name: 'Wrap long lines'
    })
    const logBox = document.querySelector('.LogPanel__box')
    expect(toggle.parentElement?.querySelector('.LogPanel__box')).toBe(logBox)

    for (const wrapped of [true, false, true]) {
      expect(toggle.getAttribute('aria-pressed')).toBe(`${wrapped}`)
      expect(logBox?.classList.contains('is-wrapped')).toBe(wrapped)
      fireEvent.click(toggle)
    }
  })

  it('keeps lines unwrapped when switching to another log', async () => {
    render(<LogSettings />)

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Wrap long lines'
      })
    )
    const previousLogBox = document.querySelector('.LogPanel__box')

    api.getLogContent.mockResolvedValue('gog log line')
    fireEvent.click(screen.getByRole('button', { name: 'GOG' }))

    await screen.findByText('gog log line')
    const toggle = screen.getByRole('button', { name: 'Wrap long lines' })
    expect(document.querySelector('.LogPanel__box')).not.toBe(previousLogBox)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(
      document.querySelector('.LogPanel__box')?.classList.contains('is-wrapped')
    ).toBe(false)
  })

  it.each([
    ['stays at the end when it was there', 700, 'start', 2000],
    ['keeps its position otherwise', 300, 'end', 300]
  ])(
    'after wrapping the log %s',
    async (_name, scrollTop, jumpTo, newScrollTop) => {
      render(<LogSettings />)

      const toggle = await screen.findByRole('button', {
        name: 'Wrap long lines'
      })
      const logBox = document.querySelector('.LogPanel__box') as HTMLElement
      let scrollHeight = 1000
      Object.defineProperties(logBox, {
        scrollHeight: { get: () => scrollHeight },
        clientHeight: { value: 300 }
      })

      logBox.scrollTop = scrollTop
      fireEvent.scroll(logBox)
      expect(
        screen.getByRole('button', { name: `Jump to the ${jumpTo} of the log` })
      ).toBeTruthy()

      scrollHeight = 2000
      fireEvent.click(toggle)
      expect(logBox.scrollTop).toBe(newScrollTop)
    }
  )

  it('hides the wrapping toggle when there is no log file', async () => {
    api.getLogContent.mockResolvedValue('')

    render(<LogSettings />)

    await screen.findByText('No log file found')
    expect(screen.queryByRole('button', { name: 'Wrap long lines' })).toBeNull()
  })
})
