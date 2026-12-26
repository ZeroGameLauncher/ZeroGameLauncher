import { existsSync } from 'graceful-fs'
import { addHandler } from 'backend/ipc'
import { importExportRollbackStore } from 'backend/constants/key_value_stores'
import { handleExit } from 'backend/utils'
import { userHome } from 'backend/constants/paths'
import { exportBackup } from './export'
import { discoverBackups } from './discover'
import { findHeroic, importHeroic } from './heroic'
import { validateBackup } from './validate'
import {
  applyBackup,
  getWineImportProgressSnapshot,
  rollbackLastImport
} from './apply'

addHandler('getHomeDir', () => userHome)

addHandler('listBackups', () => discoverBackups())

addHandler('getWineImportProgress', () => getWineImportProgressSnapshot())

addHandler('exportBackup', (_e, options) => exportBackup(options))

addHandler('validateBackup', (_e, sourcePath) => validateBackup(sourcePath))

addHandler('applyBackup', (_e, options) => applyBackup(options))

addHandler('getRollbackSnapshot', () => {
  const snapshot = importExportRollbackStore.get_nodefault('lastSnapshot')
  return snapshot && existsSync(snapshot.archivePath) ? snapshot : null
})

addHandler('rollbackBackup', () => rollbackLastImport())

addHandler('findHeroic', (_e, isStart) => findHeroic(isStart))

addHandler('importHeroic', (_e, folder) => importHeroic(folder))

addHandler('restartApp', async () => handleExit({}))
