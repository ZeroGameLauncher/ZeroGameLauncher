import { LogPrefix, logError } from 'backend/logger'

const abortControllers = new Map<string, AbortController>()
const jobs = new Map<string, AbortController>()

/**
 * Remembers until `endJob` that something was stopped, for the steps of a
 * download which have no controller of their own yet
 */
export function startJob(id: string): AbortSignal {
  const job = new AbortController()
  jobs.set(id, job)
  return job.signal
}

export function endJob(id: string) {
  jobs.delete(id)
}

export function createAbortController(id: string): AbortController {
  const abortController = new AbortController()
  if (jobs.get(id)?.signal.aborted) abortController.abort()
  // add or update map entry
  abortControllers.set(id, abortController)
  return abortController
}

export function callAbortController(id: string) {
  const job = jobs.get(id)
  job?.abort()
  const abortController = abortControllers.get(id)
  if (abortController && !abortController.signal.aborted) {
    return abortController.abort()
  }
  if (job) return

  logError(
    [
      'Aborting not possible. Could not find a matching abort controller for',
      id
    ],
    LogPrefix.Backend
  )
}

export function deleteAbortController(id: string) {
  abortControllers.delete(id)
}
