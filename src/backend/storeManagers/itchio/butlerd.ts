/**
 * Minimal JSON-RPC 2.0 client for itch.io's butlerd daemon.
 *
 * butlerd is spawned as a long-lived child process; on startup it prints a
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
import { getButlerBin } from 'backend/utils'

import { butlerDbPath } from './constants'

interface ButlerdHandshake {
  type: 'butlerd/listen-notification'
  time: number
  secret: string
  tcp: { address: string }
}

/** Butler is ended when it had nothing to do for this long */
const IDLE_MS = 60_000

type JsonRpcId = number

type PendingCall = {
  resolve: (value: unknown) => void
  reject: (err: Error) => void
}

type NotificationHandler = (params: unknown) => void
type RequestHandler = (params: unknown) => unknown

export class ButlerdClient {
  private daemon?: ChildProcess
  private socket?: Socket
  private secret?: string
  private nextId = 1
  private buffer = ''
  private starting?: Promise<void>
  private idleTimer?: NodeJS.Timeout
  private readonly pending = new Map<JsonRpcId, PendingCall>()
  private readonly notificationHandlers = new Map<
    string,
    Set<NotificationHandler>
  >()
  private readonly requestHandlers = new Map<string, RequestHandler>()

  constructor(
    private readonly butlerBin: string,
    private readonly dbPath: string,
    private readonly userAgent: string
  ) {}

  start(): Promise<void> {
    this.starting ??= this.spawnAndConnect().catch((err: Error) => {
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

      let handshakeBuffer = ''

      daemon.stdout.setEncoding('utf8')
      daemon.stdout.on('data', (chunk: string) => {
        // Once the secret is set we've completed the handshake; any further
        // stdout data is just butler being chatty and can be ignored.
        if (this.secret) return
        handshakeBuffer += chunk

        // butlerd emits a stream of structured log lines on stdout
        // BEFORE the listen-notification, e.g.
        //   {"type":"log","level":"debug",...}
        //   {"type":"log","level":"debug",...}
        //   {"type":"butlerd/listen-notification","secret":"...","tcp":...}
        // Process every newline-terminated line we've buffered so we don't
        // starve the handshake out of a single multi-line chunk.
        let newlineIndex = handshakeBuffer.indexOf('\n')
        while (newlineIndex !== -1 && !this.secret) {
          const line = handshakeBuffer.slice(0, newlineIndex).trim()
          handshakeBuffer = handshakeBuffer.slice(newlineIndex + 1)
          newlineIndex = handshakeBuffer.indexOf('\n')

          if (!line) continue

          let parsed: ButlerdHandshake | { type?: string }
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
            continue
          }

          if (parsed.type !== 'butlerd/listen-notification') {
            // Routine pre-handshake log spam: keep it at debug, not warning.
            logDebug(['butlerd stdout:', line], LogPrefix.Itchio)
            continue
          }

          const handshake = parsed as ButlerdHandshake
          this.secret = handshake.secret
          this.connectTcp(handshake.tcp.address).then(resolve).catch(reject)
        }
      })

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
      socket.on('data', (chunk: string) => this.onSocketData(chunk))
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

  private onSocketData(chunk: string): void {
    this.buffer += chunk
    let newlineIndex = this.buffer.indexOf('\n')
    while (newlineIndex !== -1) {
      const line = this.buffer.slice(0, newlineIndex).trim()
      this.buffer = this.buffer.slice(newlineIndex + 1)
      if (line) this.handleMessage(line)
      newlineIndex = this.buffer.indexOf('\n')
    }
  }

  private handleMessage(line: string): void {
    let msg: {
      id?: JsonRpcId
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

    const hasMethod = typeof msg.method === 'string'
    const hasId = msg.id !== undefined

    // Server -> client REQUEST: has both `id` and `method`. We must respond.
    if (hasMethod && hasId) {
      this.handleServerRequest(msg.id as JsonRpcId, msg.method!, msg.params)
      return
    }

    // Response to one of our outbound calls.
    if (hasId) {
      const resolver = this.pending.get(msg.id as JsonRpcId)
      if (!resolver) return
      this.pending.delete(msg.id as JsonRpcId)
      this.stopWhenIdle()
      if (msg.error) {
        resolver.reject(
          new Error(`butlerd error ${msg.error.code}: ${msg.error.message}`)
        )
      } else {
        resolver.resolve(msg.result)
      }
      return
    }

    // Server -> client NOTIFICATION (no id, no response expected).
    if (hasMethod) {
      const handlers = this.notificationHandlers.get(msg.method!)
      handlers?.forEach((handler) => {
        try {
          handler(msg.params)
        } catch (err) {
          logError(
            [
              `butlerd notification handler for ${msg.method} threw:`,
              (err as Error).message
            ],
            LogPrefix.Itchio
          )
        }
      })
    }
  }

  private send(message: Record<string, unknown>): void {
    this.socket?.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }

  private handleServerRequest(
    id: JsonRpcId,
    method: string,
    params: unknown
  ): void {
    const handler = this.requestHandlers.get(method)
    if (!handler) {
      // No handler registered: send an error so butlerd doesn't hang.
      this.send({
        id,
        error: { code: -32601, message: `no client handler for ${method}` }
      })
      return
    }
    Promise.resolve()
      .then(() => handler(params))
      .then((result) => this.send({ id, result }))
      .catch((err: Error) =>
        this.send({ id, error: { code: -32000, message: err.message } })
      )
  }

  /**
   * Send a JSON-RPC request and await its result. Subscribe to long-running
   * notifications via `on()` *before* issuing requests that emit them.
   */
  async call<T = unknown>(method: string, params: unknown = {}): Promise<T> {
    // It may have been idle for too long since the last one
    await this.start()
    return this.request<T>(method, params)
  }

  private request<T>(method: string, params: unknown): Promise<T> {
    clearTimeout(this.idleTimer)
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
   * Register a handler for a server-initiated REQUEST (e.g.
   * `PickManifestAction`). The handler's resolved value is sent back as the
   * RPC result. Only one handler per method; calling again replaces it.
   * Returns an unregister function.
   */
  handle(method: string, handler: RequestHandler): () => void {
    this.requestHandlers.set(method, handler)
    return () => {
      if (this.requestHandlers.get(method) === handler) {
        this.requestHandlers.delete(method)
      }
    }
  }

  /**
   * Register a handler for server-initiated notifications (e.g. `Progress`,
   * `TaskStarted`). Returns an unsubscribe function.
   */
  on(method: string, handler: NotificationHandler): () => void {
    let handlers = this.notificationHandlers.get(method)
    if (!handlers) {
      handlers = new Set()
      this.notificationHandlers.set(method, handlers)
    }
    handlers.add(handler)
    return () => {
      this.notificationHandlers.get(method)?.delete(handler)
    }
  }

  private stopWhenIdle(): void {
    if (this.pending.size) return
    clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => this.stop(), IDLE_MS)
  }

  stop(): void {
    this.teardown(new Error('butlerd client stopped'))
  }

  private teardown(reason: Error): void {
    for (const { reject } of this.pending.values()) reject(reason)
    this.pending.clear()
    clearTimeout(this.idleTimer)
    this.socket?.destroy()
    this.socket = undefined
    this.daemon?.kill()
    this.daemon = undefined
    this.secret = undefined
    this.starting = undefined
    // A partial line left over from a dead connection would otherwise
    // corrupt the first message of the next one.
    this.buffer = ''
  }
}

let singleton: ButlerdClient | undefined
let singletonBin: string | undefined

/** The connected client. Starts the daemon on first use. */
export async function getClient(): Promise<ButlerdClient> {
  const { dir, bin } = getButlerBin()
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
  await singleton!.start()
  return singleton!
}
