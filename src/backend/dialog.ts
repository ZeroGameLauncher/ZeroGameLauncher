import { LogPrefix, logWarning } from 'backend/logger'
import { dialog, Notification } from 'electron'
import { ButtonOptions, DialogType } from 'common/types'
import { getMainWindow } from './main_window'
import { sendFrontendMessage } from './ipc'
import { isSteamDeckGameMode } from 'backend/constants/environment'

export function showDialogBoxModalAuto({
  title,
  message,
  type,
  buttons
}: {
  title: string
  message: string
  type: DialogType
  buttons?: Array<ButtonOptions>
}) {
  try {
    sendFrontendMessage('showDialog', title, message, type, buttons)
  } catch (error) {
    // The window is gone
    logWarning(['showDialogBoxModalAuto:', error], LogPrefix.Backend)
    if (type === 'ERROR') dialog.showErrorBox(title, message)
  }
}

type NotifyType = {
  title: string
  body: string
}

export function notify(
  { body, title }: NotifyType,
  onClick = () => getMainWindow()?.show()
) {
  if (Notification.isSupported() && !isSteamDeckGameMode) {
    const notify = new Notification({
      body,
      title
    })

    notify.on('click', onClick)
    notify.show()
  }
}
