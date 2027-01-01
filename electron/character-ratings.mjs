import { load } from 'cheerio'
import { GAMEWITH_CHARACTER_ID_MAP } from '../src/i18n/wiki/character-rating-map.js'
import { GAMEWITH_SUMMON_ID_MAP } from '../src/i18n/wiki/summon-rating-map.js'

export const GAMEWITH_CHARACTER_URL = 'https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/article/show/20722'
export const GAMEWITH_SUMMON_URL = 'https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/article/show/21495'
export const CHARACTER_RATINGS_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000

const nfkc = value => String(value || '').normalize('NFKC')
const norm = value => nfkc(value).replace(/[（(].*?[)）]/g, '').replace(/\s+/g, '').trim()
const keyify = value => nfkc(value).replace(/[＆&]/g, '&').replace(/[･・·.\s]/g, '').trim()

export function normalizeGamewithKey(value) {
  return keyify(value)
}

export async function fetchGamewithCharacterRatings() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  let html = ''
  try {
    const response = await fetch(GAMEWITH_CHARACTER_URL, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
        'accept-language': 'ja,en;q=0.8',
        accept: 'text/html,application/xhtml+xml',
      },
      signal: controller.signal,
    })
    if (!response.ok)
      throw new Error(`HTTP ${response.status}`)
    html = await response.text()
  }
  finally {
    clearTimeout(timer)
  }
  if (!html || html.length < 10000)
    throw new Error('返回页面内容异常')
  const $ = load(html)
  const ratings = {}
  const byName = {}
  $('li[data-attr]').each((_, element) => {
    const $el = $(element)
    const name = $el.find('._n').first().text().trim()
    if (!name)
      return
    const point = $el.find('._p').first().text().trim()
    const data = $el.find('._d').first()
    const rating = {
      score: point,
      farming: data.attr('data-s1') || '',
      auto: data.attr('data-s2') || '',
      hard: data.attr('data-s3') || '',
    }
    if (!rating.score && !rating.farming && !rating.auto && !rating.hard)
      return
    const fullKey = keyify(name)
    const mappedId = GAMEWITH_CHARACTER_ID_MAP[fullKey]
    if (mappedId) {
      ratings[mappedId] = rating
      return
    }
    const baseKey = keyify(norm(name))
    const shortKey = keyify(norm(name).replace(/(水着|浴衣|クリスマス|ハロウィン|バレンタイン|ドレス|ニューイヤー|正月|周年|スーパー)/g, '').replace(/^[火水風土光闇]/, ''))
    for (const key of [fullKey, baseKey, shortKey]) {
      if (key && !byName[key])
        byName[key] = rating
    }
  })
  if (!Object.keys(ratings).length)
    throw new Error('未解析到角色评分数据')
  return { fetchedAt: Date.now(), ratings, byName, source: GAMEWITH_CHARACTER_URL }
}

export async function fetchGamewithSummonRatings() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  let html = ''
  try {
    const response = await fetch(GAMEWITH_SUMMON_URL, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
        'accept-language': 'ja,en;q=0.8',
        accept: 'text/html,application/xhtml+xml',
      },
      signal: controller.signal,
    })
    if (!response.ok)
      throw new Error(`HTTP ${response.status}`)
    html = await response.text()
  }
  finally {
    clearTimeout(timer)
  }
  if (!html || html.length < 10000)
    throw new Error('返回页面内容异常')
  const $ = load(html)
  const ratings = {}
  const byName = {}
  $('tr.w-idb-element').each((_, element) => {
    const $el = $(element)
    const $cell = $el.find('td').first().clone()
    $cell.find('noscript').remove()
    const name = ($cell.text() || $el.attr('data-col1') || '').replace(/\s+/g, ' ').trim()
    if (!name)
      return
    const score = String($el.attr('data-col4') || '').trim()
    if (!score)
      return
    const fullKey = keyify(name)
    const mappedId = GAMEWITH_SUMMON_ID_MAP[fullKey]
    if (mappedId) {
      ratings[mappedId] = { score }
      return
    }
    const baseKey = keyify(norm(name))
    if (baseKey && !byName[baseKey])
      byName[baseKey] = { score }
    if (fullKey && !byName[fullKey])
      byName[fullKey] = { score }
  })
  if (!Object.keys(ratings).length)
    throw new Error('未解析到召唤石评分数据')
  return { fetchedAt: Date.now(), ratings, byName, source: GAMEWITH_SUMMON_URL }
}
