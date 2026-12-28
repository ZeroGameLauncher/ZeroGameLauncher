import { spawn } from 'child_process'

interface SpawnWrapperReturn {
  stdout: string
  stderr: string
  exitCode: number | null
}

export async function genericSpawnWrapper(
  command: string,
  args: string[] = []
): Promise<SpawnWrapperReturn> {
  // Only console programs are started with this
  const child = spawn(command, args, { windowsHide: true })
  child.stdout.setEncoding('utf-8')
  child.stderr.setEncoding('utf-8')

  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (data: string) => {
    stdout += data
  })
  child.stderr.on('data', (data: string) => {
    stderr += data
  })

  return new Promise<SpawnWrapperReturn>((resolve) => {
    child.on('error', (error) =>
      resolve({
        stdout,
        stderr: `${stderr}${error}`,
        exitCode: null
      })
    )
    child.on('close', (code) =>
      resolve({
        stdout,
        stderr,
        exitCode: code
      })
    )
  })
}
