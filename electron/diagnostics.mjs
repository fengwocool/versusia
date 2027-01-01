import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import dns from 'node:dns/promises'
import nodeNet from 'node:net'
import { app, net, screen } from 'electron'

function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(2)} MB`
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function timestamp(date = new Date()) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function withTimeout(promise, ms, label = '操作超时') {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

async function checkDns(host) {
  try {
    const result = await withTimeout(dns.lookup(host, { all: true }), 4000, 'DNS 查询超时')
    const addresses = Array.isArray(result) ? result.map(item => item.address) : []
    return { status: addresses.length ? 'PASS' : 'WARN', detail: addresses.length ? `${host} → ${addresses.slice(0, 3).join(', ')}` : '未解析到地址', addresses }
  }
  catch (error) {
    return { status: 'FAIL', detail: `DNS 查询失败：${error?.message || error}`, addresses: [] }
  }
}

function checkTcp(host, port = 443) {
  return new Promise((resolve) => {
    const started = Date.now()
    const socket = new nodeNet.Socket()
    let done = false
    const finish = (result) => {
      if (done) return
      done = true
      try { socket.destroy() } catch {}
      resolve(result)
    }
    socket.setTimeout(4000)
    socket.once('connect', () => finish({ status: 'PASS', detail: `${host}:${port} 连接成功（${Date.now() - started} ms）` }))
    socket.once('timeout', () => finish({ status: 'FAIL', detail: `${host}:${port} 连接超时` }))
    socket.once('error', error => finish({ status: 'FAIL', detail: `${host}:${port} 连接失败：${error?.message || error}` }))
    try {
      socket.connect(port, host)
    }
    catch (error) {
      finish({ status: 'FAIL', detail: `${host}:${port} 连接失败：${error?.message || error}` })
    }
  })
}

async function checkHttps(url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const response = await net.fetch(url, { method: 'GET', redirect: 'manual', signal: controller.signal })
    try { await response.body?.cancel?.() } catch {}
    const ok = response.status > 0 && response.status < 500
    return { status: ok ? 'PASS' : 'WARN', detail: `HTTPS ${response.status} ${response.statusText || ''}`.trim() }
  }
  catch (error) {
    const aborted = error?.name === 'AbortError'
    return { status: 'FAIL', detail: aborted ? 'HTTPS 检测超时（6 秒）' : `HTTPS 检测失败：${error?.message || error}` }
  }
  finally {
    clearTimeout(timer)
  }
}

function collectDisk(targetPath) {
  try {
    const stat = fs.statfsSync(targetPath)
    const total = Number(stat.blocks) * Number(stat.bsize)
    const free = Number(stat.bfree) * Number(stat.bsize)
    return { ok: true, total, free, totalText: formatBytes(total), freeText: formatBytes(free) }
  }
  catch (error) {
    return { ok: false, error: String(error?.message || error), total: 0, free: 0 }
  }
}

export async function generateDiagnosticsReport(context) {
  const {
    rootDir,
    state,
    persistence,
    logger,
    gameCacheSetup,
    currentProfile,
    userScripts = [],
    cacheCheck,
    proxyConfig,
    proxyResolved,
    profilesInfo,
    profilesFilePath,
  } = context
  const now = new Date()
  const checks = []
  const addCheck = (id, label, status, detail) => checks.push({ id, label, status, detail })

  addCheck('app', '程序运行状态', 'PASS', `${app.getName()} ${app.getVersion()}（${app.isPackaged ? '安装版' : '开发模式'}）`)

  const cpuList = os.cpus() || []
  const system = {
    platform: process.platform,
    arch: process.arch,
    release: os.release(),
    version: os.version?.() || '',
    hostname: os.hostname(),
    cpuModel: cpuList[0]?.model?.trim() || '',
    cpuCount: cpuList.length,
    totalMemory: os.totalmem(),
    freeMemory: os.freemem(),
    totalMemoryText: formatBytes(os.totalmem()),
    freeMemoryText: formatBytes(os.freemem()),
    locale: app.getLocale(),
  }

  let displays = []
  try {
    displays = screen.getAllDisplays().map(display => ({
      id: display.id,
      bounds: display.bounds,
      workArea: display.workArea,
      scaleFactor: display.scaleFactor,
      primary: display.id === screen.getPrimaryDisplay().id,
    }))
  }
  catch {}

  let gpuInfo = null
  try {
    gpuInfo = await withTimeout(app.getGPUInfo('basic'), 4000, 'GPU 信息读取超时')
  }
  catch (error) {
    gpuInfo = { error: String(error?.message || error) }
  }
  let gpuFeatureStatus = {}
  try {
    gpuFeatureStatus = app.getGPUFeatureStatus() || {}
  }
  catch {}
  const gpuDevices = Array.isArray(gpuInfo?.gpuDevice)
    ? gpuInfo.gpuDevice.map(device => ({ vendorId: device.vendorId, deviceId: device.deviceId, active: Boolean(device.active), driverVersion: device.driverVersion || '' }))
    : []
  const compositing = String(gpuFeatureStatus.gpu_compositing || '')
  const gpuStatus = compositing && /disabled|unavailable/i.test(compositing) ? 'WARN' : 'PASS'
  addCheck('gpu', 'GPU 渲染状态', gpuStatus, `gpu_compositing=${compositing || '未知'}${gpuDevices.length ? ` · ${gpuDevices.length} 个 GPU 设备` : ''}`)

  const userDataDir = app.getPath('userData')
  const diagnosticsDir = path.join(userDataDir, 'diagnostics')
  const dbPath = persistence?.dbPath || profilesInfo?.profiles?.find(profile => profile.id === currentProfile?.id)?.dbPath || ''
  const logsDir = logger?.dir || path.join(userDataDir, 'logs')
  const paths = {
    userData: userDataDir,
    executable: process.execPath,
    appRoot: rootDir,
    database: dbPath,
    logsDir,
    logFile: logger?.currentFile || '',
    diagnosticsDir,
    gameCache: gameCacheSetup?.path || state?.gameCache?.path || '',
    profilesFile: profilesFilePath || '',
  }
  const disk = collectDisk(userDataDir)
  if (disk.ok) {
    const low = disk.free < 1024 * 1024 * 1024
    addCheck('disk', '数据目录磁盘空间', low ? 'WARN' : 'PASS', `${disk.freeText} 可用 / ${disk.totalText} 总计`)
  }
  else {
    addCheck('disk', '数据目录磁盘空间', 'INFO', `无法读取：${disk.error}`)
  }

  const storageInfo = (() => {
    try {
      return persistence?.info?.() || null
    }
    catch {
      return null
    }
  })()
  const storage = {
    enabled: Boolean(persistence),
    path: dbPath,
    sizeBytes: storageInfo?.sizeBytes || 0,
    sizeText: formatBytes(storageInfo?.sizeBytes || 0),
    keyCount: storageInfo?.keys?.length || 0,
    lastSavedAt: storageInfo?.lastSavedAt || 0,
    error: state?.storage?.error || '',
  }
  if (!persistence)
    addCheck('storage', '本地 SQLite 数据库', 'FAIL', storage.error || '数据库未初始化')
  else if (storage.error)
    addCheck('storage', '本地 SQLite 数据库', 'WARN', `可读取但存在保存错误：${storage.error}`)
  else
    addCheck('storage', '本地 SQLite 数据库', 'PASS', `${dbPath} · ${storage.sizeText} · ${storage.keyCount} 个键`)

  const cache = {
    ...(state?.gameCache || {}),
    path: gameCacheSetup?.path || state?.gameCache?.path || '',
    mode: gameCacheSetup?.mode || state?.gameCache?.mode || 'default',
    httpPath: gameCacheSetup?.httpPath || state?.gameCache?.httpPath || '',
    codePath: gameCacheSetup?.codePath || state?.gameCache?.codePath || '',
    hits: Number(state?.gameCache?.hits) || 0,
    misses: Number(state?.gameCache?.misses) || 0,
    hitRate: Number(state?.gameCache?.hitRate) || 0,
    check: cacheCheck || null,
  }
  if (!cacheCheck) {
    addCheck('cache', '游戏资源缓存', cache.path ? 'PASS' : 'WARN', cache.path || '未启用')
  }
  else {
    const cacheSummary = cacheCheck.summary || { pass: 0, info: 0, warn: 0, fail: 0 }
    addCheck('cache', '游戏资源缓存', cacheSummary.fail > 0 ? 'FAIL' : (cacheSummary.warn > 0 ? 'WARN' : 'PASS'),
      `${cache.path || '未启用'} · 检查 ${cacheSummary.pass} 通过 / ${cacheSummary.info} 信息 / ${cacheSummary.warn} 警告 / ${cacheSummary.fail} 失败`)
  }

  let proxy = {
    mode: proxyConfig?.mode || 'unknown',
    server: proxyConfig?.mode === 'manual' ? (proxyConfig?.server || '') : '',
    pacUrl: proxyConfig?.mode === 'pac' ? (proxyConfig?.pacUrl || '') : '',
    resolved: proxyResolved || '',
  }
  addCheck('proxy', '游戏分区代理', /失败|error/i.test(proxy.resolved) ? 'WARN' : 'PASS',
    `模式=${proxy.mode}${proxy.resolved ? ` · 解析=${proxy.resolved}` : ''}`)

  const profile = {
    current: currentProfile ? { id: currentProfile.id, name: currentProfile.name, partition: currentProfile.partition } : null,
    activeId: profilesInfo?.activeId || '',
    defaultId: profilesInfo?.defaultId || '',
    count: profilesInfo?.profiles?.length || 0,
  }
  addCheck('profile', '账户配置', 'PASS', `当前=${profile.current?.name || '默认配置'} · 共 ${profile.count} 个配置`)

  const scriptStats = {
    total: userScripts.length,
    enabled: userScripts.filter(script => script.enabled).length,
    disabled: userScripts.filter(script => !script.enabled).length,
  }
  addCheck('userscripts', '用户脚本', 'INFO', `共 ${scriptStats.total} 个（启用 ${scriptStats.enabled} / 停用 ${scriptStats.disabled}）`)

  addCheck('game', '游戏窗格与采集', 'PASS',
    `窗格数=${state?.gameWindowCount ?? 0} · 当前窗格=${(state?.connection?.activeSlot ?? 0) + 1} · UA=${state?.connection?.uaMode || 'mobile'} · 裁切=${state?.gameCropMode || 'off'} · 采集=${state?.connection?.attached ? '已连接' : '未连接'}`)

  const logFileExists = Boolean(logger?.currentFile && fs.existsSync(logger.currentFile))
  addCheck('logs', '运行日志', logFileExists ? 'PASS' : 'INFO', logger?.currentFile || logsDir)

  const networkHost = 'game.granbluefantasy.jp'
  const networkUrl = `https://${networkHost}/`
  const [dnsResult, tcpResult, httpsResult] = await Promise.all([
    checkDns(networkHost),
    checkTcp(networkHost, 443),
    checkHttps(networkUrl),
  ])
  const network = {
    host: networkHost,
    url: networkUrl,
    dns: dnsResult,
    tcp: tcpResult,
    https: httpsResult,
  }
  addCheck('network-dns', 'DNS 解析（直连）', dnsResult.status, dnsResult.detail)
  addCheck('network-tcp', 'TCP 443（直连）', tcpResult.status, tcpResult.detail)
  addCheck('network-https', 'HTTPS 检测（系统代理）', httpsResult.status, httpsResult.detail)

  const summary = { pass: 0, info: 0, warn: 0, fail: 0 }
  for (const check of checks) {
    if (check.status === 'PASS') summary.pass += 1
    else if (check.status === 'WARN') summary.warn += 1
    else if (check.status === 'FAIL') summary.fail += 1
    else summary.info += 1
  }
  const overall = summary.fail > 0 ? 'FAIL' : (summary.warn > 0 ? 'WARN' : 'PASS')

  const report = {
    format: 'versusia-diagnostics',
    version: 1,
    generatedAt: now.toISOString(),
    overall,
    summary,
    app: {
      name: app.getName(),
      version: app.getVersion(),
      packaged: app.isPackaged,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      locale: app.getLocale(),
    },
    system,
    displays,
    gpu: {
      featureStatus: gpuFeatureStatus,
      devices: gpuDevices,
      info: gpuInfo,
    },
    paths,
    disk,
    storage,
    cache,
    proxy,
    profile,
    profiles: profilesInfo ? {
      activeId: profilesInfo.activeId,
      defaultId: profilesInfo.defaultId,
      list: (profilesInfo.profiles || []).map(item => ({
        id: item.id,
        name: item.name,
        partition: item.partition,
        isActive: item.isActive,
        isDefault: item.isDefault,
        dbPath: item.dbPath,
        dbExists: item.dbExists,
      })),
    } : null,
    userscripts: {
      ...scriptStats,
      scripts: userScripts.map(script => ({
        id: script.id,
        name: script.name,
        enabled: Boolean(script.enabled),
        source: script.source,
        runAt: script.metadata?.runAt || '',
        grants: script.metadata?.grants || [],
      })),
    },
    game: {
      windowCount: state?.gameWindowCount ?? 0,
      singleSlot: state?.gameSingleSlot ?? 0,
      paneOrder: state?.gamePaneOrder || [],
      cropMode: state?.gameCropMode || 'off',
      captureMode: state?.gameCaptureMode || 'active',
      uaMode: state?.connection?.uaMode || 'mobile',
      attached: Boolean(state?.connection?.attached),
      url: state?.connection?.url || '',
      windowUi: state?.windowUi || {},
    },
    network,
    checks,
  }

  const lines = []
  lines.push('维萨西娅运行环境诊断报告')
  lines.push('='.repeat(48))
  lines.push(`生成时间: ${now.toLocaleString()}`)
  lines.push(`总体结论: ${overall}（通过 ${summary.pass} / 信息 ${summary.info} / 警告 ${summary.warn} / 失败 ${summary.fail}）`)
  lines.push('')
  lines.push('检查结果')
  lines.push('-'.repeat(48))
  for (const check of checks)
    lines.push(`[${check.status}] ${check.label}: ${check.detail}`)
  lines.push('')
  lines.push('程序与系统')
  lines.push('-'.repeat(48))
  lines.push(`程序: ${report.app.name} ${report.app.version} (${report.app.packaged ? '安装版' : '开发模式'})`)
  lines.push(`Electron: ${report.app.electron} / Chrome: ${report.app.chrome} / Node: ${report.app.node}`)
  lines.push(`语言: ${report.app.locale}`)
  lines.push(`系统: ${system.platform} ${system.release} (${system.arch})`)
  lines.push(`CPU: ${system.cpuModel || '未知'} × ${system.cpuCount}`)
  lines.push(`内存: ${system.freeMemoryText} 可用 / ${system.totalMemoryText} 总计`)
  lines.push(`显示器: ${displays.map(item => `${item.bounds.width}x${item.bounds.height}@${item.scaleFactor}${item.primary ? ' (主)' : ''}`).join('; ') || '未知'}`)
  lines.push('')
  lines.push('路径与磁盘')
  lines.push('-'.repeat(48))
  for (const [key, value] of Object.entries(paths))
    lines.push(`${key}: ${value || '—'}`)
  lines.push(`磁盘: ${disk.ok ? `${disk.freeText} 可用 / ${disk.totalText} 总计` : `读取失败 ${disk.error}`}`)
  lines.push('')
  lines.push('GPU')
  lines.push('-'.repeat(48))
  lines.push(`特性状态: ${JSON.stringify(gpuFeatureStatus)}`)
  lines.push(`设备: ${gpuDevices.length ? JSON.stringify(gpuDevices) : '未读取到设备列表'}`)
  lines.push('')
  lines.push('代理')
  lines.push('-'.repeat(48))
  lines.push(`模式: ${proxy.mode}`)
  if (proxy.server) lines.push(`服务器: ${proxy.server}`)
  if (proxy.pacUrl) lines.push(`PAC: ${proxy.pacUrl}`)
  lines.push(`解析结果: ${proxy.resolved || '—'}`)
  lines.push('')
  lines.push('缓存')
  lines.push('-'.repeat(48))
  lines.push(`目录: ${cache.path || '—'}`)
  lines.push(`模式: ${cache.mode || 'default'}`)
  lines.push(`占用: ${formatBytes(cache.stats?.bytes || cache.sizeBytes || 0)} / ${cache.stats?.files ?? cache.files ?? 0} 个文件`)
  lines.push(`会话命中率: ${(cache.hitRate * 100).toFixed(1)}%（命中 ${cache.hits} / 未命中 ${cache.misses}）`)
  if (cache.check?.checks?.length) {
    lines.push('缓存体检:')
    for (const item of cache.check.checks)
      lines.push(`  [${item.status}] ${item.label}: ${item.detail}`)
  }
  lines.push('')
  lines.push('存储与账户')
  lines.push('-'.repeat(48))
  lines.push(`数据库: ${storage.path || '—'} (${storage.sizeText}, ${storage.keyCount} 个键)`)
  lines.push(`当前配置: ${profile.current?.name || '默认配置'} (${profile.current?.id || 'default'}, ${profile.current?.partition || ''})`)
  lines.push(`配置数量: ${profile.count}，默认启动: ${profile.defaultId}`)
  lines.push(`用户脚本: ${scriptStats.total} 个（启用 ${scriptStats.enabled} / 停用 ${scriptStats.disabled}）`)
  lines.push('')
  lines.push('网络检测')
  lines.push('-'.repeat(48))
  lines.push(`DNS: [${network.dns.status}] ${network.dns.detail}`)
  lines.push(`TCP: [${network.tcp.status}] ${network.tcp.detail}`)
  lines.push(`HTTPS: [${network.https.status}] ${network.https.detail}`)
  lines.push('')
  lines.push('说明: 报告不包含账号密码、Cookies、书签内容或聊天记录。')

  fs.mkdirSync(diagnosticsDir, { recursive: true })
  const stamp = timestamp(now)
  const txtPath = path.join(diagnosticsDir, `versusia-diagnostics-${stamp}.txt`)
  const jsonPath = path.join(diagnosticsDir, `versusia-diagnostics-${stamp}.json`)
  fs.writeFileSync(txtPath, lines.join('\n'), 'utf8')
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8')
  return {
    ok: true,
    generatedAt: report.generatedAt,
    overall,
    summary,
    checks,
    txtPath,
    jsonPath,
    diagnosticsDir,
  }
}
