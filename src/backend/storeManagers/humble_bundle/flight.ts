import { jsonValues } from 'backend/utils/text'

export function extractChunkUrls(html: string): string[] {
  const matches =
    html.match(/\/_next\/static\/chunks\/[A-Za-z0-9._-]+\.js/g) ?? []
  return [...new Set(matches)].map((path) =>
    new URL(path, HUMBLE_LIBRARY_URL).toString()
  )
}

export function parseFlightPayload(text: string): unknown {
  for (const line of text.split('\n')) {
    const match = line.match(/^1:(.*)$/)
    if (match) {
      try {
        return JSON.parse(match[1])
      } catch {
        return undefined
      }
    }
  }
  return undefined
}

export function decodeFlightHtml(html: string): string {
  const regex = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g
  let flight = ''
  let match: RegExpExecArray | null
  while ((match = regex.exec(html))) {
    try {
      flight += JSON.parse('"' + match[1] + '"')
    } catch {
      // ignore malformed chunk
    }
  }
  return flight
}

export function extractJsonAfter(text: string, key: string): unknown {
  const keyIndex = text.indexOf(key)
  if (keyIndex < 0) {
    return undefined
  }
  return jsonValues(text.slice(keyIndex + key.length)).next().value
}

export function parseActionId(
  javascript: string,
  actionName: string
): string | undefined {
  const match = javascript.match(
    new RegExp(`createServerReference\\)\\("([0-9a-f]+)"[^)]*?"${actionName}"`)
  )
  return match?.[1]
}

export const HUMBLE_LIBRARY_URL = 'https://www.humblebundle.com/home/library'
export const HUMBLE_FILTER_ACTION = 'filterUserLibrary'
export const HUMBLE_SIGNED_ACTION = 'getSignedUrlsForEntitlements'
export const HUMBLE_ACTION_CACHE_TTL = 12 * 60 * 60 * 1000
