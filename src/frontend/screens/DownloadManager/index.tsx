import './index.css'

import { DragEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import {
  CircleArrowUp,
  CircleCheck,
  Download,
  Inbox,
  ListOrdered,
  Trash2
} from 'lucide-react'
import type { DMQueueElement } from 'common/types'
import {
  Badge,
  Button,
  EmptyState,
  Icon,
  PageHeader,
  Panel,
  SettingsCard,
  UpdateComponent
} from 'frontend/components/UI'
import {
  UpdateDetails,
  useAppUpdate,
  versionName
} from 'frontend/components/UI/AppUpdate'
import { downloadManagerStore } from 'frontend/helpers/electronStores'
import { useHelp } from 'frontend/hooks'
import type { DMQueue } from 'frontend/types'
import DownloadItem from './DownloadItem'
import DownloadLimit from './DownloadLimit'
import ProgressHeader from './ProgressHeader'

type Side = 'above' | 'below'

function getDropSide(event: DragEvent<HTMLDivElement>): Side {
  const rect = event.currentTarget.getBoundingClientRect()
  return event.clientY < rect.top + rect.height / 2 ? 'above' : 'below'
}

function ListHeader({ finished = false }: { finished?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="DownloadList__head">
      <span>{t('game.title')}</span>
      {finished && <span>{t('download-manager.queue.status')}</span>}
      <span>{t('download-manager.queue.type')}</span>
      <span className="DownloadList__headStore">{t('game.store')}</span>
      <span>
        {finished
          ? t('download-manager.queue.end-time')
          : t('download-manager.queue.queue-time')}
      </span>
      <span className="DownloadList__headActions">{t('wine.actions')}</span>
    </div>
  )
}

export default function DownloadManager() {
  const { t } = useTranslation()
  const [queue, setQueue] = useState<Omit<DMQueue, 'finished'>>()
  const [finished, setFinished] = useState<DMQueueElement[]>([])
  const [dropTarget, setDropTarget] = useState<{
    appName: string
    side: Side
  }>()
  const [draggedApp, setDraggedApp] = useState<string>()
  // also read by the drag events which come before the next render
  const dragged = useRef<string>()
  const { update, isNewer } = useAppUpdate()

  useHelp(
    'downloadManager',
    t('help.title.downloadManager'),
    <p>{t('help.content.downloadManager')}</p>
  )

  const [current, ...planned] = queue?.elements ?? []

  useEffect(
    () =>
      window.api.handleDMQueueInformation((_e, elements, state) => {
        if (elements) setQueue({ elements, state })
      }),
    []
  )

  useEffect(() => {
    void window.api.getDMQueueInformation().then((info: DMQueue) => {
      setQueue(info)
      setFinished([...info.finished].sort((a, b) => b.endTime - a.endTime))
    })
  }, [planned.length, current?.params.appName])

  if (!queue) {
    return <UpdateComponent />
  }

  const saveFinished = (elements: DMQueueElement[]) => {
    setFinished(elements)
    downloadManagerStore.set('finished', elements)
  }

  const setDragged = (appName?: string) => {
    dragged.current = appName
    setDraggedApp(appName)
    setDropTarget(undefined)
  }

  const reorderProps = ({ params: { appName } }: DMQueueElement, i: number) => {
    const moveTo = (
      target: DMQueueElement | undefined,
      place: 'before' | 'after'
    ) =>
      target &&
      (() =>
        window.api.reorderDMQueueItem(appName, target.params.appName, place))
    const canDrop = () => !!dragged.current && dragged.current !== appName

    return {
      dragging: draggedApp === appName,
      dropSide: dropTarget?.appName === appName ? dropTarget.side : null,
      moveUp: moveTo(planned[i - 1], 'before'),
      moveDown: moveTo(planned[i + 1], 'after'),
      dragHandlers: {
        onDragStart: (event: DragEvent<HTMLDivElement>) => {
          // #app cancels every drag to stop images/links from being dragged.
          event.stopPropagation()
          setDragged(appName)
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', appName)
        },
        onDragEnter: (event: DragEvent<HTMLDivElement>) => {
          if (canDrop()) event.preventDefault()
        },
        onDragOver: (event: DragEvent<HTMLDivElement>) => {
          if (!canDrop()) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          const side = getDropSide(event)
          setDropTarget((target) =>
            target?.appName === appName && target.side === side
              ? target
              : { appName, side }
          )
        },
        onDrop: (event: DragEvent<HTMLDivElement>) => {
          event.preventDefault()
          if (dragged.current && canDrop()) {
            window.api.reorderDMQueueItem(
              dragged.current,
              appName,
              getDropSide(event) === 'above' ? 'before' : 'after'
            )
          }
          setDragged()
        },
        onDragEnd: () => setDragged()
      }
    }
  }

  return (
    <div className="DownloadManager">
      <div className="DownloadManager__wrapper">
        <PageHeader
          title={t('download-manager.title')}
          description={t('download-manager.pageSubtitle')}
        />
        {update && isNewer && (
          <SettingsCard
            title={`Zero ${versionName(update.version, update.commit)}`}
            glyph={CircleArrowUp}
          >
            <UpdateDetails update={update} />
          </SettingsCard>
        )}
        <Panel
          tone="glass"
          padding="lg"
          className={classNames('DownloadManager__current', {
            'DownloadManager__current--idle': !current
          })}
        >
          {current ? (
            <>
              <DownloadItem
                element={current}
                state={queue.state}
                extraAction={
                  current.params.runner === 'steam' && <DownloadLimit />
                }
              />
              <ProgressHeader
                key={current.params.appName}
                state={queue.state}
                appName={current.params.appName}
                runner={current.params.runner}
              />
            </>
          ) : (
            <EmptyState
              glyph={Download}
              title={t('queue.label.empty')}
              description={t('download-manager.empty.current')}
            />
          )}
        </Panel>

        {/* with nothing downloading and nothing queued the hero already says
            the queue is empty, so the section would only repeat it */}
        {current && (
          <SettingsCard
            title={t('queue.label.queued')}
            glyph={ListOrdered}
            meta={<Badge>{planned.length}</Badge>}
          >
            {planned.length > 0 ? (
              <div
                className="DownloadList"
                onDragLeave={(event) => {
                  if (
                    !event.currentTarget.contains(
                      event.relatedTarget as Node | null
                    )
                  ) {
                    setDropTarget(undefined)
                  }
                }}
              >
                <ListHeader />
                {planned.map((el, index) => (
                  <DownloadItem
                    key={`${el.params.runner}-${el.params.appName}`}
                    element={el}
                    position={index + 1}
                    reorder={reorderProps(el, index)}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                glyph={Inbox}
                title={t('download-manager.empty.queue.title')}
                description={t('download-manager.empty.queue.description')}
              />
            )}
          </SettingsCard>
        )}

        {finished.length > 0 && (
          <SettingsCard
            title={t('queue.label.finished')}
            glyph={CircleCheck}
            meta={<Badge>{finished.length}</Badge>}
            actions={
              <Button
                variant="ghost"
                size="sm"
                icon={<Icon glyph={Trash2} size="md" />}
                onClick={() => saveFinished([])}
              >
                {t('queue.label.clear')}
              </Button>
            }
          >
            <div className="DownloadList DownloadList--finished">
              <ListHeader finished />
              {finished.map((el) => (
                <DownloadItem
                  key={`${el.params.appName}-${el.endTime}`}
                  element={el}
                  handleClearItem={(appName) =>
                    saveFinished(
                      finished.filter((e) => e.params.appName !== appName)
                    )
                  }
                />
              ))}
            </div>
          </SettingsCard>
        )}
      </div>
    </div>
  )
}
