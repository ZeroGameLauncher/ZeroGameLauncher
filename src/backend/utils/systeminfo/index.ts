import { app } from 'electron'
import os, { type CpuInfo, release, version } from 'os'
import { isSteamDeckGameMode } from 'backend/constants/environment'
import { genericSpawnWrapper } from '../processes'
import { readFile } from 'fs/promises'
import process from 'process'
import { filesize } from 'filesize'
import { commit } from 'common/build'
import { getGpuInfo } from './gpu'
import {
  getButlerVersion,
  getCometVersion,
  getGogdlVersion,
  getLegendaryVersion,
  getNileVersion,
  getAureliaVersion
} from '../helperBinaries'

type SteamDeckInfo =
  | { isDeck: true; model: string; mode: 'game' | 'desktop' }
  | { isDeck: false; model?: undefined }

function getSteamDeckInfo(cpus: CpuInfo[], gpus: GPUInfo[]): SteamDeckInfo {
  if (
    cpus[0]?.model !== 'AMD Custom APU 0405' &&
    cpus[0]?.model !== 'AMD Custom APU 0932'
  )
    return { isDeck: false }

  const primaryGpu = gpus.at(0)
  if (!primaryGpu || primaryGpu.vendorId !== '1002') return { isDeck: false }

  const mode = isSteamDeckGameMode ? 'game' : 'desktop'
  switch (primaryGpu.deviceId) {
    case '163f':
      return { isDeck: true, model: 'LCD', mode }
    case '1435':
      return { isDeck: true, model: 'OLED', mode }
    default:
      return { isDeck: false }
  }
}

async function getMemoryInfo_linux(): Promise<PartialMemoryInfo> {
  const meminfo = await readFile('/proc/meminfo', 'utf-8')

  const valueOf = (key: string) =>
    Number(meminfo.match(new RegExp(`^${key}:\\s*(\\d+) kB`, 'm'))?.[1] ?? 0) *
    1024

  const total = valueOf('MemTotal')
  const available = valueOf('MemAvailable')
  return {
    total,
    used: total > 0 ? total - available : 0
  }
}

const DEFAULT_PAGE_SIZE = 4096
async function getPageSize(): Promise<number> {
  const { stdout } = await genericSpawnWrapper('sysctl', ['-n', 'vm.pagesize'])
  const pageSize = Number(stdout.trim())
  return Number.isNaN(pageSize) ? DEFAULT_PAGE_SIZE : pageSize
}

async function getActiveAndWiredPages(): Promise<{
  activePages: number
  wiredPages: number
}> {
  const { stdout } = await genericSpawnWrapper('vm_stat')
  const match = stdout.match(
    /^Pages active:\s*(\d*)[\s\S]*^Pages wired down:\s*(\d*)/m
  )
  const activePagesString = match?.[1]
  const wiredPagesString = match?.[2]
  if (!activePagesString || !wiredPagesString)
    return { activePages: 0, wiredPages: 0 }
  return {
    activePages: Number(activePagesString),
    wiredPages: Number(wiredPagesString)
  }
}

async function getMemoryInfo_macos(): Promise<PartialMemoryInfo> {
  const total = os.totalmem()

  const pageSize = await getPageSize()
  const { activePages, wiredPages } = await getActiveAndWiredPages()
  const used = activePages * pageSize + wiredPages * pageSize

  return { total, used }
}

function getMemoryInfo_windows(): PartialMemoryInfo {
  const { total, free } = process.getSystemMemoryInfo()
  return {
    total: total * 1024,
    used: (total - free) * 1024
  }
}

type PartialMemoryInfo = Omit<
  SystemInformation['memory'],
  'totalFormatted' | 'usedFormatted'
>

async function getMemoryInfo(): Promise<PartialMemoryInfo> {
  switch (process.platform) {
    case 'linux':
      return getMemoryInfo_linux()
    case 'win32':
      return getMemoryInfo_windows()
    case 'darwin':
      return getMemoryInfo_macos()
    default:
      return { total: 0, used: 0 }
  }
}

async function osInfo_linux(): Promise<{
  name: string
  version?: string
}> {
  let content = ''
  for (const path of ['/run/host/os-release', '/etc/os-release']) {
    content ||= await readFile(path, 'utf-8').catch(() => '')
  }
  if (!content) return { name: 'Unknown Linux Distribution' }

  // see https://www.freedesktop.org/software/systemd/man/os-release.html
  // The spec isn't clear on whether some of these fields can or should include
  // quotes, so we just accept everything and strip them out if they're there
  const valueOf = (key: string) =>
    content
      .match(new RegExp(`^${key}=(.*)`, 'm'))?.[1]
      .replace(/^"(.*)"$/, '$1')

  const name = valueOf('NAME') || valueOf('PRETTY_NAME') || 'Linux'
  const id = valueOf('VERSION_ID')
  const codename = valueOf('VERSION_CODENAME')
  const version =
    valueOf('VERSION') || (id && codename ? `${id} ${codename}` : undefined)
  return { name, ...(version && { version }) }
}

async function getOsInfo(): Promise<{ name: string; version?: string }> {
  switch (process.platform) {
    case 'win32': {
      return { name: `Microsoft ${version()}`, version: release() }
    }
    case 'linux': {
      return osInfo_linux()
    }
    case 'darwin':
      // FIXME: I'd like to return the OS's codename ("Monterey", "Ventura", and
      //        so on) here, but the only way for applications to obtain those
      //        seems to be scraping a license file (https://unix.stackexchange.com/questions/234104/get-osx-codename-from-command-line)
      return { name: 'macOS' }
    default:
      return { name: '' }
  }
}

/**
 * @file Figures out system information (CPU, GPU, memory) and software versions (Zero, Legendary, gogdl, etc.)
 */

export type GPUInfo = {
  // The PCI device ID of the graphics card (hexadecimal)
  deviceId: string
  // The PCI vendor ID of the graphics card (hexadecimal)
  vendorId: string
  // The PCI sub-device ID of the graphics card (hexadecimal)
  subdeviceId?: string
  // The PCI sub-vendor ID of the graphics card (hexadecimal)
  subvendorId?: string
  // If the device has an entry in `pci.ids`, this is its name
  deviceString?: string
  // If the vendor has an entry in `pci.ids`, this is their name
  vendorString?: string
  // On Windows: The version of the GPU driver (formatted as nicely as possible)
  // On Linux:   The driver in use (nvidia/nouveau; amdgpu/radeon/etc.)
  driverVersion?: string
}

export interface SystemInformation {
  CPU: {
    model: string
    cores: number
  }
  memory: {
    used: number
    total: number
    usedFormatted: string
    totalFormatted: string
  }
  GPUs: GPUInfo[]
  OS: {
    platform: string
    name: string
    version: string
  }
  steamDeckInfo: SteamDeckInfo
  isFlatpak: boolean
  isAppImage: boolean
  softwareInUse: {
    appVersion: string
    legendaryVersion: string
    gogdlVersion: string
    cometVersion: string
    nileVersion: string
    aureliaVersion: string
    butlerVersion: string
    electronVersion: string
    chromiumVersion: string
    nodeVersion: string
  }
}

let cachedSystemInfo: Promise<SystemInformation> | null = null

/**
 * Gathers information about various system components
 * @param cache Whether cached information should be returned if possible
 */
export async function getSystemInfo(cache = true): Promise<SystemInformation> {
  if (!cache || !cachedSystemInfo) {
    cachedSystemInfo = readSystemInfo()
    cachedSystemInfo.catch(() => (cachedSystemInfo = null))
  }
  return cachedSystemInfo
}

async function readSystemInfo(): Promise<SystemInformation> {
  const cpus = os.cpus()
  const [
    memory,
    gpus,
    detailedOsInfo,
    legendaryVersion,
    gogdlVersion,
    cometVersion,
    nileVersion,
    aureliaVersion,
    butlerVersion
  ] = await Promise.all([
    getMemoryInfo(),
    getGpuInfo(),
    getOsInfo(),
    getLegendaryVersion(),
    getGogdlVersion(),
    getCometVersion(),
    getNileVersion(),
    getAureliaVersion(),
    getButlerVersion()
  ])
  const deckInfo = getSteamDeckInfo(cpus, gpus)

  return {
    CPU: {
      model: cpus[0].model,
      // FIXME: Technically the user could be on a server with more than one
      //        physical CPU installed, but I'd say that's rather unlikely
      cores: cpus.length
    },
    memory: {
      total: memory.total,
      used: memory.used,
      totalFormatted: filesize(memory.total, { base: 2 }),
      usedFormatted: filesize(memory.used, { base: 2 })
    },
    GPUs: gpus,
    OS: {
      platform: process.platform,
      version: process.getSystemVersion(),
      ...detailedOsInfo
    },
    steamDeckInfo: deckInfo,
    isFlatpak: !!process.env.FLATPAK_ID,
    isAppImage: !!process.env.APPIMAGE,
    softwareInUse: {
      appVersion: app.getVersion(),
      legendaryVersion,
      gogdlVersion,
      cometVersion,
      nileVersion,
      aureliaVersion,
      butlerVersion,
      electronVersion: process.versions.electron,
      chromiumVersion: process.versions.chrome,
      nodeVersion: process.versions.node
    }
  }
}

export async function formatSystemInfo(
  info: SystemInformation
): Promise<string> {
  const isLinux: boolean = process.platform === 'linux'
  return `CPU: ${info.CPU.cores}x ${info.CPU.model}
Memory: ${filesize(info.memory.total)} (used: ${filesize(info.memory.used)})
GPUs:
${info.GPUs.map(
  (gpu, index) => `  GPU ${index}:
    Name: ${gpu.vendorString} ${gpu.deviceString}
    IDs: D=${gpu.deviceId} V=${gpu.vendorId} SD=${gpu.subdeviceId} SV=${gpu.subvendorId}
    Driver: ${gpu.driverVersion}`
).join('\n')}
OS: ${info.OS.name} ${info.OS.version} (${info.OS.platform})

The current system is${info.steamDeckInfo.isDeck ? '' : ' not'} a Steam Deck${
    info.steamDeckInfo.isDeck
      ? ` (model: ${info.steamDeckInfo.model}) in ${info.steamDeckInfo.mode} mode`
      : ''
  }
${
  isLinux
    ? `We are${info.isFlatpak ? '' : ' not'} running inside a Flatpak container
We are${info.isAppImage ? '' : ' not'} running from an AppImage
`
    : ''
}
Software Versions:
  Zero: ${info.softwareInUse.appVersion} ${commit}
  Legendary: ${info.softwareInUse.legendaryVersion}
  gogdl: ${info.softwareInUse.gogdlVersion}
  comet: ${info.softwareInUse.cometVersion}
  Nile: ${info.softwareInUse.nileVersion}
  Aurelia: ${info.softwareInUse.aureliaVersion}
  butler: ${info.softwareInUse.butlerVersion}
  Electron: ${info.softwareInUse.electronVersion}`
}
