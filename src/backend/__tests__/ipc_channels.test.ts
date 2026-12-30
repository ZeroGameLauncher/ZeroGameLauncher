/** Every request of the interface needs exactly one receiver, and back */
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

const src = join(__dirname, '../..')

function channels(folder: string, functions: string) {
  const call = new RegExp(
    `\\b(?:${functions})(?:<[^(]*>)?\\(\\s*['"]([\\w.-]+)['"]`,
    'g'
  )
  return readdirSync(join(src, folder), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.ts$/.test(file) && !/__(tests|mocks)__/.test(file))
    .flatMap((file) => [
      ...readFileSync(join(src, folder, file), 'utf8').matchAll(call)
    ])
    .map(([, channel]) => channel)
    .sort()
}
const unique = (names: string[]) => [...new Set(names)]

it('answers every question once', () => {
  const asked = channels('preload', 'makeHandlerInvoker')
  expect(asked.length).toBeGreaterThan(100)
  // A second handler of a channel would end Zero at its start
  expect(channels('backend', 'addHandler')).toEqual(unique(asked))
})

it('hears every order', () => {
  const sent = channels('preload', 'makeListenerCaller')
  expect(sent.length).toBeGreaterThan(30)
  expect(unique(channels('backend', 'addListener|addOneTimeListener'))).toEqual(
    unique(sent)
  )
})

it('sends only what the interface can hear', () => {
  const heard = channels('preload', 'frontendListenerSlot')
  expect(heard.length).toBeGreaterThan(20)
  expect(unique(channels('backend', 'sendFrontendMessage'))).toEqual(
    unique(heard)
  )
})
