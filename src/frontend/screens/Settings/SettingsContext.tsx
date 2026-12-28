import React from 'react'
import type { WineInstallation } from 'common/types'

import { SettingsContextType } from 'frontend/types'

export const defaultWineVersion: WineInstallation = {
  bin: '/usr/bin/wine',
  name: 'Wine Default',
  type: 'wine'
}

const initialContext: SettingsContextType = {
  getSetting: (key, fallback) => fallback,
  setSetting: () => null,
  config: {},
  isDefault: true,
  appName: 'default',
  runner: 'legendary',
  gameInfo: undefined,
  isMacNative: false,
  isLinuxNative: false
}

export default React.createContext(initialContext)
