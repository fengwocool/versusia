import { app, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

const projectRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const profileDir = process.env.TAROU_WIKI_PROFILE || 'C:/tmp/tarou-wiki-profile'
const wikiDir = path.join(projectRoot, 'src', 'i18n', 'wiki')
const cacheDir = path.join(projectRoot, 'scripts', 'wiki-cache')
fs.mkdirSync(wikiDir, { recursive: true })
fs.mkdirSync(cacheDir, { recursive: true })
app.setPath('userData', profileDir)

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function collectBossPages(wc) {
  const pages = new Map()
  for (const startFrom of ['Boss/', 'BOSS/']) {
    let from = startFrom
    for (let page = 0; page < 80; page++) {
      const data = await wc.executeJavaScript(`(async()=>{
        const url = '/index.php?title=%E7%89%B9%E6%AE%8A:%E6%89%80%E6%9C%89%E9%A1%B5%E9%9D%A2&namespace=0&from=' + encodeURIComponent(${JSON.stringify(from)});
        const r = await fetch(url, { credentials: 'include' });
        const t = await r.text();
        const d = new DOMParser().parseFromString(t, 'text/html');
        const links = [...d.querySelectorAll('.mw-allpages-body a')].map(a => ({ title: (a.textContent || '').trim(), href: a.getAttribute('href') || '' })).filter(x => /^boss\//i.test(x.title));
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
      await sleep(120)
    }
  }
  return pages
}

function extractJapanese(text) {
  const head = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 400)
  const match = head.match(/^(?:Lv\.?\s*(\d+)\s+)?([\u30a1-\u30fa\u30fc\u30fb]{2,}(?:[\u30a1-\u30fa\u30fc\u30fbA-Za-z0-9]*))/)
  if (match)
    return { level: match[1] || '', jp: match[2] }
  const field = head.match(/(?:日文名|日文名稱|日文名称)[：:\s]*([\u30a0-\u30ffー・A-Za-z0-9]+)/)
  if (field)
    return { level: '', jp: field[1] }
  return null
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { contextIsolation: true, nodeIntegration: false } })
  win.webContents.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')
  await win.loadURL('https://gbf.huijiwiki.com/wiki/%E9%A6%96%E9%A1%B5')
  await sleep(1200)
  const wc = win.webContents
  const pages = await collectBossPages(wc)
  console.log('[boss] pages', pages.size)
  const entries = [...pages.entries()]
  const cacheFile = path.join(cacheDir, 'boss-pages.json')
  let cache = {}
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) } catch {}
  const pending = entries.filter(([title]) => !cache[title])
  console.log('[boss] pending', pending.length)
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
    if (i % 80 === 0)
      console.log('[boss] fetched', i + chunk.length, '/', pending.length)
    await sleep(60)
  }
  fs.writeFileSync(cacheFile, JSON.stringify(cache, null, 2), 'utf8')
  const map = {}
  for (const [title, item] of Object.entries(cache)) {
    if (!item || item.status !== 200)
      continue
    const zhName = item.h1 || title.replace(/^Boss\//, '')
    const jpInfo = extractJapanese(item.text || '')
    if (!jpInfo || !jpInfo.jp || jpInfo.jp === zhName || !/[\u30a0-\u30ff]/.test(jpInfo.jp))
      continue
    map[jpInfo.jp] = zhName.replace(/^Lv\.?\d+\s*/i, '')
    if (jpInfo.level)
      map[`Lv${jpInfo.level} ${jpInfo.jp}`] = /^Lv/i.test(zhName) ? zhName : `Lv${jpInfo.level} ${zhName}`
  }
  const lines = `// 自动生成：碧蓝幻想中文维基 BOSS 页面\n// 生成时间：${new Date().toISOString()}\nexport const WIKI_BOSS_NAMES = ${JSON.stringify(map, null, 2)}\n`
  fs.writeFileSync(path.join(wikiDir, 'bosses.js'), lines, 'utf8')
  console.log('[boss] mappings', Object.keys(map).length)
  app.quit()
})
setTimeout(() => { console.error('[boss] TIMEOUT'); app.quit() }, 10 * 60 * 1000)
