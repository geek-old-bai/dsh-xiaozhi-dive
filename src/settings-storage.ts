// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

// Read the local preview's preferences only until this install saves its own
// value. Never copy, overwrite or delete the older plugin's storage.
export function previousKey(key: string) {
  return key.replace(/^dsh-xiaozhi-dive\./u, 'dsh-xiaozhi-skydive.')
}

export function readSetting(store: Pick<Storage, 'getItem'>, key: string) {
  return store.getItem(key) ?? store.getItem(previousKey(key))
}
