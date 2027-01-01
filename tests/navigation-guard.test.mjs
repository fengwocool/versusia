import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const MAIN_SOURCE = readFileSync(new URL('../electron/main.mjs', import.meta.url), 'utf8')

function sliceFunction(name) {
  const start = MAIN_SOURCE.indexOf(`function ${name}(`)
  assert.ok(start >= 0, `electron/main.mjs 缺少函数 ${name}`)
  let cursor = MAIN_SOURCE.indexOf('{', start)
  let depth = 0
  for (; cursor < MAIN_SOURCE.length; cursor++) {
    if (MAIN_SOURCE[cursor] === '{')
      depth++
    else if (MAIN_SOURCE[cursor] === '}') {
      depth--
      if (depth === 0)
        return MAIN_SOURCE.slice(start, cursor + 1)
    }
  }
  assert.fail(`electron/main.mjs 中 ${name} 花括号配对失败`)
}

function loadNavigationGuard() {
  const chunk = [
    'isAllowedHost',
    'normalizeQuickUrl',
    'classifyNavigationUrl',
    'openExternalUrl',
    'guardGameNavigation',
    'attachChildWindowGuard',
  ].map(sliceFunction).join('\n')
  const opened = []
  const shell = {
    openExternal(url) {
      opened.push(url)
      return Promise.resolve()
    },
  }
  const factory = new Function('GAME_HOSTS', 'isDemo', 'shell', `${chunk}\nreturn { guardGameNavigation, attachChildWindowGuard }`)
  const api = factory(['game.granbluefantasy.jp', 'gbf.game.mbga.jp', 'steam.granbluefantasy.com'], false, shell)
  return { ...api, opened }
}

function fakeWebContents() {
  const handlers = new Map()
  return {
    handlers,
    isDestroyed: () => false,
    on(name, listener) {
      if (!handlers.has(name))
        handlers.set(name, [])
      handlers.get(name).push(listener)
    },
  }
}

test('导航 guard：will-navigate 与 will-redirect 都按白名单阻止外部跳转并交系统浏览器', () => {
  const { guardGameNavigation, opened } = loadNavigationGuard()
  const wc = fakeWebContents()
  guardGameNavigation(wc)
  assert.equal(wc.handlers.get('will-navigate')?.length, 1)
  assert.equal(wc.handlers.get('will-redirect')?.length, 1)

  for (const eventName of ['will-navigate', 'will-redirect']) {
    const listener = wc.handlers.get(eventName)[0]

    const internalEvent = { prevented: false, preventDefault() { this.prevented = true } }
    listener(internalEvent, 'https://game.granbluefantasy.jp/#mypage')
    assert.equal(internalEvent.prevented, false, `${eventName} 不应拦截内部地址`)

    const before = opened.length
    const externalEvent = { prevented: false, preventDefault() { this.prevented = true } }
    listener(externalEvent, 'https://evil.example/redirected')
    assert.equal(externalEvent.prevented, true, `${eventName} 应拦截外部地址`)
    assert.equal(opened.length, before + 1, `${eventName} 应将外部地址交给系统浏览器`)
    assert.equal(opened.at(-1), 'https://evil.example/redirected')

    const invalidEvent = { prevented: false, preventDefault() { this.prevented = true } }
    listener(invalidEvent, 'file:///C:/Windows/System32/calc.exe')
    assert.equal(invalidEvent.prevented, true, `${eventName} 应拦截非 http(s) 协议`)
    assert.equal(opened.length, before + 1, `${eventName} 不应把非法协议交给系统浏览器`)
  }
})

test('导航 guard：允许的弹窗创建后挂载同一 guard，并递归保护子弹窗', () => {
  const { attachChildWindowGuard } = loadNavigationGuard()
  const childWc = fakeWebContents()
  const child = { webContents: childWc }
  attachChildWindowGuard(child)
  assert.equal(childWc.handlers.get('will-navigate')?.length, 1)
  assert.equal(childWc.handlers.get('will-redirect')?.length, 1)
  assert.equal(childWc.handlers.get('did-create-window')?.length, 1)

  // 子弹窗创建后同样挂载 will-navigate / will-redirect。
  const grandchildWc = fakeWebContents()
  childWc.handlers.get('did-create-window')[0]({ webContents: grandchildWc })
  assert.equal(grandchildWc.handlers.get('will-navigate')?.length, 1)
  assert.equal(grandchildWc.handlers.get('will-redirect')?.length, 1)

  // 书签窗口与游戏视口的弹窗创建事件都已接线。
  assert.match(MAIN_SOURCE, /win\.webContents\.on\('did-create-window',\s*attachChildWindowGuard\)/)
  assert.match(MAIN_SOURCE, /attachChildWindowGuard\(child\)/)
})
