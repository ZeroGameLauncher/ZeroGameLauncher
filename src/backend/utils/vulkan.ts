import { fixAsarPath, publicDir } from 'backend/constants/paths'
import { spawnSync } from 'child_process'
import { join } from 'path'
import semverGte from 'semver/functions/gte'

const vulkanHelperBin = fixAsarPath(
  join(publicDir, 'bin', process.arch, process.platform, 'vulkan-helper')
)

type VulkanVersion = [maj: number, min: number, patch: number]

const answers = new Map<string, string>()

/** What the graphics driver answers stays the same until Zero ends */
function askHelper(question: string): string {
  let answer = answers.get(question)
  if (answer === undefined) {
    const { stdout } = spawnSync(vulkanHelperBin, [question], {
      encoding: 'utf-8'
    })
    // null if the helper could not be started
    answer = stdout?.trim() ?? ''
    answers.set(question, answer)
  }
  return answer
}

/**
 * @returns The version of the installed Vulkan API interface, or `false` if
 * unsupported. <br>
 * Note that this is the interface version, not the version a user's GPU(s)
 * support. For that, see {@link any_gpu_supports_version}
 */
export function get_vulkan_instance_version(): VulkanVersion | false {
  try {
    return JSON.parse(askHelper('instance-version')) as VulkanVersion
  } catch {
    return false
  }
}

export const get_nvngx_path = () => askHelper('nvapi-path')

/**
 * Helper function to detect if any GPU in the system supports a specified Vulkan version
 * @returns The name of first the adapter supporting the target version, or `false` if none do
 */
export function any_gpu_supports_version(
  target_version: VulkanVersion
): string | false {
  try {
    const gpus = JSON.parse(askHelper('physical-versions')) as {
      name: string
      major: number
      minor: number
      patch: number
    }[]
    const gpu = gpus.find(({ major, minor, patch }) =>
      semverGte(`${major}.${minor}.${patch}`, target_version.join('.'))
    )
    return gpu?.name ?? false
  } catch {
    return false
  }
}
