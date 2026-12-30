import type { AppSettings } from 'common/types'

export const GlobalConfig = (() => {
  const config: Partial<AppSettings> = {}

  const setConfigValue = (key: keyof AppSettings, value: unknown) => {
    config[key] = value as never
  }

  return {
    setConfigValue,
    get: () => {
      return {
        getSettings: () => config,
        hasSetting: (key: keyof AppSettings) => key in config
      }
    }
  }
})()
