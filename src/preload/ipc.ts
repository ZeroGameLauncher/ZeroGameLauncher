// eslint-disable-next-line no-restricted-imports
import { ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'

import type { AsyncIPCFunctions, SyncIPCFunctions, FrontendMessages } from 'common/types/ipc'

/** The path of a file which was dropped on the window */
export const getFilePath = (file: File) => webUtils.getPathForFile(file)

// Creates a Promise<T> only if T isn't already a promise
type PromiseOnce<T> = T extends Promise<unknown> ? T : Promise<T>

// Returns a function calling an IPC listener created by the backend, accepting that listeners parameters
export function makeListenerCaller<ChannelName extends keyof SyncIPCFunctions>(channel: ChannelName) {
  return (...args: Parameters<SyncIPCFunctions[ChannelName]>) => ipcRenderer.send(channel, ...args)
}

// Like `makeListenerCaller`, but for IPC handlers instead
export function makeHandlerInvoker<ChannelName extends keyof AsyncIPCFunctions>(channel: ChannelName) {
  return (...args: Parameters<AsyncIPCFunctions[ChannelName]>) =>
    ipcRenderer.invoke(channel, ...args) as PromiseOnce<ReturnType<AsyncIPCFunctions[ChannelName]>>
}

// Returns a function the Frontend can call to add a listener to this channel
export function frontendListenerSlot<ChannelName extends keyof FrontendMessages>(channel: ChannelName) {
  return (listener: (e: IpcRendererEvent, ...args: Parameters<FrontendMessages[ChannelName]>) => void) => {
    ipcRenderer.on(channel, listener as never)

    return () => {
      ipcRenderer.removeListener(channel, listener as never)
    }
  }
}
