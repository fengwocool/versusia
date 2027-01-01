import { BrowserWindow } from 'electron'
import { load } from 'cheerio'
import { CHARACTER_META } from '../src/i18n/wiki/characters-meta.js'
import { WEAPON_META } from '../src/i18n/wiki/weapons-meta.js'
import { SUMMON_META } from '../src/i18n/wiki/summons-meta.js'

const HUIJI_ORIGIN = 'https://gbf.huijiwiki.com'
const HUIJI_PREFIXES = {
  characters: 'Char/',
  weapons: 'Weapon/',
  summons: 'Summon/',
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function fetchText(win, path) {
  try {
    return await win.webContents.executeJavaScript(
      `fetch(${JSON.stringify(path)}, { credentials: 'include' }).then(async (response) => ({ status: response.status, text: await response.text() })).catch(error => ({ status: 0, text: '', error: String(error) }))`,
    )
  }
  catch (error) {
    return { status: 0, text: '', error: String(error) }
  }
}

async function waitForHuiji(win) {
  for (let attempt = 0; attempt < 8; attempt++) {
    await sleep(attempt === 0 ? 1200 : 1000)
    const result = await fetchText(win, '/index.php?title=Special:%E6%89%80%E6%9C%89%E9%A1%B5%E9%9D%A2&namespace=0&from=A')
    if (result.status === 200 && result.text && result.text.includes('mw-allpages-body'))
      return true
  }
  return false
}

async function discoverPageTitles(win, prefix) {
  const titles = new Set()
  const visited = new Set()
  let from = prefix
  for (let page = 0; page < 80; page++) {
    if (visited.has(from))
      break
    visited.add(from)
    const path = `/index.php?title=Special:%E6%89%80%E6%9C%89%E9%A1%B5%E9%9D%A2&namespace=0&from=${encodeURIComponent(from)}&limit=500`
    let result = null
    for (let attempt = 0; attempt < 3; attempt++) {
      result = await fetchText(win, path)
      if (result.status === 200 && result.text && result.text.includes('mw-allpages-body'))
        break
      await sleep(600 + attempt * 500)
    }
    if (!result || result.status !== 200 || !result.text)
      break
    const $ = load(result.text)
    $('.mw-allpages-body a').each((_, element) => {
      const title = $(element).text().trim()
      if (title.startsWith(prefix))
        titles.add(title)
    })
    const nextHref = $('.mw-allpages-nav a[href*="from="]').last().attr('href') || ''
    const match = nextHref.match(/[?&]from=([^&]+)/)
    if (!match)
      break
    const nextFrom = decodeURIComponent(match[1].replace(/\+/g, ' '))
    if (!nextFrom || nextFrom === from)
      break
    from = nextFrom
    await sleep(80)
  }
  return titles
}

function summarizeDiscovered(titles, prefix, localMeta) {
  const known = new Set(Object.keys(localMeta || {}))
  const ids = []
  for (const title of titles) {
    const id = title.slice(prefix.length)
    if (/^\d{6,12}$/.test(id))
      ids.push(id)
  }
  const newIds = ids.filter(id => !known.has(id))
  return {
    pages: ids.length,
    matched: ids.length - newIds.length,
    newCount: newIds.length,
    newIds: newIds.slice(0, 200),
  }
}

export async function fetchHuijiDatabaseSnapshot() {
  let win = null
  try {
    win = new BrowserWindow({
      show: false,
      width: 1200,
      height: 900,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        partition: 'persist:versusia-huiji-update',
      },
    })
    win.webContents.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')
    win.loadURL(`${HUIJI_ORIGIN}/wiki/%E9%A6%96%E9%A1%B5`).catch(() => {})
    const ready = await waitForHuiji(win)
    if (!ready)
      throw new Error('灰机 Wiki 页面未能加载（可能被 Cloudflare 拦截）')
    const result = {
      source: HUIJI_ORIGIN,
      fetchedAt: Date.now(),
    }
    const metas = {
      characters: CHARACTER_META,
      weapons: WEAPON_META,
      summons: SUMMON_META,
    }
    for (const [key, prefix] of Object.entries(HUIJI_PREFIXES)) {
      const titles = await discoverPageTitles(win, prefix)
      if (!titles.size)
        throw new Error(`未能从灰机 Wiki 读取 ${prefix} 页面列表`)
      result[key] = summarizeDiscovered(titles, prefix, metas[key])
    }
    return result
  }
  finally {
    if (win && !win.isDestroyed())
      win.destroy()
  }
}
