import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const mockFolder = mkdtempSync(join(tmpdir(), 'zero-nile-'))

jest.mock('backend/logger')
jest.mock('../constants', () => ({
  get nileLibrary() {
    return join(mockFolder, 'library.json')
  },
  nileInstalled: 'missing',
  nileConfigPath: 'missing',
  nileUserData: 'missing'
}))
jest.mock('../user', () => ({ NileUser: { isLoggedIn: () => true } }))
jest.mock('../games', () => ({}))
jest.mock('backend/online_monitor', () => ({
  isOnline: () => false,
  onConnectivityChange: () => undefined
}))

import { libraryManagerMap } from 'backend/storeManagers'
import { libraryStore } from '../electronStores'

const signIn = (...games: string[]) =>
  writeFileSync(
    join(mockFolder, 'library.json'),
    JSON.stringify(
      games.map((id) => ({
        product: { id, title: id, productDetail: { details: {} } }
      }))
    )
  )

afterAll(() => rmSync(mockFolder, { recursive: true }))

test('forgets the games of the account before', async () => {
  const { nile: library } = libraryManagerMap
  signIn('first', 'both')
  await library.refresh()
  signIn('both', 'second')
  await library.refresh()

  expect(
    libraryStore.get('library', []).map(({ app_name }) => app_name)
  ).toEqual(['both', 'second'])
})
