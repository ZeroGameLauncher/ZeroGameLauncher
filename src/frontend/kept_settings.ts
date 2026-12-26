// What the interface remembers, such as the sorting or the width of the sidebar,
// is in a file of the user. The storage of the browser is with its caches,
// which can be deleted at any time.

const kept = window.api.readInterfaceSettings()
if (Object.keys(kept).length) {
  localStorage.clear()
  for (const key in kept) localStorage.setItem(key, kept[key])
}

const save = () => window.api.saveInterfaceSettings({ ...localStorage })
// eslint-disable-next-line @typescript-eslint/unbound-method
const { setItem, removeItem } = Storage.prototype
Storage.prototype.setItem = function (key, value) {
  setItem.call(this, key, value)
  if (this === localStorage) save()
}
Storage.prototype.removeItem = function (key) {
  removeItem.call(this, key)
  if (this === localStorage) save()
}
save()

export {}
