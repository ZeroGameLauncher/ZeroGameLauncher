/**
 * Types for the itch.io store integration.
 *
 * Field-naming convention:
 *   - butlerd JSON-RPC payloads use camelCase (apiKey, displayName,
 *     installFolder, caveId, ...). Types describing wire shapes, anything
 *     a butlerd call directly produces or consumes, therefore use
 *     camelCase.
 *   - Zero's own `GameInfo` / `InstalledInfo` shapes use snake_case
 *     (app_name, install_path, install_size).
 *
 * Reference: https://docs.itch.ovh/butlerd/master/
 */

import type { InstallInfo } from 'common/types'

// itch.io upload platforms exposed by butlerd. Lower-case in the wire format.
type ItchioInstallPlatform = 'windows' | 'linux' | 'osx'

// Where a library entry came from. Owned keys are games with a materialized
// download key, bundles are owned but not claimed yet, collections are the
// user's own lists (which may contain games they don't own).
export type ItchioGameSource = 'owned' | 'bundle' | 'collection'

// Whether Zero can install the game: owned (key or bundle), free (no payment
// needed) or unowned (paid and not owned).
export type ItchioGameStatus = 'owned' | 'free' | 'unowned'

export interface ItchioUserData {
  username: string
}

export const ITCHIO_OAUTH_REDIRECT_URI = 'itch://oauth-callback'

export interface ItchioOAuthLoginData {
  url: string
}

export interface ItchioOAuthCodeData {
  code: string
  state: string
}

export interface ItchioRegisterData {
  apiKey: string
}

interface ItchioGameUser {
  username: string
  displayName?: string
}

export type ItchioGameClassification =
  | 'game'
  | 'tool'
  | 'assets'
  | 'game_mod'
  | 'physical_game'
  | 'soundtrack'
  | 'other'
  | 'comic'
  | 'book'

export interface ItchioGame {
  id: number
  title: string
  url: string
  shortText?: string
  coverUrl?: string
  stillCoverUrl?: string
  classification?: ItchioGameClassification
  user: ItchioGameUser
  // butlerd reports platform support as a map keyed by 'windows' | 'linux'
  // | 'osx'. Values can be booleans or arch strings ("all", "x64"); we
  // treat any truthy value as supported.
  platforms?: Partial<Record<ItchioInstallPlatform, unknown>>
  // Price in cents; `canBeBought` is true when payments are accepted.
  minPrice?: number
  canBeBought?: boolean
}

export interface ItchioUpload {
  size: number
  channelName?: string
  platforms: Partial<Record<ItchioInstallPlatform, boolean>>
}

export interface ItchioGameInteraction {
  secondsRun: number
}

export interface ItchioGameInteractionResult {
  interaction?: ItchioGameInteraction
  stale?: boolean
}

export interface ItchioInstallInfo extends InstallInfo {
  game: InstallInfo['game'] & { id: number }
  upload: ItchioUpload
}
