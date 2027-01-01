import { app, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import * as cheerio from 'cheerio'

const projectRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const cacheDir = path.join(projectRoot, 'scripts', 'wiki-cache')
const wikiDir = path.join(projectRoot, 'src', 'i18n', 'wiki')
const profileDir = process.env.TAROU_WIKI_PROFILE || 'C:/tmp/tarou-wiki-profile'
const baseUrl = 'https://gbf.huijiwiki.com'

const argv = process.argv.slice(1)
const arg = (name, fallback = '') => {
  const item = argv.find(a => a.startsWith(`--${name}=`))
  return item ? item.slice(name.length + 3) : fallback
}
const mode = arg('batch', 'jobs')
const limit = Number(arg('limit', '0')) || 0
const start = Number(arg('start', '0')) || 0
const concurrency = Math.max(1, Math.min(3, Number(arg('concurrency', '2')) || 2))

fs.mkdirSync(cacheDir, { recursive: true })
fs.mkdirSync(wikiDir, { recursive: true })
app.setPath('userData', profileDir)

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function normalize(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
}

function writeModule(name, exportName, value) {
  const file = path.join(wikiDir, `${name}.js`)
  fs.writeFileSync(file, `// 自动生成：碧蓝幻想中文维基（https://gbf.huijiwiki.com/wiki/%E9%A6%96%E9%A1%B5）\nexport const ${exportName} = ${JSON.stringify(value, null, 2)}\n`, 'utf8')
  return file
}

function readModule(name, exportName, fallback) {
  const file = path.join(wikiDir, `${name}.js`)
  if (!fs.existsSync(file)) return fallback
  try {
    const text = fs.readFileSync(file, 'utf8')
    const idx = text.indexOf(`export const ${exportName} = `)
    if (idx === -1) return fallback
    return JSON.parse(text.slice(idx + `export const ${exportName} = `.length))
  }
  catch {
    return fallback
  }
}

function readCacheJson(name, fallback = null) {
  const file = path.join(cacheDir, name)
  if (!fs.existsSync(file)) return fallback
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

function writeCacheJson(name, value) {
  fs.writeFileSync(path.join(cacheDir, name), JSON.stringify(value), 'utf8')
}

function indexFromGbfData(raw) {
  if (!raw) return []
  if (raw.character) return Object.values(raw.character).map(x => ({ id: String(x.id), name: x.n || x.nc || '', jp: x.nj || '', en: x.ne || '' }))
  if (raw.summon) return Object.values(raw.summon).map(x => ({ id: String(x.id), name: x.n || x.nc || '', jp: x.nj || '', en: x.ne || '' }))
  if (raw.item) return Object.values(raw.item).map(x => ({ id: String(x.id), name: x.n || x.nc || '', jp: x.nj || '', en: x.ne || '' }))
  if (Array.isArray(raw.weapon)) return raw.weapon.map(x => ({ id: String(x.id), name: x.n || x.nc || '', jp: x.nj || '', en: x.ne || '', sk: Array.isArray(x.sk) ? x.sk : [] }))
  return []
}

function ensureIndexes() {
  const files = {
    characters: 'gbfdata-characters.json',
    summons: 'gbfdata-summons.json',
    weapons: 'gbfdata-weapons.json',
    items: 'gbfdata-items.json',
  }
  const result = {}
  for (const [key, file] of Object.entries(files)) {
    let raw = readCacheJson(file, null)
    if (!raw) raw = {}
    const list = indexFromGbfData(raw)
    result[key] = list
    if (!fs.existsSync(path.join(cacheDir, `${key}-index.json`)))
      writeCacheJson(`${key}-index.json`, list)
  }
  return result
}

function parseAbilityRows($, fallbackType = '') {
  const skills = []
  $('.ability-table').each((ti, table) => {
    const $table = $(table)
    const heading = normalize($table.prevAll('.mw-heading').first().text())
    $table.find('.ability-table-row').each((ri, row) => {
      const $row = $(row)
      if ($row.hasClass('table-header')) return
      const $chs = $row.find('.ability-name .name_chs').first()
      let name = ''
      if ($chs.length) {
        const clone = $chs.clone()
        clone.find('.tooltips-content').remove()
        name = normalize(clone.text())
      }
      let jpName = normalize($row.find('.ability-name .tooltips-content').first().text())
      if (!jpName) jpName = normalize($row.find('.ability-name .name_jp').first().text())
      if (!name) name = jpName
      if (!name && !jpName) return
      const $desc = $row.find('.ability-desc .content').first()
      let description = ''
      if ($desc.length) {
        const clone = $desc.clone()
        clone.find('.title').remove()
        description = normalize(clone.text())
      }
      const cooldown = normalize($row.find('.ability-cd .content').text())
      const rowId = $row.attr('id') || ''
      const type = rowId.match(/^(奥义|技能|被动)/)?.[1] || heading.replace(/^【([^】]+)】.*$/, '$1') || fallbackType
      skills.push({ type, name, jpName, cooldown, description })
    })
  })
  return skills
}

function getField($, title) {
  let result = ''
  $('.gbf-infobox-section').each((i, el) => {
    const t = normalize($(el).find('> .title').first().text())
    if (t === title)
      result = normalize($(el).find('> .content').first().text())
  })
  return result
}

function parseJobPage(html) {
  const $ = cheerio.load(html)
  const name = normalize($('h1.firstHeading').first().text()) || normalize($('title').text().split(' - ')[0])
  const jpName = getField($, '日文名') || normalize($('meta[name="description"]').attr('content') || '')
  const enName = getField($, '英文名')
  const skills = parseAbilityRows($)
  return { name, jpName, enName, skills }
}

function parseSummonPage(html) {
  const $ = cheerio.load(html)
  const name = normalize($('.character-item-name').first().text()) || normalize($('h1.firstHeading').first().text())
  const skills = []
  $('.ability-table').each((ti, table) => {
    const $table = $(table)
    const $heading = $table.prevAll('.mw-heading').first()
    const jpHeading = normalize($heading.find('.tooltips-content').first().text())
    const $headingClone = $heading.clone()
    $headingClone.find('.tooltips-content').remove()
    const heading = normalize($headingClone.text())
    const type = heading.match(/^【([^】]+)】/)?.[1] || heading || (ti === 0 ? '召唤' : '加护')
    const skillName = heading.replace(/^【[^】]+】/, '').trim()
    const rows = $table.find('.ability-table-row').filter((i, row) => !$(row).hasClass('table-header'))
    const descriptions = []
    let cooldown = ''
    rows.each((i, row) => {
      const $row = $(row)
      const cd = normalize($row.find('.ability-cd .content').text())
      if (cd) cooldown = cd
      const desc = normalize($row.find('.ability-desc .content').clone().find('.title').remove().end().text())
      if (desc) descriptions.push(desc)
    })
    if (skillName || descriptions.length)
      skills.push({ type, name: skillName, jpName: jpHeading || (/[\u3040-\u30ff]/.test(skillName) ? skillName : ''), cooldown, description: descriptions.join(' ') })
  })
  return { name, jpName: getField($, '日文名') || '', enName: getField($, '英文名') || '', skills }
}

function parseWeaponPage(html, indexItem = {}) {
  const $ = cheerio.load(html)
  const name = normalize($('h1.firstHeading').first().text()) || indexItem.name || ''
  const skills = parseAbilityRows($)
  return { name: name || indexItem.name || '', jpName: getField($, '日文名') || indexItem.jp || '', enName: getField($, '英文名') || indexItem.en || '', skills }
}

function parseCharacterPage(html, indexItem = {}) {
  const $ = cheerio.load(html)
  const name = normalize($('h1.firstHeading').first().text()) || indexItem.name || ''
  const skills = parseAbilityRows($)
  return { name: name || indexItem.name || '', jpName: getField($, '日文名') || indexItem.jp || '', enName: getField($, '英文名') || indexItem.en || '', skills }
}

async function loadWikiPage() {
  const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } })
  win.webContents.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')
  await win.loadURL('https://gbf.huijiwiki.com/wiki/%E9%A6%96%E9%A1%B5')
  for (let i = 0; i < 6; i++) {
    await sleep(1500)
    const title = await win.webContents.executeJavaScript('document.title').catch(() => '')
    if (title && title.includes('碧蓝幻想')) break
  }
  await sleep(800)
  return win
}

async function fetchPages(wc, paths) {
  const results = new Map()
  let cursor = 0
  const fetchOne = async (p) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      let res = null
      try {
        res = await wc.executeJavaScript(`fetch(${JSON.stringify(p)}, { credentials: 'include' }).then(async r => ({ status: r.status, url: r.url, text: await r.text() })).catch(e => ({ status: 0, error: String(e) }))`)
      }
      catch (error) {
        res = { status: 0, error: String(error) }
      }
      if (res && res.status === 200 && res.text && res.text.length > 1000) {
        results.set(p, res)
        await sleep(120)
        return
      }
      const statusText = res?.status ?? res?.error ?? 'unknown'
      console.log('[wiki] retry', p, statusText)
      await sleep(1500 + attempt * 1500)
    }
    results.set(p, { status: 0, text: '' })
  }
  const worker = async () => {
    while (cursor < paths.length) {
      const p = paths[cursor++]
      await fetchOne(p)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, paths.length) }, () => worker()))
  return results
}

async function syncItems() {
  const raw = readCacheJson('gbfdata-items.json', null)
  const list = raw?.item ? Object.values(raw.item) : []
  const items = {}
  const rewards = {}
  const normalCategories = new Set([11, 12, 13, 14, 15, 16, 20])
  for (const item of list) {
    if (item?.id == null || !item.n)
      continue
    const cats = Object.values(item.c || {}).map(Number)
    const isNormal = cats.some(cat => normalCategories.has(cat))
    const kind = isNormal ? '4' : '10'
    rewards[`${kind}_${item.id}`] = String(item.n)
    if (!items[String(item.id)])
      items[String(item.id)] = String(item.n)
  }
  const file = path.join(wikiDir, 'items.js')
  fs.writeFileSync(file, `// 自动生成：碧蓝幻想中文维基（https://gbf.huijiwiki.com/wiki/%E9%A6%96%E9%A1%B5）\nexport const WIKI_ITEMS = ${JSON.stringify(items, null, 2)}\nexport const WIKI_ITEM_REWARDS = ${JSON.stringify(rewards, null, 2)}\n`, 'utf8')
  console.log(`[wiki] items saved ${Object.keys(items).length} ids / ${Object.keys(rewards).length} reward keys -> ${file}`)
}

async function syncJobs(wc, indexes) {
  const jobIndexPath = path.join(cacheDir, 'jobs-index.json')
  let jobList = readCacheJson('jobs-index.json', null)
  if (!Array.isArray(jobList) || !jobList.length) {
    const res = await fetchPages(wc, ['/wiki/%E8%81%8C%E4%B8%9A'])
    const html = res.values().next().value?.text || ''
    const $ = cheerio.load(html)
    const seen = new Set()
    jobList = []
    $('#mw-content-text a').each((i, a) => {
      const href = $(a).attr('href') || ''
      if (!/^\/wiki\//.test(href)) return
      const anchor = normalize($(a).text())
      if (!anchor) return
      if (seen.has(href)) return
      seen.add(href)
      jobList.push({ path: href, name: anchor })
    })
    writeCacheJson('jobs-index.json', jobList)
  }
  console.log('[wiki] job list', jobList.length)
  const existing = readModule('jobs', 'WIKI_JOBS', {})
  const selected = jobList.slice(start, limit ? start + limit : undefined)
  const pending = selected.filter(item => !existing[item.name])
  // 如果已存在部分数据，按进度文件过滤更准确：按 path 完成记录
  const progress = readCacheJson('jobs-progress.json', {})
  const toFetch = selected.filter(item => !progress[item.path])
  const paths = toFetch.map(item => item.path)
  console.log('[wiki] jobs fetch', paths.length, 'of', jobList.length, 'existing jobs', Object.keys(existing).length)
  const results = await fetchPages(wc, paths)
  let added = 0
  for (const item of toFetch) {
    const res = results.get(item.path)
    if (!res || res.status !== 200 || !res.text) continue
    try {
      const parsed = parseJobPage(res.text)
      const key = parsed.jpName || parsed.name || item.name
      if (!key) continue
      existing[key] = { name: parsed.name || item.name, ...(parsed.enName ? { en: parsed.enName } : {}), skills: parsed.skills }
      progress[item.path] = Date.now()
      added++
    }
    catch (error) {
      console.warn('[wiki] parse job failed', item.path, error?.message || error)
    }
  }
  writeModule('jobs', 'WIKI_JOBS', existing)
  writeCacheJson('jobs-progress.json', progress)
  console.log(`[wiki] jobs added ${added}, total ${Object.keys(existing).length}`)
}

async function syncEntityBatch(wc, type, indexes) {
  const config = {
    characters: { prefix: '/wiki/Char/', module: 'characters', exportName: 'WIKI_CHARACTERS', index: indexes.characters, parse: parseCharacterPage },
    summons: { prefix: '/wiki/Summon/', module: 'summons', exportName: 'WIKI_SUMMONS', index: indexes.summons, parse: parseSummonPage },
    weapons: { prefix: '/wiki/Weapon/', module: 'weapons', exportName: 'WIKI_WEAPONS', index: indexes.weapons, parse: parseWeaponPage },
  }[type]
  if (!config) throw new Error(`unknown type ${type}`)
  const existing = readModule(config.module, config.exportName, {})
  const progress = readCacheJson(`${type}-progress.json`, {})
  const indexList = config.index || []
  const selected = indexList.slice(start, limit ? start + limit : undefined).filter(item => !progress[item.id])
  console.log(`[wiki] ${type} fetch ${selected.length} of ${indexList.length}, completed ${Object.keys(progress).length}`)
  const chunkSize = 40
  let added = 0
  for (let offset = 0; offset < selected.length; offset += chunkSize) {
    const chunk = selected.slice(offset, offset + chunkSize)
    const paths = chunk.map(item => `${config.prefix}${item.id}`)
    const results = await fetchPages(wc, paths)
    let chunkAdded = 0
    for (const item of chunk) {
      const p = `${config.prefix}${item.id}`
      const res = results.get(p)
      if (!res || res.status !== 200 || !res.text)
        continue
      try {
        const parsed = config.parse(res.text, item)
        const key = String(item.id)
        existing[key] = { ...parsed, name: parsed.name || item.name || '', jpName: parsed.jpName || item.jp || '', ...(parsed.enName || item.en ? { enName: parsed.enName || item.en } : {}) }
        progress[key] = Date.now()
        added++
        chunkAdded++
      }
      catch (error) {
        console.warn('[wiki] parse failed', type, item.id, error?.message || error)
      }
    }
    writeModule(config.module, config.exportName, existing)
    writeCacheJson(`${type}-progress.json`, progress)
    console.log(`[wiki] ${type} progress ${Math.min(offset + chunkSize, selected.length)}/${selected.length} (+ ${chunkAdded})`)
  }
  console.log(`[wiki] ${type} added ${added}, total ${Object.keys(existing).length}`)
}


async function discoverAllPages(wc, prefix) {
  const pages = new Map()
  let from = prefix
  for (let page = 0; page < 120; page++) {
    const data = await wc.executeJavaScript(`(async()=>{
      const url = '/index.php?title=%E7%89%B9%E6%AE%8A:%E6%89%80%E6%9C%89%E9%A1%B5%E9%9D%A2&namespace=0&from=' + encodeURIComponent(${JSON.stringify(from)});
      const r = await fetch(url, { credentials: 'include' });
      const t = await r.text();
      const d = new DOMParser().parseFromString(t, 'text/html');
      const links = [...d.querySelectorAll('.mw-allpages-body a')].map(a => ({ title: (a.textContent || '').trim(), href: a.getAttribute('href') || '' })).filter(x => x.title.startsWith(${JSON.stringify(prefix)}));
      const next = d.querySelector('.mw-allpages-nav a[href*="from="]')?.getAttribute('href') || '';
      return { links, next };
    })()`)
    for (const link of data.links)
      pages.set(link.title, link.href)
    const match = (data.next || '').match(/from=([^&]+)/)
    if (!match)
      break
    const nextFrom = decodeURIComponent(match[1].replace(/\+/g, ' '))
    if (nextFrom === from)
      break
    from = nextFrom
    await sleep(100)
  }
  return pages
}

async function syncAutoEntity(wc, type, indexes) {
  const config = {
    characters: { prefix: 'Char/', module: 'characters', exportName: 'WIKI_CHARACTERS', index: indexes.characters, parse: parseCharacterPage },
    summons: { prefix: 'Summon/', module: 'summons', exportName: 'WIKI_SUMMONS', index: indexes.summons, parse: parseSummonPage },
    weapons: { prefix: 'Weapon/', module: 'weapons', exportName: 'WIKI_WEAPONS', index: indexes.weapons, parse: parseWeaponPage },
  }[type]
  const existing = readModule(config.module, config.exportName, {})
  const progress = readCacheJson(`${type}-progress.json`, {})
  const pages = await discoverAllPages(wc, config.prefix)
  const ids = [...pages.keys()].map(title => title.slice(config.prefix.length)).filter(id => /^\d{6,12}$/.test(id) && !progress[id])
  console.log(`[wiki] auto ${type}: discovered ${pages.size}, new ${ids.length}`)
  let added = 0
  for (let offset = 0; offset < ids.length; offset += 30) {
    const chunk = ids.slice(offset, offset + 30)
    const paths = chunk.map(id => `/wiki/${config.prefix}${id}`)
    const results = await fetchPages(wc, paths)
    for (const id of chunk) {
      const res = results.get(`/wiki/${config.prefix}${id}`)
      if (!res || res.status !== 200 || !res.text)
        continue
      try {
        const parsed = config.parse(res.text, { id, name: '', jp: '', en: '' })
        if (!parsed.name || parsed.name === id || /^\d+$/.test(parsed.name) || /没有找到ID相同|数据尚未整理/.test(res.text))
          continue
        existing[id] = { ...parsed, name: parsed.name, jpName: parsed.jpName || '', ...(parsed.enName ? { enName: parsed.enName } : {}) }
        progress[id] = Date.now()
        added++
      } catch (error) {
        console.warn('[wiki] auto parse failed', type, id, error?.message || error)
      }
    }
    writeModule(config.module, config.exportName, existing)
    writeCacheJson(`${type}-progress.json`, progress)
    console.log(`[wiki] auto ${type} progress ${Math.min(offset + chunk.length, ids.length)}/${ids.length}`)
  }
  console.log(`[wiki] auto ${type} added ${added}, total ${Object.keys(existing).length}`)
  return existing
}

function extractBossJapanese(text) {
  const head = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 400)
  const match = head.match(/^(?:Lv\.?\s*(\d+)\s+)?([\u30a1-\u30fa\u30fc\u30fb]{2,}(?:[\u30a1-\u30fa\u30fc\u30fbA-Za-z0-9]*))/)
  if (match)
    return { level: match[1] || '', jp: match[2] }
  const field = head.match(/(?:日文名|日文名稱|日文名称)[：:\s]*([\u30a0-\u30ffー・A-Za-z0-9]+)/)
  if (field)
    return { level: '', jp: field[1] }
  return null
}

async function syncAutoBosses(wc) {
  const pages = new Map()
  for (const prefix of ['Boss/', 'BOSS/']) {
    const found = await discoverAllPages(wc, prefix)
    for (const [title, href] of found)
      pages.set(title, href)
  }
  const cacheFile = path.join(cacheDir, 'boss-pages.json')
  let cache = readCacheJson('boss-pages.json', {})
  const pending = [...pages.entries()].filter(([title]) => !cache[title])
  console.log(`[wiki] auto bosses: discovered ${pages.size}, new ${pending.length}`)
  for (let i = 0; i < pending.length; i += 8) {
    const chunk = pending.slice(i, i + 8)
    const data = await wc.executeJavaScript(`(async()=>{
      const items = ${JSON.stringify(chunk.map(([title, href]) => ({ title, href })))};
      return await Promise.all(items.map(async item => {
        try {
          const r = await fetch(item.href, { credentials: 'include' });
          const t = await r.text();
          const d = new DOMParser().parseFromString(t, 'text/html');
          const content = d.querySelector('#mw-content-text') || d.body;
          return { title: item.title, status: r.status, h1: (d.querySelector('h1.firstHeading')?.textContent || '').trim(), text: (content.textContent || '').replace(/\\s+/g, ' ').slice(0, 500) };
        } catch (error) { return { title: item.title, status: 0, error: String(error) } }
      }));
    })()`)
    for (const item of data)
      cache[item.title] = item
    await sleep(50)
  }
  writeCacheJson('boss-pages.json', cache)
  const map = {}
  for (const [title, item] of Object.entries(cache)) {
    if (!item || item.status !== 200)
      continue
    const zhName = item.h1 || title.replace(/^boss\//i, '')
    const jpInfo = extractBossJapanese(item.text || '')
    if (!jpInfo || !jpInfo.jp || jpInfo.jp === zhName || !/[\u30a0-\u30ff]/.test(jpInfo.jp))
      continue
    map[jpInfo.jp] = zhName.replace(/^Lv\.?\d+\s*/i, '')
    if (jpInfo.level)
      map[`Lv${jpInfo.level} ${jpInfo.jp}`] = /^Lv/i.test(zhName) ? zhName : `Lv${jpInfo.level} ${zhName}`
  }
  fs.writeFileSync(path.join(wikiDir, 'bosses.js'), `// 自动生成：碧蓝幻想中文维基 BOSS 页面\n// 生成时间：${new Date().toISOString()}\nexport const WIKI_BOSS_NAMES = ${JSON.stringify(map, null, 2)}\n`, 'utf8')
  console.log(`[wiki] auto bosses saved ${Object.keys(map).length} mappings`)
}

async function syncAuto(wc, indexes) {
  async function safeRun(label, fn) {
    try { return await fn() }
    catch (error) { console.warn('[wiki] auto', label, 'failed:', error?.message || error); return null }
  }
  const chars = await safeRun('characters', () => syncAutoEntity(wc, 'characters', indexes)) || readModule('characters', 'WIKI_CHARACTERS', {})
  const summons = await safeRun('summons', () => syncAutoEntity(wc, 'summons', indexes)) || readModule('summons', 'WIKI_SUMMONS', {})
  const weapons = await safeRun('weapons', () => syncAutoEntity(wc, 'weapons', indexes)) || readModule('weapons', 'WIKI_WEAPONS', {})
  const charNames = { ...readModule('names', 'WIKI_CHARACTER_NAMES', {}) }
  const summonNames = { ...readModule('names', 'WIKI_SUMMON_NAMES', {}) }
  const weaponNames = { ...readModule('names', 'WIKI_WEAPON_NAMES', {}) }
  const validName = (id, name) => Boolean(name) && name !== id && !/^\d+$/.test(name)
  for (const [id, item] of Object.entries(chars)) if (validName(id, item?.name)) charNames[id] = item.name
  for (const [id, item] of Object.entries(summons)) if (validName(id, item?.name)) summonNames[id] = item.name
  for (const [id, item] of Object.entries(weapons)) if (validName(id, item?.name)) weaponNames[id] = item.name
  const file = path.join(wikiDir, 'names.js')
  fs.writeFileSync(file, `// 自动生成：碧蓝幻想中文维基（https://gbf.huijiwiki.com/wiki/%E9%A6%96%E9%A1%B5）\nexport const WIKI_CHARACTER_NAMES = ${JSON.stringify(charNames, null, 2)}\nexport const WIKI_SUMMON_NAMES = ${JSON.stringify(summonNames, null, 2)}\nexport const WIKI_WEAPON_NAMES = ${JSON.stringify(weaponNames, null, 2)}\n`, 'utf8')
  console.log(`[wiki] auto names saved chars=${Object.keys(charNames).length} summons=${Object.keys(summonNames).length} weapons=${Object.keys(weaponNames).length}`)
  await safeRun('bosses', () => syncAutoBosses(wc))
}

app.whenReady().then(async () => {
  try {
    const indexes = ensureIndexes()
    // 初始化占位模块
    for (const [name, exp] of [['characters', 'WIKI_CHARACTERS'], ['summons', 'WIKI_SUMMONS'], ['weapons', 'WIKI_WEAPONS']]) {
      const file = path.join(wikiDir, `${name}.js`)
      if (!fs.existsSync(file)) writeModule(name, exp, {})
    }
    if (mode === 'items') {
      await syncItems()
    }
    else if (mode === 'names') {
      const chars = Object.fromEntries((indexes.characters || []).map(x => [x.id, x.name]).filter(([, name]) => name))
      const summons = Object.fromEntries((indexes.summons || []).map(x => [x.id, x.name]).filter(([, name]) => name))
      const weapons = Object.fromEntries((indexes.weapons || []).map(x => [x.id, x.name]).filter(([, name]) => name))
      const file = path.join(wikiDir, 'names.js')
      fs.writeFileSync(file, `// 自动生成：碧蓝幻想中文维基（https://gbf.huijiwiki.com/wiki/%E9%A6%96%E9%A1%B5）\nexport const WIKI_CHARACTER_NAMES = ${JSON.stringify(chars, null, 2)}\nexport const WIKI_SUMMON_NAMES = ${JSON.stringify(summons, null, 2)}\nexport const WIKI_WEAPON_NAMES = ${JSON.stringify(weapons, null, 2)}\n`, 'utf8')
      console.log(`[wiki] names saved chars=${Object.keys(chars).length} summons=${Object.keys(summons).length} weapons=${Object.keys(weapons).length} -> ${file}`)
      await syncItems()
    }
    else {
      const wc = await (async () => (await loadWikiPage()).webContents)()
      if (mode === 'jobs') await syncJobs(wc, indexes)
      else if (mode === 'auto') await syncAuto(wc, indexes)
      else if (['characters', 'summons', 'weapons'].includes(mode)) await syncEntityBatch(wc, mode, indexes)
      else if (mode === 'items') await syncItems()
      else throw new Error(`unsupported mode ${mode}`)
    }
  }
  catch (error) {
    console.error('[wiki] ERROR', error?.stack || error)
  }
  finally {
    app.quit()
  }
})

setTimeout(() => { console.error('[wiki] TIMEOUT'); app.quit() }, 30 * 60 * 1000)
