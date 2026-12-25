// Downloads the store programs into public/bin, unless they are there already.
// Set NODE_USE_ENV_PROXY=1 to use the proxy from HTTPS_PROXY.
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
    await new Promise((resolve) => setTimeout(resolve, 5000))
    return download(url, attempts - 1)
  }
}

async function extract(url, [folder, ...names]) {
  const zip = await fromBufferPromise(await download(url))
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
  for (const folder of ['x64/win32', ownFolder]) {
    await mkdir(join(FOLDER, folder), { recursive: true })
  }
  await Promise.all([
    ...Object.entries(PROGRAMS).map(async ([name, url]) =>
      writeFile(join(FOLDER, name), await download(url), { mode: 0o755 })
    ),
    ...Object.entries(ARCHIVES).map(([url, names]) => extract(url, names))
  ])
  await writeFile(TAGS, wanted)
}
