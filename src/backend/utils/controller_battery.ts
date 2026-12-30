import { existsSync, readFileSync, readdirSync } from 'graceful-fs'
import { join } from 'path'
import { hasTypes } from './has_types'

import type { ControllerBattery } from 'common/types'
import { genericSpawnWrapper } from './processes'

const POWER_SUPPLY_PATH = '/sys/class/power_supply'

// sysfs has no "this is a gamepad" flag, so filter the peripherals Zero is
// definitely not going to show a controller battery for
const NON_CONTROLLER_NODE = /headset|headphone|speaker|mouse|keyboard|touchpad/i

const readAttribute = (dir: string, attribute: string) => {
  try {
    return readFileSync(join(dir, attribute), 'utf-8').trim()
  } catch {
    return undefined
  }
}

// "ps-controller-battery-bc:c7:46:42:80:88" -> "ps-controller-battery"
const displayName = (node: string) =>
  node.replace(/(-([0-9a-f]{2}:){5}[0-9a-f]{2})$/i, '')

/** Entries with `scope: System` are the laptop battery, not a controller */
function readLinuxBatteries(): ControllerBattery[] {
  if (!existsSync(POWER_SUPPLY_PATH)) return []

  const batteries: ControllerBattery[] = []

  for (const node of readdirSync(POWER_SUPPLY_PATH)) {
    if (NON_CONTROLLER_NODE.test(node)) continue
    const dir = join(POWER_SUPPLY_PATH, node)

    if (readAttribute(dir, 'scope') !== 'Device') continue
    if (readAttribute(dir, 'type') !== 'Battery') continue
    if (readAttribute(dir, 'present') === '0') continue

    const capacity = Number(readAttribute(dir, 'capacity'))
    if (!Number.isFinite(capacity)) continue

    batteries.push({
      name: displayName(node),
      capacity,
      status: readAttribute(dir, 'status') ?? 'Unknown'
    })
  }

  return batteries
}

// Bluetooth controllers which report a percentage have it as a property of
// their device. Xbox controllers on the wireless adapter only tell XInput one
// of four levels, which is asked for if there is no percentage.
const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$level = '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2'
$connected = '{83DA6326-97A6-4088-9453-A1923F573B29} 15'
$found = @(Get-PnpDevice -Class Bluetooth -PresentOnly |
  Where-Object FriendlyName -Match 'xbox|controller|gamepad|joy-con|8bitdo|dualsense|dualshock|stadia' |
  ForEach-Object {
    $percent = (Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName $level).Data
    $isConnected = (Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName $connected).Data
    if ($null -ne $percent -and $isConnected -ne $false) {
      @{ name = $_.FriendlyName; percent = [int]$percent }
    }
  })
if (!$found.Count) {
  $xinput = Add-Type -PassThru -Namespace Zero -Name XInput -MemberDefinition '
    [DllImport("xinput1_4.dll")]
    public static extern int XInputGetBatteryInformation(int user, byte device, byte[] info);'
  $found = @(foreach ($user in 0..3) {
    $info = [byte[]]::new(2)
    if ($xinput::XInputGetBatteryInformation($user, 0, $info) -eq 0 -and $info[0] -in 2, 3) {
      @{ name = "Xbox controller $($user + 1)"; level = [int]$info[1] }
    }
  })
}
ConvertTo-Json -Compress -InputObject $found
`

interface WindowsBattery {
  name: string
  percent?: number
  level?: number
}

const isBattery = (found: unknown): found is WindowsBattery =>
  hasTypes<WindowsBattery>(found, {
    name: 'string',
    percent: 'number?',
    level: 'number?'
  })

// Empty, low, medium and full
const LEVEL_CAPACITY = [5, 20, 60, 100]

export function parseWindowsBatteries(output: string): ControllerBattery[] {
  let found: unknown[]
  try {
    found = [JSON.parse(output)].flat()
  } catch {
    return []
  }
  return found.filter(isBattery).map(({ name, percent, level = 0 }) => ({
    name,
    capacity: percent ?? LEVEL_CAPACITY[level],
    status: 'Discharging',
    ...(percent === undefined && { approximate: true })
  }))
}

/** Batteries of connected controllers. Not available on macOS. */
export async function getControllerBatteries(): Promise<ControllerBattery[]> {
  if (process.platform === 'linux') return readLinuxBatteries()
  if (process.platform !== 'win32') return []

  const { stdout } = await genericSpawnWrapper('powershell', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    WINDOWS_SCRIPT
  ])
  return parseWindowsBatteries(stdout)
}
