/**
 * Minimal JSON-RPC 2.0 client for itch.io's butlerd daemon.
 *
 * butlerd runs only while there is something to do; on startup it prints a
 * single JSON line to stdout describing how to connect (TCP address, port,
 * shared secret). We then open a TCP socket, authenticate with
 * `Meta.Authenticate`, and exchange newline-terminated JSON-RPC messages.
 *
 * Reference: https://itch.io/docs/butler/launcher-integration.html
 */

import { spawn, ChildProcess } from 'child_process'
import { Socket } from 'net'
import { join } from 'path'
import { app } from 'electron'

import {
  LogPrefix,
  getRunnerLogWriter,
  logDebug,
  logError,
  logInfo,
  logWarning
} from 'backend/logger'
import { getHelperBin } from 'backend/utils'
import { onLines } from 'backend/utils/text'

import { butlerDbPath } from './constants'

interface ButlerdHandshake {
  type: 'butlerd/listen-notification'
  time: number
  secret: string
  tcp: { address: string }
}

type PendingCall = {
  resolve: (value: unknown) => void
  reject: (err: Error) => void
}

type Handler = (params: unknown) => unknown

export class ButlerdClient {
  private daemon?: ChildProcess
  private socket?: Socket
  private secret?: string
  private nextId = 1
  private starting?: Promise<void>
  /** Of the last butler. Two at once would share the database */
  private ended: Promise<unknown> = Promise.resolve()
  private jobs = 0
  private readonly pending = new Map<number, PendingCall>()
  private readonly handlers = new Map<string, Handler>()

  constructor(
    private readonly butlerBin: string,
    private readonly dbPath: string,
    private readonly userAgent: string
  ) {}

  /** Butler stays for the whole job, and ends with the last one */
  async keep<T>(job: () => Promise<T>): Promise<T> {
    this.jobs++
    try {
      return await job()
    } finally {
      if (--this.jobs === 0) this.stop()
    }
  }

  private start(): Promise<void> {
    this.starting ??= this.ended
      .then(() => this.spawnAndConnect())
      .catch((err: Error) => {
        this.teardown(err)
        throw err
      })
    return this.starting
  }

  private spawnAndConnect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const runnerLog = getRunnerLogWriter('itchio')
      logInfo(['Spawning butlerd:', this.butlerBin], LogPrefix.Itchio)
      runnerLog.logInfo(`Spawning butlerd: ${this.butlerBin}`)

      const daemon = spawn(
        this.butlerBin,
        [
          'daemon',
          '--json',
          '--transport',
          'tcp',
          '--keep-alive',
          '--dbpath',
          this.dbPath,
          '--destiny-pid',
          process.pid.toString(),
          '--user-agent',
          this.userAgent
        ],
        { windowsHide: true }
      )
      this.daemon = daemon
      this.ended = new Promise((ended) => {
        daemon.once('exit', ended)
        daemon.once('error', ended)
      })

      daemon.stdout.setEncoding('utf8')
      daemon.stdout.on(
        'data',
        onLines((line) => {
          // Everything after the handshake is only butler being chatty
          if (this.secret) return

          let parsed: Partial<ButlerdHandshake>
          try {
            parsed = JSON.parse(line)
          } catch (err) {
            logError(
              [
                'Failed to parse butlerd stdout line:',
                (err as Error).message,
                'line:',
                line
              ],
              LogPrefix.Itchio
            )
            return
          }

          // It logs some lines before it is ready
          if (parsed.type !== 'butlerd/listen-notification') {
            logDebug(['butlerd stdout:', line], LogPrefix.Itchio)
            return
          }

          const { secret, tcp } = parsed as ButlerdHandshake
          this.secret = secret
          this.connectTcp(tcp.address).then(resolve).catch(reject)
        })
      )

      daemon.stderr.setEncoding('utf8')
      daemon.stderr.on('data', (text: string) => {
        logDebug(['butlerd stderr:', text], LogPrefix.Itchio)
        runnerLog.logInfo(`stderr: ${text.trimEnd()}`)
      })

      daemon.on('exit', (code, signal) => {
        const err = new Error(`butlerd exited (code=${code})`)
        // Otherwise it was ended on purpose
        if (this.daemon === daemon) {
          const msg = `butlerd exited (code=${code}, signal=${signal})`
          logWarning(msg, LogPrefix.Itchio)
          runnerLog.logWarning(msg)
          this.teardown(err)
        }
        // If the daemon dies before completing the handshake (e.g. bad
        // --dbpath, missing sibling libs), 'error' never fires, so reject
        // here to avoid leaving start() pending forever.
        reject(err)
      })

      daemon.on('error', (err) => {
        logError(['butlerd spawn error:', err.message], LogPrefix.Itchio)
        runnerLog.logError(`butlerd spawn error: ${err.message}`)
        reject(err)
      })
    })
  }

  private connectTcp(address: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const [host, portStr] = address.split(':')
      const port = parseInt(portStr, 10)
      if (!host || Number.isNaN(port)) {
        reject(new Error(`Invalid butlerd address: ${address}`))
        return
      }

      const socket = new Socket()
      this.socket = socket

      // Decodes characters which are split between two chunks correctly
      socket.setEncoding('utf8')
      socket.on(
        'data',
        onLines((line) => this.handleMessage(line))
      )
      socket.on('error', (err) => {
        logError(['butlerd socket error:', err.message], LogPrefix.Itchio)
      })
      socket.on('close', () => {
        const error = new Error('butlerd connection closed')
        reject(error)
        // Without this, calls would wait forever and none could be made again
        if (this.socket === socket) this.teardown(error)
      })

      socket.connect(port, host, () => {
        this.request('Meta.Authenticate', { secret: this.secret })
          .then(() => resolve())
          .catch(reject)
      })
    })
  }

  private handleMessage(line: string): void {
    let msg: {
      id?: number
      method?: string
      params?: unknown
      result?: unknown
      error?: { code: number; message: string; data?: unknown }
    }
    try {
      msg = JSON.parse(line)
    } catch (err) {
      logError(
        ['butlerd: failed to parse message:', (err as Error).message],
        LogPrefix.Itchio
      )
      return
    }

    const { id, method, params, result, error } = msg
    if (method) {
      void this.handleServerMessage(method, params, id)
      return
    }

    const call = id !== undefined && this.pending.get(id)
    if (!call) return
    this.pending.delete(id)
    if (error) {
      call.reject(new Error(`butlerd error ${error.code}: ${error.message}`))
    } else {
      call.resolve(result)
    }
  }

  private send(message: Record<string, unknown>): void {
    this.socket?.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }

  /** Requests have an id. Without an answer butlerd would wait forever */
  private async handleServerMessage(
    method: string,
    params: unknown,
    id?: number
  ) {
    const handler = this.handlers.get(method)
    let answer: Record<string, unknown>
    try {
      answer = handler
        ? { result: await handler(params) }
        : {
            error: { code: -32601, message: `no client handler for ${method}` }
          }
    } catch (err) {
      const { message } = err as Error
      logError(
        [`butlerd handler of ${method} failed:`, message],
        LogPrefix.Itchio
      )
      answer = { error: { code: -32000, message } }
    }
    if (id !== undefined) this.send({ id, ...answer })
  }

  /**
   * Send a JSON-RPC request and await its result. Starts butler if needed, so
   * several calls in a row belong into `keep()`. Subscribe to long-running
   * notifications via `on()` *before* issuing requests that emit them.
   */
  async call<T = unknown>(method: string, params: unknown = {}): Promise<T> {
    return this.keep(async () => {
      await this.start()
      return this.request<T>(method, params)
    })
  }

  private request<T>(method: string, params: unknown): Promise<T> {
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject
      })
      this.send({ id, method, params })
    })
  }

  /**
   * Calls the handler for the requests (its result is the answer) and the
   * notifications with this name, until the returned function is called.
   */
  on(method: string, handler: Handler): () => void {
    this.handlers.set(method, handler)
    return () => this.handlers.delete(method)
  }

  stop(): void {
    this.teardown(new Error('butlerd client stopped'))
  }

  private teardown(reason: Error): void {
    for (const { reject } of this.pending.values()) reject(reason)
    this.pending.clear()
    this.socket?.destroy()
    this.socket = undefined
    // The next one waits for its end, so it must not be able to refuse
    this.daemon?.kill('SIGKILL')
    this.daemon = undefined
    this.secret = undefined
    this.starting = undefined
  }
}

let singleton: ButlerdClient | undefined
let singletonBin: string | undefined

/** Butler itself only starts with the first call */
export function getClient(): ButlerdClient {
  const { dir, bin } = getHelperBin('butler')
  const butlerBin = join(dir, bin)
  if (singletonBin !== butlerBin) {
    // Another butler was chosen in the settings
    singleton?.stop()
    singleton = new ButlerdClient(
      butlerBin,
      butlerDbPath,
      `zero/${app.getVersion()}`
    )
    singletonBin = butlerBin
  }
  return singleton!
}

/** For jobs with several calls, so that butler starts only once */
export const keepButler = async <T>(job: () => Promise<T>): Promise<T> =>
  getClient().keep(job)
