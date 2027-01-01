import type { GameProxyConfig } from '@tarou/types/client'

/** 界面与主进程共用校验；主进程始终重新校验 IPC 参数。 */
export function normalizeGameProxyConfig(value: unknown): GameProxyConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError('无效的游戏代理配置')
  const config = value as Record<string, unknown>
  if (!['system', 'direct', 'manual', 'pac', 'acgp'].includes(config.mode as string))
    throw new TypeError('无效的代理模式')
  for (const field of ['server', 'bypassRules', 'pacUrl']) {
    if (typeof config[field] !== 'string' || config[field].length > 4096)
      throw new TypeError('代理配置字段必须是长度不超过 4096 的字符串')
  }
  const result: GameProxyConfig = {
    mode: config.mode as GameProxyConfig['mode'],
    server: (config.server as string).trim(),
    bypassRules: (config.bypassRules as string).trim(),
    pacUrl: (config.pacUrl as string).trim(),
  }

  if (result.mode === 'acgp') {
    if (typeof config.acgpRoute !== 'number' || !Number.isSafeInteger(config.acgpRoute) || config.acgpRoute < 0)
      throw new TypeError('请选择 ACGP 线路')
    result.acgpRoute = config.acgpRoute
  }
  if (result.mode === 'manual') {
    const url = parseProxyUrl(result.server, '请输入合法的代理服务器地址')
    if (!['http:', 'https:', 'socks4:', 'socks5:'].includes(url.protocol)
      || !/^(?:[\w.-]+|\[[a-f\d:.]+\])$/i.test(url.hostname)
      || url.port === '0' || (url.pathname && url.pathname !== '/') || url.search || url.hash) {
      throw new TypeError('代理地址仅支持 HTTP、HTTPS、SOCKS4、SOCKS5，且不能包含路径或查询参数')
    }
    result.server = `${url.protocol}//${url.host}`
  }
  if (result.mode === 'pac') {
    const url = parseProxyUrl(result.pacUrl, '请输入合法的 HTTP/HTTPS PAC 地址', false)
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.hash)
      throw new TypeError('PAC 地址仅支持 HTTP 或 HTTPS')
    result.pacUrl = url.href
  }
  return result
}

function parseProxyUrl(value: string, message: string, allowBareAddress = true) {
  if (!value || /\s/.test(value))
    throw new TypeError(message)
  let url: URL
  try {
    url = new URL(allowBareAddress && !value.includes('://') ? `http://${value}` : value)
  }
  catch {
    throw new TypeError(message)
  }
  if (url.username || url.password)
    throw new TypeError('暂不支持代理用户名和密码认证，请移除地址中的认证信息')
  return url
}
