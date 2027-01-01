<script setup>
import { computed, nextTick, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue'
import appIconUrl from '../assets/icon.svg?url'
import AppIcon from './components/AppIcon.vue'
import ArtifactView from './components/ArtifactView.vue'
import BookmarksView from './components/BookmarksView.vue'
import CharacterView from './components/CharacterView.vue'
import CombatView from './components/CombatView.vue'
import DashboardView from './components/DashboardView.vue'
import DropView from './components/DropView.vue'
import DungeonView from './components/DungeonView.vue'
import GachaView from './components/GachaView.vue'
import HistoryView from './components/HistoryView.vue'
import OdiantsView from './components/OdiantsView.vue'
import PartyView from './components/PartyView.vue'
import PatientView from './components/PatientView.vue'
import ProfilesView from './components/ProfilesView.vue'
import SettingsView from './components/SettingsView.vue'
import { CORE_VIEW_CACHE_KEY, readJsonCache, writeJsonCache } from './cache'
import { formatTime } from './utils'

const emptyState = () => ({
  app: { version: '0.2.1', demo: false, platform: 'win32', versions: {} },
  connection: { attached: false, url: '', title: '', uaMode: 'mobile', activeSlot: 0, loading: true },
  player: { uid: '', name: '', sex: '', stone: null, tickets: { single: null, ten: null }, profileUpdatedAt: 0 },
  stats: { captured: 0, parsed: 0, wsFrames: 0, battleActions: 0 },
  events: [],
  battle: null,
  homeUrl: 'https://game.granbluefantasy.jp/#mypage',
  dataLanguage: 'zh',
  gameWindowCount: 2,
  gameSingleSlot: 0,
  gamePaneOrder: [0, 1],
  gameCropMode: 'off',
  gameCaptureMode: 'active',
  windowUi: { alwaysOnTop: false, opacity: 1 },
  appearance: { theme: 'dark', accent: 'blue', lowUsage: false },
  performance: { hardwareAcceleration: true, lowUsage: false },
  profile: { id: 'default', name: '默认配置', partition: 'persist:versusia-game' },
  bookmarks: { folders: [], bookmarks: [] },
  storage: { enabled: true, engine: 'SQLite', path: '', sizeBytes: 0, keys: [], coreKeys: 0, lastSavedAt: 0, error: '' },
  core: {
    ready: false,
    lastError: '',
    lastUpdatedAt: 0,
    version: 0,
    counts: {
      decks: 0,
      battleRecords: 0,
      events: 0,
      quests: 0,
      questSettings: 0,
      artifacts: 0,
      gachaRecords: 0,
      pendingDrops: 0,
      notificationItems: 0,
      battleMemos: 0,
    },
  },
})

const state = shallowRef(emptyState())
const initialView = new URLSearchParams(location.search).get('view')
const currentView = ref(['dashboard', 'bookmarks', 'combat', 'history', 'drop', 'party', 'characters', 'artifact', 'odiant', 'gacha', 'dungeon', 'patient', 'profiles', 'settings'].includes(initialView) ? initialView : 'dashboard')
const gameRefs = [ref(null), ref(null)]
const gameWidth = ref(Math.max(220, Math.min(360, Number(localStorage.getItem('grancypher.prototype.gameWidth') ?? localStorage.getItem('tarou.prototype.gameWidth')) || 330)))
const HIDDEN_PANE_WIDTH = 320
const resizing = ref(false)
const workbenchVisible = ref((localStorage.getItem('grancypher.prototype.workbenchVisible') ?? localStorage.getItem('tarou.prototype.workbenchVisible')) !== '0')

function setGameRef(slot, el) {
  if (gameRefs[slot])
    gameRefs[slot].value = el
}

const activeSlot = computed(() => Number(state.value.connection?.activeSlot) === 1 ? 1 : 0)
const gameWindowCount = computed(() => Number(state.value.gameWindowCount) === 1 ? 1 : 2)
const singleGameSlot = computed(() => Number(state.value.gameSingleSlot) === 1 ? 1 : 0)
const paneOrder = computed(() => {
  const order = state.value.gamePaneOrder
  if (Array.isArray(order) && order.length === 2 && order.includes(0) && order.includes(1) && order[0] !== order[1])
    return [order[0] === 1 ? 1 : 0, order[1] === 1 ? 1 : 0]
  return [0, 1]
})
const visibleGameSlots = computed(() => gameWindowCount.value === 1 ? [singleGameSlot.value] : paneOrder.value)
const gamePaneWidth = computed(() => workbenchVisible.value ? gameWidth.value : HIDDEN_PANE_WIDTH)
const gameDockWidth = computed(() => gamePaneWidth.value * visibleGameSlots.value.length + (workbenchVisible.value ? 8 * Math.max(0, visibleGameSlots.value.length - 1) : 0))
watch(gameDockWidth, width => {
  if (!workbenchVisible.value)
    window.tarou?.setWorkbenchVisible?.(false, width)
})
const alwaysOnTop = computed(() => Boolean(state.value.windowUi?.alwaysOnTop))
const windowOpacity = computed(() => {
  const value = Number(state.value.windowUi?.opacity)
  return Number.isFinite(value) ? Math.max(0.3, Math.min(1, Math.round(value * 10) / 10)) : 1
})
const cropMode = computed(() => ['off', 'auto', 'compact', 'standard'].includes(state.value.gameCropMode) ? state.value.gameCropMode : 'off')
const cropModeLabel = computed(() => ({ off: '裁切关闭', auto: '自动裁切', compact: '紧凑裁切', standard: '标准裁切' }[cropMode.value] || '裁切关闭'))
const opacityLabel = computed(() => `${Math.round(windowOpacity.value * 100)}%`)

function setActiveSlot(slot) {
  window.tarou?.setActiveGameSlot(slot)
}

function slotGameAction(slot, action) {
  window.tarou?.gameAction(action, undefined, slot)
}

function setGameWindowCount(count) {
  window.tarou?.setGameWindowCount(count)
}

function closeGameSlot(slot) {
  window.tarou?.closeGameSlot(slot)
}

function openSecondPane() {
  window.tarou?.openSecondPane()
}

function swapGamePanes() {
  window.tarou?.swapGamePanes()
}

function cycleGameCropMode() {
  window.tarou?.cycleGameCropMode()
}

function toggleWorkbench() {
  workbenchVisible.value = !workbenchVisible.value
  localStorage.setItem('grancypher.prototype.workbenchVisible', workbenchVisible.value ? '1' : '0')
  window.tarou?.setWorkbenchVisible?.(workbenchVisible.value, gameDockWidth.value)
  if (workbenchVisible.value)
    refreshCoreView()
  nextTick(() => {
    scheduleBoundsSync()
    setTimeout(syncGameBounds, 160)
  })
}

function toggleAlwaysOnTop() {
  window.tarou?.setWindowAlwaysOnTop(!alwaysOnTop.value)
}

function cycleWindowOpacity() {
  const next = windowOpacity.value <= 0.31 ? 1 : Math.round((windowOpacity.value - 0.1) * 10) / 10
  window.tarou?.setWindowOpacity(next)
}

function openQuickAccess() {
  window.tarou?.gameAction('quick-access')
}

const navItems = [
  { key: 'dashboard', label: '概览', icon: 'dashboard', component: DashboardView, stateful: true },
  { key: 'bookmarks', label: '书签', icon: 'bookmark', component: BookmarksView, stateful: true },
  { key: 'combat', label: '战斗', icon: 'swords', component: CombatView, stateful: true },
  { key: 'history', label: '记录', icon: 'history', component: HistoryView, stateful: true },
  { key: 'drop', label: '掉落', icon: 'package', component: DropView, stateful: true },
  { key: 'party', label: '队伍', icon: 'users', component: PartyView, stateful: true },
  { key: 'characters', label: '养成', icon: 'layers', component: CharacterView, stateful: true },
  { key: 'artifact', label: '神器', icon: 'sparkles', component: ArtifactView, stateful: true },
  { key: 'odiant', label: '禁祸', icon: 'shield', component: OdiantsView, stateful: true },
  { key: 'gacha', label: '抽卡', icon: 'crystal', component: GachaView, stateful: true },
  { key: 'dungeon', label: '肉鸽', icon: 'map', component: DungeonView, stateful: true },
  { key: 'patient', label: '标记', icon: 'user', component: PatientView, stateful: true },
  { key: 'profiles', label: '账户', icon: 'account', component: ProfilesView, stateful: true },
  { key: 'settings', label: '设置', icon: 'settings', component: SettingsView, stateful: true },
]

const activeNav = computed(() => navItems.find(item => item.key === currentView.value) || navItems[0])
const viewProps = computed(() => activeNav.value.stateful ? { state: state.value } : activeNav.value.props)

const coreView = shallowRef(readJsonCache(CORE_VIEW_CACHE_KEY, null))
let coreSnapshotSeq = 0
let coreRefreshTimer = null
let coreCacheTimer = null
let pendingCoreRefresh = false

function scheduleCoreCacheWrite(snapshot) {
  if (coreCacheTimer)
    clearTimeout(coreCacheTimer)
  coreCacheTimer = setTimeout(() => {
    coreCacheTimer = null
    writeJsonCache(CORE_VIEW_CACHE_KEY, snapshot)
  }, 1600)
}

async function refreshCoreView() {
  if (!window.tarou?.getCoreSnapshot)
    return
  if (document.hidden) {
    pendingCoreRefresh = true
    return
  }
  const seq = ++coreSnapshotSeq
  try {
    const snapshot = await window.tarou.getCoreSnapshot()
    if (seq === coreSnapshotSeq && snapshot) {
      coreView.value = snapshot
      scheduleCoreCacheWrite(snapshot)
    }
  }
  catch {
    // 核心尚未就绪时保留上一次快照
  }
}

function handleVisibilityChange() {
  if (document.hidden || !pendingCoreRefresh)
    return
  pendingCoreRefresh = false
  refreshCoreView()
}

provide('coreView', coreView)
provide('refreshCoreView', refreshCoreView)

watch(() => state.value.core?.version, () => {
  if (coreRefreshTimer)
    clearTimeout(coreRefreshTimer)
  coreRefreshTimer = setTimeout(() => {
    coreRefreshTimer = null
    if (workbenchVisible.value)
      refreshCoreView()
  }, 420)
})

const connection = computed(() => state.value.connection || {})
const stats = computed(() => state.value.stats || {})

const pageLabel = computed(() => {
  if (state.value.app?.demo)
    return 'Demo · 本地模拟游戏页面'
  if (!connection.value.url)
    return '等待加载游戏页面'
  try {
    const url = new URL(connection.value.url)
    return url.host + (url.hash || url.pathname)
  }
  catch {
    return connection.value.url
  }
})

const statusText = computed(() => {
  if (connection.value.attached)
    return '抓包已连接'
  return connection.value.loading ? '正在连接游戏' : '等待游戏页面'
})

const storageStatusText = computed(() => {
  const storage = state.value.storage
  if (!storage?.enabled) return '未启用'
  if (storage.error) return '保存异常'
  if (!storage.lastSavedAt) return '等待写入'
  return `已保存 ${formatTime(storage.lastSavedAt)}`
})

function gameAction(action, payload) {
  window.tarou?.gameAction(action, payload)
}

function formatWidth(value) {
  const max = gameWindowCount.value === 1 ? 620 : 360
  return Math.max(220, Math.min(max, Math.round(value)))
}

function persistWidth() {
  localStorage.setItem('grancypher.prototype.gameWidth', String(gameWidth.value))
}

function syncGameBounds() {
  if (!window.tarou)
    return
  const bounds = gameRefs.map((entry) => {
    const el = entry.value
    if (!el)
      return null
    const rect = el.getBoundingClientRect()
    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    }
  })
  if (bounds.some(Boolean))
    window.tarou.setGameBounds(bounds)
}

let resizeObserver
let rafId = 0
function scheduleBoundsSync() {
  cancelAnimationFrame(rafId)
  rafId = requestAnimationFrame(syncGameBounds)
}

let dragStartX = 0
let dragStartWidth = 0
function startResize(event) {
  event.preventDefault()
  resizing.value = true
  dragStartX = event.clientX
  dragStartWidth = gameWidth.value
  window.tarou?.setGameVisible(false)
  event.currentTarget.setPointerCapture?.(event.pointerId)
  window.addEventListener('pointermove', onResizeMove)
  window.addEventListener('pointerup', stopResize, { once: true })
}

function onResizeMove(event) {
  if (!resizing.value) return
  gameWidth.value = formatWidth(dragStartWidth + (event.clientX - dragStartX))
  scheduleBoundsSync()
}

function stopResize() {
  if (!resizing.value) return
  resizing.value = false
  window.removeEventListener('pointermove', onResizeMove)
  persistWidth()
  nextTick(() => {
    syncGameBounds()
    window.tarou?.setGameVisible(true)
  })
}

const ACCENT_COLORS = {
  blue: '#5aa2ff',
  teal: '#5fd6c8',
  gold: '#f0c56b',
  violet: '#9b7cff',
  pink: '#ff78be',
}
const systemThemeQuery = window.matchMedia?.('(prefers-color-scheme: dark)')

function applyAppearance() {
  const appearance = state.value.appearance || {}
  const theme = ['dark', 'light', 'system'].includes(appearance.theme) ? appearance.theme : 'dark'
  const resolved = theme === 'system' ? (systemThemeQuery?.matches ? 'dark' : 'light') : theme
  const root = document.documentElement
  root.dataset.theme = resolved
  root.dataset.themePreference = theme
  root.dataset.lowUsage = appearance.lowUsage ? 'true' : 'false'
  const accentColor = ACCENT_COLORS[appearance.accent] || ACCENT_COLORS.blue
  root.style.setProperty('--blue', accentColor)
  root.style.setProperty('--accent', accentColor)
}

function onSystemThemeChange() {
  if ((state.value.appearance?.theme || 'dark') === 'system')
    applyAppearance()
}

watch(() => state.value.appearance, () => applyAppearance(), { deep: true })

let unsubscribeState
let unsubscribeToggleWorkbench = null

onMounted(async () => {
  applyAppearance()
  systemThemeQuery?.addEventListener?.('change', onSystemThemeChange)
  unsubscribeToggleWorkbench = window.tarou?.onToggleWorkbench?.(() => toggleWorkbench())
  window.tarou?.setWorkbenchVisible?.(workbenchVisible.value, gameDockWidth.value)
  if (window.tarou) {
    const initial = await window.tarou.getState()
    if (initial) state.value = initial
    unsubscribeState = window.tarou.onState((next) => {
      state.value = next
    })
  }
  await nextTick()
  refreshCoreView()
  syncGameBounds()
  setTimeout(syncGameBounds, 120)
  resizeObserver = new ResizeObserver(scheduleBoundsSync)
  for (const entry of gameRefs) {
    if (entry.value)
      resizeObserver.observe(entry.value)
  }
  window.addEventListener('resize', scheduleBoundsSync)
  document.addEventListener('visibilitychange', handleVisibilityChange)
})

onUnmounted(() => {
  systemThemeQuery?.removeEventListener?.('change', onSystemThemeChange)
  unsubscribeToggleWorkbench?.()
  unsubscribeState?.()
  if (coreRefreshTimer)
    clearTimeout(coreRefreshTimer)
  if (coreCacheTimer) {
    clearTimeout(coreCacheTimer)
    coreCacheTimer = null
  }
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  window.removeEventListener('resize', scheduleBoundsSync)
  window.removeEventListener('pointermove', onResizeMove)
})

watch(currentView, () => nextTick(scheduleBoundsSync))
watch(workbenchVisible, async () => {
  await nextTick()
  if (resizeObserver) {
    for (const entry of gameRefs) {
      if (entry.value)
        resizeObserver.observe(entry.value)
    }
  }
  scheduleBoundsSync()
  setTimeout(syncGameBounds, 160)
})
watch([gameWindowCount, singleGameSlot, () => state.value.gamePaneOrder], async () => {
  gameWidth.value = formatWidth(gameWidth.value)
  await nextTick()
  if (resizeObserver) {
    for (const entry of gameRefs) {
      if (entry.value)
        resizeObserver.observe(entry.value)
    }
  }
  scheduleBoundsSync()
  setTimeout(syncGameBounds, 160)
})
</script>

<template>
  <div class="app-shell" :class="{ resizing }">
    <header v-if="workbenchVisible" class="titlebar">
      <div class="brand">
        <div class="brand-mark"><img :src="appIconUrl" alt="" draggable="false"></div>
        <div class="brand-text">
          <strong>维萨西娅</strong>
          <span>Versusia</span>
        </div>
      </div>

      <div class="nav-controls no-drag">
        <button class="icon-btn" title="后退" @click="gameAction('back')"><AppIcon name="back" :size="16" /></button>
        <button class="icon-btn" title="前进" @click="gameAction('forward')"><AppIcon name="forward" :size="16" /></button>
        <button class="icon-btn" title="刷新游戏页面" @click="gameAction('reload')"><AppIcon name="reload" :size="16" /></button>
        <button class="icon-btn" title="打开我的主页" @click="gameAction('home')"><AppIcon name="home" :size="16" /></button>
        <button class="icon-btn" :class="{ active: alwaysOnTop }" :title="alwaysOnTop ? '取消窗口置顶 (Ctrl+Shift+T)' : '窗口置顶 (Ctrl+Shift+T)'" @click="toggleAlwaysOnTop"><AppIcon name="pin" :size="15" /></button>
        <button class="icon-btn opacity-btn" :title="`窗口透明度 ${opacityLabel}，点击降低 10% (Ctrl+Alt+Down / Ctrl+Alt+Up)`" @click="cycleWindowOpacity"><AppIcon name="opacity" :size="15" /><span>{{ opacityLabel }}</span></button>
        <button class="icon-btn" :class="{ active: cropMode !== 'off' }" :title="`${cropModeLabel}，点击切换 (Ctrl+Shift+C)`" @click="cycleGameCropMode"><AppIcon name="crop" :size="15" /></button>
        <button class="icon-btn" :class="{ active: !workbenchVisible }" :title="workbenchVisible ? '仅显示游戏窗口 (Ctrl+Shift+B)' : '恢复完整界面 (Ctrl+Shift+B)'" @click="toggleWorkbench"><AppIcon name="panel" :size="15" /></button>
        <button class="icon-btn" title="打开速达地址 (Ctrl+Shift+G)" @click="openQuickAccess"><AppIcon name="bolt" :size="15" /></button>
      </div>

      <div class="address-pill" :title="connection.url || pageLabel">
        <span class="address-dot" :class="{ online: connection.attached }" />
        <span class="address-text">{{ pageLabel }}</span>
        <span v-if="state.app?.demo" class="demo-chip">DEMO</span>
      </div>

      <div class="top-right">
        <div class="capture-pill" :class="{ online: connection.attached }">
          <span class="capture-dot" />
          {{ statusText }}
        </div>
      </div>
    </header>

    <div class="workspace" :class="{ 'workbench-hidden': !workbenchVisible }">
      <div class="game-dock" :style="{ width: `${gameDockWidth}px` }">
        <section
          v-for="slot in visibleGameSlots" :key="slot"
          class="game-pane" :class="{ active: activeSlot === slot }"
          :style="{ width: `${gamePaneWidth}px` }"
        >
          <div v-if="workbenchVisible" class="game-slot-bar no-drag">
            <span class="game-slot-dot" :class="{ live: activeSlot === slot }" />
            <span class="game-slot-title">游戏窗口 {{ slot + 1 }}</span>
            <span class="game-slot-env">同一账号 · 共享登录</span>
            <div class="game-slot-actions">
              <button class="game-slot-btn" title="后退" @click="slotGameAction(slot, 'back')"><AppIcon name="back" :size="13" /></button>
              <button class="game-slot-btn" title="前进" @click="slotGameAction(slot, 'forward')"><AppIcon name="forward" :size="13" /></button>
              <button class="game-slot-btn" title="刷新" @click="slotGameAction(slot, 'reload')"><AppIcon name="reload" :size="13" /></button>
              <button class="game-slot-btn" title="打开我的主页" @click="slotGameAction(slot, 'home')"><AppIcon name="home" :size="13" /></button>
              <button v-if="gameWindowCount === 2" class="game-slot-btn" title="交换左右窗格 (Ctrl+Shift+X)" @click="swapGamePanes"><AppIcon name="swap" :size="13" /></button>
              <button v-if="gameWindowCount === 2" class="game-slot-btn" title="关闭此窗格" @click="closeGameSlot(slot)"><AppIcon name="close" :size="13" /></button>
              <button v-else class="game-slot-btn" title="打开第二窗格" @click="openSecondPane"><AppIcon name="plus" :size="13" /></button>
              <button
                class="game-slot-activate" :class="{ active: activeSlot === slot }"
                :title="activeSlot === slot ? '当前面板数据采集自此窗口' : '切换为此窗口采集（点击窗口会自动切换）'"
                @click="setActiveSlot(slot)"
              >{{ activeSlot === slot ? '采集中' : '采集此窗' }}</button>
            </div>
          </div>
          <div :ref="el => setGameRef(slot, el)" class="game-viewport">
            <div class="game-fallback">
              <div class="fallback-mark"><AppIcon name="crystal" :size="26" /></div>
              <div class="fallback-title">Granblue Fantasy</div>
              <div class="fallback-sub">游戏视口 {{ slot + 1 }} 加载中…</div>
            </div>
          </div>
        </section>
      </div>

      <div
        v-if="workbenchVisible"
        class="splitter"
        :class="{ active: resizing }"
        title="拖动调整游戏栏宽度"
        @pointerdown="startResize"
      >
        <span class="splitter-grip" />
      </div>

      <aside v-if="workbenchVisible" class="rail">
        <div class="rail-label">工作台</div>
        <nav class="rail-nav">
          <button
            v-for="item in navItems"
            :key="item.key"
            class="rail-item"
            :class="{ active: currentView === item.key }"
            :title="item.label"
            @click="currentView = item.key"
          >
            <span class="rail-icon"><AppIcon :name="item.icon" :size="19" /></span>
            <span class="rail-text">{{ item.label }}</span>
            <span v-if="item.key === 'combat' && state.battle && !state.battle.finished" class="rail-live" />
          </button>
        </nav>
        <div class="rail-footer">
          <div class="rail-mini" title="当前采集状态">
            <AppIcon :name="connection.attached ? 'wifi' : 'clock'" :size="15" />
            <span>{{ stats.captured || 0 }}</span>
          </div>
          <div class="rail-version">v{{ state.app?.version || '0.2.1' }}</div>
        </div>
      </aside>

      <main v-if="workbenchVisible" class="content-pane">
        <component :is="activeNav.component" v-bind="viewProps" />
      </main>
    </div>

    <footer v-if="workbenchVisible" class="statusbar">
      <div class="status-left">
        <span class="status-item"><span class="status-led" :class="{ online: connection.attached }" /> {{ connection.attached ? 'CDP 已连接' : 'CDP 未连接' }}</span>
        <span class="status-sep" />
        <span class="status-item">采集 {{ stats.captured || 0 }}</span>
        <span class="status-item">解析 {{ stats.parsed || 0 }}</span>
        <span class="status-item">WS {{ stats.wsFrames || 0 }}</span>
      </div>
      <div class="status-right">
        <span class="status-item" :class="{ 'status-warn': state.storage?.error }"><AppIcon name="database" :size="12" /> {{ state.storage?.enabled ? 'SQLite' : '本地存储' }} {{ storageStatusText }}</span>
        <span class="status-sep" />
        <span class="status-item">Electron {{ state.app?.versions?.electron || '—' }}</span>
      </div>
    </footer>
  </div>
</template>
