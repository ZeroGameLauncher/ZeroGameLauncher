/** Goes back (-1) or forward (1), in what is open on top */
export function goInHistory(step: number) {
  const isBack = step < 0
  const menu = document.querySelector('.Menu')
  const dialog = Array.from(document.querySelectorAll('.Modal')).at(-1)
  if (menu || dialog) {
    if (!isBack) return
    if (menu) {
      menu.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
    } else {
      dialog!.querySelector<HTMLButtonElement>('.Modal__closeButton')?.click()
    }
    return
  }
  // Console mode has its own dialogs
  if (document.body.classList.contains('console-ignore-back')) return

  const webview = document.querySelector<Electron.WebviewTag>('webview')
  try {
    if (isBack ? webview?.canGoBack() : webview?.canGoForward()) {
      if (isBack) webview!.goBack()
      else webview!.goForward()
      return
    }
  } catch {
    // The page did not start to load yet
  }
  window.history.go(step)
}
