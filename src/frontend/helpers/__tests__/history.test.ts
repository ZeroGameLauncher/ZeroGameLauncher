/** @jest-environment jsdom */
import { onHistoryStep } from 'common/history_step'
import { goInHistory } from '../history'

let stop: () => void
const go = jest.spyOn(window.history, 'go').mockImplementation(() => undefined)

const press = (key: string, target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))

beforeEach(() => {
  go.mockClear()
  document.body.innerHTML = ''
  stop = onHistoryStep(goInHistory)
})
afterEach(() => stop())

it('follows the keys and the mouse buttons', () => {
  press('BrowserBack')
  press('BrowserForward')
  press('a')
  document.body.dispatchEvent(
    new MouseEvent('mouseup', { button: 3, bubbles: true })
  )
  document.body.dispatchEvent(
    new MouseEvent('mouseup', { button: 0, bubbles: true })
  )
  expect(go.mock.calls).toEqual([[-1], [1], [-1]])
})

it('closes the newest dialog first', () => {
  document.body.innerHTML = '<div class="Modal"></div>'.repeat(2)
  const closed: number[] = []
  document.querySelectorAll('.Modal').forEach((dialog, index) => {
    const button = document.createElement('button')
    button.className = 'Modal__closeButton'
    button.onclick = () => closed.push(index)
    dialog.append(button)
    // They keep keys to themselves
    dialog.addEventListener('keydown', (event) => event.stopPropagation())
  })
  press('BrowserBack', document.querySelector('.Modal')!)
  press('BrowserForward')
  expect(closed).toEqual([1])
  expect(go).not.toHaveBeenCalled()
})

it('goes back in a store page until its first page', () => {
  const page = Object.assign(document.createElement('webview'), {
    canGoBack: jest.fn().mockReturnValueOnce(true).mockReturnValue(false),
    goBack: jest.fn()
  })
  document.body.append(page)
  press('BrowserBack')
  expect(page.goBack).toHaveBeenCalledTimes(1)
  expect(go).not.toHaveBeenCalled()
  press('BrowserBack')
  expect(go).toHaveBeenCalledWith(-1)
})

it('closes the menu of a game page before leaving the page', () => {
  document.body.innerHTML =
    '<div class="game-actions open"><button aria-haspopup="menu"></button></div>'
  const button = document.querySelector('button')!
  button.onclick = () => button.parentElement!.classList.remove('open')
  press('BrowserBack')
  expect(button.parentElement!.className).toBe('game-actions')
  expect(document.activeElement).toBe(button)
  expect(go).not.toHaveBeenCalled()
  press('BrowserBack')
  expect(go).toHaveBeenCalledWith(-1)
})
