import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

export const APP_DISPLAY_NAME = '维萨西娅'
const NEW_USER_DATA_DIR = 'Versusia'
const LEGACY_USER_DATA_DIRS = ['Grancypher', 'tarou-desktop-prototype']
const LEGACY_PREFIXES = ['grancypher', 'tarou']

function safeRename(from, to) {
  if (!fs.existsSync(from) || fs.existsSync(to))
    return fs.existsSync(to)
  try {
    fs.renameSync(from, to)
    return true
  }
  catch {
    try {
      const tmp = `${to}.copying-${process.pid}`
      fs.rmSync(tmp, { recursive: true, force: true })
      fs.cpSync(from, tmp, { recursive: true })
      fs.renameSync(tmp, to)
      return true
    }
    catch {
      try { fs.rmSync(`${to}.copying-${process.pid}`, { recursive: true, force: true }) } catch {}
      return false
    }
  }
}

function migratedPrefixName(entry, separator = '-') {
  for (const prefix of LEGACY_PREFIXES) {
    if (entry.startsWith(prefix)) {
      const rest = entry.slice(prefix.length)
      if (!rest || rest.startsWith(separator))
        return `versusia${rest}`
      if (separator === '.') {
        if (rest.startsWith('.'))
          return `versusia${rest}`
      }
    }
  }
  return entry
}

function migratePartitionDirectories(userDataDir) {
  const partitionsDir = path.join(userDataDir, 'Partitions')
  if (!fs.existsSync(partitionsDir))
    return true
  let allOk = true
  for (const entry of fs.readdirSync(partitionsDir)) {
    if (entry.startsWith('versusia-'))
      continue
    if (!LEGACY_PREFIXES.some(prefix => entry.startsWith(`${prefix}-`)))
      continue
    const next = migratedPrefixName(entry)
    if (next === entry)
      continue
    if (!safeRename(path.join(partitionsDir, entry), path.join(partitionsDir, next)))
      allOk = false
  }
  return allOk
}

function migrateDatabaseFiles(userDataDir) {
  let entries = []
  try { entries = fs.readdirSync(userDataDir) } catch { return }
  for (const entry of entries) {
    if (!/^(?:grancypher|tarou)(?:-.*)?\.db(?:-(?:wal|shm))?$/.test(entry))
      continue
    if (entry.startsWith('versusia'))
      continue
    const target = entry.startsWith('grancypher')
      ? `versusia${entry.slice('grancypher'.length)}`
      : `versusia${entry.slice('tarou'.length)}`
    safeRename(path.join(userDataDir, entry), path.join(userDataDir, target))
  }
}

function migrateMiscFiles(userDataDir) {
  const logsDir = path.join(userDataDir, 'logs')
  if (fs.existsSync(logsDir)) {
    for (const entry of fs.readdirSync(logsDir)) {
      if (!LEGACY_PREFIXES.some(prefix => entry.startsWith(`${prefix}-`)))
        continue
      const next = migratedPrefixName(entry)
      if (next !== entry)
        safeRename(path.join(logsDir, entry), path.join(logsDir, next))
    }
  }
  const diagnosticsDir = path.join(userDataDir, 'diagnostics')
  if (fs.existsSync(diagnosticsDir)) {
    for (const entry of fs.readdirSync(diagnosticsDir)) {
      if (!LEGACY_PREFIXES.some(prefix => entry.startsWith(`${prefix}-diagnostics-`)))
        continue
      const next = entry.startsWith('grancypher-diagnostics-')
        ? `versusia-diagnostics-${entry.slice('grancypher-diagnostics-'.length)}`
        : `versusia-diagnostics-${entry.slice('tarou-diagnostics-'.length)}`
      safeRename(path.join(diagnosticsDir, entry), path.join(diagnosticsDir, next))
    }
  }
}

function migrateProfilesRegistry(userDataDir, partitionsMigrated) {
  const file = path.join(userDataDir, 'profiles.json')
  if (!fs.existsSync(file))
    return
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    let changed = false
    if (partitionsMigrated && raw && Array.isArray(raw.profiles)) {
      for (const profile of raw.profiles) {
        if (typeof profile?.partition !== 'string')
          continue
        if (profile.partition.startsWith('persist:grancypher-')) {
          profile.partition = `persist:versusia-${profile.partition.slice('persist:grancypher-'.length)}`
          changed = true
        }
        else if (profile.partition.startsWith('persist:tarou-')) {
          profile.partition = `persist:versusia-${profile.partition.slice('persist:tarou-'.length)}`
          changed = true
        }
      }
    }
    if (changed)
      fs.writeFileSync(file, JSON.stringify(raw, null, 2), 'utf8')
  }
  catch {}
}

export function prepareUserDataDirectory() {
  if (process.argv.some(arg => arg === '--user-data-dir' || arg.startsWith('--user-data-dir=')))
    return { userDataDir: app.getPath('userData'), migratedFromLegacy: false }
  const appData = app.getPath('appData')
  const newRoot = path.join(appData, NEW_USER_DATA_DIR)
  const legacyRoot = LEGACY_USER_DATA_DIRS
    .map(name => path.join(appData, name))
    .find(candidate => fs.existsSync(candidate)) || null
  let target = newRoot
  let migratedFromLegacy = false
  try {
    if (!fs.existsSync(newRoot) && legacyRoot) {
      try {
        fs.renameSync(legacyRoot, newRoot)
        migratedFromLegacy = true
      }
      catch {
        const tmp = `${newRoot}.migrating-${process.pid}`
        try {
          fs.rmSync(tmp, { recursive: true, force: true })
          fs.cpSync(legacyRoot, tmp, { recursive: true })
          fs.renameSync(tmp, newRoot)
          migratedFromLegacy = true
        }
        catch {
          try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
        }
      }
    }
    if (fs.existsSync(newRoot)) {
      app.setPath('userData', newRoot)
    }
    else if (legacyRoot) {
      target = legacyRoot
      app.setPath('userData', legacyRoot)
      return { userDataDir: target, migratedFromLegacy: false }
    }
    else {
      fs.mkdirSync(newRoot, { recursive: true })
      app.setPath('userData', newRoot)
    }
  }
  catch (error) {
    console.warn('[branding] 新用户数据目录准备失败:', error?.message || error)
    target = newRoot
    try { app.setPath('userData', target) } catch {}
  }
  try {
    const partitionsMigrated = migratePartitionDirectories(target)
    migrateDatabaseFiles(target)
    migrateProfilesRegistry(target, partitionsMigrated)
    migrateMiscFiles(target)
  }
  catch (error) {
    console.warn('[branding] 旧数据迁移失败:', error?.message || error)
  }
  return { userDataDir: target, migratedFromLegacy }
}
