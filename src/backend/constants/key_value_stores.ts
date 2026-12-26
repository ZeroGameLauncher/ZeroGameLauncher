import { TypeCheckedStoreBackend } from '../electron_store'

export const configStore = new TypeCheckedStoreBackend('configStore', {
  cwd: 'settings'
})

export const tsStore = new TypeCheckedStoreBackend('timestampStore', {
  cwd: 'settings',
  name: 'timestamp'
})

export const importExportRollbackStore = new TypeCheckedStoreBackend(
  'importExportRollbackStore',
  {
    cwd: 'settings',
    name: 'import-export-rollback'
  }
)
