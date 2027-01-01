import fs from 'node:fs'
import path from 'node:path'

export const GAME_CACHE_DIR_NAME = 'game-cache'

const DEFAULT_PARTITION_NAME = 'versusia-game'
const CACHE_ENTRIES = [
  { name: 'Cache', folder: 'http' },
  { name: 'Code Cache', folder: 'code' },
]

function samePath(a, b) {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
}

function removeLinkOrEmptyDir(targetPath) {
  const stat = fs.lstatSync(targetPath)
  if (stat.isSymbolicLink())
    fs.unlinkSync(targetPath)
  else
    fs.rmdirSync(targetPath)
}

function prepareDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true })
  const probe = path.join(directory, `.tarou-write-test-${process.pid}`)
  fs.writeFileSync(probe, 'tarou')
  fs.unlinkSync(probe)
}

function linkPartitionEntry(partitionDir, entryName, targetDir, oldDirectories) {
  const linkPath = path.join(partitionDir, entryName)
  let existing = null
  try {
    existing = fs.lstatSync(linkPath)
  }
  catch {
    existing = null
  }

  if (existing) {
    if (existing.isSymbolicLink()) {
      let currentTarget = ''
      try {
        currentTarget = fs.readlinkSync(linkPath)
      }
      catch {}
      if (currentTarget && samePath(currentTarget, targetDir))
        return { ok: true, reused: true, path: linkPath }
      try {
        removeLinkOrEmptyDir(linkPath)
      }
      catch (error) {
        return { ok: false, error: `无法替换旧缓存链接 ${entryName}: ${error?.message || error}` }
      }
    }
    else {
      // Chromium 旧版会把缓存放在用户分区目录中；把旧目录移走，之后异步清理，避免阻塞启动。
      const backup = `${linkPath}.tarou-old-${Date.now()}`
      try {
        fs.renameSync(linkPath, backup)
        oldDirectories.push(backup)
      }
      catch (error) {
        return { ok: false, error: `无法迁移旧缓存目录 ${entryName}: ${error?.message || error}` }
      }
    }
  }

  try {
    fs.symlinkSync(targetDir, linkPath, 'junction')
    return { ok: true, created: true, path: linkPath }
  }
  catch (error) {
    return { ok: false, error: `无法创建缓存目录链接 ${entryName}: ${error?.message || error}` }
  }
}

function cleanupOldDirectories(directories) {
  if (!directories.length)
    return
  setTimeout(() => {
    for (const directory of directories) {
      fs.promises.rm(directory, { recursive: true, force: true }).catch(() => {})
    }
  }, 1500).unref?.()
}

function cleanupStaleBackups(partitionDir) {
  try {
    for (const entry of fs.readdirSync(partitionDir, { withFileTypes: true })) {
      if (!entry.name.includes('.tarou-old-'))
        continue
      if (!CACHE_ENTRIES.some(item => entry.name.startsWith(`${item.name}.tarou-old-`)))
        continue
      fs.promises.rm(path.join(partitionDir, entry.name), { recursive: true, force: true }).catch(() => {})
    }
  }
  catch {
    // 分区目录尚未存在时无需清理。
  }
}

export function resolveGameCacheRoot({ isPackaged, exePath, rootDir, userDataDir, overrideDir = '' }) {
  if (overrideDir)
    return { path: path.resolve(overrideDir), source: 'override' }
  if (isPackaged)
    return { path: path.join(path.dirname(exePath), GAME_CACHE_DIR_NAME), source: 'install' }
  return { path: path.join(rootDir, `.${GAME_CACHE_DIR_NAME}`), source: 'project' }
}

/**
 * 把当前账户分区的 HTTP 缓存与代码缓存链接到共享资源缓存目录。
 * Chromium 仍负责请求命中、缓存校验与写盘，因此静态资源会按正常浏览器缓存规则复用。
 * 必须在首次调用 session.fromPartition(...) 之前执行。
 */
export function setupGameCache({ userDataDir, preferredRoot, fallbackRoot, preferredMode = '', partitionName = DEFAULT_PARTITION_NAME }) {
  const partitionSubdir = path.join('Partitions', partitionName || DEFAULT_PARTITION_NAME)
  const result = {
    enabled: false,
    mode: 'default',
    path: '',
    preferredPath: preferredRoot,
    fallbackPath: fallbackRoot || '',
    httpPath: '',
    codePath: '',
    entries: [],
    error: '',
    oldDirectories: [],
  }

  const candidates = []
  if (preferredRoot)
    candidates.push({ root: preferredRoot, mode: preferredMode || (preferredRoot === fallbackRoot ? 'fallback' : 'install') })
  if (fallbackRoot && fallbackRoot !== preferredRoot)
    candidates.push({ root: fallbackRoot, mode: 'fallback' })

  let lastError = ''
  for (const candidate of candidates) {
    try {
      prepareDirectory(candidate.root)
    }
    catch (error) {
      lastError = `缓存目录不可写（${candidate.root}）：${error?.message || error}`
      continue
    }

    const partitionDir = path.join(userDataDir, partitionSubdir)
    try {
      fs.mkdirSync(partitionDir, { recursive: true })
    }
    catch (error) {
      lastError = `无法创建游戏分区目录：${error?.message || error}`
      continue
    }
    cleanupStaleBackups(partitionDir)

    const oldDirectories = []
    const entries = []
    for (const item of CACHE_ENTRIES) {
      const targetDir = path.join(candidate.root, item.folder)
      try {
        fs.mkdirSync(targetDir, { recursive: true })
      }
      catch (error) {
        entries.push({ name: item.name, folder: item.folder, ok: false, error: String(error?.message || error), targetDir })
        continue
      }
      const linked = linkPartitionEntry(partitionDir, item.name, targetDir, oldDirectories)
      entries.push({ name: item.name, folder: item.folder, targetDir, ...linked })
    }

    const httpEntry = entries.find(entry => entry.name === 'Cache')
    const codeEntry = entries.find(entry => entry.name === 'Code Cache')
    const httpOk = Boolean(httpEntry?.ok)
    if (httpOk) {
      result.enabled = true
      result.mode = candidate.mode
      result.path = candidate.root
      result.httpPath = httpEntry.targetDir || ''
      result.codePath = codeEntry?.ok ? codeEntry.targetDir : ''
      result.entries = entries
      result.oldDirectories = oldDirectories
      const failed = entries.filter(entry => !entry.ok)
      if (failed.length)
        result.error = failed.map(entry => entry.error || `${entry.name} 未链接`).join('；')
      cleanupOldDirectories(oldDirectories)
      return result
    }

    // 两个缓存入口都无法链接时，把被移走的旧缓存目录恢复，继续使用 Chromium 默认缓存。
    for (const entry of entries) {
      if (!entry.ok) {
        const linkPath = path.join(partitionDir, entry.name)
        try {
          if (fs.existsSync(linkPath))
            removeLinkOrEmptyDir(linkPath)
        }
        catch {}
      }
    }
    for (const backup of oldDirectories) {
      const originalName = CACHE_ENTRIES.find(item => backup.includes(`${item.name}.tarou-old-`))?.name
      if (!originalName)
        continue
      try {
        const originalPath = path.join(partitionDir, originalName)
        if (!fs.existsSync(originalPath))
          fs.renameSync(backup, originalPath)
      }
      catch {}
    }
    lastError = entries.map(entry => entry.error).filter(Boolean).join('；') || '无法创建游戏缓存链接'
  }

  result.mode = 'default'
  result.error = lastError || '未启用程序目录游戏资源缓存'
  result.entries = []
  return result
}

export async function getDirectoryStats(directory) {
  const totals = { bytes: 0, files: 0, directories: 0, newestAt: 0, oldestAt: 0, zeroByteFiles: 0 }
  if (!directory)
    return totals
  async function walk(current) {
    let entries
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true })
    }
    catch {
      return
    }
    await Promise.all(entries.map(async (entry) => {
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        totals.directories += 1
        await walk(fullPath)
        return
      }
      if (!entry.isFile())
        return
      try {
        const stat = await fs.promises.stat(fullPath)
        totals.bytes += stat.size
        totals.files += 1
        if (stat.size === 0) totals.zeroByteFiles += 1
        if (stat.mtimeMs > totals.newestAt) totals.newestAt = stat.mtimeMs
        if (!totals.oldestAt || stat.mtimeMs < totals.oldestAt) totals.oldestAt = stat.mtimeMs
      }
      catch {}
    }))
  }
  await walk(directory)
  return totals
}

export async function checkGameCache({ userDataDir, cacheRoot, partitionName = 'versusia-game', expectedHttpPath = '', expectedCodePath = '' }) {
  const checks = []
  const add = (id, label, status, detail) => checks.push({ id, label, status, detail })
  const formatBytes = (bytes) => {
    const value = Number(bytes) || 0
    if (value < 1024) return `${value} B`
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
    if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(2)} MB`
    return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`
  }
  let stats = { bytes: 0, files: 0, directories: 0, newestAt: 0, oldestAt: 0, zeroByteFiles: 0 }
  if (!cacheRoot) {
    add('cache-root', '共享缓存目录', 'FAIL', '未初始化资源缓存目录')
  }
  else {
    try {
      fs.mkdirSync(cacheRoot, { recursive: true })
      const probe = path.join(cacheRoot, `.tarou-check-${process.pid}`)
      fs.writeFileSync(probe, 'ok')
      fs.unlinkSync(probe)
      add('cache-writable', '缓存目录可写', 'PASS', cacheRoot)
    }
    catch (error) {
      add('cache-writable', '缓存目录可写', 'FAIL', `${cacheRoot}：${error?.message || error}`)
    }
    stats = await getDirectoryStats(cacheRoot)
    add('cache-usage', '缓存占用', 'INFO', `${formatBytes(stats.bytes)} · ${stats.files} 个文件 · ${stats.directories} 个目录`)
    if (stats.files === 0)
      add('cache-populated', '缓存内容', 'INFO', '尚未写入缓存，首次加载游戏后会自动生成')
    else if (stats.zeroByteFiles > 0)
      add('cache-empty-files', '空缓存文件', 'WARN', `发现 ${stats.zeroByteFiles} 个 0 字节文件`)
    else
      add('cache-empty-files', '空缓存文件', 'PASS', '未发现 0 字节缓存文件')
    if (expectedHttpPath && !fs.existsSync(expectedHttpPath))
      add('cache-http-dir', 'HTTP 缓存目录', 'WARN', `目录不存在：${expectedHttpPath}`)
    if (expectedCodePath && !fs.existsSync(expectedCodePath))
      add('cache-code-dir', '代码缓存目录', 'WARN', `目录不存在：${expectedCodePath}`)
  }
  try {
    const target = cacheRoot || userDataDir
    const stat = fs.statfsSync(target)
    const free = Number(stat.bfree) * Number(stat.bsize)
    const total = Number(stat.blocks) * Number(stat.bsize)
    const status = free < 512 * 1024 * 1024 ? 'WARN' : 'PASS'
    add('disk-space', '磁盘剩余空间', status, `${formatBytes(free)} 可用 / ${formatBytes(total)} 总计`)
  }
  catch (error) {
    add('disk-space', '磁盘剩余空间', 'INFO', `无法读取磁盘空间：${error?.message || error}`)
  }
  const partitionDir = path.join(userDataDir, 'Partitions', partitionName || 'versusia-game')
  add('partition-dir', '当前账户分区目录', fs.existsSync(partitionDir) ? 'PASS' : 'WARN', fs.existsSync(partitionDir) ? partitionDir : `尚未创建：${partitionDir}`)
  const entries = [
    { name: 'Cache', expected: expectedHttpPath, label: 'HTTP 缓存链接' },
    { name: 'Code Cache', expected: expectedCodePath, label: '代码缓存链接' },
  ]
  for (const item of entries) {
    const linkPath = path.join(partitionDir, item.name)
    try {
      const stat = fs.lstatSync(linkPath)
      if (stat.isSymbolicLink()) {
        let target = ''
        try { target = fs.readlinkSync(linkPath) } catch {}
        const resolvedTarget = target ? path.resolve(path.dirname(linkPath), target) : ''
        const expected = item.expected ? path.resolve(item.expected) : ''
        if (!expected || resolvedTarget.toLowerCase() === expected.toLowerCase())
          add(`link-${item.name}`, item.label, 'PASS', `已链接到 ${resolvedTarget || item.expected}`)
        else
          add(`link-${item.name}`, item.label, 'WARN', `当前指向 ${resolvedTarget}，期望 ${expected}`)
      }
      else {
        add(`link-${item.name}`, item.label, 'WARN', '当前使用分区默认缓存目录，未链接到共享资源缓存')
      }
    }
    catch {
      add(`link-${item.name}`, item.label, 'INFO', '尚未创建（首次加载游戏后生成）')
    }
  }
  try {
    const stale = fs.readdirSync(partitionDir).filter(name => name.includes('.tarou-old-'))
    if (stale.length)
      add('stale-backups', '旧缓存备份', 'WARN', `发现 ${stale.length} 个待清理备份：${stale.slice(0, 3).join(', ')}`)
    else
      add('stale-backups', '旧缓存备份', 'PASS', '没有残留备份目录')
  }
  catch {
    add('stale-backups', '旧缓存备份', 'INFO', '分区目录尚未创建')
  }
  const summary = { pass: 0, info: 0, warn: 0, fail: 0 }
  for (const check of checks) {
    if (check.status === 'PASS') summary.pass += 1
    else if (check.status === 'WARN') summary.warn += 1
    else if (check.status === 'FAIL') summary.fail += 1
    else summary.info += 1
  }
  return { ok: summary.fail === 0, checks, summary, stats, checkedAt: Date.now() }
}

