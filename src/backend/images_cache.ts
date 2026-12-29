import { wait } from 'backend/utils/with_timeout'
import {
  existsSync,
  createWriteStream,
  mkdirSync,
  statSync,
  rmSync
} from 'graceful-fs'
import { createHash } from 'crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'fs/promises'
import { pipeline } from 'stream/promises'
import { dirname, extname, join } from 'path'
import { fileURLToPath } from 'url'
import axios from 'axios'
import { protocol } from 'electron'
import { appFolder } from './constants/paths'

const imagesCachePath = join(appFolder, 'images-cache')

/**
 * Images are in one folder per 30 days and move to the newest one when they are
 * shown. What stays behind was not seen for a while, and goes with its folder.
 */
const periodFolder = (ago = 0) =>
  join(imagesCachePath, `${Math.floor(Date.now() / (30 * 86_400_000)) - ago}`)

const localImageMimeTypes: Record<string, string> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
}

const imageSignatures: [string, RegExp][] = [
  ['image/jpeg', /^\xff\xd8/],
  ['image/png', /^\x89PNG/],
  ['image/gif', /^GIF8/],
  ['image/webp', /^RIFF[^]{4}WEBP/],
  ['image/avif', /^[^]{4}ftypavif/],
  ['image/svg+xml', /^\s*<(svg|\?xml)/]
]

function detectImageMimeType(data: Buffer): string {
  const start = data.toString('latin1', 0, 64)
  return (
    imageSignatures.find(([, signature]) => signature.test(start))?.[0] ??
    'application/octet-stream'
  )
}

const notFound = () => new Response(null, { status: 404 })

async function responseFromFile(filePath: string): Promise<Response> {
  try {
    const data = await readFile(filePath)
    return new Response(data, {
      headers: {
        'Content-Type':
          localImageMimeTypes[extname(filePath).toLowerCase()] ??
          detectImageMimeType(data)
      }
    })
  } catch {
    return notFound()
  }
}

const FAILED_MARKER_TTL_MS = 24 * 60 * 60 * 1000
const MAX_CONCURRENT_DOWNLOADS = 6
const DOWNLOAD_SPACING_MS = 150

export const initImagesCache = () => {
  // make sure we have a folder to store the cache
  mkdirSync(imagesCachePath, { recursive: true })

  // use a fake protocol for images we want to cache
  protocol.handle('imagecache', ({ url }) => getImageFromCache(url))
  void removeUnseenImages()
}

export async function removeUnseenImages() {
  const kept = [periodFolder(), periodFolder(1)]
  for (const name of await readdir(imagesCachePath)) {
    const path = join(imagesCachePath, name)
    if (kept.includes(path)) continue
    await rm(path, { recursive: true, force: true }).catch(() => undefined)
  }
}

const pending = new Map<string, Promise<boolean>>()
let activeDownloads = 0
const waitQueue: Array<() => void> = []

// A finished download hands its slot to the next one waiting
async function acquireSlot(): Promise<void> {
  if (activeDownloads < MAX_CONCURRENT_DOWNLOADS) activeDownloads++
  else await new Promise<void>((resolve) => waitQueue.push(resolve))
}

function releaseSlot(): void {
  // The newest first, since that is what is on screen now
  const next = waitQueue.pop()
  if (next) next()
  else activeDownloads--
}

const cachePathOf = (url: string, periodsAgo = 0) =>
  join(periodFolder(periodsAgo), createHash('sha256').update(url).digest('hex'))

const failedMarker = (cachePath: string) => `${cachePath}.err`

function isRecentlyFailed(cachePath: string): boolean {
  const marker = statSync(failedMarker(cachePath), { throwIfNoEntry: false })
  return !!marker && Date.now() - marker.mtimeMs < FAILED_MARKER_TTL_MS
}

// Rate-limited, negatively-cached download
async function downloadImage(
  realUrl: string,
  cachePath: string
): Promise<boolean> {
  await acquireSlot()
  try {
    // small spacing to avoid bursts on the CDN
    await wait(DOWNLOAD_SPACING_MS)

    const response = await axios.request({
      method: 'get',
      url: realUrl,
      responseType: 'stream',
      timeout: 15000
    })
    // Only complete images get their final name
    const partPath = `${cachePath}.part`
    // The timeout above ends with the headers, a stalled image keeps its slot
    await pipeline(response.data, createWriteStream(partPath), {
      signal: AbortSignal.timeout(60_000)
    })
    await rename(partPath, cachePath)
    rmSync(failedMarker(cachePath), { force: true })
    return true
  } catch (error) {
    // Only remember images which do not exist, not a slow or busy server
    if (
      axios.isAxiosError(error) &&
      [403, 404, 410].includes(error.response?.status ?? 0)
    ) {
      await writeFile(failedMarker(cachePath), '').catch(() => undefined)
    }
    return false
  } finally {
    releaseSlot()
  }
}

export const getImageFromCache = async (url: string): Promise<Response> => {
  const realUrl = decodeURIComponent(url.replace('imagecache://', ''))

  // Local images can't be loaded directly by the renderer while it's served
  // from the dev server (http origin), so proxy them through this protocol too.
  if (realUrl.startsWith('file://')) {
    try {
      return await responseFromFile(fileURLToPath(realUrl))
    } catch {
      return notFound()
    }
  }

  const cachePath = cachePathOf(realUrl)
  if (!existsSync(cachePath)) {
    await mkdir(dirname(cachePath), { recursive: true })
    await rename(cachePathOf(realUrl, 1), cachePath).catch(() => undefined)
  }
  if (existsSync(cachePath)) return responseFromFile(cachePath)
  if (!realUrl.startsWith('http') || isRecentlyFailed(cachePath)) {
    return notFound()
  }

  // Reuse in-flight download
  let download = pending.get(cachePath)
  if (!download) {
    download = downloadImage(realUrl, cachePath).finally(() =>
      pending.delete(cachePath)
    )
    pending.set(cachePath, download)
  }

  // 404 triggers frontend fallback
  return (await download) ? responseFromFile(cachePath) : notFound()
}

// Wipe all cached images
export function clearImagesCache(): void {
  try {
    rmSync(imagesCachePath, { recursive: true, force: true })
    mkdirSync(imagesCachePath, { recursive: true })
  } catch {
    // ignore
  }
  pending.clear()
}
