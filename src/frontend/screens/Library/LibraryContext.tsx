import React from 'react'

import type { LibraryContextType } from 'frontend/types'

/** Where each switch of the library is stored, and what it is at first */
export const SWITCHES = {
  showFavourites: ['show_favorites', false],
  showInstalledOnly: ['show_installed_only', false],
  showUpdatesOnly: ['show_updates_only', false],
  showBundlesOnly: ['show_bundles_only', false],
  showFreeOnly: ['show_free_only', false],
  showItchioSoftwareOnly: ['show_itchio_software_only', false],
  showHidden: ['show_hidden', false],
  showNonAvailable: ['show_non_available', true],
  showAlphabetFilter: ['showAlphabetFilter', true],
  sortDescending: ['sortDescending', false],
  sortInstalled: ['sortInstalled', true]
} as const

export type Switches = Record<keyof typeof SWITCHES, boolean>

// Everything reading it is inside of the library, which provides all of it
export default React.createContext({} as LibraryContextType)
