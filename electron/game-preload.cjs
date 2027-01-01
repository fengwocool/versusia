const { ipcRenderer, webFrame } = require('electron')

// 移动端页面（移动 UA）里的 CreateJS 画布只响应触摸事件；桌面鼠标点击通过预加载桥接成触摸事件，
// 让 Replicard 地图等 Canvas 按钮/节点可以用鼠标正常选择。桌面 UA 与真实触摸输入不介入。
const touchBridge = (() => {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return
  let activeTouch = null
  let lastPointerType = 'mouse'

  function isMobileGameUa() {
    const ua = navigator.userAgent || ''
    return /Android|Mobile/i.test(ua) && !/Windows NT|Macintosh/i.test(ua)
  }

  function makeTouch(canvas, x, y, id) {
    const pageX = x + (window.scrollX || 0)
    const pageY = y + (window.scrollY || 0)
    const init = { identifier: id, target: canvas, clientX: x, clientY: y, pageX, pageY, screenX: x, screenY: y }
    try {
      if (typeof Touch === 'function')
        return new Touch(init)
    }
    catch {}
    return { ...init, radiusX: 1, radiusY: 1, rotationAngle: 0, force: 1 }
  }

  function makeList(touch) {
    const list = touch ? [touch] : []
    try { Object.defineProperty(list, 'item', { value: index => list[index] || null }) } catch {}
    return list
  }

  function dispatchTouch(type, state, isEnd = false) {
    const touch = makeTouch(state.canvas, state.x, state.y, state.id)
    const changed = makeList(touch)
    const active = isEnd ? [] : changed
    let event
    try {
      if (typeof TouchEvent === 'function' && typeof Touch === 'function')
        event = new TouchEvent(type, { bubbles: true, cancelable: true, composed: true, touches: active, targetTouches: active, changedTouches: changed })
    }
    catch {}
    if (!event) {
      event = new Event(type, { bubbles: true, cancelable: true, composed: true })
      for (const [key, value] of [['touches', active], ['targetTouches', active], ['changedTouches', changed]]) {
        try { Object.defineProperty(event, key, { value, configurable: true }) } catch {}
      }
    }
    try { return state.canvas.dispatchEvent(event) } catch { return false }
  }

  function endActiveTouch(x, y) {
    if (!activeTouch)
      return
    const state = activeTouch
    activeTouch = null
    if (typeof x === 'number') state.x = x
    if (typeof y === 'number') state.y = y
    dispatchTouch('touchend', state, true)
  }

  window.addEventListener('pointerdown', (event) => {
    lastPointerType = event.pointerType || 'mouse'
  }, true)

  window.addEventListener('mousedown', (event) => {
    if (activeTouch || event.button !== 0 || !event.isTrusted || lastPointerType !== 'mouse' || !isMobileGameUa())
      return
    const canvas = event.target
    if (!(canvas instanceof HTMLCanvasElement) || !canvas.width || !canvas.height)
      return
    activeTouch = { id: 1, canvas, x: event.clientX, y: event.clientY }
    dispatchTouch('touchstart', activeTouch)
  }, true)

  window.addEventListener('mousemove', (event) => {
    if (!activeTouch)
      return
    if ((event.buttons & 1) === 0) {
      endActiveTouch(event.clientX, event.clientY)
      return
    }
    activeTouch.x = event.clientX
    activeTouch.y = event.clientY
    dispatchTouch('touchmove', activeTouch)
  }, true)

  window.addEventListener('mouseup', (event) => {
    if (!activeTouch)
      return
    activeTouch.x = event.clientX
    activeTouch.y = event.clientY
    endActiveTouch()
  }, true)

  window.addEventListener('blur', () => endActiveTouch(), true)
  document.addEventListener('mouseleave', () => endActiveTouch(), true)
  window.addEventListener('pointercancel', () => endActiveTouch(), true)

  // 游戏内 DOM 轮播（如编成页面的角色列表）主要响应触摸滑动；
  // 鼠标按住拖动超过阈值后补发触摸事件，同时兼容可横向滚动的容器。
  let domDrag = null
  let suppressClickUntil = 0

  function isEditableTarget(element) {
    if (!element)
      return false
    const tag = element.tagName
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable
  }

  function findHorizontalScroller(element) {
    let current = element
    while (current && current !== document.documentElement && current !== document.body) {
      if (current.scrollWidth > current.clientWidth + 3) {
        const style = window.getComputedStyle(current)
        if (/(auto|scroll)/.test(style.overflowX) || /(auto|scroll)/.test(style.overflow))
          return current
      }
      current = current.parentElement
    }
    return null
  }

  function finishDomDrag(event) {
    if (!domDrag)
      return
    const state = domDrag
    domDrag = null
    if (state.touchState) {
      if (typeof event?.clientX === 'number') {
        state.touchState.x = event.clientX
        state.touchState.y = event.clientY
      }
      dispatchTouch('touchend', state.touchState, true)
      if (state.moved)
        suppressClickUntil = performance.now() + 320
    }
  }

  window.addEventListener('mousedown', (event) => {
    if (activeTouch || event.button !== 0 || !event.isTrusted)
      return
    const target = event.target
    if (!(target instanceof Element) || target instanceof HTMLCanvasElement || isEditableTarget(target))
      return
    domDrag = {
      target,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      touchPrevented: false,
      touchState: null,
      scroller: findHorizontalScroller(target),
      startScrollLeft: 0,
    }
    if (domDrag.scroller)
      domDrag.startScrollLeft = domDrag.scroller.scrollLeft
  }, true)

  window.addEventListener('mousemove', (event) => {
    if (activeTouch || !domDrag)
      return
    if ((event.buttons & 1) === 0) {
      finishDomDrag(event)
      return
    }
    const dx = event.clientX - domDrag.startX
    const dy = event.clientY - domDrag.startY
    if (!domDrag.moved) {
      if (Math.hypot(dx, dy) < 5)
        return
      if (Math.abs(dx) < Math.abs(dy) * 0.65) {
        domDrag = null
        return
      }
      domDrag.moved = true
      domDrag.touchState = { id: 1, canvas: domDrag.target, x: domDrag.startX, y: domDrag.startY }
      domDrag.touchPrevented = dispatchTouch('touchstart', domDrag.touchState) || false
      try { event.preventDefault() } catch {}
    }
    domDrag.lastX = event.clientX
    domDrag.lastY = event.clientY
    if (domDrag.touchState) {
      domDrag.touchState.x = event.clientX
      domDrag.touchState.y = event.clientY
      if (dispatchTouch('touchmove', domDrag.touchState))
        domDrag.touchPrevented = true
    }
    if (domDrag.scroller && !domDrag.touchPrevented) {
      const maxScroll = Math.max(0, domDrag.scroller.scrollWidth - domDrag.scroller.clientWidth)
      domDrag.scroller.scrollLeft = Math.max(0, Math.min(maxScroll, domDrag.startScrollLeft - dx))
    }
    try { event.preventDefault() } catch {}
  }, true)

  window.addEventListener('mouseup', (event) => {
    if (!domDrag)
      return
    finishDomDrag(event)
  }, true)

  window.addEventListener('blur', () => finishDomDrag(), true)
  document.addEventListener('mouseleave', () => finishDomDrag(), true)
  window.addEventListener('pointercancel', () => finishDomDrag(), true)
  window.addEventListener('dragstart', (event) => {
    if (domDrag)
      event.preventDefault()
  }, true)
  document.addEventListener('selectstart', (event) => {
    if (domDrag?.moved)
      event.preventDefault()
  }, true)
  window.addEventListener('click', (event) => {
    if (performance.now() >= suppressClickUntil)
      return
    event.preventDefault()
    event.stopImmediatePropagation()
  }, true)
})()

// 游戏画面裁切：隐藏 Mobage / 平台栏与可选页头页脚，并在紧凑模式下按窗格宽度缩放游戏画面。
const cropBridge = (() => {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return
  let cropMode = 'off'
  let styleEl = null
  let zoomTarget = null
  let resizeTimer = null
  let applyTimer = null

  function readCropMode() {
    try {
      const mode = ipcRenderer.sendSync('game:get-crop-sync')
      return ['off', 'auto', 'compact', 'standard'].includes(mode) ? mode : 'off'
    }
    catch {
      return 'off'
    }
  }

  function resolveMode() {
    if (cropMode === 'auto')
      return (window.innerWidth || document.documentElement?.clientWidth || 0) < 520 ? 'compact' : 'standard'
    return cropMode
  }

  function ensureStyle() {
    if (!styleEl) {
      styleEl = document.createElement('style')
      styleEl.id = 'tarou-crop-style'
    }
    const parent = document.head || document.documentElement
    if (parent && styleEl.parentNode !== parent)
      parent.appendChild(styleEl)
    return styleEl
  }

  function removeStyle() {
    if (styleEl && styleEl.parentNode)
      styleEl.parentNode.removeChild(styleEl)
  }

  function resetZoom() {
    if (zoomTarget) {
      try { zoomTarget.style.zoom = '' } catch {}
      zoomTarget = null
    }
    try {
      document.documentElement.style.removeProperty('--tarou-crop-zoom')
    }
    catch {}
  }

  function applyZoom() {
    const wrapper = document.querySelector('#wrapper') || document.querySelector('.contents')
    if (!wrapper) {
      resetZoom()
      return
    }
    if (zoomTarget && zoomTarget !== wrapper)
      resetZoom()
    zoomTarget = wrapper
    try { wrapper.style.zoom = '' } catch {}
    const rect = wrapper.getBoundingClientRect()
    const natural = rect.width || wrapper.offsetWidth || 0
    const viewport = window.innerWidth || document.documentElement?.clientWidth || 0
    if (natural <= 0 || viewport <= 0)
      return
    let scale = viewport / natural
    if (!Number.isFinite(scale) || scale <= 0)
      return
    scale = Math.min(2.4, Math.max(0.55, scale))
    if (Math.abs(scale - 1) < 0.03)
      scale = 1
    if (scale !== 1) {
      try { wrapper.style.zoom = String(scale) } catch {}
    }
  }

  function applyCrop() {
    const mode = resolveMode()
    if (mode === 'off' || !document.documentElement) {
      removeStyle()
      resetZoom()
      return
    }
    const platformHide = `
#mobage-game-menubar, .mobage-game-menubar, .mbga-game-menubar, #mbga-game-menubar,
#mobage-game-container > [id*="menubar" i], #mobage-game-container > [class*="menubar" i],
#mobage-game-container > [id*="sidebar" i], #mobage-game-container > [class*="sidebar" i],
.mbga-game-chat, .mbga-game-forum,
[data-plugins-type="mbga-game-chat"], [data-plugins-type="mbga-game-forum"],
#pc-sidebar, .pc-sidebar, .cnt-pc-side, .prt-pc-side,
[class*="pc-sidebar" i], [id*="pc-sidebar" i] { display: none !important; }
html, body { overflow-x: hidden !important; }
body { margin-left: 0 !important; }
#mobage-game-container, #gree-game-container {
  left: 0 !important;
  margin-left: 0 !important;
  padding-left: 0 !important;
  width: 100% !important;
  max-width: none !important;
}
#mobage-game-container.slide-menu, #mobage-game-container[data-position-layout] {
  transform: none !important;
  -webkit-transform: none !important;
}
`
    const compactCss = `
.cnt-global-header, .cnt-global-footer, .cnt-copyright,
#treasure-footer, .cnt-global-side, .prt-global-side,
.pc-side, #pc-side, .game-sidebar { display: none !important; }
#wrapper, .wrapper {
  margin-left: 0 !important;
  margin-right: 0 !important;
  margin-bottom: 0 !important;
  padding-bottom: 0 !important;
  transform-origin: top left !important;
}
body { background: #000 !important; }
`
    const css = platformHide + (mode === 'compact' ? compactCss : '')
    ensureStyle().textContent = css
    if (mode === 'compact') {
      clearTimeout(applyTimer)
      applyTimer = setTimeout(applyZoom, 60)
    }
    else {
      clearTimeout(applyTimer)
      resetZoom()
    }
  }

  function scheduleApply(delay = 80) {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(applyCrop, delay)
  }

  cropMode = readCropMode()
  ipcRenderer.on('game:crop-config', (_event, payload) => {
    const next = payload?.mode
    cropMode = ['off', 'auto', 'compact', 'standard'].includes(next) ? next : 'off'
    scheduleApply(0)
  })
  window.addEventListener('resize', () => scheduleApply(120))
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => scheduleApply(0), { once: true })
    window.addEventListener('load', () => scheduleApply(120), { once: true })
  }
  else {
    scheduleApply(0)
  }
  // 游戏页面内容异步渲染，延迟再应用一次缩放与样式。
  setTimeout(() => scheduleApply(0), 800)
})()

const gameSlotArg = process.argv.find(arg => arg.startsWith('--tarou-game-slot='))
const gameSlot = gameSlotArg ? Number(gameSlotArg.split('=')[1]) : null
if (gameSlot === 0 || gameSlot === 1) {
  let lastReport = 0
  const reportFocus = () => {
    const now = Date.now()
    if (now - lastReport < 120)
      return
    lastReport = now
    try { ipcRenderer.send('game:slot-focus', gameSlot) } catch {}
  }
  window.addEventListener('pointerdown', reportFocus, true)
  window.addEventListener('mousedown', reportFocus, true)
  window.addEventListener('touchstart', reportFocus, true)
  window.addEventListener('keydown', reportFocus, true)
  window.addEventListener('wheel', reportFocus, { capture: true, passive: true })
  window.addEventListener('focus', reportFocus)
  document.addEventListener('pointerdown', reportFocus, true)
  document.addEventListener('mousedown', reportFocus, true)
  document.addEventListener('keydown', reportFocus, true)
  document.addEventListener('wheel', reportFocus, { capture: true, passive: true })
  const markSlot = () => {
    try { document.documentElement.dataset.tarouSlot = String(gameSlot) } catch {}
  }
  if (document.documentElement) markSlot()
  else document.addEventListener('DOMContentLoaded', markSlot, { once: true })
}

function injectScripts(runAt) {
  let scripts = []
  try {
    scripts = ipcRenderer.sendSync('userscripts:get-sync', { url: location.href, runAt }) || []
  }
  catch {
    return
  }
  for (const script of scripts) {
    try {
      const result = webFrame.executeJavaScript(script.source)
      if (result && typeof result.catch === 'function')
        result.catch(error => console.warn('[Versusia Userscript] 注入执行失败:', error?.message || error))
    }
    catch (error) {
      console.warn('[Versusia Userscript] 注入失败:', error?.message || error)
    }
  }
}

// 页面主世界用户脚本的 GM_xmlhttpRequest 桥接，由主进程按 @connect 白名单校验并发送请求。
window.addEventListener('tarou-gm-xhr-request', (event) => {
  let payload
  try {
    payload = JSON.parse(event.detail || '{}')
  }
  catch {
    return
  }
  if (!payload || typeof payload !== 'object' || !payload.requestId)
    return
  ipcRenderer.invoke('userscripts:gm-request', { ...payload, documentUrl: location.href })
    .then((result) => {
      window.dispatchEvent(new CustomEvent('tarou-gm-xhr-response', {
        detail: JSON.stringify({ requestId: payload.requestId, ...result }),
      }))
    })
    .catch((error) => {
      window.dispatchEvent(new CustomEvent('tarou-gm-xhr-response', {
        detail: JSON.stringify({
          requestId: payload.requestId,
          ok: false,
          error: String(error?.message || error),
        }),
      }))
    })
})

// 页面主世界用户脚本的 GM 存储桥接：读取由注入脚本本地缓存同步完成，写入/删除异步保存到主进程 SQLite。
window.addEventListener('tarou-gm-storage', (event) => {
  let payload
  try {
    payload = JSON.parse(event.detail || '{}')
  }
  catch {
    return
  }
  if (!payload || typeof payload !== 'object' || !payload.scriptId || !payload.op)
    return
  try { ipcRenderer.send('userscripts:gm-storage', { ...payload, documentUrl: location.href }) } catch {}
})

// 用户脚本 GM_registerMenuCommand 菜单桥接：注册到主进程，由游戏页右键菜单触发。
window.addEventListener('tarou-gm-menu-event', (event) => {
  let payload
  try {
    payload = JSON.parse(event.detail || '{}')
  }
  catch {
    return
  }
  if (!payload || typeof payload !== 'object' || !payload.scriptId)
    return
  try { ipcRenderer.send('userscripts:menu-event', { ...payload, slot: gameSlot, documentUrl: location.href }) } catch {}
})

ipcRenderer.on('userscripts:menu-invoke', (_event, payload) => {
  if (!payload || typeof payload !== 'object')
    return
  window.dispatchEvent(new CustomEvent('tarou-gm-menu-invoke', {
    detail: JSON.stringify({ scriptId: payload.scriptId, id: payload.id }),
  }))
})

function whenBodyReady(callback) {
  if (document.body) {
    callback()
    return
  }
  let done = false
  let observer
  let timer
  const run = () => {
    if (done || !document.body)
      return
    done = true
    try {
      observer?.disconnect()
    }
    catch {}
    if (timer)
      clearTimeout(timer)
    callback()
  }
  try {
    observer = new MutationObserver(run)
    observer.observe(document.documentElement || document, { childList: true, subtree: true })
  }
  catch {}
  timer = setTimeout(run, 5000)
  document.addEventListener('DOMContentLoaded', run, { once: true })
}

injectScripts('document-start')
if (document.readyState === 'loading') {
  whenBodyReady(() => injectScripts('document-body'))
  document.addEventListener('DOMContentLoaded', () => injectScripts('document-end'), { once: true })
  window.addEventListener('load', () => injectScripts('document-idle'), { once: true })
}
else {
  injectScripts('document-body')
  injectScripts('document-end')
  injectScripts('document-idle')
}
