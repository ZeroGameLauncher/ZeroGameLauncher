// Zero does not work with other shells, like fish
const shells: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'powershell.exe',
  darwin: '/bin/zsh'
}

export const execOptions = {
  // Enough for big installations, even on really slow internet
  maxBuffer: 25 * 1024 * 1024,
  shell: shells[process.platform] ?? '/bin/bash'
}
