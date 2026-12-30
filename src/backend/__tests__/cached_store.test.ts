import { readFileSync, statSync, writeFileSync } from 'fs'
import CachedStore from 'common/cached_store'

jest.mock('electron-store')

let count = 0
const makeStore = () => {
  const options = { cwd: 'cached_store', name: `test-${count++}` }
  return [new CachedStore({ ...options }), new CachedStore({ ...options })]
}

describe('CachedStore', () => {
  test('returns what was written', () => {
    const [store] = makeStore()
    store.set('games', [{ title: 'one' }])
    expect(store.get('games')).toEqual([{ title: 'one' }])
    expect(store.has('games')).toBe(true)
    expect(store.get('other', 'fallback')).toBe('fallback')
    store.delete('games')
    expect(store.has('games')).toBe(false)
  })

  test('supports nested keys', () => {
    const [store] = makeStore()
    store.set('a.b', 1)
    expect(store.get('a')).toEqual({ b: 1 })
    expect(store.get('a.b')).toBe(1)
  })

  test('sees writes made through another store', () => {
    const [first, second] = makeStore()
    first.set('value', 1)
    expect(second.get('value')).toBe(1)
    first.set('value', 2)
    expect(second.get('value')).toBe(2)
    second.set('other', 3)
    expect(first.store).toEqual({ value: 2, other: 3 })
  })

  test('changing a result does not change the store', () => {
    const [store] = makeStore()
    store.set('games', [{ title: 'one' }])
    store.get('games')[0].title = 'changed'
    ;(store.store.games as { title: string }[])[0].title = 'changed'
    expect(store.get('games')).toEqual([{ title: 'one' }])
  })

  test('keeps the old content after a failed write', () => {
    const [store] = makeStore()
    store.set('value', 1)
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => store.set('value', circular)).toThrow()
    expect(store.get('value')).toBe(1)
  })

  test('only writes what changed', () => {
    const [store] = makeStore()
    const games = [{ title: 'one', note: undefined }]
    store.set('games', games)
    const { ino } = statSync(store.path)
    store.set('games', games)
    store.delete('unknown')
    expect(statSync(store.path).ino).toBe(ino)
    store.set('games', [])
    expect(statSync(store.path).ino).not.toBe(ino)
    expect(store.get('games')).toEqual([])
  })

  test('parses the file once for repeated reads', () => {
    const [store] = makeStore()
    store.set('value', 1)
    const parse = jest.spyOn(JSON, 'parse')
    for (let i = 0; i < 50; i++) store.get('value')
    expect(parse.mock.calls.length).toBeLessThanOrEqual(1)
    parse.mockRestore()
  })

  test('reads the file again after an external change', () => {
    const [store] = makeStore()
    store.set('value', 1)
    expect(store.get('value')).toBe(1)
    const content = readFileSync(store.path, 'utf-8')
    writeFileSync(store.path, content.replace('1', '12345'))
    expect(store.get('value')).toBe(12345)
  })
})
