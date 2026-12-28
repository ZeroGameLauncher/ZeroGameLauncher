import { TypeCheckedStoreBackend } from '../electron_store'

export const configStore = new TypeCheckedStoreBackend('configStore')

export const tsStore = new TypeCheckedStoreBackend('timestampStore')

export const importExportRollbackStore = new TypeCheckedStoreBackend(
  'importExportRollbackStore'
)
