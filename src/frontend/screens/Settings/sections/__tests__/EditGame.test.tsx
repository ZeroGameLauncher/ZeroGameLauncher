/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { GameInfo } from 'common/types'
import type { ContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import EditGame from 'frontend/components/UI/EditGame'
import { getGameInfo } from 'frontend/helpers'

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }))
jest.mock('frontend/helpers', () => ({
  getGameInfo: jest.fn(),
  getGameSettings: jest.fn(),
  writeConfig: jest.fn()
}))

const setGameMetadataOverride = jest.fn()
const addNewApp = jest.fn()
const onClose = jest.fn()

function edit(info: Partial<GameInfo>) {
  const gameInfo = {
    app_name: 'game',
    title: 'My game',
    art_cover: 'https://example.com/wide.png',
    art_square: 'https://example.com/cover.png',
    is_installed: true,
    ...info
  } as GameInfo
  jest.mocked(getGameInfo).mockResolvedValue(gameInfo)
  render(
    <ContextProvider.Provider
      value={{ platform: 'linux' } as unknown as ContextType}
    >
      <EditGame
        gameInfo={gameInfo}
        onClose={onClose}
        finishSlot={document.body}
      />
    </ContextProvider.Provider>
  )
}
const field = (id: string) => document.getElementById(id) as HTMLInputElement
const finish = () => screen.getByRole('button', { name: 'Finish' })

beforeEach(() => {
  jest.clearAllMocks()
  Object.assign(window, {
    platform: 'linux',
    api: {
      steamgriddb: { hasApiKey: jest.fn().mockResolvedValue(true) },
      setGameMetadataOverride,
      addNewApp,
      logError: jest.fn()
    }
  })
})

describe('EditGame', () => {
  it.each(['linux', 'Windows', 'Browser'] as const)(
    'shows and saves everything of an added %s game on one page',
    async (platform) => {
      edit({
        runner: 'sideload',
        browserUrl: 'https://example.com',
        install: { executable: '/games/game', platform }
      })
      await waitFor(() => expect(field('sideload-title').value).toBe('My game'))
      expect(field('sideload-cover').value).toBe('https://example.com/wide.png')

      fireEvent.change(field('sideload-image'), { target: { value: 'new' } })
      fireEvent.click(finish())
      await waitFor(() => expect(onClose).toHaveBeenCalled())
      expect(addNewApp).toHaveBeenCalledWith(
        expect.objectContaining({
          app_name: 'game',
          title: 'My game',
          art_square: 'new',
          art_cover: 'https://example.com/wide.png',
          // Only what the platform uses
          ...(platform === 'Browser'
            ? {
                browserUrl: 'https://example.com',
                install: { executable: '', platform }
              }
            : {
                browserUrl: undefined,
                install: { executable: '/games/game', platform }
              })
        })
      )
    }
  )

  it('keeps every sign and letter of a long name, but needs a name', async () => {
    edit({
      runner: 'sideload',
      install: { executable: '/games/game', platform: 'linux' }
    })
    await waitFor(() => expect(field('sideload-title').value).toBe('My game'))
    const type = (value: string) =>
      fireEvent.change(field('sideload-title'), { target: { value } })

    type('  ')
    expect(finish()).toHaveProperty('disabled', true)

    const title = `100% "Baldur's" & Ori: Édition ゼルダ™ | ${'long '.repeat(9)}name`
    type(title)
    fireEvent.click(finish())
    await waitFor(() => expect(addNewApp).toHaveBeenCalled())
    expect(addNewApp.mock.calls[0][0].title).toBe(title)
  })

  it('only keeps what differs from the store', async () => {
    edit({ runner: 'gog', install: {} })
    expect(field('edit-game-title').value).toBe('My game')
    fireEvent.change(field('sideload-image'), { target: { value: 'new' } })
    fireEvent.click(finish())
    expect(setGameMetadataOverride).toHaveBeenCalledWith({
      appName: 'game',
      title: '',
      art_cover: '',
      art_square: 'new'
    })
  })

  const logoBox = () => field('edit-game-logo')
  const saved = () => setGameMetadataOverride.mock.calls[0][0].show_logo

  it('takes the logo off covers of the user, unless they want it', () => {
    edit({ runner: 'legendary', install: {}, art_logo: 'logo.png' })
    expect(logoBox().checked).toBe(true)
    fireEvent.change(field('sideload-image'), { target: { value: 'new' } })
    expect(logoBox().checked).toBe(false)
    fireEvent.click(logoBox())
    fireEvent.click(finish())
    expect(saved()).toBe(true)
  })

  it('only saves the logo when it is not the usual', () => {
    edit({ runner: 'legendary', install: {}, art_logo: 'logo.png' })
    fireEvent.click(logoBox())
    fireEvent.click(finish())
    expect(saved()).toBe(false)
    setGameMetadataOverride.mockClear()
    fireEvent.click(logoBox())
    fireEvent.click(finish())
    expect(saved()).toBeUndefined()
  })

  it('shows the logo on the preview of the cover while it is ticked', () => {
    edit({ runner: 'legendary', install: {}, art_logo: 'logo.png' })
    const shown = () => !!document.querySelector('.appImageLogo')
    expect(shown()).toBe(true)
    fireEvent.click(logoBox())
    expect(shown()).toBe(false)
    fireEvent.click(logoBox())
    expect(shown()).toBe(true)
  })

  it.each([
    ['sideload-image', 0, 'https://example.com/cover.png'],
    ['sideload-cover', 1, 'https://example.com/wide.png']
  ])('takes back only %s with its own button', (id, index, original) => {
    const own = { art_square: 'own', art_cover: 'own-wide' }
    edit({ runner: 'gog', install: {}, overrides: own })
    const button =
      document.querySelectorAll<HTMLButtonElement>('.imageResetButton')[index]
    fireEvent.click(button)
    expect(field(id).value).toBe(original)
    expect(button.disabled).toBe(true)
    expect(document.activeElement).toBe(
      button.parentElement!.querySelector('.inputIcon')
    )
    const other = index ? 'sideload-image' : 'sideload-cover'
    expect(field(other).value).toMatch(/^own/)
  })

  it('has no choice for games without a logo', () => {
    edit({ runner: 'gog', install: {} })
    expect(logoBox()).toBeNull()
  })

  it('goes back to what the store says', () => {
    edit({
      runner: 'gog',
      install: {},
      overrides: { title: 'Other', art_square: 'other' }
    })
    fireEvent.click(screen.getByText('Reset to default'))
    fireEvent.click(finish())
    expect(setGameMetadataOverride).toHaveBeenCalledWith({
      appName: 'game',
      title: '',
      art_cover: '',
      art_square: ''
    })
  })
})
