import './index.scss'

import React, {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'

import { useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

import ContextMenu from '../Library/components/ContextMenu'
import SettingsContext from './SettingsContext'
import SettingsSearch from './components/SettingsSearch'
import type { ResolvedSettingsSearchEntry } from './search'
import LogSettings from './sections/LogSettings'
import {
  FooterInfo,
  GeneralSettings,
  GamepadSettings,
  RunnersSettings
} from './sections'
import GamesSettings from './sections/GamesSettings'
import AccessibilitySettings from './sections/AccessibilitySettings'
import AdvancedSettings from './sections/AdvancedSettings'
import SystemInfo from './sections/SystemInfo'
import ImportExportSettings from './sections/ImportExportSettings'
import {
  Button,
  Icon,
  NavList,
  PageHeader,
  Tabs,
  UpdateComponent
} from 'frontend/components/UI'
import type { TabItem } from 'frontend/components/UI/Tabs'
import { useMediaQuery, useHelp } from 'frontend/hooks'
import { useSettingsContext } from 'frontend/hooks/useSettingsContext'
import { enterSettingsWithGamepad } from 'frontend/helpers/settingsFocus'
import { isGamepadConnected } from 'frontend/helpers/gamepad'
import {
  Accessibility,
  ArchiveRestore,
  Boxes,
  Copy,
  FileText,
  Gamepad2,
  Joystick,
  MonitorCog,
  SlidersHorizontal,
  Wrench,
  FileInput
} from 'lucide-react'
import ContextProvider from 'frontend/state/ContextProvider'

function Settings() {
  const { t } = useTranslation()
  const { platform } = useContext(ContextProvider)
  const navigate = useNavigate()
  const isNarrow = useMediaQuery('(max-width: 1100px)')
  const userTookOverFocus = useRef(false)
  const isWin = platform === 'win32'

  const [isCopiedToClipboard, setCopiedToClipboard] = useState(false)
  const [searchTarget, setSearchTarget] =
    useState<ResolvedSettingsSearchEntry | null>(null)
  const settingsWrapperRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isCopiedToClipboard) return
    const timer = setTimeout(() => setCopiedToClipboard(false), 3000)
    return () => clearTimeout(timer)
  }, [isCopiedToClipboard])

  const { type = 'general' } = useParams()
  const appName = 'default'
  const isLogSettings = type === 'log'
  const isSystemInfo = type === 'systeminfo'
  const showSettingsSearch = [
    'general',
    'accessibility',
    'gamepad',
    'runners',
    'advanced',
    'games_settings'
  ].includes(type)

  const contextValues = useSettingsContext({ appName })
  const currentConfig = contextValues?.config

  // The sticky stack depends on real header/sidebar sizes: the header can wrap
  // and the narrow navigation can grow to several rows.
  useLayoutEffect(() => {
    const wrapper = settingsWrapperRef.current
    if (!wrapper) return

    const header = wrapper.querySelector<HTMLElement>('.headerTitle')
    const sidebar = wrapper.querySelector<HTMLElement>('.settingsSidebar')
    const searchRow = wrapper.querySelector<HTMLElement>('.settingsSearchRow')

    const update = () => {
      const headerHeight = header?.getBoundingClientRect().height ?? 0
      const paneOffset = isNarrow
        ? (sidebar?.getBoundingClientRect().height ?? 0)
        : (searchRow?.getBoundingClientRect().height ?? 0)

      wrapper.style.setProperty('--settings-sticky-header', `${headerHeight}px`)
      wrapper.style.setProperty(
        '--settings-sticky-tabs',
        `${headerHeight + paneOffset}px`
      )
    }

    update()

    const observer = new ResizeObserver(update)
    for (const element of [header, sidebar, searchRow]) {
      if (element) observer.observe(element)
    }

    return () => observer.disconnect()
  }, [isNarrow, type, currentConfig])

  useEffect(() => {
    if (!searchTarget || type !== searchTarget.tab) return

    const timeout = window.setTimeout(() => {
      const rowSelector =
        '.SettingRow, .selectFieldWrapper, .Field, .customCSSField, .SettingsCard'
      const control = searchTarget.id
        ? document.getElementById(searchTarget.id)
        : null
      let row = control?.closest<HTMLElement>(rowSelector)

      if (!row) {
        const title = t(searchTarget.titleKey).trim()
        const label = Array.from(
          document.querySelectorAll<HTMLElement>(
            '.SettingRow__label, .selectFieldWrapper > label, .customCSSLabel, .settingsSectionTitle, .SettingsCard__title'
          )
        ).find((element) => element.textContent?.trim() === title)
        row = label?.closest<HTMLElement>(rowSelector)
      }

      if (!row) {
        const section = t(searchTarget.sectionKey).trim()
        const cardTitle = Array.from(
          document.querySelectorAll<HTMLElement>('.SettingsCard__title')
        ).find((element) => element.textContent?.trim() === section)
        row = cardTitle?.closest<HTMLElement>('.SettingsCard')
      }

      if (row) {
        row.scrollIntoView({
          block: 'center',
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
            .matches
            ? 'auto'
            : 'smooth'
        })
        row.classList.add('SettingsSearchTarget')
        const focusable =
          row.querySelector<HTMLElement>('[role="combobox"]') ??
          control ??
          row.querySelector<HTMLElement>('input, select, textarea, button')
        focusable?.focus({ preventScroll: true })
        window.setTimeout(
          () => row?.classList.remove('SettingsSearchTarget'),
          2000
        )
      }

      setSearchTarget(null)
    }, 60)

    return () => window.clearTimeout(timeout)
  }, [searchTarget, type, t])

  useHelp(
    'settings',
    t('help.title.settings'),
    <p>{t('help.content.settingsDefault')}</p>
  )

  // A new page starts over, whatever was used on the one before
  useEffect(() => {
    userTookOverFocus.current = false
  }, [type])

  useEffect(() => {
    let cancelFocus: (() => void) | undefined
    const enter = () => {
      cancelFocus?.()
      cancelFocus = enterSettingsWithGamepad(
        userTookOverFocus,
        isGamepadConnected()
      )
    }
    const onPointerDown = () => {
      userTookOverFocus.current = true
    }
    // The controller sends keys too
    const onKeyDown = () => {
      if (!document.body.classList.contains('gamepad-active')) onPointerDown()
    }

    enter()
    window.addEventListener('gamepadconnected', enter)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      cancelFocus?.()
      window.removeEventListener('gamepadconnected', enter)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [type, currentConfig])

  // render `loading` while we fetch the settings
  if (!contextValues) return <UpdateComponent />

  const title = t('globalSettings')

  const sections: (TabItem<string> & { description: string })[] = [
    {
      value: 'general',
      label: t('settings.navbar.general'),
      description: t('settings.pageSubtitle.general'),
      glyph: SlidersHorizontal
    },
    {
      value: 'accessibility',
      label: t('accessibility.title'),
      description: t('accessibility.subtitle'),
      glyph: Accessibility
    },
    {
      value: 'games_settings',
      label: t('settings.navbar.games_settings_defaults'),
      description: t('settings.pageSubtitle.games_settings_defaults'),
      glyph: Gamepad2
    },
    {
      value: 'runners',
      label: t('settings.navbar.runners'),
      description: t('settings.pageSubtitle.runners'),
      glyph: Boxes
    },
    {
      value: 'gamepad',
      label: t('settings.navbar.gamepad'),
      description: t('settings.pageSubtitle.gamepad'),
      glyph: Joystick
    },
    {
      value: 'advanced',
      label: t('settings.navbar.advanced'),
      description: t('settings.pageSubtitle.advanced'),
      glyph: Wrench
    },
    {
      value: 'systeminfo',
      label: t('settings.navbar.about'),
      description: t('settings.pageSubtitle.systeminfo'),
      glyph: MonitorCog
    },
    {
      value: 'log',
      label: t('settings.navbar.log'),
      description: t('settings.pageSubtitle.log'),
      glyph: FileText
    },
    {
      value: 'importexport',
      label: t('settings.navbar.importExport'),
      description: t('settings.pageSubtitle.importExport'),
      glyph: ArchiveRestore
    }
  ].filter(({ value }) => !isWin || value !== 'games_settings')
  const page = sections.find(({ value }) => value === type)

  const handleSearchSelect = (entry: ResolvedSettingsSearchEntry) => {
    setSearchTarget(entry)
    if (entry.tab !== type) {
      navigate(`/settings/${entry.tab}`)
    }
  }

  const copySettingsToClipboard = () => {
    if (isSystemInfo) {
      window.api.systemInfo.copyToClipboard()
    } else {
      window.api.clipboardWriteText(
        JSON.stringify({ appName, title, ...currentConfig }, null, 2)
      )
    }
    setCopiedToClipboard(true)
  }

  const systemInfoCopyButton = (
    <Button
      variant={isCopiedToClipboard ? 'primary' : 'ghost'}
      size="sm"
      icon={<Icon glyph={Copy} size="md" />}
      onClick={copySettingsToClipboard}
    >
      {isCopiedToClipboard
        ? t('settings.copiedToClipboard')
        : t('settings.systemInformation.copyToClipboard')}
    </Button>
  )

  const settingsSearchRow = showSettingsSearch ? (
    <div className="settingsSearchRow">
      <SettingsSearch onSelect={handleSearchSelect} />
    </div>
  ) : null

  return (
    <ContextMenu
      items={[
        {
          label: t('settings.copyToClipboard'),
          onclick: copySettingsToClipboard,
          show: !isLogSettings,
          icon: <Copy />
        },
        {
          label: t('settings.open-config-file'),
          onclick: () => window.api.showConfigFileInFolder(appName),
          show: !isLogSettings,
          icon: <FileInput />
        }
      ]}
    >
      <SettingsContext.Provider value={contextValues}>
        <div className={`Settings ${type}`}>
          <div role="list" className="settingsWrapper" ref={settingsWrapperRef}>
            <PageHeader
              backTo="/"
              backLabel={t('button.backToLibrary')}
              title={page?.label}
              description={page?.description}
              className="headerTitle"
              actions={isSystemInfo ? systemInfoCopyButton : undefined}
            />

            <div className="settingsLayout">
              <div className="settingsSidebar">
                {isNarrow ? (
                  <>
                    <Tabs
                      items={sections}
                      value={type}
                      onChange={(value) => navigate(`/settings/${value}`)}
                      aria-label={t('Settings')}
                      className="settingsNav settingsNav--tabs"
                      idPrefix="settings-nav"
                      activation="manual"
                      gamepadNavigation
                    />
                    {settingsSearchRow}
                  </>
                ) : (
                  <NavList
                    items={sections.map(({ value, label, glyph }) => ({
                      to: `/settings/${value}`,
                      label,
                      glyph
                    }))}
                    className="settingsNav"
                    aria-label={t('Settings')}
                  />
                )}
              </div>
              <div
                className="settingsPane"
                id={isNarrow ? `settings-navpanel-${type}` : undefined}
                role={isNarrow ? 'tabpanel' : undefined}
                aria-labelledby={isNarrow ? `settings-nav-${type}` : undefined}
              >
                {!isNarrow && settingsSearchRow}
                {type === 'general' && <GeneralSettings />}
                {type === 'accessibility' && <AccessibilitySettings />}
                {type === 'games_settings' && (
                  <GamesSettings
                    initialTab={
                      searchTarget?.tab === 'games_settings'
                        ? searchTarget.panel
                        : undefined
                    }
                  />
                )}
                {type === 'gamepad' && <GamepadSettings />}
                {type === 'runners' && <RunnersSettings />}
                {type === 'advanced' && (
                  <AdvancedSettings
                    copiedToClipboard={isCopiedToClipboard}
                    onCopySettings={copySettingsToClipboard}
                  />
                )}
                {isLogSettings && <LogSettings />}
                {isSystemInfo && <SystemInfo />}
                {type === 'importexport' && <ImportExportSettings />}
                <FooterInfo />
              </div>
            </div>
          </div>
        </div>
      </SettingsContext.Provider>
    </ContextMenu>
  )
}

export default React.memo(Settings)
