/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { GameInfo, InstallInfo } from 'common/types'
import type { ContextType } from 'frontend/types'
import ContextProvider from 'frontend/state/ContextProvider'
import ModifyInstallModal from '..'

const mockGetInstallInfo = jest.fn()
const languages = ['en']

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', languages }
  })
}))
jest.mock('frontend/helpers', () => ({
  getInstallInfo: (...args: unknown[]) =>
    mockGetInstallInfo(...args) as unknown,
  getPreferredInstallLanguage: (available: string[]) => available[0],
  size: (bytes: number) => `${bytes} B`
}))
jest.mock('frontend/components/UI/DLCList', () => ({
  __esModule: true,
  default: () => null
}))

const updateGame = jest.fn()
const pin = jest.fn()
const setMods = jest.fn()
const close = jest.fn()
let mods: string[]

const build = (build_id: string, branch: string | null, day: string) => ({
  build_id,
  branch,
  version_name: build_id,
  date_published: `2026-01-${day}`
})
const info = {
  manifest: {
    languages: ['en-US', 'fr-FR'],
    builds: [
      build('old', null, '01'),
      build('new', null, '02'),
      build('beta1', 'Beta', '03'),
      build('beta2', 'Beta', '04')
    ]
  },
  game: {
    branches: [null, 'Beta'],
    owned_dlc: [
      { app_name: '1', title: 'One' },
      { app_name: '2', title: 'Two' }
    ]
  }
} as unknown as InstallInfo

const settle = async () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

async function open(
  install: Partial<GameInfo['install']> = {},
  runner: GameInfo['runner'] = 'gog'
) {
  const gameInfo = {
    app_name: 'game',
    runner,
    title: 'Game',
    install: {
      platform: 'windows',
      buildId: 'new',
      language: 'en-US',
      installedDLCs: ['1'],
      ...install
    }
  } as unknown as GameInfo
  render(
    <ContextProvider.Provider value={{} as ContextType}>
      <ModifyInstallModal
        gameInfo={gameInfo}
        gameInstallInfo={info}
        onClose={close}
      />
    </ContextProvider.Provider>
  )
  await settle()
}
const choose = async (id: string, value: string) => {
  fireEvent.change(document.getElementById(id)!, { target: { value } })
  await settle()
}
const click = async (element: Element | null) => {
  fireEvent.click(element!)
  await settle()
}
const tab = async (name: string) => click(screen.getByRole('tab', { name }))
const apply = async () => click(screen.getByText('box.apply'))

beforeEach(() => {
  mods = []
  mockGetInstallInfo.mockResolvedValue(info)
  Element.prototype.scrollTo = jest.fn() as never
  Object.assign(window, {
    api: {
      updateGame,
      changeGameVersionPinnedStatus: pin,
      setCyberpunModConfig: setMods,
      getPrivateBranchPassword: async () => Promise.resolve(''),
      getAvailableCyberpunkMods: async () => Promise.resolve(mods)
    }
  })
})

describe('GOG', () => {
  it.each([
    ['', {}],
    ['of a game whose language is not known', { language: undefined }],
    ['of a pinned old version', { buildId: 'old', pinnedVersion: true }],
    [
      'of a Linux game, which has no versions',
      { platform: 'linux', buildId: '' } as const
    ]
  ])('downloads nothing without a change %s', async (_name, install) => {
    await open(install)
    await apply()
    expect(updateGame).not.toHaveBeenCalled()
    expect(pin).toHaveBeenCalledWith('game', 'gog', 'pinnedVersion' in install)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('changes the language', async () => {
    await open()
    await choose('languagePick', 'fr-FR')
    await apply()
    expect(updateGame.mock.calls).toEqual([
      [
        expect.objectContaining({
          appName: 'game',
          installLanguage: 'fr-FR',
          installDlcs: ['1'],
          branch: 'null',
          build: undefined
        })
      ]
    ])
  })

  it('takes a language which the game has', async () => {
    await open({ language: 'de-DE' })
    await apply()
    expect(updateGame).toHaveBeenCalledWith(
      expect.objectContaining({ installLanguage: 'en-US' })
    )
  })

  it('keeps an old version', async () => {
    await open()
    await click(document.getElementById('buildsSelectorToggle'))
    await choose('buildsSelectorField', 'old')
    await apply()
    expect(updateGame).toHaveBeenCalledWith(
      expect.objectContaining({ build: 'old' })
    )
    expect(pin).toHaveBeenCalledWith('game', 'gog', true)
  })

  it('goes to the newest version when it is no longer kept', async () => {
    await open({ buildId: 'old', pinnedVersion: true })
    await click(document.getElementById('buildsSelectorToggle'))
    await apply()
    expect(updateGame).toHaveBeenCalledWith(
      expect.objectContaining({ build: undefined })
    )
    expect(pin).toHaveBeenCalledWith('game', 'gog', false)
  })

  it('keeps the chosen DLCs when the branch changes', async () => {
    await open()
    await tab('modifyInstall.dlcsCollapsible')
    await click(screen.getByLabelText(/Two/))
    await tab('modifyInstall.versionCollapsable')
    await choose('modify-branches', 'Beta')
    expect(mockGetInstallInfo.mock.lastCall!.at(-1)).toBe('Beta')
    await apply()
    expect(updateGame).toHaveBeenCalledWith(
      expect.objectContaining({ branch: 'Beta', installDlcs: ['1', '2'] })
    )
  })

  it('keeps a version of the new branch', async () => {
    await open({ pinnedVersion: true })
    await choose('modify-branches', 'Beta')
    await apply()
    expect(updateGame).toHaveBeenCalledWith(
      expect.objectContaining({ branch: 'Beta', build: 'beta2' })
    )
  })

  it('removes DLCs', async () => {
    await open()
    await tab('modifyInstall.dlcsCollapsible')
    await click(screen.getByLabelText(/One/))
    await apply()
    expect(updateGame).toHaveBeenCalledWith(
      expect.objectContaining({ installDlcs: [] })
    )
  })

  it('shows only what belongs to the branch chosen last', async () => {
    await open()
    const answers: ((value: InstallInfo) => void)[] = []
    mockGetInstallInfo.mockImplementation(
      async () => new Promise((resolve) => answers.push(resolve))
    )
    await choose('modify-branches', 'Beta')
    fireEvent.change(document.getElementById('modify-branches')!, {
      target: { value: 'undefined' }
    })
    await settle()
    const languagesOf = (language: string) =>
      ({ ...info, manifest: { languages: [language] } }) as InstallInfo
    answers[1](languagesOf('en-US'))
    await settle()
    answers[0](languagesOf('it-IT'))
    await settle()
    await apply()
    expect(updateGame).not.toHaveBeenCalled()
  })

  it('says when nothing is known', async () => {
    mockGetInstallInfo.mockRejectedValue(new Error('offline'))
    await open()
    expect(screen.queryByText('error.install-info.title')).not.toBeNull()
    expect(screen.queryByText('box.apply')).toBeNull()
  })

  describe('mods of Cyberpunk', () => {
    const redMod = { installedDLCs: ['1597316373'] }
    const row = (mod: string) =>
      [...document.querySelectorAll('.modDraggable')].find(({ textContent }) =>
        textContent.includes(mod)
      )!
    const move = async (mod: string, key: string) => {
      fireEvent.keyDown(row(mod).querySelector('button')!, { key })
      await settle()
    }

    it('are sorted and turned off, without a download', async () => {
      mods = ['a', 'b', 'c']
      await open(redMod)
      await tab('modifyInstall.redMod.collapsible')
      await click(document.getElementById('REDenableMods'))
      for (const [mod, key, order] of [
        ['c', 'ArrowUp', 'acb'],
        ['c', 'ArrowUp', 'cab'],
        // Nothing is above it
        ['c', 'ArrowUp', 'cab'],
        ['b', 'ArrowDown', 'cab'],
        ['c', 'Tab', 'cab'],
        ['a', 'ArrowDown', 'cba']
      ]) {
        await move(mod, key)
        const rows = [...document.querySelectorAll('.modDraggable')]
        expect(rows.map(({ textContent }) => textContent).join('')).toBe(order)
      }
      await click(document.getElementById('mod-b'))
      await apply()
      expect(setMods).toHaveBeenCalledWith({
        enabled: true,
        modsToLoad: ['c', 'a']
      })
      expect(updateGame).not.toHaveBeenCalled()
    })

    it('can be dragged, turned on again, and never be none', async () => {
      mods = ['a', 'b', 'c']
      await open(redMod)
      await tab('modifyInstall.redMod.collapsible')
      // Nothing is dragged yet
      fireEvent.dragOver(row('c'))
      fireEvent.dragStart(row('a'))
      fireEvent.dragOver(row('a'))
      fireEvent.dragOver(row('c'))
      fireEvent.dragEnd(row('a'))
      fireEvent.dragOver(row('b'))
      for (const mod of ['a', 'b', 'c']) {
        await click(document.getElementById(`mod-${mod}`))
      }
      await click(document.getElementById('mod-a'))
      await apply()
      expect(setMods).toHaveBeenCalledWith({
        enabled: false,
        modsToLoad: ['c', 'a']
      })
    })

    it('keep what was chosen before', async () => {
      const cyberpunk = { modsEnabled: true, modsToLoad: ['b', 'gone', 'a'] }
      mods = ['a', 'b', 'c']
      await open({ ...redMod, cyberpunk })
      await apply()
      expect(setMods).toHaveBeenCalledWith({
        enabled: true,
        modsToLoad: ['b', 'a']
      })
    })

    it('stay if they can not be read', async () => {
      const cyberpunk = { modsEnabled: true, modsToLoad: ['b', 'a'] }
      await open({ ...redMod, cyberpunk })
      await apply()
      expect(setMods).toHaveBeenCalledWith({
        enabled: true,
        modsToLoad: ['b', 'a']
      })
    })
  })
})

describe('Steam', () => {
  const button = () => screen.getByText('box.apply').closest('button')!
  const steam = (manifest: object) =>
    mockGetInstallInfo.mockResolvedValue({ manifest, game: {} })

  it('changes the language only to another one', async () => {
    steam({ languages: ['english', 'german'], installed_language: 'english' })
    await open({}, 'steam')
    expect(button().disabled).toBe(true)
    await choose('languagePick', 'german')
    await apply()
    expect(updateGame).toHaveBeenCalledWith(
      expect.objectContaining({ runner: 'steam', installLanguage: 'german' })
    )
    expect(close).toHaveBeenCalled()
  })

  it.each([
    [{ languages: ['english'] }, 'oneLanguage'],
    [{ languages: [] }, 'noLanguages']
  ])('says why there is no choice: %j', async (manifest, reason) => {
    steam(manifest)
    await open({}, 'steam')
    expect(button().disabled).toBe(true)
    expect(screen.queryByText(`modifyInstall.steam.${reason}`)).not.toBeNull()
  })

  it('says when nothing is known', async () => {
    mockGetInstallInfo.mockRejectedValue(new Error('offline'))
    await open({}, 'steam')
    expect(screen.queryByText('modifyInstall.steam.noInfo')).not.toBeNull()
  })
})
