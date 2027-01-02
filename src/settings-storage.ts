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

export const preferencePrefix = 'dsh-xiaozhi-dive.preferences.v1.'

// Read the current window's choice at dispatch, including when another
// window has changed it before the storage event reaches the settings UI.
export function preferFastDesktop(host: { readonly localStorage: Pick<Storage, 'getItem'> } = globalThis) {
  try {
    const value = readSetting(host.localStorage, preferencePrefix + 'fastDesktop')
    return value === null || value === 'true'
  } catch {
    return false
  }
}
