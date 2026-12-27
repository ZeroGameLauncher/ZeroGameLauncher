import CacheStore from 'backend/cache'
import { resolveTxt } from 'dns'
import { promisify } from 'util'
import type { GPUInfo } from '.'
import { app } from 'electron'
import { z } from 'zod'
import { hasExecutable } from '../path'
import { genericSpawnWrapper } from '../processes'

/**
 * Contains helper functions to work with the `pci.ids` file
 * ({@link https://pci-ids.ucw.cz})
 */

const resolveTxtAsync = promisify(resolveTxt)

type DeviceNameCacheKey =
  | `${string}_${string}_${string}_${string}` // DeviceSubID_VendorSubID_DeviceID_VendorID
  | `${string}_${string}` // DeviceID_VendorID
export const deviceNameCache = new CacheStore<string, DeviceNameCacheKey>(
  'pci_ids_device',
  60 * 24 * 7 // 7 days
)
export const vendorNameCache = new CacheStore<string, string>(
  'pci_ids_vendor',
  60 * 24 * 7
)

async function pciIdDnsQuery(pre: string): Promise<string | false> {
  const records: string[][] = await resolveTxtAsync(
    `${pre}.pci.id.ucw.cz`
  ).catch(() => [])
  return records[0]?.[0]?.replace(/^i=/, '') ?? false
}

async function lookupDeviceString(
  vendorId: string,
  deviceId: string,
  subvendorId?: string,
  subdeviceId?: string
): Promise<string | false> {
  async function lookupKey(key: DeviceNameCacheKey): Promise<string | false> {
    const cached = deviceNameCache.get(key)
    if (cached) return cached

    const result = await pciIdDnsQuery(key.replaceAll('_', '.'))
    if (result) deviceNameCache.set(key, result)
    return result
  }

  if (!subvendorId || !subdeviceId) return lookupKey(`${deviceId}_${vendorId}`)

  // If we have a subdevice and subvendor ID, try getting a name with them first
  const resultWithSubIDs = await lookupKey(
    `${subdeviceId}_${subvendorId}_${deviceId}_${vendorId}`
  )
  if (resultWithSubIDs) return resultWithSubIDs

  // If there's no name for this specific subdevice and subvendor ID, try
  // with just the device and vendor ID
  const resultWithoutSubIDs = await lookupKey(`${deviceId}_${vendorId}`)
  // Update the cache entry with subIDs, to avoid re-requesting them all the
  // time
  if (resultWithoutSubIDs)
    deviceNameCache.set(
      `${subdeviceId}_${subvendorId}_${deviceId}_${vendorId}`,
      resultWithoutSubIDs
    )
  return resultWithoutSubIDs
}

async function lookupVendorString(vendorId: string): Promise<string | false> {
  const cached = vendorNameCache.get(vendorId)
  if (cached) return cached

  const result = await pciIdDnsQuery(vendorId.replaceAll('_', '.'))
  if (result) vendorNameCache.set(vendorId, result)
  return result
}

const KNOWN_VENDORS: Record<string, string | undefined> = {
  '10de': 'NVIDIA Corporation',
  '1002': 'Advanced Micro Devices, Inc. [AMD/ATI]',
  '8086': 'Intel Corporation'
}

async function populateDeviceAndVendorName(
  partialGpus: PartialGpuInfo[]
): Promise<GPUInfo[]> {
  const fullGpuInfo: GPUInfo[] = []
  for (const gpu of partialGpus) {
    const vendorId = gpu.vendorId.toLowerCase()
    const deviceId = gpu.deviceId.toLowerCase()
    const subvendorId = gpu.subvendorId?.toLowerCase()
    const subdeviceId = gpu.subdeviceId?.toLowerCase()

    const deviceString = await lookupDeviceString(
      vendorId,
      deviceId,
      subvendorId,
      subdeviceId
    )
    const vendorString = await lookupVendorString(vendorId)
    // The names come from the internet, without it there are only the IDs
    fullGpuInfo.push({
      ...gpu,
      deviceString: deviceString || `Unknown (${deviceId})`,
      vendorString: vendorString || KNOWN_VENDORS[vendorId]
    })
  }
  return fullGpuInfo
}

/**
 * Schema describing the return type of {@link app.getGPUInfo}
 * NOTE: The actual returned value contains a lot more properties that were
 * omitted for clarity here
 */
const GPUInfoSchema = z.object({
  gpuDevice: z.array(
    z.object({
      deviceId: z.number(),
      vendorId: z.number()
    })
  )
})

/**
 * Strategy here: Use Electron's {@link app.getGPUInfo} to get the device and
 * vendor IDs of all GPUs in the system. If possible, use `lspci` to then get
 * the subvendor and subdevice IDs and the current kernel driver in use
 */
async function getGpuInfo_linux(): Promise<PartialGpuInfo[]> {
  const gpus: PartialGpuInfo[] = []

  const gpuInfo = await app.getGPUInfo('basic')
  const verifiedInfo = GPUInfoSchema.parse(gpuInfo)
  const hasLspci = await hasExecutable('lspci')

  for (const gpu of verifiedInfo.gpuDevice) {
    gpus.push({
      // Electron gives us these IDs as numbers, most other use cases need
      // them as hexadecimal strings
      deviceId: gpu.deviceId.toString(16).padStart(4, '0'),
      vendorId: gpu.vendorId.toString(16).padStart(4, '0'),
      ...(hasLspci ? await getLspciInfo(gpu.deviceId, gpu.vendorId) : {})
    })
  }

  return gpus
}

/**
 * Uses `lspci` to find out the device's (1) subvendor id, (2) sub-device id
 * and (3) kernel driver in use
 * @param deviceId The device ID returned by {@link app.getGPUInfo}
 * @param vendorId The vendor ID returned by {@link app.getGPUInfo}
 */
async function getLspciInfo(
  deviceId: number,
  vendorId: number
): Promise<{
  subvendorId?: string
  subdeviceId?: string
  driverVersion?: string
}> {
  const { stdout } = await genericSpawnWrapper('lspci', [
    '-d', // work on the following device:
    `${vendorId.toString(16)}:${deviceId.toString(16)}`,
    '-mm', // machine-readable format
    '-k', // display kernel driver in use
    '-v', // be verbose (actually prints the kernel driver and PCI subsystem IDs)
    '-n' // only output numeric values (we'll get the names ourselves later)
  ])

  /*
  Sample output:
Slot:   04:00.0
Class:  0300
Vendor: 1002
Device: 163f
SVendor:        1002
SDevice:        0123
Rev:    ae
ProgIf: 00
Driver: amdgpu
Module: amdgpu

  */

  const match = stdout.match(
    /^SVendor:\t(.{4})\n^SDevice:\t(.{4})[\S\s]*^Driver:\t(\S*)/m
  )
  if (!match) return {}
  return {
    subvendorId: match[1],
    subdeviceId: match[2],
    driverVersion: match[3]
  }
}

const Win32_VideoController = z.object({
  Name: z.string(),
  AdapterCompatibility: z.string(),
  DriverVersion: z.string(),
  PnPDeviceID: z.string()
})
type VideoController = z.infer<typeof Win32_VideoController>

async function getGpuInfo_windows(): Promise<GPUInfo[]> {
  // Unlike on Linux, Electron's `app.getGPUInfo` seems entirely useless on
  // Windows (returns wrong device & vendor IDs). We instead use WMI to find
  // those values
  const { stdout } = await genericSpawnWrapper('powershell', [
    'Get-CimInstance',
    '-Class',
    'Win32_VideoController',
    '-Property',
    'Name,AdapterCompatibility,DriverVersion,PnPDeviceID',
    '|',
    'Select-Object',
    'Name,AdapterCompatibility,DriverVersion,PnPDeviceID',
    '|',
    'ConvertTo-Json',
    '-Compress'
  ])
  let videoControllers: VideoController[]
  try {
    // This is a single object if the user is using one GPU, or an array if they
    // have multiple
    videoControllers = Win32_VideoController.array().parse(
      [JSON.parse(stdout)].flat()
    )
  } catch {
    return []
  }

  const gpus: GPUInfo[] = []
  for (const gpu of videoControllers) {
    const formattedDriverVersion = getFormattedDriverVersion(
      gpu.DriverVersion,
      gpu.AdapterCompatibility
    )
    const idsMatch = gpu.PnPDeviceID.match(
      /VEN_(.{4})&DEV_(.{4})&SUBSYS_(.{4})(.{4})/
    )
    // These values *are* in hexadecimal format, but they're uppercase for
    // some reason. Everything else expects them to be lowercase, and this
    // is the only time they're uppercase, so convert them here
    const vendorId = idsMatch?.[1]?.toLowerCase()
    const deviceId = idsMatch?.[2]?.toLowerCase()
    const subdeviceId = idsMatch?.[3]?.toLowerCase()
    const subvendorId = idsMatch?.[4]?.toLowerCase()
    if (!deviceId || !vendorId) continue

    gpus.push({
      deviceId,
      vendorId,
      subdeviceId,
      subvendorId,
      deviceString: gpu.Name,
      vendorString: gpu.AdapterCompatibility,
      driverVersion: formattedDriverVersion
    })
  }
  return gpus
}

/**
 * NVIDIA's driver versions are formatted like this: 31.0.15.3713. If we grab
 * the last 5 numbers from that & add a dot after the 3rd one, we get the actual
 * driver version (in this case 537.13).
 * FIXME: AMD's are entirely different from the actual version. Converting them
 *        back would need something like a database of IDs
 */
function getFormattedDriverVersion(version: string, manufacturer: string) {
  if (manufacturer !== 'NVIDIA') return version
  const digits = version.replaceAll('.', '')
  return `${digits.slice(-5, -2)}.${digits.slice(-2)}`
}

type PartialGpuInfo = Omit<GPUInfo, 'deviceString' | 'vendorString'> & {
  deviceId: string
  vendorId: string
}

const SPDisplays = z.object({
  SPDisplaysDataType: z.array(z.object({ sppci_model: z.string() }))
})

/** macOS knows the names, and Apple's own have no PCI IDs */
async function getGpuInfo_macos(): Promise<GPUInfo[]> {
  const { stdout } = await genericSpawnWrapper('system_profiler', [
    'SPDisplaysDataType',
    '-json'
  ])
  try {
    return SPDisplays.parse(JSON.parse(stdout)).SPDisplaysDataType.map(
      ({ sppci_model }) => ({ deviceString: sppci_model })
    )
  } catch {
    return []
  }
}

/**
 * Gathers information about the GPUs in the system. See {@link GPUInfo}
 */
export async function getGpuInfo(): Promise<GPUInfo[]> {
  if (process.platform === 'win32') return getGpuInfo_windows()
  if (process.platform === 'darwin') return getGpuInfo_macos()
  return populateDeviceAndVendorName(await getGpuInfo_linux())
}
