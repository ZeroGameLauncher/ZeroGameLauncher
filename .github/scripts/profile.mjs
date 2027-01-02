// Shows where the packaged app spends its time with a large library.
// Usage: node profile.mjs <app folder>
import { spawn, execSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = join(process.env.RUNNER_TEMP, 'profile', 'Zero')
cpSync(resolve(process.argv[2]), root, { recursive: true })
const data = join(root, 'data')
for (const dir of ['stores/sideload_apps', 'settings'])
  mkdirSync(join(data, dir), { recursive: true })
copyFileSync('src/frontend/assets/fallback_card.png', join(root, 'cover.jpg'))
const cover = pathToFileURL(join(root, 'cover.jpg')).href
const games = Array.from({ length: 1500 }, (_, n) => ({
  runner: 'sideload',
  app_name: `game-${n}`,
  title: `Game number ${n}`,
  install: {
    executable: join(root, 'Zero.exe'),
    platform: 'Windows',
    is_dlc: false
  },
  art_cover: `${cover}?game=${n}`,
  art_square: `${cover}?game=${n}`,
  is_installed: true,
  canRunOffline: true
}))
writeFileSync(
  join(data, 'stores', 'sideload_apps', 'library.json'),
  JSON.stringify({ games })
)
writeFileSync(join(data, 'settings', 'config.json'), '{"skipVcRuntime": true}')
// The timeline comes from the log, which is off by default
writeFileSync(
  join(data, 'config.json'),
  '{"version":"v0","defaultSettings":{"disableLogs":false}}'
)

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const start = Date.now()
const seconds = () => ((Date.now() - start) / 1000).toFixed(1)
const note = (title, lines) =>
  console.log(
    `::notice::${[title, ...lines].join('\n').replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`
  )

async function connect(port, pick) {
  for (;;) {
    try {
      const targets = await (
        await fetch(`http://127.0.0.1:${port}/json`)
      ).json()
      const target = targets.find(pick)
      if (target) {
        const socket = new WebSocket(target.webSocketDebuggerUrl)
        await new Promise(
          (done, fail) => ((socket.onopen = done), (socket.onerror = fail))
        )
        const waiting = new Map()
        let id = 0
        socket.onmessage = ({ data }) => {
          const message = JSON.parse(data)
          waiting.get(message.id)?.(message.result)
          waiting.delete(message.id)
        }
        return (method, params = {}) =>
          new Promise((done) => {
            waiting.set(++id, done)
            socket.send(JSON.stringify({ id, method, params }))
          })
      }
    } catch {
      /* not started yet */
    }
    await sleep(20)
  }
}

function summarize({ nodes, samples, timeDeltas }) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const parent = new Map()
  for (const node of nodes)
    for (const child of node.children ?? []) parent.set(child, node.id)
  const self = new Map()
  samples.forEach((id, i) =>
    self.set(id, (self.get(id) ?? 0) + timeDeltas[i] / 1000)
  )
  const own = {},
    total = {}
  const label = ({
    callFrame: { functionName, url, lineNumber, columnNumber }
  }) =>
    `${functionName || '(anonymous)'} ${url.split('/').pop()}:${lineNumber + 1}:${columnNumber}`
  let busy = 0
  for (const [id, ms] of self) {
    const name = label(byId.get(id))
    if (/^\((idle|program|root)\)/.test(name)) continue
    busy += ms
    own[name] = (own[name] ?? 0) + ms
    const seen = new Set()
    for (let at = id; at !== undefined; at = parent.get(at)) {
      const key = label(byId.get(at))
      if (!seen.has(key)) total[key] = (total[key] ?? 0) + ms
      seen.add(key)
    }
  }
  const top = (list, count) =>
    Object.entries(list)
      .sort((a, b) => b[1] - a[1])
      .slice(0, count)
      .map(([name, ms]) => `${ms.toFixed(0).padStart(6)} ms  ${name}`)
  return [
    `busy ${busy.toFixed(0)} ms`,
    '-- own time',
    ...top(own, 22),
    '-- including calls',
    ...top(total, 45)
  ]
}

const app = spawn(
  join(root, 'Zero.exe'),
  ['--inspect-brk=9335', '--remote-debugging-port=9336'],
  { stdio: 'ignore' }
)
const backend = await connect(9335, () => true)
await backend('Profiler.enable')
await backend('Profiler.setSamplingInterval', { interval: 1000 })
await backend('Profiler.start')
await backend('Runtime.runIfWaitingForDebugger')
const page = await connect(
  9336,
  ({ type, url }) => type === 'page' && url.includes('index.html')
)
const times = [`interface process found after ${seconds()} s`]
await page('Profiler.enable')
await page('Profiler.setSamplingInterval', { interval: 1000 })
await page('Profiler.start')
const evaluate = async (expression) =>
  (
    await page('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    })
  )?.result?.value
while (
  !(await evaluate("document.querySelectorAll('.gameCard > a').length")) &&
  Date.now() - start < 60000
)
  await sleep(50)
times.push(`first cards after ${seconds()} s`)
await sleep(8000)
const stop = async (name, session) =>
  note(`profile ${name}`, summarize((await session('Profiler.stop')).profile))
await stop('backend, start', backend)
await stop('interface, start', page)
await backend('Profiler.start')
await page('Profiler.start')
const before = Date.now()
await evaluate(
  '(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { document.body.scrollTo(0, y); await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 60))) } })()'
)
times.push(`scrolled in ${((Date.now() - before) / 1000).toFixed(1)} s`)
await stop('backend, scrolling', backend)
await stop('interface, scrolling', page)
const log = readFileSync(join(root, 'tools', 'logs', 'zero.log'), 'utf8').split(
  /\r?\n/
)
note('timeline', [
  ...times,
  ...log
    .filter((line) => /^\(/.test(line))
    .slice(0, 45)
    .map((line) => line.slice(0, 150))
])
execSync(`taskkill /pid ${app.pid} /t /f`, { stdio: 'ignore' })
process.exit(0)
