import { appendFile, mkdir, rename } from 'fs/promises'
import path from 'path'

import { LogLevel, LogPrefix, formatLogMessage } from './formatter'
import type { LogOptions } from './formatter'

import { getLogFilePath, logDebug } from './index'

const LOG_LEVEL_LOGGING_FUNC: Record<LogLevel, (message: string) => unknown> = {
  DEBUG: console.log,
  INFO: console.log,
  WARNING: console.warn,
  ERROR: console.error
}

/** A game which repeats the same error would fill the disk otherwise */
const MAX_LOG_SIZE = 10 * 1024 * 1024

export default class LogWriter {
  /** The log file path the writer should write into */
  public readonly logFilePath: string
  /** Whether the writer should also output to `console.log`/`.warn`/`.error` */
  readonly #outputToOsStreams: boolean
  /**
   * Whether logs are disabled. If they are, calls to {@link logBase} that don't
   * have the {@link LogOptions#forceLog} option set aren't logged
   */
  public isDisabled: boolean

  readonly #isGeneralLog: boolean

  /** Whether {@link logFilePath} was prepared for this writer */
  #isPrepared = false
  /** Whether the log file was closed by calling {@link close} */
  #isClosed = false
  /** Bytes taken so far, nothing more is once they reach the limit */
  #size = 0
  /** Messages are written one after the other, in the order they came in */
  #queue: Promise<unknown> = Promise.resolve()

  public constructor(
    logFilePath: string,
    outputToOsStreams: boolean,
    isDisabled: boolean
  ) {
    this.logFilePath = logFilePath
    this.#outputToOsStreams = outputToOsStreams
    this.isDisabled = isDisabled
    this.#isGeneralLog = logFilePath === getLogFilePath({})
  }

  public get oldLogFilePath(): string {
    return this.logFilePath + '.old'
  }

  /** Keeps the previous log as {@link oldLogFilePath} */
  async #prepareLogFile() {
    if (this.#isPrepared) return
    this.#isPrepared = true

    await mkdir(path.dirname(this.logFilePath), { recursive: true })
    await rename(this.logFilePath, this.oldLogFilePath).catch(() => undefined)
    if (!this.#isGeneralLog)
      logDebug(`Logging to file(s) ${this.logFilePath}`, LogPrefix.Backend)
  }

  /** Returns whether this text is the one which reaches the limit */
  #count(text: string): boolean {
    const wasFull = this.#size >= MAX_LOG_SIZE
    this.#size += Buffer.byteLength(text)
    return !wasFull && this.#size >= MAX_LOG_SIZE
  }

  /**
   * Writes a string to the log file, waiting for any previous messages in the
   * queue to be written first. Never fails, since a full disk or a locked file
   * must not stop a game from starting or ending
   */
  async writeString(
    message: string | Promise<string>,
    forceLog: boolean = false
  ): Promise<void> {
    if (this.#isClosed || this.#size >= MAX_LOG_SIZE) return
    if (this.isDisabled && !forceLog) return

    // It may fail before its turn, which is handled below
    if (message instanceof Promise) message.catch(() => undefined)

    // Counted before its turn, what waits for the disk is kept in the memory
    let isLast = typeof message === 'string' && this.#count(message)

    const write = async () => {
      const text = await message
      if (message instanceof Promise) isLast = this.#count(text)
      if (!text.trim().length) return

      await this.#prepareLogFile()
      // Messages may bring their own line breaks
      const line = text.endsWith('\n') ? text : `${text}\n`
      const end = isLast ? '===== Log stopped, it reached 10 MB =====\n' : ''
      await appendFile(this.logFilePath, line + end, 'utf-8')
    }
    this.#queue = this.#queue
      .then(write)
      .catch((error) => console.error('Could not write a log:', error))
    await this.#queue
  }

  /**
   * Formats a log message and logs it to {@link logFilePath} and, if enabled,
   * the console
   */
  private async logBase(
    message: unknown,
    level: LogLevel,
    options_or_prefix?: LogOptions
  ): Promise<void> {
    let options: LogOptions
    if (typeof options_or_prefix === 'string') {
      options = { prefix: options_or_prefix }
    } else {
      options = options_or_prefix ?? {}
    }

    const messageStrPromise = formatLogMessage(
      message,
      level,
      options.prefix ?? LogPrefix.General
    )

    const fileWritePromise = this.writeString(
      messageStrPromise,
      options.forceLog
    )
    const consoleLogWritePromise = this.#outputToOsStreams
      ? messageStrPromise.then(LOG_LEVEL_LOGGING_FUNC[level])
      : Promise.resolve()
    await Promise.all([fileWritePromise, consoleLogWritePromise])
  }

  public logDebug(message: unknown, options?: LogOptions) {
    return this.logBase(message, 'DEBUG', options)
  }

  public logInfo(message: unknown, options?: LogOptions) {
    return this.logBase(message, 'INFO', options)
  }

  public logWarning(message: unknown, options?: LogOptions) {
    return this.logBase(message, 'WARNING', options)
  }

  public logError(message: unknown, options?: LogOptions) {
    return this.logBase(message, 'ERROR', options)
  }

  /**
   * Writes a final message to the log file before closing it. Any future calls
   * of {@link writeString} do nothing
   */
  public async close() {
    await this.writeString('============= End of log =============')
    this.#isClosed = true
  }
}
