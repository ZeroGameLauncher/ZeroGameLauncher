import { useContext, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Button,
  Icon,
  LogPanel,
  SettingsCard,
  UpdateComponent
} from 'frontend/components/UI'
import {
  Cloud,
  FolderOpen,
  LifeBuoy,
  Upload,
  MessageCircle
} from 'lucide-react'
import SettingsContext from '../../SettingsContext'
import ContextProvider from 'frontend/state/ContextProvider'
import { GameInfo } from 'common/types'
import { NEW_ISSUE_URL } from 'common/utils'
import useGlobalState from 'frontend/state/GlobalStateV2'
import classNames from 'classnames'

import type { GetLogFileArgs } from 'backend/logger/formatter'

export default function LogSettings() {
  const { t } = useTranslation()
  const { appName, runner } = useContext(SettingsContext)
  const { setUploadLogFileProps } = useGlobalState.keys('setUploadLogFileProps')
  const isInSettingsMenu = appName === 'default'

  const [logFileContent, setLogFileContent] = useState('')
  const [logFileExist, setLogFileExist] = useState(false)
  const [showLogOf, setShowLogOf] = useState<GetLogFileArgs>(
    !runner ? {} : { appName, runner }
  )
  const [refreshing, setRefreshing] = useState(true)
  const [wrapLines, setWrapLines] = useState(false)

  const { allGames, zoom, itchio, steam } = useContext(ContextProvider)

  const installedGames = useMemo<GameInfo[]>(
    () =>
      allGames
        .filter((game) => game.is_installed && game.runner !== 'steam')
        .sort((a, b) => (a.title || '').localeCompare(b.title || '')),
    [allGames]
  )

  useEffect(() => {
    let cancelled = false
    let isFetching = false

    const getLogContent = async () => {
      if (isFetching) return
      isFetching = true
      const content = await window.api
        .getLogContent(showLogOf)
        .catch(() => undefined)
      isFetching = false
      if (cancelled) return
      setLogFileExist(!!content)
      setLogFileContent(
        content === undefined
          ? t('setting.log.error')
          : content || t('setting.log.no-file')
      )
      setRefreshing(false)
    }

    void getLogContent()
    const interval = setInterval(getLogContent, 1000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [showLogOf])

  function showLogFileInFolder() {
    window.api.showLogFileInFolder(showLogOf)
  }

  const getLogName = () => {
    const { appName, runner } = showLogOf
    if (appName) {
      const game = allGames.find(
        (game) => game.app_name === appName && game.runner === runner
      )
      return t('setting.log.descriptiveNames.game-log', {
        gameTitle: game?.overrides?.title || game?.title
      })
    }
    switch (runner) {
      case 'legendary':
        return t('setting.log.descriptiveNames.legendary')
      case 'gog':
        return t('setting.log.descriptiveNames.gog')
      case 'nile':
        return t('setting.log.descriptiveNames.nile')
      case 'zoom':
        return t('setting.log.descriptiveNames.zoom')
      case 'itchio':
        return t('setting.log.descriptiveNames.itchio')
      case 'steam':
        return t('setting.log.descriptiveNames.steam')
      case 'humble-bundle':
        return t('setting.log.descriptiveNames.humble')
      default:
        return t('setting.log.descriptiveNames.app')
    }
  }

  const logFilesToShow = useMemo<{ title: string; args: GetLogFileArgs }[]>(
    () => [
      { title: 'Zero', args: {} },
      { title: 'Epic/Legendary', args: { runner: 'legendary' } },
      { title: 'GOG', args: { runner: 'gog' } },
      { title: 'Amazon/Nile', args: { runner: 'nile' } },
      { title: 'Humble Bundle', args: { runner: 'humble-bundle' } },
      ...(zoom.username
        ? [{ title: 'Zoom', args: { runner: 'zoom' } as const }]
        : []),
      ...(itchio.username
        ? [{ title: 'itch.io', args: { runner: 'itchio' } as const }]
        : []),
      ...(steam.enabled
        ? [{ title: 'Steam/Aurelia', args: { runner: 'steam' } as const }]
        : []),
      ...installedGames.map(({ app_name, runner, title, overrides }) => ({
        title: overrides?.title || title,
        args: { appName: app_name, runner }
      }))
    ],
    [installedGames, zoom.username, itchio.username, steam.enabled]
  )

  return (
    <SettingsCard
      glyph={LifeBuoy}
      title={t('setting.log.instructions_title')}
      description={t('setting.log.instructions')}
    >
      <div
        className={classNames('logs-wrapper', {
          'game-log': !isInSettingsMenu
        })}
      >
        {isInSettingsMenu && (
          <span className="log-buttongroup">
            {logFilesToShow.map(({ title, args }, i) => {
              const isSelected =
                args.appName === showLogOf.appName &&
                args.runner === showLogOf.runner
              return (
                <button
                  type="button"
                  key={i}
                  className={`log-buttons ${isSelected ? 'log-choosen' : ''}`}
                  onClick={() => {
                    setRefreshing(true)
                    setShowLogOf(args)
                  }}
                  title={title}
                >
                  {title}
                </button>
              )
            })}
          </span>
        )}

        {refreshing ? (
          <UpdateComponent />
        ) : (
          <LogPanel
            content={logFileContent}
            wrap={wrapLines}
            onToggleWrap={
              logFileExist ? () => setWrapLines(!wrapLines) : undefined
            }
          />
        )}
      </div>
      <span className="footerFlex">
        {logFileExist && (
          <>
            <Button
              variant="ghost"
              icon={<Icon glyph={FolderOpen} size="md" />}
              onClick={showLogFileInFolder}
              title={t('setting.log.show-in-folder')}
            >
              {t('setting.log.show-in-folder')}
            </Button>
            <Button
              variant="ghost"
              icon={<Icon glyph={Upload} size="md" />}
              onClick={() => {
                setUploadLogFileProps({
                  logFileArgs: showLogOf,
                  name: getLogName()
                })
              }}
              title={t('setting.log.upload.button')}
            >
              {t('setting.log.upload.button')}
            </Button>
            <Button
              variant="ghost"
              icon={<MessageCircle />}
              onClick={() => window.api.openExternalUrl(NEW_ISSUE_URL)}
              title={t('error.report-issue')}
            >
              {t('error.report-issue')}
            </Button>
          </>
        )}
        {isInSettingsMenu && (
          <Button
            variant="ghost"
            icon={<Icon glyph={Cloud} size="md" />}
            onClick={() =>
              useGlobalState.setState({ showUploadedLogFileList: true })
            }
            title={t('setting.log.show-uploads')}
          >
            {t('setting.log.show-uploads')}
          </Button>
        )}
      </span>
    </SettingsCard>
  )
}
