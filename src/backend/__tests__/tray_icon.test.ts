import { BrowserWindow } from 'electron'
import { initTrayIcon, testingExportsTrayIcon } from '../tray_icon'
import { backendEvents } from '../backend_events'
import { GlobalConfig } from '../config'
import { RecentGame } from 'common/types'
import i18next from 'i18next'
import { configStore } from 'backend/constants/key_value_stores'

jest.mock('../logger')
jest.mock('../config')

const separator = { type: 'separator' }
const game = (label: string) => ({ click: expect.any(Function), label })

describe('TrayIcon', () => {
  const mainWindow = new BrowserWindow()

  const setRecentGames = (games: RecentGame[]) => {
    jest.spyOn(configStore, 'get').mockReturnValue(games)
  }

  afterEach(() => {
    configStore.get = jest.fn()
  })

  it('shows no icon if noTrayIcon setting', () => {
    GlobalConfig.setConfigValue('noTrayIcon', true)

    const noAppIcon = initTrayIcon(mainWindow)
    expect(noAppIcon).toBeNull()

    GlobalConfig.setConfigValue('noTrayIcon', false)

    const appIcon = initTrayIcon(mainWindow)
    expect(appIcon).not.toBeNull()
  })

  describe('content', () => {
    describe('contextMenu', () => {
      beforeEach(() => {
        setRecentGames([])
      })

      it('shows recent games first', () => {
        const menu = testingExportsTrayIcon.contextMenu(mainWindow, [
          { title: 'game 1', appName: '123456' }
        ]) as unknown as Electron.MenuItemConstructorOptions[]

        expect(menu[0]).toEqual(game('game 1'))
      })

      it('sets accelerators per platform', () => {
        let menu = testingExportsTrayIcon.contextMenu(mainWindow, [], 'linux')

        expect(menu).toContainEqual({
          accelerator: 'Ctrl+R',
          label: 'tray.reload',
          click: expect.any(Function)
        })

        menu = testingExportsTrayIcon.contextMenu(mainWindow, [], 'darwin')

        expect(menu).toContainEqual({
          accelerator: 'Cmd+R',
          label: 'tray.reload',
          click: expect.any(Function)
        })
      })

      describe('when recent games change', () => {
        it('updates the content', () => {
          setRecentGames([{ title: 'game 1', appName: '12345' }])

          const appIcon = initTrayIcon(mainWindow)!

          expect(appIcon.menu.slice(0, 2)).toEqual([game('game 1'), separator])

          backendEvents.emit('recentGamesChanged', [
            { title: 'game 2', appName: '67890' },
            { title: 'game 1', appName: '12345' }
          ])

          expect(appIcon.menu.slice(0, 3)).toEqual([
            game('game 2'),
            game('game 1'),
            separator
          ])
        })
      })

      describe('when language changes', () => {
        it('reloads the menu with the new language', () => {
          // mock some translation
          const original_t = i18next.t
          jest.spyOn(i18next, 't').mockImplementation((key) => {
            if (key === 'tray.quit') {
              return i18next.language === 'es' ? 'Salir' : 'Quit'
            }
            return key as string
          })

          // check it renders english
          i18next.language = 'en'
          const appIcon = initTrayIcon(mainWindow)!
          let items = appIcon.menu
          expect(items[items.length - 1].label).toEqual('Quit')

          // change language
          i18next.language = 'es'
          backendEvents.emit('languageChanged')

          // check it renders spanish
          items = appIcon.menu
          expect(items[items.length - 1].label).toEqual('Salir')

          // reset t function mock
          i18next.t = original_t
        })
      })
    })

    it('limits the number of recent games to show at creation', () => {
      const recentGames = [
        { title: 'game 1', appName: '1' },
        { title: 'game 2', appName: '2' },
        { title: 'game 3', appName: '3' },
        { title: 'game 4', appName: '4' },
        { title: 'game 5', appName: '5' },
        { title: 'game 6', appName: '6' },
        { title: 'game 7', appName: '7' },
        { title: 'game 8', appName: '8' },
        { title: 'game 9', appName: '9' }
      ]

      setRecentGames(recentGames)

      const appIcon = initTrayIcon(mainWindow)!

      const items = appIcon.menu

      expect(items.slice(0, 6)).toEqual([
        game('game 1'),
        game('game 2'),
        game('game 3'),
        game('game 4'),
        game('game 5'),
        separator
      ])
    })
  })

  describe('icon', () => {
    // the mock returns the icon path, the width, and the height
    it('shows different size per platform', () => {
      let icon = testingExportsTrayIcon.getIcon('linux')
      expect(icon).toMatch(/.*zero_launcher.png width=32 height=32/)

      icon = testingExportsTrayIcon.getIcon('darwin')
      expect(icon).toMatch(/.*zero_launcher.png width=20 height=20/)
    })
  })
})
