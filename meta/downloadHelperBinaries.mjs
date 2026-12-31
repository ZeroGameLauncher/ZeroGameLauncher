// Downloads the store programs into public/bin, unless they are there already.
// Set NODE_USE_ENV_PROXY=1 to use the proxy from HTTPS_PROXY.
// Set ANY_VERSION=1 to try versions without a known checksum.
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fromBufferPromise } from 'yauzl'

const FOLDER = 'public/bin'
const TAGS = 'public/bin/.release_tags'

const github = (repo, tag, file) =>
  `https://github.com/${repo}/releases/download/${tag}/${file}`

// Versions
const legendary = '0.21.1'
const gogdl = 'v1.4.1'
const nile = 'v1.2.0'
const comet = 'v0.4.1'
const aurelia = 'v0.5.8'
const epicIntegration = 'v0.4'
const butler = '15.32.0'

// The SHA-256 of all downloads of a system, one after the other. After a new
// version above, the error message has the new one.
const CHECKSUMS = {
  'win32 x64':
    'cb339af0b07838b68c981d7ef7cc7d57c8724ae998cc06fa6c7398795cb0454f',
  'win32 arm64':
    '0fbc5c15396680a4f0db3f8394f1edc4f79d26111d0bee23472c2007ff179407',
  'linux x64':
    'b45466dc31f6dc0144cc654cb08c194085a394b9886562539b6ea21dd737d83b',
  'linux arm64':
    'ce78a3bca3ec778c5c9476ca065de409410b71b88b4d54e4fad6f2efc7e004f9',
  'darwin x64':
    '644a43010b429bed43cd9f063be52a647b0e5c780fc5cf464b9c88ffadc808a8',
  'darwin arm64':
    'b133224a1175963f062218cdc613648b79e1815ce21b29fa8e40948bfb29f2b3'
}

// The build for macOS runs on Linux
const platform = process.env.BUILD_PLATFORM ?? process.platform
const arch = process.env.BUILD_ARCH ?? process.arch
const end = platform === 'win32' ? '.exe' : ''
const ownFolder = `${arch}/${platform}`

// The names of legendary, gogdl, nile, comet, aurelia and the butler channel
const NAMES = {
  win32: {
    x64: 'windows_x64 windows_x86_64 windows_x86_64 x86_64-pc-windows-msvc windows_x86_64 windows-amd64',
    // Without an own nile and butler, Windows runs the others as well
    arm64:
      'windows_arm64 windows_arm64 windows_x86_64 aarch64-pc-windows-msvc windows_arm64 windows-amd64'
  },
  linux: {
    x64: 'linux_x64 linux_x86_64 linux_x86_64 x86_64-unknown-linux-gnu linux_x86_64 linux-amd64',
    arm64:
      'linux_arm64 linux_arm64 linux_arm64 aarch64-unknown-linux-gnu linux_arm64 linux-arm64'
  },
  darwin: {
    x64: 'macOS_x64 macos_x86_64 macOS_x86_64 x86_64-apple-darwin macos_x86_64 darwin-amd64',
    arm64:
      'macOS_arm64 macos_arm64 macOS_arm64 aarch64-apple-darwin macos_arm64 darwin-arm64'
  }
}
const names = NAMES[platform][arch].split(' ')

const PROGRAMS = {
  // Games on Linux and macOS use this one and GalaxyCommunication.exe with Wine
  'x64/win32/EpicGamesLauncher.exe': github(
    'BananaWorks07/heroic-epic-integration',
    epicIntegration,
    'EpicGamesLauncher.exe'
  ),
  ...Object.fromEntries(
    [
      ['legendary-gl/legendary', legendary, 'legendary_'],
      ['Heroic-Games-Launcher/heroic-gogdl', gogdl, 'gogdl_'],
      ['imLinguin/nile', nile, 'nile_'],
      ['imLinguin/comet', comet, 'comet-'],
      ['Drackrath/Aurelia', aurelia, 'aurelia_']
    ].map(([repo, tag, start], index) => [
      `${ownFolder}/${start.slice(0, -1)}${end}`,
      github(repo, tag, `${start}${names[index]}${end}`)
    ])
  ),
  ...(platform === 'linux' && {
    [`${ownFolder}/vulkan-helper`]: `https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/raw/v2.22.2/public/bin/${ownFolder}/vulkan-helper`
  })
}

// Zip files, with their folder and the names of the files to take. None: all
// of them.
const ARCHIVES = {
  [github('imLinguin/comet', comet, 'dummy-service.zip')]: [
    'x64/win32',
    'GalaxyCommunication.exe'
  ],
  // Needs the libraries next to it. From https://broth.itch.zone/butler
  [`https://broth.itch.zone/butler/${names[5]}/${butler}/archive/default`]: [
    ownFolder
  ]
}

async function download(url, attempts = 4) {
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`status ${response.status}`)
    return Buffer.from(await response.arrayBuffer())
  } catch (error) {
    if (attempts === 1) throw new Error(`Could not download ${url}: ${error}`)
    console.warn(`Trying again: ${url}, ${error}`)
    await new Promise((resolve) => setTimeout(resolve, 60_000 / attempts))
    return download(url, attempts - 1)
  }
}

async function extract(file, [folder, ...names]) {
  const zip = await fromBufferPromise(file)
  for await (const entry of zip.eachEntry()) {
    const name = entry.fileName
    if (name.endsWith('/') || (names.length && !names.includes(name))) continue
    await pipeline(
      await zip.openReadStreamPromise(entry),
      createWriteStream(join(FOLDER, folder, name), { mode: 0o755 })
    )
  }
}

const wanted = JSON.stringify([PROGRAMS, ARCHIVES])
if ((await readFile(TAGS, 'utf8').catch(() => '')) !== wanted) {
  const programs = Object.keys(PROGRAMS)
  const files = await Promise.all(
    [...Object.values(PROGRAMS), ...Object.keys(ARCHIVES)].map((url) =>
      download(url)
    )
  )
  const hash = createHash('sha256')
  for (const file of files) hash.update(file)
  const checksum = hash.digest('hex')
  if (
    !process.env.ANY_VERSION &&
    checksum !== CHECKSUMS[`${platform} ${arch}`]
  ) {
    throw new Error(`Unknown store programs, their checksum is ${checksum}`)
  }

  for (const folder of ['x64/win32', ownFolder]) {
    await mkdir(join(FOLDER, folder), { recursive: true })
  }
  await Promise.all([
    ...programs.map((name, index) =>
      writeFile(join(FOLDER, name), files[index], { mode: 0o755 })
    ),
    ...Object.values(ARCHIVES).map((names, index) =>
      extract(files[programs.length + index], names)
    )
  ])
  await writeFile(TAGS, wanted)
}
