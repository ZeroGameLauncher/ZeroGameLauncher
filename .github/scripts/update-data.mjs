// Writes the lists that Zero loads at startup: the newest versions of the tools
// for Windows games, and which games refuse to run on a Mac.
// Usage: update-data.mjs <folder>
import { createHash } from 'crypto'
import { writeFileSync } from 'fs'

const TOOLS = {
  'ge-proton': 'GloriousEggroll/proton-ge-custom',
  'wine-ge': 'GloriousEggroll/wine-ge-custom',
  'game-porting-toolkit': 'Gcenx/game-porting-toolkit',
  'wine-crossover': 'Heroic-Games-Launcher/wine-crossover',
  'wine-staging': 'Gcenx/macOS_Wine_builds',
  'proton-sarek': 'pythonlover02/Proton-Sarek',
  'proton-cachyos': 'CachyOS/proton-cachyos',
  dxmt: '3Shain/dxmt',
  dxvk: 'doitsujin/dxvk',
  vkd3d: 'Heroic-Games-Launcher/vkd3d-proton',
  'dxvk-mac': 'Gcenx/DXVK-macOS'
}
const RAW = 'https://raw.githubusercontent.com'
const { GH_TOKEN } = process.env
const [folder] = process.argv.slice(2)

// An error stops everything, so the lists of the day before stay
async function load(url, headers) {
  const response = await fetch(url, { headers })
  if (!response.ok) throw new Error(`${response.status} for ${url}`)
  return response.text()
}
const md5 = (text) => createHash('md5').update(text).digest('hex')

const data = {}
for (const [name, repo] of Object.entries(TOOLS)) {
  const release = await load(
    `https://api.github.com/repos/${repo}/releases/latest`,
    GH_TOKEN && { Authorization: `Bearer ${GH_TOKEN}` }
  )
  const { tag_name: tag, published_at } = JSON.parse(release)
  data[name] = { tag, published_at }
}

// The list is about Linux. What works there with these two does not on a Mac.
const linux = await load(
  `${RAW}/AreWeAntiCheatYet/AreWeAntiCheatYet/HEAD/games.json`
)
const games = JSON.parse(linux).map((game) => {
  const { url, name, status, anticheats = [], storeIds, dateChanged } = game
  const isBlocked =
    anticheats.includes('Easy Anti-Cheat') || anticheats.includes('BattlEye')
  const isKnown = status === 'Denied' || status === 'Broken'
  return {
    url,
    name,
    status: isKnown ? status : isBlocked ? 'Denied' : 'Unknown',
    anticheats,
    notes: [],
    updates: [],
    storeIds,
    dateChanged
  }
})
const mac = JSON.stringify(games)

const fixes = await load(
  `${RAW}/Heroic-Games-Launcher/known-fixes/main/known_fixes.json`
)
data.anticheatFiles = { shaMac: md5(mac), shaLinux: md5(linux) }
data.knownFixesSha = md5(fixes)

writeFileSync(`${folder}/mac-anticheat.json`, mac)
writeFileSync(`${folder}/release-data.json`, JSON.stringify(data, null, 2))
