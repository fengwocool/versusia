import { app, BrowserWindow, nativeImage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const svg = fs.readFileSync(path.join(root, 'assets', 'icon.svg'), 'utf8')
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 256,
    height: 256,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true },
  })
  const html = `<!doctype html><html><head><style>html,body{margin:0;width:256px;height:256px;background:transparent;overflow:hidden}svg{display:block;width:256px;height:256px}</style></head><body>${svg}</body></html>`
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  await new Promise(r => setTimeout(r, 350))
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: 256, height: 256 })
  const sizes = [256, 128, 64, 48, 32, 24, 16]
  const pngs = new Map()
  for (const size of sizes) {
    const resized = size === 256 ? image : image.resize({ width: size, height: size, quality: 'best' })
    const buffer = resized.toPNG()
    pngs.set(size, buffer)
    if ([16, 48, 128, 256].includes(size))
      fs.writeFileSync(path.join(root, 'assets', `icon-${size}.png`), buffer)
  }
  // ICO containing PNG-compressed entries
  const entries = [256, 128, 64, 48, 32, 24, 16]
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  const dir = Buffer.alloc(entries.length * 16)
  let offset = 6 + dir.length
  const chunks = []
  entries.forEach((size, index) => {
    const data = pngs.get(size)
    const base = index * 16
    dir.writeUInt8(size >= 256 ? 0 : size, base)
    dir.writeUInt8(size >= 256 ? 0 : size, base + 1)
    dir.writeUInt8(0, base + 2)
    dir.writeUInt8(0, base + 3)
    dir.writeUInt16LE(1, base + 4)
    dir.writeUInt16LE(32, base + 6)
    dir.writeUInt32LE(data.length, base + 8)
    dir.writeUInt32LE(offset, base + 12)
    offset += data.length
    chunks.push(data)
  })
  fs.writeFileSync(path.join(root, 'assets', 'icon.ico'), Buffer.concat([header, dir, ...chunks]))
  image.toPNG()
  win.destroy()
  app.quit()
}).catch((error) => {
  console.error(error)
  app.exit(1)
})
