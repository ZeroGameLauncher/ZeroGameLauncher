/**
 * @jest-environment jsdom
 */
import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { useIsNearViewport } from '..'

let report: (near: boolean, ...names: string[]) => void
let frames: FrameRequestCallback[]
let now: number

/** The next frame, after the page moved this far */
const frame = (pixels = 0) => {
  document.body.scrollTop += pixels
  now += 16
  const due = frames
  frames = []
  act(() => due.forEach((callback) => callback(now)))
}

const Card = ({ name }: { name: string }) => {
  const ref = useRef<HTMLDivElement>(null)
  const { isNear } = useIsNearViewport(ref)
  return (
    <div ref={ref} data-testid={name}>
      {isNear ? 'cover' : ''}
    </div>
  )
}

beforeAll(() => {
  window.IntersectionObserver = class {
    constructor(callback: IntersectionObserverCallback) {
      report = (isIntersecting, ...names) =>
        act(() =>
          callback(
            names.map((name) => ({
              target: document.querySelector(`[data-testid=${name}]`)!,
              isIntersecting,
              boundingClientRect: { height: 300 }
            })) as unknown as IntersectionObserverEntry[],
            this as unknown as IntersectionObserver
          )
        )
    }
    observe() {}
    unobserve() {}
  } as unknown as typeof IntersectionObserver
})

beforeEach(() => {
  frames = []
  now = 1000
  document.body.scrollTop = 0
  jest.spyOn(performance, 'now').mockImplementation(() => now)
  jest
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((callback) => frames.push(callback))
})
afterEach(() => jest.restoreAllMocks())

const setup = () => {
  const view = render(
    <>
      <Card name="a" />
      <Card name="b" />
    </>
  )
  const covers = () =>
    ['a', 'b'].filter((name) => view.getByTestId(name).textContent)
  return { ...view, covers }
}

test('cards show one frame later while nothing or little moves', () => {
  const { covers } = setup()
  report(true, 'a')
  frame()
  expect(covers()).toEqual(['a'])
  report(true, 'b')
  frame(60)
  expect(covers()).toEqual(['a', 'b'])
  expect(frames).toHaveLength(0)
})

test('cards which fly past never show', () => {
  const { covers } = setup()
  report(true, 'a')
  frame(500)
  report(true, 'b')
  frame(500)
  report(false, 'a')
  expect(covers()).toEqual([])
  frame(10)
  expect(covers()).toEqual(['b'])
})

test('looks only once per frame, and stops when nothing waits', () => {
  const { covers } = setup()
  report(true, 'a')
  report(false, 'a')
  report(true, 'b')
  expect(frames).toHaveLength(1)
  frame(500)
  report(false, 'b')
  frame(500)
  expect(frames).toHaveLength(0)
  report(true, 'a')
  frame()
  expect(covers()).toEqual(['a'])
})

test('a card which left the screen loses its cover, a removed one is forgotten', () => {
  const { covers, unmount } = setup()
  report(true, 'a')
  frame()
  report(false, 'a')
  expect(covers()).toEqual([])
  report(true, 'b')
  unmount()
  frame()
  expect(frames).toHaveLength(0)
})
