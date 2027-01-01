import type { UserScript, UserScriptDraft, UserScriptInput, UserScriptMetadata, UserScriptRunAt } from '@tarou/types/userscript'
import { GAME_HOSTS } from '../constants/game'
import { USER_SCRIPT_LIMITS } from '../constants/userScripts'

export function validateUserScriptUrl(value: unknown): string {
  if (typeof value !== 'string')
    throw new TypeError('请输入 HTTP/HTTPS 脚本地址')
  let url: URL
  try {
    url = new URL(value.trim())
  }
  catch {
    throw new TypeError('请输入合法的 HTTP/HTTPS 脚本地址')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new TypeError('脚本地址仅支持不含账号密码的 HTTP/HTTPS 链接')
  return url.href
}

function validateMatchPattern(pattern: string) {
  if (!/^(?:\*|https?):\/\/(?:\*|\*\.[\w.-]+|[\w.-]+)(?::\d+)?\/.*$/.test(pattern))
    throw new TypeError(`暂不支持的匹配规则：${pattern}`)
}

/** 只解析和校验，不执行用户代码；语法编译由客户端完成。 */
export function parseUserScript(code: unknown): UserScriptMetadata {
  if (typeof code !== 'string' || !code.trim())
    throw new TypeError('请输入脚本代码')
  if (new TextEncoder().encode(code).byteLength > USER_SCRIPT_LIMITS.maxCodeBytes)
    throw new TypeError('脚本代码不能超过 2 MiB')
  const header = code.match(/\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/)
  if (!header && /==\/?UserScript==/.test(code))
    throw new TypeError('脚本元数据头不完整')
  const fields = new Map<string, string[]>()
  for (const line of header?.[1].split(/\r?\n/) ?? []) {
    const entry = line.trim().match(/^\/\/[\t ]*@([\w:-]+)(?:[\t ]+(\S.*))?$/)
    if (!entry)
      continue
    const key = entry[1]
    const value = entry[2]?.trim() ?? ''
    const informational = ['name', 'namespace', 'version', 'description', 'author', 'icon', 'icon64', 'homepage', 'homepageURL', 'supportURL', 'updateURL', 'downloadURL', 'license', 'copyright']
    if (!['match', 'exclude-match', 'exclude', 'grant', 'connect', 'run-at', 'noframes', ...informational].includes(key) && !/^(?:name|description):/.test(key))
      throw new TypeError(`暂不支持 @${key}，请使用兼容的脚本`)
    fields.set(key, [...fields.get(key) ?? [], value])
  }
  // 两种命名风格共用同一项原生授权，避免各端维护别名权限。
  const grantAliases: Record<string, string> = {
    'GM.xmlHttpRequest': 'GM_xmlhttpRequest',
    'GM.addStyle': 'GM_addStyle',
    'GM.getValue': 'GM_getValue',
    'GM.setValue': 'GM_setValue',
    'GM.deleteValue': 'GM_deleteValue',
    'GM.listValues': 'GM_listValues',
    'GM.registerMenuCommand': 'GM_registerMenuCommand',
    'GM.unregisterMenuCommand': 'GM_unregisterMenuCommand',
    'GM.notification': 'GM_notification',
  }
  const grants = [...new Set((fields.get('grant') ?? []).map(grant => grantAliases[grant] ?? grant))]
  for (const grant of grants) {
    if (!['none', 'unsafeWindow', 'GM_xmlhttpRequest', 'GM_addStyle', 'GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_listValues', 'GM_registerMenuCommand', 'GM_unregisterMenuCommand', 'GM_notification'].includes(grant))
      throw new TypeError(`暂不支持 @grant ${grant}`)
  }
  if (grants.includes('none') && grants.length > 1)
    throw new TypeError('@grant none 不能与其他权限同时声明')
  const runAt = fields.get('run-at')?.[0] ?? 'document-idle'
  if (!['document-start', 'document-body', 'document-end', 'document-idle'].includes(runAt))
    throw new TypeError(`暂不支持执行时机 ${runAt}`)
  const matches = fields.get('match') ?? GAME_HOSTS.map(host => `*://${host}/*`)
  const excludes = [...fields.get('exclude-match') ?? [], ...fields.get('exclude') ?? []]
  for (const pattern of [...matches, ...excludes])
    validateMatchPattern(pattern)
  const connects = fields.get('connect') ?? []
  if (connects.some(host => !/^(?:\*|(?:\*\.)?[\w-]+(?:\.[\w-]+)*|\[[a-f\d:]+\])$/i.test(host)))
    throw new TypeError('暂不支持此 @connect 域名规则')
  return {
    name: fields.get('name')?.[0]?.slice(0, 160) ?? '',
    version: fields.get('version')?.[0]?.slice(0, 64) ?? '',
    description: fields.get('description')?.[0]?.slice(0, 1000) ?? '',
    matches,
    excludes,
    grants,
    connects,
    runAt: runAt as UserScriptRunAt,
  }
}

/** 注入运行时也使用该纯函数，不能捕获模块变量。 */
export function matchesUserScriptLocation(metadata: UserScriptMetadata, value: string, hosts: readonly string[]) {
  function matchesPattern(pattern: string, url: URL) {
    const [scheme, rest] = pattern.split('://')
    const slash = rest.indexOf('/')
    const host = rest.slice(0, slash).toLowerCase()
    const path = rest.slice(slash)
    const hostMatches = host === '*' || host === url.host || (host.startsWith('*.') && (url.host === host.slice(2) || url.host.endsWith(`.${host.slice(2)}`)))
    const pathExpression = path.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')
    return (scheme === '*' || `${scheme}:` === url.protocol) && hostMatches && new RegExp(`^${pathExpression}$`).test(url.pathname + url.search)
  }
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && hosts.includes(url.host)
      && metadata.matches.some(pattern => matchesPattern(pattern, url)) && !metadata.excludes.some(pattern => matchesPattern(pattern, url))
  }
  catch {
    return false
  }
}

export function matchesUserScript(metadata: UserScriptMetadata, value: string) {
  return matchesUserScriptLocation(metadata, value, GAME_HOSTS)
}

export function canUserScriptConnect(metadata: UserScriptMetadata, value: string, documentUrl: string) {
  try {
    const target = new URL(validateUserScriptUrl(value))
    const source = new URL(documentUrl)
    return target.origin === source.origin || metadata.connects.some((host) => {
      if (host === '*')
        return true
      if (host === 'self')
        return target.hostname === source.hostname
      return target.hostname === host.toLowerCase().replace(/^\*\./, '') || target.hostname.endsWith(`.${host.toLowerCase().replace(/^\*\./, '')}`)
    })
  }
  catch {
    return false
  }
}

interface ParsedUserScript {
  input: UserScriptInput
  metadata: UserScriptMetadata
}

export function parseUserScriptInput(value: unknown): ParsedUserScript {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError('无效的脚本配置')
  const input = value as Record<string, unknown>
  if (input.id !== undefined && (typeof input.id !== 'string' || !/^[\w-]{1,64}$/.test(input.id)))
    throw new TypeError('无效的脚本 ID')
  if (typeof input.name !== 'string' || input.name.length > 160 || !['code', 'url'].includes(input.source as string))
    throw new TypeError('无效的脚本名称或来源')
  const metadata = parseUserScript(input.code)
  const name = input.name.trim() || metadata.name
  if (!name)
    throw new TypeError('请填写脚本名称')
  return {
    input: {
      id: input.id as string | undefined,
      name,
      source: input.source as 'code' | 'url',
      sourceUrl: input.source === 'url' ? validateUserScriptUrl(input.sourceUrl) : '',
      code: input.code as string,
    },
    metadata,
  }
}

export function restoreUserScripts(records: unknown[], validate: (input: UserScriptInput) => void, invalidMessage: string) {
  const scripts: UserScript[] = []
  for (const record of records.slice(0, USER_SCRIPT_LIMITS.maxScripts)) {
    try {
      const { input, metadata } = parseUserScriptInput(record)
      const { enabled } = record as { enabled?: unknown }
      if (!input.id || typeof enabled !== 'boolean' || scripts.some(script => script.id === input.id))
        throw new TypeError('无效的脚本记录')
      validate(input)
      scripts.push({ ...input, id: input.id, enabled, metadata })
    }
    catch {
      console.error(invalidMessage)
    }
  }
  return scripts
}

export function findUserScript(scripts: UserScript[], id: unknown) {
  const script = scripts.find(script => script.id === id)
  if (!script)
    throw new Error('脚本不存在，请重新读取列表')
  return script
}

export function saveUserScript(scripts: UserScript[], { input, metadata }: ParsedUserScript, makeId: () => string) {
  const previous = input.id ? findUserScript(scripts, input.id) : undefined
  if (!previous && scripts.length >= USER_SCRIPT_LIMITS.maxScripts)
    throw new Error(`最多添加 ${USER_SCRIPT_LIMITS.maxScripts} 个脚本`)
  const saved = { ...input, id: previous?.id ?? makeId(), enabled: previous?.enabled ?? true, metadata }
  return previous ? scripts.map(script => script.id === previous.id ? saved : script) : [...scripts, saved]
}

export function removeUserScript(scripts: UserScript[], id: unknown) {
  const current = findUserScript(scripts, id)
  return scripts.filter(script => script.id !== current.id)
}

export function setUserScriptEnabled(scripts: UserScript[], id: unknown, enabled: boolean) {
  const current = findUserScript(scripts, id)
  return scripts.map(script => script.id === current.id ? { ...script, enabled } : script)
}

export async function updateUserScript(scripts: UserScript[], id: unknown, download: (url: string) => Promise<UserScriptDraft>) {
  const current = findUserScript(scripts, id)
  if (current.source !== 'url')
    throw new Error('代码脚本请通过编辑更新')
  const draft = await download(current.sourceUrl)
  return scripts.map(script => script.id === current.id ? { ...script, ...draft } : script)
}
