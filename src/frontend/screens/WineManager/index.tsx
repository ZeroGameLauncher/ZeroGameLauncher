import './index.scss'

import ContextProvider from 'frontend/state/ContextProvider'
import {
  Alert,
  Button,
  Icon,
  PageHeader,
  Panel,
  Table,
  Tabs,
  Tooltip,
  type TableColumn
} from 'frontend/components/UI'
import { VersionActions, VersionSize } from './versions'
import { formatReleaseDate } from 'frontend/helpers/games'

import { useContext, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { wineDownloaderInfoStore } from 'frontend/helpers/electronStores'
import { RefreshCw, Settings } from 'lucide-react'
import type { Type, WineVersionInfo } from 'common/types'
import SearchBar from 'frontend/components/UI/SearchBar'
import { Modal, ModalContent, ModalHeader } from 'frontend/components/UI/Modal'
import { DownloadProtonToSteam } from 'frontend/screens/Settings/components/toggles'
import { CustomWineProton } from 'frontend/screens/Settings/components/wine'
import SettingsContext from 'frontend/screens/Settings/SettingsContext'
import { useSettingsContext } from 'frontend/hooks/useSettingsContext'
import { useHelp } from 'frontend/hooks'
import useGlobalState from 'frontend/state/GlobalStateV2'

const getReleases = () => wineDownloaderInfoStore.get('wine-releases', [])

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const settings = useSettingsContext({ appName: 'default' })
  if (!settings) return <></>

  return (
    <SettingsContext.Provider value={settings}>
      <Modal onClose={onClose} showCloseButton>
        <ModalHeader>{t('wine.manager.settings')}</ModalHeader>
        <ModalContent className="wineManagerSettingsContent">
          <div className="wineSettingsModalWrapper">
            <CustomWineProton />
            <DownloadProtonToSteam />
          </div>
        </ModalContent>
      </Modal>
    </SettingsContext.Provider>
  )
}

export default function WineManager() {
  const { t, i18n } = useTranslation()

  useHelp(
    'wineManager',
    t('help.title.wineManager'),
    <p>{t('help.content.wineManager')}</p>
  )

  const { platform, isIntelMac } = useContext(ContextProvider)
  const isLinux = platform === 'linux'
  const { refreshingWineVersions, refreshWineVersions } = useGlobalState.keys(
    'refreshingWineVersions',
    'refreshWineVersions'
  )

  const repositories: [Type, explanation: string][] = isLinux
    ? [
        ['Proton-CachyOS', t('wineExplanation.proton-cachyos')],
        ['GE-Proton', t('wineExplanation.proton-ge')]
      ]
    : [
        ['Game-Porting-Toolkit', t('wineExplanation.gpt')],
        ['Wine-Crossover', t('wineExplanation.wine-crossover')],
        ['Wine-Staging-macOS', t('wineExplanation.wine-staging-macos')]
      ]

  const [repository, setRepository] = useState<string>(
    repositories[!isLinux && isIntelMac ? 1 : 0][0]
  )
  const [releases, setReleases] = useState(getReleases)
  const [search, setSearch] = useState('')
  const [showSettingsModal, setShowSettingsModal] = useState(false)

  useEffect(
    () =>
      window.api.handleWineVersionsUpdated(() => setReleases(getReleases())),
    []
  )

  const query = search.toLowerCase()
  const shownReleases = releases.filter(
    ({ type, version }) =>
      type === repository && version.toLowerCase().includes(query)
  )

  const columns: TableColumn<WineVersionInfo>[] = useMemo(
    () => [
      {
        key: 'version',
        header: t('info.version'),
        width: '40%',
        render: (wineVersion) => (
          <Tooltip content={t('wine.notes')} asChild>
            <button
              type="button"
              className="WineManager__version"
              onClick={() =>
                window.api.openExternalUrl(wineVersion.release_notes_link)
              }
            >
              {wineVersion.version}
            </button>
          </Tooltip>
        )
      },
      {
        key: 'date',
        header: t('wine.release'),
        width: '22%',
        collapseOnNarrow: true,
        className: 'WineManager__date',
        render: (wineVersion) =>
          formatReleaseDate(wineVersion.date, i18n.language)
      },
      {
        key: 'size',
        header: t('wine.size'),
        width: '20%',
        render: (wineVersion) => <VersionSize {...wineVersion} />
      },
      {
        key: 'actions',
        header: t('wine.actions'),
        width: '18%',
        align: 'end',
        render: (wineVersion) => <VersionActions wineVersion={wineVersion} />
      }
    ],
    [t, i18n.language]
  )

  return (
    <div className="WineManager">
      <PageHeader
        title={t('wine.manager.title')}
        description={t('wine.manager.subtitle')}
        actions={
          <>
            <SearchBar
              placeholder={t('wine.manager.search')}
              value={search}
              onInputChanged={setSearch}
            />
            <Tooltip content={t('generic.library.refresh')}>
              <Button
                variant="ghost"
                aria-label={t('generic.library.refresh')}
                onClick={() => refreshWineVersions(true)}
                icon={
                  <Icon
                    glyph={RefreshCw}
                    className={
                      refreshingWineVersions ? 'lucide-spin' : undefined
                    }
                  />
                }
              />
            </Tooltip>
            {isLinux && (
              <Tooltip content={t('wine.manager.settings')}>
                <Button
                  variant="ghost"
                  aria-label={t('wine.manager.settings')}
                  onClick={() => setShowSettingsModal(true)}
                  icon={<Icon glyph={Settings} />}
                />
              </Tooltip>
            )}
          </>
        }
      />

      <Tabs
        items={repositories.map(([type]) => ({ value: type, label: type }))}
        value={repository}
        onChange={(type) => {
          setRepository(type)
          setSearch('')
        }}
        aria-label={t('wine.manager.title')}
        gamepadNavigation
      />

      <Alert variant="info">
        {repositories.find(([type]) => type === repository)?.[1]}
      </Alert>

      <Panel padding="none" className="WineManager__panel">
        <Table
          columns={columns}
          rows={shownReleases}
          rowKey={(wineVersion) => wineVersion.version}
          caption={t('wine.manager.title')}
          loading={refreshingWineVersions}
          empty={
            search ? t('wine.manager.no-results') : t('wine.manager.not-found')
          }
        />
      </Panel>

      {showSettingsModal && (
        <SettingsDialog onClose={() => setShowSettingsModal(false)} />
      )}
    </div>
  )
}
