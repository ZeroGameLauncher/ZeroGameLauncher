import { isAxiosError } from 'axios'

/**
 * Decodes a buffer to a UTF-8 string.
 * Any leading continuation bytes are skipped to get a clean string start.
 *
 * @param buffer The buffer to decode
 */
export function decodeUTF8(buffer: Buffer): string {
  let skip = 0
  // If bit 7 is set and bit 6 is cleared, this is a continuation byte.
  while (skip < 4 && (buffer[skip] & 0xc0) === 0x80) skip++
  return buffer.subarray(skip).toString('utf-8')
}

export function httpStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined
}

/**
 * One line description of an error, for logs that are expected to happen
 * (network blocks, rate limits, offline stores).
 *
 * Passing the raw error to the logger prints a full stack trace, which is
 * useful for a bug but floods the log for a known HTTP failure.
 */
export function summarizeError(error: unknown): string {
  if (!error) return 'unknown error'

  if (isAxiosError(error)) {
    const status = error.response?.status
    const url = error.config?.url
    const suffix = url ? ` (${url})` : ''

    if (status) return `HTTP ${status}${suffix}`
    return `${error.code ?? 'request failed'}${suffix}`
  }

  if (error instanceof Error) return error.message
  return String(error)
}

interface TitleCandidate {
  name: string
}

const EDITION_SUFFIX =
  /^(the )?(game of the year|goty|definitive|deluxe|ultimate|complete|enhanced|remastered|remaster|anniversary|gold|special|collectors?|digital deluxe|directors cut|final cut|legendary|premium|extended|redux)\b/

const YEAR_SUFFIX = /^\d{4}\b/

export function normalizeTitle(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replaceAll('&', ' and ')
    .replace(/[™®©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Picks the candidate that matches a game title, or nothing.
 *
 * Search results are fuzzy, so we only accept an exact normalized match or a
 * title that is the requested one plus an edition marker ("Definitive Edition",
 * "GOTY", "(2020)", …). Anything else is a different game as far as we are
 * concerned: showing the score or the screenshots of "GRIME II" on "GRIME"
 * would be worse than showing none.
 */
export function pickBestTitleMatch<T extends TitleCandidate>(
  candidates: T[],
  title: string
): T | undefined {
  const wanted = normalizeTitle(title)
  if (!wanted) {
    return undefined
  }

  const normalized = candidates.map((candidate) => ({
    candidate,
    normalized: normalizeTitle(candidate.name)
  }))

  const exact = normalized.find((entry) => entry.normalized === wanted)
  if (exact) {
    return exact.candidate
  }

  const edition = normalized.find((entry) => {
    if (!entry.normalized.startsWith(`${wanted} `)) {
      return false
    }

    const remainder = entry.normalized.slice(wanted.length).trim()
    return EDITION_SUFFIX.test(remainder) || YEAR_SUFFIX.test(remainder)
  })

  return edition?.candidate
}

/** Makes a log filter which hides these values of a JSON line */
export const redactJson =
  (...keys: string[]) =>
  (line: string) => {
    try {
      const output = JSON.parse(line)
      for (const key of keys) output[key] = '<redacted>'
      return JSON.stringify(output) + '\n'
    } catch {
      return line
    }
  }

/** The JSON objects and arrays in a text, one after the other */
export function* jsonValues(text: string): Generator<unknown> {
  let depth = 0
  let start = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (inString && char === '\\') i++
    else if (char === '"') inString = !inString
    else if (inString) continue
    else if (char === '{' || char === '[') {
      if (!depth++) start = i
    } else if ((char === '}' || char === ']') && depth && !--depth) {
      try {
        yield JSON.parse(text.slice(start, i + 1))
      } catch {
        // Only looked like JSON
      }
    }
  }
}

/** `data` handler which passes on each whole line that is not empty */
export function onLines(handle: (line: string) => void) {
  // The start of a line whose end comes with the next data
  let rest = ''
  return (data: string) => {
    const lines = (rest + data).split('\n')
    rest = lines.pop() ?? ''
    for (const line of lines) if (line.trim()) handle(line)
  }
}
