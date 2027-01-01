export const BACKUP_FORMAT = 'grancypher-desktop-backup'
export const LEGACY_BACKUP_FORMAT = 'tarou-desktop-backup'
export const CORE_PREFIX = 'core:'

export function isPlainRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function buildBackup(entries, appVersion) {
  return {
    format: BACKUP_FORMAT,
    version: 1,
    app: '维萨西娅',
    appVersion,
    exportedAt: new Date().toISOString(),
    entryCount: Object.keys(entries).length,
    entries,
  }
}

export function normalizeBackupEntries(source) {
  if (!isPlainRecord(source))
    throw new Error('备份 entries 必须是对象')
  const entries = {}
  for (const [key, value] of Object.entries(source)) {
    if (!key || key.length > 128 || key === '__proto__' || key === 'constructor' || key === 'prototype')
      throw new Error(`备份中存在无效键名：${key}`)
    entries[key] = key.startsWith(CORE_PREFIX) && typeof value !== 'string'
      ? JSON.stringify(value)
      : value
  }
  return entries
}

export function extractExtensionEntries(raw, coreKeySet) {
  if (!isPlainRecord(raw))
    throw new Error('扩展存储数据必须是 JSON 对象')
  const entries = {}
  let skipped = 0
  for (const [rawKey, rawValue] of Object.entries(raw)) {
    const key = rawKey.startsWith(CORE_PREFIX) ? rawKey.slice(CORE_PREFIX.length) : rawKey
    if (!coreKeySet.has(key)) {
      skipped += 1
      continue
    }
    entries[CORE_PREFIX + key] = typeof rawValue === 'string' ? rawValue : JSON.stringify(rawValue ?? null)
  }
  if (!Object.keys(entries).length)
    throw new Error('未找到可导入的原版扩展状态')
  return { entries, skipped }
}
