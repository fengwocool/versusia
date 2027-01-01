const CACHE_PREFIX = 'tarou.cache.'

export const CORE_VIEW_CACHE_KEY = `${CACHE_PREFIX}core-view.v2`

function getStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  }
  catch {
    return null
  }
}

export function readJsonCache(key, fallback = null) {
  const storage = getStorage()
  if (!storage)
    return fallback
  try {
    const raw = storage.getItem(key)
    if (!raw)
      return fallback
    return JSON.parse(raw)
  }
  catch {
    return fallback
  }
}

export function writeJsonCache(key, value) {
  const storage = getStorage()
  if (!storage)
    return false
  try {
    storage.setItem(key, JSON.stringify(value))
    return true
  }
  catch {
    // 超出 localStorage 配额或序列化失败时放弃缓存，不影响主功能。
    return false
  }
}

export function cacheStats() {
  const storage = getStorage()
  if (!storage)
    return { count: 0, bytes: 0 }
  let count = 0
  let bytes = 0
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (!key || !key.startsWith(CACHE_PREFIX))
        continue
      count += 1
      bytes += (key.length + (storage.getItem(key)?.length || 0)) * 2
    }
  }
  catch {
    // ignore
  }
  return { count, bytes }
}

export function clearRendererCaches() {
  const storage = getStorage()
  if (!storage)
    return 0
  let removed = 0
  try {
    const keys = []
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key && key.startsWith(CACHE_PREFIX))
        keys.push(key)
    }
    for (const key of keys) {
      storage.removeItem(key)
      removed += 1
    }
  }
  catch {
    // ignore
  }
  return removed
}
