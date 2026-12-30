import type {
  CloudSyncCounts,
  CloudSyncReason,
  CloudSyncState,
  ExecResult
} from 'common/types'

interface ParsedSyncOutput {
  state: CloudSyncState
  action?: 'upload' | 'download' | 'none'
  reason?: CloudSyncReason
  timestamp?: string
  computedPath?: string
  remoteDate?: string
  localDate?: string
  counts?: CloudSyncCounts
}

const GOGDL_CONFLICT = /Files in conflict|Refused to (?:upload|download) files/i
const GOGDL_ERROR =
  /There was an error uploading a file|Downloading file failed|Failed to commit|\[SAVES\] ERROR:|Traceback \(most recent call last\)/i

const countMatches = (text: string, regex: RegExp): number | undefined => {
  const matches = regex.exec(text)
  return matches ? Number(matches[1]) : undefined
}

const countOccurrences = (text: string, regex: RegExp): number =>
  text.match(regex)?.length ?? 0

const lastTimestamp = (stdout: string): string | undefined => {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const last = lines.at(-1)
  return last && /^\d+(?:\.\d+)?$/.test(last) ? last : undefined
}

const gogdlAction = (
  stderr: string
): ParsedSyncOutput['action'] | undefined => {
  if (/Uploading files|No files in cloud, uploading/i.test(stderr))
    return 'upload'
  if (/Downloading files|No files locally, downloading/i.test(stderr))
    return 'download'
  if (/Nothing to do/i.test(stderr)) return 'none'
  return undefined
}

export const parseGogdlOutput = (
  stdout: string,
  stderr: string
): ParsedSyncOutput => {
  const action = gogdlAction(stderr)
  const parsed: ParsedSyncOutput = {
    state: 'unknown',
    action,
    counts: {
      local: countMatches(stderr, /Local files: (\d+)/),
      cloud: countMatches(stderr, /Files in cloud: (\d+)/),
      deletedLocal: countOccurrences(stderr, /DELETING LOCALLY/g),
      deletedCloud: countOccurrences(stderr, /DELETING IN CLOUD/g)
    }
  }

  if (GOGDL_CONFLICT.test(stderr)) {
    parsed.state = 'conflicts'
    parsed.reason = 'conflict'
  } else if (GOGDL_ERROR.test(stderr)) {
    parsed.state = 'failed'
    parsed.reason = 'provider-error'
  } else if (action) {
    parsed.state = 'ok'
  }

  // gogdl writes a timestamp to stdout even when nothing was synced, so it can
  // only be persisted when the run completed without conflicts or errors.
  if (parsed.state !== 'conflicts' && parsed.state !== 'failed') {
    parsed.timestamp = lastTimestamp(stdout)
  }

  return parsed
}

const LEGENDARY_ERROR =
  /Login failed!|Game not installed:|\[Core\] ERROR: (?:Download|Upload|Failed)|Traceback \(most recent call last\)/i

/** The first match decides */
const LEGENDARY_RESULTS: [RegExp, Partial<ParsedSyncOutput>][] = [
  [
    /Path contains unprocessed variables/i,
    { state: 'failed', reason: 'unresolved-vars' }
  ],
  [/Unable to lock install data/i, { state: 'failed', reason: 'lock' }],
  [/skipping due to --yes/i, { state: 'failed', reason: 'no-path' }],
  [LEGENDARY_ERROR, { state: 'failed', reason: 'provider-error' }],
  [/No files to upload/i, { state: 'incomplete' }],
  [
    /Save game (?:downloading|uploading) is disabled, skipping/i,
    { state: 'ok', action: 'none' }
  ],
  [/Uploading local savegame/i, { state: 'ok', action: 'upload' }],
  [/Downloading remote savegame/i, { state: 'ok', action: 'download' }],
  [
    /is up to date, skipping|No cloud or local savegame found/i,
    { state: 'ok', action: 'none' }
  ]
]

export const parseLegendaryOutput = (
  stdout: string,
  stderr: string
): ParsedSyncOutput => {
  const output = `${stdout}\n${stderr}`
  const parsed: ParsedSyncOutput = {
    state: 'unknown',
    ...LEGENDARY_RESULTS.find(([pattern]) => pattern.test(output))?.[1]
  }

  parsed.computedPath = /Computed save path: "(.+)"/.exec(output)?.[1]

  const remoteDate = /- Cloud save date: (.+)/.exec(output)?.[1]?.trim()
  if (remoteDate && remoteDate !== 'N/A') parsed.remoteDate = remoteDate
  const localDate = /- Local save date: (.+)/.exec(output)?.[1]?.trim()
  if (localDate && localDate !== 'N/A') parsed.localDate = localDate

  return parsed
}

/**
 * Reads the result of a sync. The output of a program which ended too early
 * can look like success, it tells what it does before it is done.
 */
export function readSyncResult(
  parse: typeof parseGogdlOutput,
  { stdout, stderr, error, abort, exitCode }: ExecResult
): ParsedSyncOutput {
  const parsed = parse(stdout, stderr)
  if (!error && !abort && !exitCode) return parsed
  return {
    ...parsed,
    state: 'failed',
    reason: parsed.reason ?? 'provider-error',
    timestamp: undefined
  }
}
