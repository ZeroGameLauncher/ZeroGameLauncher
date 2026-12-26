import { storesPath } from 'backend/constants/paths'
import { join } from 'path'

export const itchioConfigPath = join(storesPath, 'itchio_config')
export const butlerDbPath = join(itchioConfigPath, 'butler.db')
// Mirrors the electron-store created in electronStores.ts (cwd 'stores/itchio_store',
// default store name 'config'). Zero keeps the logged-in profile id here.
export const itchioStoreConfigPath = join(
  storesPath,
  'itchio_store',
  'config.json'
)
