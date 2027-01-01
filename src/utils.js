export const categoryMeta = {
  profile: { label: '玩家资料', color: 'gold' },
  gacha: { label: '抽卡', color: 'cyan' },
  'battle-start': { label: '战斗开始', color: 'red' },
  'battle-action': { label: '战斗动作', color: 'orange' },
  'battle-result': { label: '战斗结算', color: 'red' },
  ws: { label: 'WebSocket', color: 'violet' },
  home: { label: '首页', color: 'blue' },
  party: { label: '队伍', color: 'blue' },
  quest: { label: '副本', color: 'green' },
  artifact: { label: '神器', color: 'orange' },
  dungeon: { label: '肉鸽', color: 'violet' },
  event: { label: '活动', color: 'pink' },
  other: { label: '其他接口', color: 'slate' },
}

export function metaFor(kind) {
  return categoryMeta[kind] || categoryMeta.other
}

export function formatNumber(value) {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value)))
    return '—'
  return Number(value).toLocaleString('zh-CN')
}

export function formatPercent(value) {
  if (!Number.isFinite(Number(value)))
    return '0%'
  return `${Math.max(0, Math.min(100, Number(value) * 100)).toFixed(1)}%`
}

export function formatTime(value, withDate = false) {
  if (!value)
    return '—'
  const date = new Date(value)
  const pad = n => String(n).padStart(2, '0')
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  return withDate
    ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`
    : time
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined)
    return '—'
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms}ms`
}

export function shortPath(url) {
  try {
    const target = new URL(url)
    return target.pathname + target.search
  }
  catch {
    return url
  }
}

export function prettyPreview(value) {
  if (value === null || value === undefined || value === '')
    return '（无数据）'
  if (typeof value !== 'string')
    return JSON.stringify(value, null, 2)
  const trimmed = value.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2)
    }
    catch {
      return value
    }
  }
  return value
}
