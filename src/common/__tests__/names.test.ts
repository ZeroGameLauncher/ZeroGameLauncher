import { getGameFolderName, shortenFileName } from '../utils'

test.each([
  ["Baldur's Gate 3", 'Baldurs Gate 3'],
  ['ゼルダの伝説', 'ゼルダの伝説'],
  ['???', 'id'],
  ['..', 'id'],
  ['', 'id']
])('the folder of %s is called %s', (title, folder) => {
  expect(getGameFolderName(title, 'id')).toBe(folder)
})

test('only names no disk accepts are cut', () => {
  const long = 'Ori and the Blind Forest: Definitive Edition '.repeat(5)
  expect(shortenFileName(long)).toBe(long)
  expect(Buffer.byteLength(shortenFileName('伝'.repeat(200)))).toBe(180)
})
