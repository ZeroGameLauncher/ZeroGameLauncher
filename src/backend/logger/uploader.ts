import { app } from 'electron'
import { z } from 'zod'

import { TypeCheckedStoreBackend } from '../electron_store'
import { getLogFilePath, logError, logInfo, LogPrefix } from '../logger'
import { sendFrontendMessage } from '../ipc'
import { readBytes } from '../utils/filesystem'

import type { UploadedLogData } from 'common/types'

const uploadedLogFileStore = new TypeCheckedStoreBackend('uploadedLogs', {
  cwd: 'settings',
  name: 'uploadedLogs',
  accessPropertiesByDotNotation: false
})

const MAX_UPLOAD_SIZE = 10 * 1024 * 1024
const EXPIRY_DAYS = 2

/**
 * Uploads the log file of a game / runner / Zero to https://dpaste.com/api/v2/
 * @param name See {@link UploadedLogData.name}
 * @param getLogFileArgs Used to get the log file path. See {@link getLogFilePath}
 * @returns `false` if an error occurred, otherwise the URL to the uploaded file and {@link UploadedLogData}
 */
export async function uploadLogFile(
  name: string,
  getLogFileArgs: Parameters<typeof getLogFilePath>[0]
): Promise<false | [string, UploadedLogData]> {
  const fileLocation = getLogFilePath(getLogFileArgs)
  let response: Response
  try {
    const content = readBytes(fileLocation, 0, MAX_UPLOAD_SIZE)
    if (!content.length) throw new Error(`Nothing to read in ${fileLocation}`)
    response = await fetch('https://dpaste.com/api/v2/', {
      body: new URLSearchParams({
        content: content.toString(),
        expiry_days: `${EXPIRY_DAYS}`
      }),
      method: 'post',
      headers: { 'User-Agent': `ZeroGameLauncher/${app.getVersion()}` }
    })
  } catch (error) {
    logError(
      ['Failed to send the log to dpaste.com:', error],
      LogPrefix.LogUploader
    )
    return false
  }

  const responseText = (await response.text()).trim()
  const maybeUrl = z.string().url().safeParse(responseText)
  if (!response.ok || !maybeUrl.success) {
    logError(
      [
        `Failed to upload log file, response error code ${response.status} ${response.statusText}, text:`,
        responseText
      ],
      LogPrefix.LogUploader
    )
    return false
  }

  const url = maybeUrl.data
  const uploadData: UploadedLogData = { name, uploadedAt: Date.now() }
  uploadedLogFileStore.set(url, uploadData)
  sendFrontendMessage('logFileUploaded', url, uploadData)
  logInfo(`Uploaded log file ${name} to ${url}`, LogPrefix.LogUploader)
  return [url, uploadData]
}

/**
 * Returns all log files which are still valid. Also deletes expired
 * ones from {@link uploadedLogFileStore}
 */
export async function getUploadedLogFiles(): Promise<
  Record<string, UploadedLogData>
> {
  const allStoredLogs = uploadedLogFileStore.raw_store
  const validUploadedLogs: Record<string, UploadedLogData> = {}
  // Filter and delete expired logs
  for (const [key, value] of Object.entries(allStoredLogs)) {
    const timeDifferenceMs = Date.now() - value.uploadedAt
    const timeDifferenceDays = timeDifferenceMs / 1000 / 60 / 60 / 24
    if (timeDifferenceDays >= EXPIRY_DAYS) {
      uploadedLogFileStore.delete(key)
    } else {
      validUploadedLogs[key] = value
    }
  }
  return validUploadedLogs
}
