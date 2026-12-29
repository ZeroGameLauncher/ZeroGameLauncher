import { mkdirSync, readFileSync, writeFileSync } from 'graceful-fs'
import { join } from 'path'
import { GlobalConfig } from '../config'
import { configStore } from '../constants/key_value_stores'
import { configPath, gamesConfigPath } from '../constants/paths'
import { getGameSettings, setGameSetting } from '../game_config'

jest.mock('electron')
jest.mock('backend/logger')

beforeAll(() => mkdirSync(gamesConfigPath, { recursive: true }))

it('follows the global settings until the game has its own', () => {
  expect(getGameSettings('a').verboseLogs).toBe(true)
  GlobalConfig.get().setSetting('verboseLogs', false)
  expect(getGameSettings('a').verboseLogs).toBe(false)

  setGameSetting('a', 'launcherArgs', '-window')
  GlobalConfig.get().setSetting('verboseLogs', true)
  expect(getGameSettings('a')).toMatchObject({
    launcherArgs: '-window',
    verboseLogs: false
  })
})

it('sets a damaged file aside and starts with the global settings', () => {
  const path = join(gamesConfigPath, 'b.json')
  writeFileSync(path, '{ "b": ')
  expect(getGameSettings('b').language).toBe('')
  expect(readFileSync(`${path}.broken`, 'utf-8')).toBe('{ "b": ')
})

it('shows the interface the settings of an imported file', () => {
  GlobalConfig.get().setSetting('framelessWindow', true)
  writeFileSync(
    configPath,
    JSON.stringify({ defaultSettings: { framelessWindow: false } })
  )
  GlobalConfig.get().reloadFromFile()
  expect(configStore.get_nodefault('settings')?.framelessWindow).toBe(false)
})
