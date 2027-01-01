import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'

/**
 * 基于 SQLite 的本地键值存储。
 * 沿用扩展端「key -> JSON 字符串」的思路，原型阶段所有业务状态按模块分 key 保存。
 */
export function createStorage(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `)

  const readStmt = db.prepare('SELECT value, updated_at FROM kv WHERE key = ?')
  const writeStmt = db.prepare(`
    INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `)
  const deleteStmt = db.prepare('DELETE FROM kv WHERE key = ?')
  const keysStmt = db.prepare('SELECT key, updated_at FROM kv ORDER BY key')
  const entriesStmt = db.prepare('SELECT key, value, updated_at FROM kv ORDER BY key')
  const lastSavedStmt = db.prepare('SELECT MAX(updated_at) AS lastSavedAt FROM kv')

  let closed = false

  function get(key, fallback = undefined) {
    if (closed)
      return fallback
    try {
      const row = readStmt.get(key)
      if (!row)
        return fallback
      return JSON.parse(row.value)
    }
    catch (error) {
      console.warn(`[storage] 读取 ${key} 失败:`, error?.message || error)
      return fallback
    }
  }

  function setMany(entries) {
    if (closed)
      return
    const keys = Object.keys(entries)
    if (!keys.length)
      return
    const now = Date.now()
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const key of keys)
        writeStmt.run(key, JSON.stringify(entries[key]), now)
      db.exec('COMMIT')
    }
    catch (error) {
      try {
        db.exec('ROLLBACK')
      }
      catch {
        // ignore rollback failure
      }
      throw error
    }
  }

  function set(key, value) {
    setMany({ [key]: value })
  }

  function replaceAll(entries) {
    if (closed)
      return
    const now = Date.now()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec('DELETE FROM kv')
      for (const [key, value] of Object.entries(entries))
        writeStmt.run(key, JSON.stringify(value), now)
      db.exec('COMMIT')
    }
    catch (error) {
      try {
        db.exec('ROLLBACK')
      }
      catch {
        // ignore rollback failure
      }
      throw error
    }
  }

  function backupTo(destination) {
    if (closed)
      throw new Error('数据库已关闭')
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    if (fs.existsSync(destination))
      fs.rmSync(destination, { force: true })
    const escaped = destination.replace(/'/g, `''`)
    db.exec(`VACUUM INTO '${escaped}'`)
    return fs.statSync(destination).size
  }

  function remove(keys) {
    if (closed)
      return
    const list = Array.isArray(keys) ? keys : [keys]
    if (!list.length)
      return
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const key of list)
        deleteStmt.run(key)
      db.exec('COMMIT')
    }
    catch (error) {
      try {
        db.exec('ROLLBACK')
      }
      catch {
        // ignore
      }
      throw error
    }
  }

  function clear() {
    if (closed)
      return
    db.exec('DELETE FROM kv')
  }

  function keys() {
    if (closed)
      return []
    return keysStmt.all().map(row => row.key)
  }

  function entries() {
    if (closed)
      return []
    return entriesStmt.all().map((row) => {
      let value = null
      try {
        value = JSON.parse(row.value)
      }
      catch {
        value = row.value
      }
      return { key: row.key, value, updatedAt: row.updated_at }
    })
  }

  function fileSize() {
    let total = 0
    for (const file of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
      try {
        total += fs.statSync(file).size
      }
      catch {
        // file may not exist yet
      }
    }
    return total
  }

  function info() {
    const rows = closed ? [] : keysStmt.all()
    const lastRow = closed ? null : lastSavedStmt.get()
    return {
      keys: rows.map(row => row.key),
      lastSavedAt: Number(lastRow?.lastSavedAt) || 0,
      sizeBytes: fileSize(),
    }
  }

  function close() {
    if (closed)
      return
    closed = true
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    }
    catch {
      // ignore checkpoint errors
    }
    try {
      db.close()
    }
    catch {
      // ignore
    }
  }

  return { dbPath, get, set, setMany, replaceAll, remove, clear, keys, entries, info, backupTo, close }
}
