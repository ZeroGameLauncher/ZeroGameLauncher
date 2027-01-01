/**
 * @jest-environment jsdom
 */
import { initGamepad } from '../gamepad'

const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
const pad = {
  id: 'Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)',
  index: 0,
  timestamp: 0,
  axes: [0, 0, 0, 0],
  buttons
}
const frames: FrameRequestCallback[] = []
const nextFrame = () => frames.splice(0).forEach((frame) => frame(0))

const A = 0
const B = 1
const UP = 12
const DOWN = 13
const LEFT = 14
const RIGHT = 15
function press(button: number) {
  buttons[button] = { pressed: true, value: 1 }
  nextFrame()
  buttons[button] = { pressed: false, value: 0 }
  nextFrame()
}

const gamepadAction = jest.fn()
const get = (id: string) => document.getElementById(id)!
const focusedId = () => document.activeElement?.id

beforeAll(async () => {
  Object.assign(window, {
    api: {
      gamepadAction,
      requestAppSettings: async () => ({
        gamepadRepeatDelay: 200,
        gamepadInitialRepeatDelay: 500
      })
    }
  })
  Object.assign(navigator, { getGamepads: () => [pad] })
  document.hasFocus = () => true
  window.requestAnimationFrame = (frame) => frames.push(frame)
  HTMLElement.prototype.scrollIntoView = jest.fn()
  initGamepad()
  await Promise.resolve()
  await Promise.resolve()
  nextFrame()
  nextFrame()
})

beforeEach(() => {
  gamepadAction.mockReset().mockResolvedValue(undefined)
  jest
    .spyOn(HTMLElement.prototype, 'getClientRects')
    .mockReturnValue([{}] as unknown as DOMRectList)
  jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)
  document.body.innerHTML = `
    <div id="app" tabindex="-1"><main>
      <div class="libraryFilters"></div>
      <div class="gameCardWrapper"><div class="gameCard" data-app-name="a">
        <a href="#a" id="card">Game</a>
      </div></div>
    </main></div>
    <div id="dialog" class="Modal" role="dialog" aria-modal="true" tabindex="-1">
      <button id="close" class="Modal__closeButton"></button>
      <div class="settingsDialogContent">
        <div class="settingsTabsRow">
          <div><button id="finish">Finish</button></div>
          <div role="tablist">
            <button id="tab1" role="tab" aria-selected="true"></button>
            <button id="tab2" role="tab" tabindex="-1"></button>
          </div>
        </div>
        <div role="tabpanel">
          <button id="one">1</button>
          <button id="two">2</button>
          <button id="three">3</button>
        </div>
      </div>
    </div>`
})

it('starts in the dialog, not in the library behind it', () => {
  get('dialog').focus()
  press(DOWN)
  expect(focusedId()).toBe('finish')
  press(DOWN)
  expect(focusedId()).toBe('tab1')
  press(DOWN)
  expect(focusedId()).toBe('one')
  expect(gamepadAction).not.toHaveBeenCalled()
})

it('takes the focus back from the library', () => {
  get('card').focus()
  press(DOWN)
  expect(get('dialog').contains(document.activeElement)).toBe(true)
})

it('stays in place when the used control disappears', () => {
  get('two').onclick = () => get('two').remove()
  get('two').focus()
  press(A)
  expect(document.activeElement).toBe(document.body)
  press(DOWN)
  expect(focusedId()).toBe('three')
})

it('stays in place when the page took the focus of the used control', () => {
  get('two').focus()
  press(DOWN)
  press(A)
  get('three').blur()
  press(DOWN)
  expect(focusedId()).toBe('three')
})

it('reaches the button next to the tabs, and comes back', () => {
  get('one').focus()
  const path = [UP, RIGHT, RIGHT, LEFT, DOWN, UP, UP, UP, DOWN].map(
    (button) => {
      press(button)
      return focusedId()
    }
  )
  expect(path).toEqual([
    'tab1',
    'tab2',
    'finish',
    'tab2',
    'one',
    'tab1',
    'finish',
    'finish',
    'tab1'
  ])
  expect(gamepadAction).not.toHaveBeenCalled()
})

it('stays on the last control instead of leaving the dialog', () => {
  const footer = '<button id="footer"></button>'
  document
    .querySelector('[role="tabpanel"]')!
    .insertAdjacentHTML('afterend', footer)
  get('three').focus()
  press(DOWN)
  expect(focusedId()).toBe('footer')
  get('footer').remove()
  get('three').focus()
  press(DOWN)
  expect(focusedId()).toBe('three')
  expect(gamepadAction).not.toHaveBeenCalled()
})

it('closes the dialog with one press when nothing has the focus', () => {
  const close = jest.fn()
  get('close').onclick = close
  press(B)
  expect(close).toHaveBeenCalledTimes(1)
  expect(gamepadAction).not.toHaveBeenCalled()
})

it('still selects a game when there is no dialog', () => {
  get('dialog').remove()
  press(DOWN)
  expect(focusedId()).toBe('card')
})

describe('L3 and R3', () => {
  const L3 = 10
  const R3 = 11
  const onLibrary = jest.fn()
  const listen = (event: Event) =>
    onLibrary((event as CustomEvent<string>).detail)
  const library = `
    <div class="libraryFilters"></div>
    <div class="firstLane"><div class="gameCardWrapper"><a href="#" id="recent"></a></div></div>
    <div class="gameCardWrapper"><a href="#" id="first"></a></div>
    <div class="gameCardWrapper"><a href="#" id="second"></a></div>`

  beforeEach(() => {
    onLibrary.mockReset()
    document.body.scrollTo = jest.fn()
    window.addEventListener('gamepad-library', listen)
  })
  afterEach(() => window.removeEventListener('gamepad-library', listen))

  it('change the library and select its first game', () => {
    document.body.innerHTML = library
    get('second').focus()
    press(R3)
    expect(focusedId()).toBe('first')
    get('second').focus()
    press(L3)
    expect(focusedId()).toBe('first')
    expect(onLibrary.mock.calls).toEqual([['sort'], ['enter']])
    expect(gamepadAction).not.toHaveBeenCalled()
  })

  it('leave it alone behind a dialog, where L3 is Enter', () => {
    document.body.innerHTML = `${library}<div role="dialog"><button id="ok"></button></div>`
    get('ok').focus()
    press(R3)
    press(L3)
    expect(onLibrary).not.toHaveBeenCalled()
    expect(gamepadAction.mock.calls).toEqual([[{ action: 'enter' }]])
  })
})
