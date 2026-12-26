// Runs the packaged app the way a user would, from a folder that was "moved".
// For Linux and macOS. Usage: node test-portable-unix.mjs <tar.gz>
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const packed = process.argv[2]
const isMac = process.platform === 'darwin'
const root = join(realpathSync(tmpdir()), 'moved here (1)', 'Zero')
const data = join(root, 'data')
const zero = join(root, isMac ? 'Zero.app/Contents/MacOS/Zero' : 'Zero')

// Annotations are readable on the run page without opening the log. They hold
// about 4000 characters.
const note = (kind, text) =>
  console.log(
    `::${kind}::${text.slice(-3800).replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')}`
  )

/** Every process of this copy, with its command line */
function processes(type = '') {
  if (isMac) {
    const list = execFileSync('ps', ['-axwwo', 'pid=,args='], {
      encoding: 'utf-8'
    })
    return [...list.matchAll(/^ *(\d+) (.*)$/gm)]
      .map(([, pid, command]) => ({ pid: Number(pid), command }))
      .filter(({ command }) => command.startsWith(root))
      .filter(({ command }) => command.includes(type))
  }
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .flatMap((pid) => {
      try {
        if (!readlinkSync(`/proc/${pid}/exe`).startsWith(root)) return []
        const command = readFileSync(`/proc/${pid}/cmdline`, 'utf-8')
        return [{ pid: Number(pid), command: command.replaceAll('\0', ' ') }]
      } catch {
        return []
      }
    })
    .filter(({ command }) => command.includes(type))
}
function killAll() {
  for (const { pid } of processes()) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // It ended together with another one
    }
  }
}
const renderers = () => processes('--type=renderer').length

function fail(text) {
  const running = processes().map(({ command }) => command.slice(0, 300))
  note('error', `${text}\nrunning:\n${running.join('\n')}`)
  const logs = join(root, 'tools', 'logs')
  if (existsSync(logs)) {
    for (const name of readdirSync(logs, { recursive: true })) {
      if (!name.endsWith('.log')) continue
      const lines = readFileSync(join(logs, name), 'utf-8').split('\n')
      const end = lines.slice(-45).map((line) => line.slice(0, 200))
      note('warning', `${name}\n${end.join('\n')}`)
    }
  }
  const ports = output.match(/.*devtools.*/gi) ?? []
  note('warning', `output:\n${output.slice(-3000)}\n${ports.join('\n')}`)
  killAll()
  process.exit(1)
}
process.on('uncaughtException', (error) => fail(String(error.stack)))

async function waitFor(seconds, what, condition) {
  const end = Date.now() + seconds * 1000
  while (Date.now() < end) {
    if (await condition()) return
    await sleep(300)
  }
  fail(what)
}

let output = ''
function start(...args) {
  const child = spawn(zero, args, { cwd: '/' })
  child.stdout.on('data', (text) => (output += text))
  child.stderr.on('data', (text) => (output += text))
  return child
}

let port = 9333
/** Runs code inside the interface, like a click would */
async function inInterface(expression) {
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const page = pages.find(({ type }) => type === 'page')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })
  const answer = new Promise((resolve) => (socket.onmessage = resolve))
  socket.send(
    JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true }
    })
  )
  const message = await Promise.race([answer, sleep(10_000)])
  socket.close()
  return message && JSON.parse(message.data).result?.result?.value
}
async function showsGames(what) {
  let shown
  const end = Date.now() + 60_000
  while (Date.now() < end) {
    shown = await inInterface(
      "document.querySelector('.gameCard') ? true : document.body.innerHTML"
    ).catch(String)
    if (shown === true) return
    await sleep(300)
  }
  fail(`the interface shows no games: ${what}\n${String(shown).slice(0, 1500)}`)
}

async function stop() {
  killAll()
  await waitFor(20, 'Zero could not be stopped', () => !processes().length)
}

mkdirSync(root, { recursive: true })
execFileSync('tar', ['-xf', packed, '-C', root])
const parts = `${isMac ? 'Zero.app' : 'Zero'},zero_files`
if (readdirSync(root).join() !== parts) {
  fail(`Not only ${parts}: ${readdirSync(root)}`)
}
const size = execFileSync('du', ['-sm', root], { encoding: 'utf-8' })
note('notice', `${size.split('\t')[0]} MB unpacked`)

// A game without Wine, stored with the path of a folder that is gone
const game = join(root, 'Games', 'my game (test)')
const marker = join(game, 'marker.txt')
mkdirSync(game, { recursive: true })
mkdirSync(join(data, 'heroic', 'sideload_apps'), { recursive: true })
mkdirSync(join(data, 'heroic', 'store'), { recursive: true })
writeFileSync(
  join(game, 'start game.sh'),
  `#!/bin/sh
cd "$(dirname "$0")"
ps -eo args | grep -c '[-]-type=renderer' >> marker.txt
sleep 3
`
)
writeFileSync(join(data, 'location.txt'), '/old place/Zero')
writeFileSync(
  join(data, 'heroic', 'sideload_apps', 'library.json'),
  JSON.stringify({
    games: [
      {
        runner: 'sideload',
        app_name: 'ci-sh',
        title: 'CI sh',
        install: {
          executable: '/old place/Zero/Games/my game (test)/start game.sh',
          platform: isMac ? 'Mac' : 'linux',
          is_dlc: false
        },
        art_cover: '',
        art_square: '',
        is_installed: true,
        canRunOffline: true
      }
    ]
  })
)
// What a crash on another computer leaves behind
symlinkSync('another-computer-1', join(data, 'heroic', 'SingletonLock'))
symlinkSync('another-computer-1', join(data, 'SingletonLock'))
/** Every start adds a line with the number of interface processes */
const starts = () =>
  existsSync(marker) ? readFileSync(marker, 'utf-8').trim().split('\n') : []

// 1. Launch without interface: works after a move, then exits by itself
start('--no-gui', 'heroic://launch?appName=ci-sh&runner=sideload')
// Rosetta first translates the whole program
const patience = isMac && process.env.BUILD_ARCH === 'x64' ? 300 : 90
await waitFor(patience, 'the game did not start', () => starts().length === 1)
await waitFor(
  180,
  'Zero did not exit after the game',
  () => !processes().length
)
note('notice', 'ok  a game starts after the folder moved')

// 2. Interface, with the programs for the stores
start(`--remote-debugging-port=${port}`)
await showsGames('first start')
const sandbox = processes().some(({ command }) =>
  command.includes('--no-sandbox')
)
note(
  'notice',
  `ok  interface runs, sandbox: ${sandbox ? 'not allowed here' : 'on'}`
)
const tools = join(
  root,
  isMac ? 'Zero.app/Contents/Resources' : 'zero_files/resources',
  'app.asar.unpacked/build/bin',
  process.env.BUILD_ARCH ?? process.arch,
  process.platform
)
const names = ['legendary', 'gogdl', 'nile', 'comet', 'aurelia', 'butler']
for (const name of names) {
  const flag = name === 'butler' ? '-V' : '--version'
  try {
    const text = execFileSync(join(tools, name), [flag], {
      encoding: 'utf-8',
      env: { ...process.env, XDG_CACHE_HOME: join(tmpdir(), 'cache') }
    })
    note('notice', `ok  ${name}: ${text.trim().split('\n')[0]}`)
  } catch (error) {
    // Some of them need a newer system than Zero does
    if (!/GLIBC_/.test(error.message)) throw error
    note('notice', `${name} needs a newer system than this one`)
  }
}

// The login of a store page belongs to the user, unlike the caches of Zero
await inInterface(
  `document.body.insertAdjacentHTML('beforeend', '<webview partition="persist:ci" src="data:text/html,ok"></webview>')`
)
await waitFor(20, 'a store page does not use the data folder', () =>
  existsSync(join(data, 'browser/Partitions/ci'))
)
note('notice', 'ok  store pages keep their logins in the data folder')

// 3. Minimizing ends the interface, opening Zero brings it back
await inInterface('window.api.minimizeWindow()')
await waitFor(25, 'the minimized interface kept running', () => !renderers())
start()
await showsGames('after minimizing')
note('notice', 'ok  interface unloads while minimized and comes back')

// 4. Play button: the interface ends before the game and returns after it
await inInterface(
  "void window.api.launch({ appName: 'ci-sh', runner: 'sideload' })"
)
await waitFor(
  60,
  'the play button did not start the game',
  () => starts().length === 2
)
if (starts()[1] !== '0') fail('the interface runs next to the game')
await waitFor(30, 'the interface did not come back', () => renderers() > 0)
await showsGames('after the game')
note('notice', 'ok  interface ends before the game and comes back after it')

// 5. A downloaded version is put in place, but not while Zero runs
const temporary = join(root, 'zero_update')
const ready = join(temporary, 'ready')
mkdirSync(ready, { recursive: true })
execFileSync('tar', ['-xf', packed, '-C', ready])
const mark = isMac ? 'Zero.app/updated.txt' : 'zero_files/updated.txt'
writeFileSync(join(ready, mark), '')
const updated = join(root, mark)
if (isMac) {
  // Zero has to find the new version when it starts
  await stop()
  start(`--remote-debugging-port=${port}`)
  await showsGames('before the update')
  await inInterface('window.api.installAppUpdate()')
} else {
  start()
  await sleep(4000)
  if (existsSync(updated)) fail('the update did not wait for Zero to end')
  // The one that is killed below may hold on to its port for a moment
  port++
  start('--update', `--remote-debugging-port=${port}`)
  await sleep(1500)
  killAll()
}
await waitFor(30, 'the update was not put in place', () => existsSync(updated))
if (isMac) {
  await waitFor(60, 'Zero does not start after it', () => renderers() > 0)
} else {
  await showsGames('after the update')
}
await waitFor(
  20,
  'the old version was not removed',
  () => !existsSync(temporary)
)
await stop()
note('notice', 'ok  an update waits for Zero to end and keeps the data')

// 6. The popup for the data of an installed Heroic
const installed = isMac
  ? join(homedir(), 'Library/Application Support/heroic')
  : join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'heroic')
const heroicFile = (name, content) => {
  mkdirSync(join(installed, name, '..'), { recursive: true })
  writeFileSync(join(installed, name), JSON.stringify(content))
}
heroicFile('store/config.json', {})
heroicFile('sideload_apps/library.json', {
  games: [
    {
      runner: 'sideload',
      app_name: 'ci-imported',
      title: 'CI imported',
      install: {
        executable: join(installed, 'tools/a.sh'),
        platform: isMac ? 'Mac' : 'linux',
        is_dlc: false
      },
      art_cover: '',
      art_square: '',
      is_installed: true,
      canRunOffline: true
    }
  ]
})
const library = join(data, 'stores/sideload_apps/library.json')
start(`--remote-debugging-port=${port}`)
await showsGames('before the import')
const popup = (code) => inInterface(code).catch(() => undefined)
await waitFor(20, 'there is no question about the data of Heroic', () =>
  popup("!!document.querySelector('.heroicImport__folder button')")
)
await popup("document.querySelector('.heroicImport__folder button').click()")
await waitFor(60, 'the data of Heroic was not imported', () =>
  existsSync(library)
    ? readFileSync(library, 'utf-8').includes('ci-imported')
    : false
)
await showsGames('after the import')
// One folder, and only the button which opens it
await waitFor(20, 'nothing says that the import is done', () =>
  popup(
    "document.querySelectorAll('.heroicImport__folder button').length === 1"
  )
)
if (!readFileSync(library, 'utf-8').includes(join(root, 'tools/a.sh'))) {
  fail(`wrong paths after the import: ${readFileSync(library, 'utf-8')}`)
}
if (!existsSync(join(installed, 'store/config.json'))) {
  fail('the import changed Heroic')
}
await stop()
rmSync(installed, { recursive: true })
note('notice', 'ok  the popup imports the data of Heroic')

// 7. The import script, with a made up home folder
const home = join(tmpdir(), 'fake home')
const heroic = isMac ? 'Library/Application Support/heroic' : '.config/heroic'
const store = join(home, heroic, 'store')
mkdirSync(store, { recursive: true })
writeFileSync(
  join(store, 'config.json'),
  JSON.stringify({ icon: `${home}/${heroic}/icons/a.png` })
)
const copy = join(realpathSync(tmpdir()), 'import (1)')
mkdirSync(copy)
mkdirSync(join(copy, isMac ? 'Zero.app' : 'Zero'))
mkdirSync(join(copy, 'zero_files'))
const scriptName = isMac
  ? 'import-from-heroic_macos.command'
  : 'import-from-heroic_linux_macos.sh'
const script = join(copy, 'zero_files', scriptName)
cpSync(join(root, 'zero_files', scriptName), script)
// An ended process stays in the list until this script has noticed its end
await waitFor(
  20,
  'Zero is still in the process list',
  () => spawnSync('pgrep', ['-xi', 'zero']).status === 1
)
execFileSync('sh', [script], {
  env: { ...process.env, HOME: home, XDG_CONFIG_HOME: '' },
  input: '\n'
})
const imported = readFileSync(
  join(copy, 'data/heroic/store/config.json'),
  'utf-8'
)
if (JSON.parse(imported).icon !== join(copy, 'data/heroic/icons/a.png')) {
  fail(`the import wrote wrong paths: ${imported}`)
}
note('notice', 'ok  settings of Heroic are imported')

// 8. A folder that cannot be used gives a message
if (!isMac) {
  const broken = join(tmpdir(), 'broken')
  mkdirSync(broken)
  cpSync(zero, join(broken, 'Zero'))
  writeFileSync(join(broken, 'data'), '')
  const { stderr } = spawnSync(join(broken, 'Zero'), {
    encoding: 'utf-8',
    timeout: 5000
  })
  if (!stderr.includes('cannot use this folder')) fail(`no message: ${stderr}`)
  note('notice', 'ok  a folder that cannot be used gives a message')
}

// The old folder was sorted
if (existsSync(join(data, 'heroic'))) fail('the old folder was not sorted')
for (const file of [
  'stores/sideload_apps/library.json',
  'settings/interface.json',
  'settings/location.txt'
]) {
  if (!existsSync(join(data, file))) fail(`${file} is not at its new place`)
}
const list = (folder) => (existsSync(folder) ? readdirSync(folder) : [])
const browser = join(data, 'browser')
const caches = [...list(data), ...list(browser)].filter((name) =>
  name.endsWith('Cache')
)
if (caches.length) fail(`caches in data: ${caches}`)
note(
  'notice',
  `data: ${list(data)}\nbrowser: ${list(browser)}\ntools: ${list(join(root, 'tools'))}\ntools/electron: ${list(join(root, 'tools/electron'))}`
)

// 9. Nothing written outside the folder
const leaks = [
  '.config',
  '.cache',
  '.local/share',
  '.local/state',
  'Library/Application Support',
  'Library/Caches',
  'Library/Logs',
  '.'
]
  .map((folder) => join(homedir(), folder))
  .filter((folder) => existsSync(folder))
  .flatMap((folder) => readdirSync(folder).map((name) => join(folder, name)))
  .concat(join(homedir(), 'Games'))
  .filter((path) =>
    /\/\.?(heroic|zero|legendary|nile|comet|aurelia|butler|itch|games)[^/]*$/i.test(
      path
    )
  )
  .filter((path) => existsSync(path))
if (leaks.length) fail(`written outside the folder: ${leaks}`)
note('notice', 'ok  nothing written outside the folder')
process.exit(0)
