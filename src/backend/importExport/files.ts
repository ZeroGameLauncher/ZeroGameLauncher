import type { Runner } from 'common/types'
import {
  gogConfigPath,
  gogInstalledConfigPath,
  gogdlAuthConfig
} from 'backend/storeManagers/gog/constants'
import { libraryStore as gogLibrary } from 'backend/storeManagers/gog/electronStores'
import {
  butlerDbPath,
  itchioStoreConfigPath
} from 'backend/storeManagers/itchio/constants'
import { libraryStore as itchioLibrary } from 'backend/storeManagers/itchio/electronStores'
import {
  legendaryInstalled,
  legendaryMetadata,
  legendaryUserInfo,
  thirdPartyInstalled
} from 'backend/storeManagers/legendary/constants'
import { libraryStore as legendaryLibrary } from 'backend/storeManagers/legendary/electronStores'
import {
  nileInstalled,
  nileLibrary as nileLibraryFile,
  nileUserData
} from 'backend/storeManagers/nile/constants'
import { libraryStore as nileLibrary } from 'backend/storeManagers/nile/electronStores'
import {
  libraryStore as zoomLibrary,
  tokenPath,
  zoomConfigPath
} from 'backend/storeManagers/zoom/electronStores'
import { BACKUP_PATHS } from './constants'

const { credentials, libraryCache } = BACKUP_PATHS

type BackupFile = [source: string, destInZip: string]

interface StoreFiles {
  /** The first one only exists after a login */
  credentials: BackupFile[]
  /** Folders end with a slash in the backup */
  libraryCache: BackupFile[]
  installed?: [
    ...BackupFile,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getList: (data: any) => unknown[] | undefined
  ]
}

/** What a backup has of the stores. The others keep nothing of their own. */
export const STORE_FILES: Partial<Record<Runner, StoreFiles>> = {
  legendary: {
    credentials: [[legendaryUserInfo, credentials.legendaryUser]],
    libraryCache: [
      [legendaryLibrary.path, libraryCache.legendaryLibrary],
      [thirdPartyInstalled, libraryCache.legendaryThirdParty],
      [legendaryMetadata, libraryCache.legendaryMetadataDir]
    ],
    installed: [
      legendaryInstalled,
      libraryCache.legendaryInstalled,
      Object.keys
    ]
  },
  gog: {
    credentials: [
      [gogConfigPath, credentials.gogConfig],
      // gogdl reads the tokens from it
      [gogdlAuthConfig, credentials.gogAuth]
    ],
    libraryCache: [[gogLibrary.path, libraryCache.gogLibrary]],
    installed: [
      gogInstalledConfigPath,
      libraryCache.gogInstalled,
      (data) => data.installed
    ]
  },
  nile: {
    credentials: [[nileUserData, credentials.nileUser]],
    libraryCache: [
      [nileLibrary.path, libraryCache.nileLibrary],
      [nileLibraryFile, libraryCache.nileLibraryFile]
    ],
    installed: [nileInstalled, libraryCache.nileInstalled, (data) => data]
  },
  zoom: {
    credentials: [
      [zoomConfigPath, credentials.zoomConfig],
      [tokenPath, credentials.zoomToken]
    ],
    libraryCache: [[zoomLibrary.path, libraryCache.zoomLibrary]]
  },
  itchio: {
    credentials: [
      [itchioStoreConfigPath, credentials.itchioConfig],
      // The API token is in the database of butlerd
      [butlerDbPath, credentials.itchioButlerDb]
    ],
    libraryCache: [],
    // Also the list of owned games
    installed: [
      itchioLibrary.path,
      libraryCache.itchioLibrary,
      (data) =>
        data.library?.filter(
          (game?: { is_installed?: boolean }) => game?.is_installed
        )
    ]
  }
}
