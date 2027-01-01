import fs from 'node:fs'
import path from 'node:path'

const SENSITIVE_KEYS = /^(authorization|cookie|set-cookie|token|accounttoken|password|passwd|secret|apikey|api_key)$/i

function sanitizeString(text) {
  let value = String(text ?? '')
  value = value.replace(/(authorization\s*[:=]\s*)(?:bearer\s+)?[^\s,;"']+/gi, '$1[REDACTED]')
  value = value.replace(/\bbearer\s+[a-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
  value = value.replace(/\b(cookie|set-cookie)\s*[:=]\s*[^\r\n]+/gi, '$1: [REDACTED]')
  value = value.replace(/\b(accountToken|token|password|passwd|secret|api_key)\b\s*[:=]\s*[^\s,;"']+/gi, '$1=[REDACTED]')
  return value
}

function formatArg(arg) {
  if (typeof arg === 'string')
    return sanitizeString(arg)
  if (arg instanceof Error)
    return sanitizeString(arg.stack || arg.message)
  if (arg && typeof arg === 'object') {
    try {
      return sanitizeString(JSON.stringify(arg, (key, value) => SENSITIVE_KEYS.test(key) ? '[REDACTED]' : value))
    }
    catch {
      return sanitizeString(String(arg))
    }
  }
  return String(arg)
}

function dateStamp(date = new Date()) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

export function createLogger(logDir, options = {}) {
  const maxDays = Number(options.maxDays) || 7
  const maxBytes = Number(options.maxBytes) || 5 * 1024 * 1024
  fs.mkdirSync(logDir, { recursive: true })

  function currentFile() {
    return path.join(logDir, `versusia-${dateStamp()}.log`)
  }

  function cleanupOldLogs() {
    try {
      const cutoff = Date.now() - maxDays * 24 * 60 * 60 * 1000
      for (const name of fs.readdirSync(logDir)) {
        if (!/^tarou-.*\.log$/.test(name))
          continue
        const full = path.join(logDir, name)
        try {
          if (fs.statSync(full).mtimeMs < cutoff)
            fs.rmSync(full, { force: true })
        }
        catch {}
      }
    }
    catch {}
  }

  function rotateIfNeeded(file) {
    try {
      const stat = fs.statSync(file)
      if (stat.size > maxBytes) {
        const rotated = file.replace(/\.log$/, `-${Date.now()}.log`)
        fs.renameSync(file, rotated)
      }
    }
    catch {}
  }

  function write(level, scope, args) {
    try {
      const file = currentFile()
      rotateIfNeeded(file)
      const line = `${new Date().toISOString()} [${level}] [${scope}] ${args.map(formatArg).join(' ')}\n`
      fs.appendFileSync(file, line, 'utf8')
    }
    catch {
      // 日志写入失败不能影响应用运行
    }
  }

  cleanupOldLogs()

  return {
    dir: logDir,
    get currentFile() {
      return currentFile()
    },
    log: (scope, level, ...args) => write(level, scope, args),
    info: (...args) => write('INFO', 'app', args),
    warn: (...args) => write('WARN', 'app', args),
    error: (...args) => write('ERROR', 'app', args),
    sanitize: sanitizeString,
    cleanupOldLogs,
  }
}

export function installConsoleCapture(logger) {
  const methods = ['log', 'info', 'warn', 'error', 'debug']
  const original = Object.fromEntries(methods.map(method => [method, console[method].bind(console)]))
  const levels = { log: 'INFO', info: 'INFO', warn: 'WARN', error: 'ERROR', debug: 'DEBUG' }
  for (const method of methods) {
    console[method] = (...args) => {
      original[method](...args)
      logger.log('console', levels[method], ...args)
    }
  }
  return () => {
    for (const method of methods)
      console[method] = original[method]
  }
}
