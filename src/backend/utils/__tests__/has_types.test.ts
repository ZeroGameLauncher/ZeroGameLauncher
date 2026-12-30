import { hasTypes } from '../has_types'

interface Pad {
  name: string
  percent?: number
}

it.each<[unknown, boolean]>([
  [{ name: 'Pad', percent: 5 }, true],
  [{ name: 'Pad', other: null }, true],
  [{ name: 'Pad', percent: null }, false],
  [{ name: 'Pad', percent: '5' }, false],
  [{ percent: 5 }, false],
  [null, false],
  ['Pad', false]
])('checks the types in %j', (value, isRight) => {
  expect(hasTypes<Pad>(value, { name: 'string', percent: 'number?' })).toBe(
    isRight
  )
})
