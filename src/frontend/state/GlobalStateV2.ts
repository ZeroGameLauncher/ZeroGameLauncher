import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

import type { GetLogFileArgs } from 'backend/logger/formatter'
import type { GameInfo } from 'common/types'
import { notify } from 'frontend/helpers'
import { gameOverridesStore } from 'frontend/helpers/electronStores'
import { t } from 'i18next'

type GameOverride = NonNullable<GameInfo['overrides']>

interface GlobalStateV2 {
  uploadLogFileProps:
    | false
    | {
        logFileArgs: GetLogFileArgs
        name: string
      }
  setUploadLogFileProps: (props: GlobalStateV2['uploadLogFileProps']) => void

  settingsModalProps:
    | { isOpen: false }
    | {
        isOpen: true
        gameInfo: GameInfo
        // Tab to open on
        tab?: string
      }
  openGameSettingsModal: (gameInfo: GameInfo, tab?: string) => void
  closeSettingsModal: () => void

  showUploadedLogFileList: boolean

  refreshingWineVersions: boolean
  refreshWineVersions: (fetch: boolean) => void

  gameOverrides: Record<string, GameOverride>
  setGameOverrides: (overrides: Record<string, GameOverride>) => void
}

const useGlobalStateRaw = create<GlobalStateV2>()((set) => ({
  uploadLogFileProps: false,
  setUploadLogFileProps: (uploadLogFileProps) => set({ uploadLogFileProps }),

  settingsModalProps: { isOpen: false },
  openGameSettingsModal: (gameInfo, tab) =>
    set({ settingsModalProps: { isOpen: true, gameInfo, tab } }),
  closeSettingsModal: () => set({ settingsModalProps: { isOpen: false } }),

  showUploadedLogFileList: false,

  gameOverrides: gameOverridesStore.get('overrides', {}),
  setGameOverrides: (gameOverrides) => set({ gameOverrides }),

  refreshingWineVersions: false,
  refreshWineVersions: (fetch) => {
    window.api.logInfo('Refreshing wine downloader releases')
    set({ refreshingWineVersions: true })
    window.api
      .refreshWineVersionInfo(fetch)
      .catch(() => {
        window.api.logError('Sync with upstream releases failed')

        notify({
          title: 'Wine-Manager',
          body: t('notify.refresh.error')
        })
      })
      .finally(() => set({ refreshingWineVersions: false }))
  }
}))

/** Picks fields. Only a change of one of them renders the component again. */
const useKeys = <Keys extends (keyof GlobalStateV2)[]>(...keys: Keys) =>
  useGlobalStateRaw(
    useShallow(
      (state: GlobalStateV2) =>
        Object.fromEntries(keys.map((key) => [key, state[key]])) as Pick<
          GlobalStateV2,
          Keys[number]
        >
    )
  )

export default {
  keys: useKeys,
  setState: useGlobalStateRaw.setState,
  getState: useGlobalStateRaw.getState
}
