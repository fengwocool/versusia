<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import UpdateSettings from './UpdateSettings.vue'
import UserScriptSettings from './UserScriptSettings.vue'
import { cacheStats, clearRendererCaches } from '../cache'
import { gbfTranslationPackInfo, resetTranslationCache } from '../i18n/gbfZh'
import { formatTime } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const connection = computed(() => props.state.connection || {})
const profile = computed(() => props.state.profile || { id: 'default', name: '默认配置', partition: 'persist:versusia-game' })
const gameWindowCount = computed(() => Number(props.state.gameWindowCount) === 1 ? 1 : 2)
const gameSingleSlot = computed(() => Number(props.state.gameSingleSlot) === 1 ? 1 : 0)
const gameCropMode = computed(() => ['off', 'auto', 'compact', 'standard'].includes(props.state.gameCropMode) ? props.state.gameCropMode : 'off')
const windowUi = computed(() => ({ alwaysOnTop: false, opacity: 1, ...(props.state.windowUi || {}) }))
const windowOpacityPercent = computed(() => Math.round((Number(windowUi.value.opacity) || 1) * 100))
const shortcutErrors = computed(() => props.state.shortcutErrors || [])
const shortcutData = ref({ actions: [], bindings: {}, quickUrl: '', errors: [] })
const quickUrlDraft = ref('')
const shortcutRecordingId = ref('')
const shortcutMessage = ref('')
const shortcutFailed = ref(false)
let shortcutKeyHandler = null
const gameCaptureMode = computed(() => props.state.gameCaptureMode === 'all' ? 'all' : 'active')
const activeCategory = ref('game')
const settingsCategories = [
  { id: 'game', label: '游戏' },
  { id: 'shortcuts', label: '快捷键' },
  { id: 'network', label: '网络' },
  { id: 'data', label: '数据与缓存' },
  { id: 'diagnostics', label: '诊断' },
  { id: 'appearance', label: '外观与性能' },
  { id: 'about', label: '脚本与关于' },
]
const appearance = computed(() => ({ theme: 'dark', accent: 'blue', lowUsage: false, ...(props.state.appearance || {}) }))
const performance = computed(() => ({ hardwareAcceleration: true, lowUsage: false, ...(props.state.performance || {}) }))
const accentOptions = [
  { id: 'blue', label: '天蓝', color: '#5aa2ff' },
  { id: 'teal', label: '青绿', color: '#5fd6c8' },
  { id: 'gold', label: '暖金', color: '#f0c56b' },
  { id: 'violet', label: '紫罗兰', color: '#9b7cff' },
  { id: 'pink', label: '樱粉', color: '#ff78be' },
]
const appearanceBusy = ref(false)
const appearanceMessage = ref('')
const performanceBusy = ref(false)
const performanceMessage = ref('')
const performanceFailed = ref(false)
const hardwareRestartRequired = ref(false)
const graphicsBackendDraft = ref(performance.value.graphicsBackend || 'default')
const gpuPreferenceDraft = ref(performance.value.gpuPreference || 'auto')
const processNameDraft = ref(performance.value.processNameAlias || '')
const graphicsOptions = [
  { id: 'default', label: '默认（由 Chromium 选择）' },
  { id: 'd3d11', label: 'Direct3D 11（ANGLE）' },
  { id: 'opengl', label: 'OpenGL' },
  { id: 'vulkan', label: 'Vulkan' },
  { id: 'swiftshader', label: 'SwiftShader（软件渲染）' },
]
const gpuOptions = [
  { id: 'auto', label: '自动选择' },
  { id: 'high-performance', label: '高性能独立显卡' },
  { id: 'low-power', label: '节能核显' },
]
function showCategory(id) {
  return activeCategory.value === 'all' || activeCategory.value === id
}
async function setTheme(theme) {
  const result = await window.tarou?.setAppearance({ theme })
  appearanceMessage.value = result?.ok ? '主题已更新' : '主题更新失败'
}
async function setAccent(accent) {
  const result = await window.tarou?.setAppearance({ accent })
  appearanceMessage.value = result?.ok ? '强调色已更新' : '强调色更新失败'
}
async function setLowUsage(enabled) {
  const result = await window.tarou?.setAppearance({ lowUsage: enabled })
  performanceFailed.value = !result?.ok
  performanceMessage.value = result?.ok ? (enabled ? '已开启低占用模式' : '已关闭低占用模式') : '设置低占用模式失败'
}
async function toggleHardwareAcceleration() {
  if (performanceBusy.value) return
  performanceBusy.value = true
  performanceFailed.value = false
  try {
    const result = await window.tarou?.setHardwareAcceleration(!performance.value.hardwareAcceleration)
    if (!result?.ok) {
      performanceFailed.value = true
      performanceMessage.value = '保存硬件加速设置失败'
      return
    }
    hardwareRestartRequired.value = Boolean(result.restartRequired)
    performanceMessage.value = result.restartRequired ? '硬件加速设置已保存，需要重启程序后生效' : '硬件加速设置已保存'
  }
  catch (error) {
    performanceFailed.value = true
    performanceMessage.value = '保存硬件加速设置失败：' + (error?.message || error)
  }
  finally {
    performanceBusy.value = false
  }
}
async function saveGraphicsSettings() {
  if (performanceBusy.value) return
  performanceBusy.value = true
  performanceFailed.value = false
  try {
    const result = await window.tarou?.setGraphicsSettings({
      graphicsBackend: graphicsBackendDraft.value,
      gpuPreference: gpuPreferenceDraft.value,
    })
    if (!result?.ok) {
      performanceFailed.value = true
      performanceMessage.value = '保存图形设置失败'
      return
    }
    hardwareRestartRequired.value = Boolean(result.restartRequired)
    performanceMessage.value = result.restartRequired ? '图形设置已保存，需要重启程序后生效' : '图形设置已保存'
  }
  catch (error) {
    performanceFailed.value = true
    performanceMessage.value = '保存图形设置失败：' + (error?.message || error)
  }
  finally {
    performanceBusy.value = false
  }
}

async function saveProcessName() {
  if (performanceBusy.value) return
  performanceBusy.value = true
  performanceFailed.value = false
  try {
    const result = await window.tarou?.setProcessNameAlias(processNameDraft.value)
    if (!result?.ok) {
      performanceFailed.value = true
      performanceMessage.value = '保存进程显示名失败'
      return
    }
    hardwareRestartRequired.value = Boolean(result.restartRequired)
    performanceMessage.value = result.restartRequired ? '进程显示名已保存，需要重启程序后生效' : '进程显示名已保存'
  }
  catch (error) {
    performanceFailed.value = true
    performanceMessage.value = '保存进程显示名失败：' + (error?.message || error)
  }
  finally {
    performanceBusy.value = false
  }
}

async function restartApp() {
  await window.tarou?.relaunchApp()
}
const appInfo = computed(() => props.state.app || {})
const versions = computed(() => appInfo.value.versions || {})
const storage = computed(() => props.state.storage || {})
const storageKeys = computed(() => storage.value.keys || [])
const core = computed(() => props.state.core || {})
const coreCounts = computed(() => core.value.counts || {})
const keyLabels = {
  player: '玩家资料',
  battle: '战斗状态',
  events: '采集事件',
  stats: '累计统计',
  settings: '应用设置',
  window: '窗口位置',
  gameProxy: '游戏代理',
  userScripts: '用户脚本',
  gameStatusMeta: '敌方 Buff 资料缓存',
  itemNames: '素材名称缓存',
  bookmarks: '书签',
  userscriptValues: '用户脚本存储',
}

const confirmingClear = ref(false)
const clearing = ref(false)
const clearMessage = ref('')
const clearFailed = ref(false)
const backupBusy = ref('')
const backupMessage = ref('')
const backupFailed = ref(false)
const notificationStatus = ref({ supported: false, volume: 0.5, platform: 'win32', loaded: false })
const notificationBusy = ref('')
const notificationMessage = ref('')
const notificationFailed = ref(false)
const proxyConfig = ref({ mode: 'system', server: '', bypassRules: '', pacUrl: '' })
const proxyResolved = ref('')
const proxyLoading = ref(true)
const proxySaving = ref(false)
const proxyError = ref('')
const proxyMessage = ref('')
const logInfo = ref({ dir: '', file: '' })
const cacheInfo = ref({ count: 0, bytes: 0 })
const cacheMessage = ref('')
const translationPack = gbfTranslationPackInfo()
const gameCacheInfo = ref({ ...(props.state.gameCache || {}) })
const gameCacheBusy = ref('')
const gameCacheMessage = ref('')
const gameCacheFailed = ref(false)
const gameCache = computed(() => ({ ...(props.state.gameCache || {}), ...(gameCacheInfo.value || {}) }))
const cacheCheck = ref(null)
const cacheCheckBusy = ref(false)
const diagnosticsResult = ref(null)
const diagnosticsBusy = ref(false)
const diagnosticsMessage = ref('')
const diagnosticsFailed = ref(false)
watch(() => props.state.gameCache, (value) => {
  if (value)
    gameCacheInfo.value = { ...value }
}, { deep: true })
const gameCacheModeLabel = computed(() => {
  if (!gameCache.value.enabled)
    return '默认缓存'
  if (gameCache.value.mode === 'persistent')
    return '持久化缓存（重装保留）'
  if (gameCache.value.mode === 'override')
    return '指定目录缓存'
  return '回退目录'
})

async function refreshGameCache() {
  try {
    const info = await window.tarou?.getGameCacheInfo()
    if (info)
      gameCacheInfo.value = info
  }
  catch (error) {
    gameCacheFailed.value = true
    gameCacheMessage.value = `读取游戏资源缓存信息失败：${error?.message || error}`
  }
}

async function openGameCacheDirectory() {
  try {
    const result = await window.tarou?.openGameCacheDirectory()
    if (!result?.ok) {
      gameCacheFailed.value = true
      gameCacheMessage.value = result?.error || '打开游戏资源缓存目录失败'
      return
    }
    gameCacheFailed.value = false
    gameCacheMessage.value = `已打开缓存目录：${result.path || ''}`
  }
  catch (error) {
    gameCacheFailed.value = true
    gameCacheMessage.value = `打开缓存目录失败：${error?.message || error}`
  }
}

async function clearGameCache() {
  if (gameCacheBusy.value)
    return
  gameCacheBusy.value = 'clear'
  gameCacheFailed.value = false
  try {
    const result = await window.tarou?.clearGameCache()
    if (!result?.ok) {
      gameCacheFailed.value = true
      gameCacheMessage.value = result?.error || '清理游戏资源缓存失败'
      return
    }
    if (result.info)
      gameCacheInfo.value = result.info
    gameCacheMessage.value = '已清空缓存条目；登录状态与本地数据不受影响'
  }
  catch (error) {
    gameCacheFailed.value = true
    gameCacheMessage.value = `清理游戏资源缓存失败：${error?.message || error}`
  }
  finally {
    gameCacheBusy.value = ''
  }
}

async function runCacheCheck() {
  if (cacheCheckBusy.value) return
  cacheCheckBusy.value = true
  gameCacheFailed.value = false
  try {
    const result = await window.tarou?.checkGameCache()
    if (!result) {
      gameCacheFailed.value = true
      gameCacheMessage.value = '缓存体检失败：未返回结果'
      return
    }
    cacheCheck.value = result
    if (result.ok)
      gameCacheMessage.value = `缓存体检完成：${result.summary?.pass || 0} 项通过 / ${result.summary?.warn || 0} 项警告 / ${result.summary?.fail || 0} 项失败`
    else {
      gameCacheFailed.value = true
      gameCacheMessage.value = result.error || `缓存体检发现 ${result.summary?.fail || 0} 项失败`
    }
    await refreshGameCache()
  }
  catch (error) {
    gameCacheFailed.value = true
    gameCacheMessage.value = `缓存体检失败：${error?.message || error}`
  }
  finally {
    cacheCheckBusy.value = ''
  }
}

async function generateDiagnostics() {
  if (diagnosticsBusy.value) return
  diagnosticsBusy.value = true
  diagnosticsFailed.value = false
  diagnosticsMessage.value = '正在收集环境信息并检测网络，请稍候…'
  try {
    const result = await window.tarou?.generateDiagnosticsReport()
    if (!result?.ok) {
      diagnosticsFailed.value = true
      diagnosticsMessage.value = result?.error || '生成环境报告失败'
      return
    }
    diagnosticsResult.value = result
    diagnosticsMessage.value = `报告已生成（${result.overall}）：通过 ${result.summary?.pass || 0} / 信息 ${result.summary?.info || 0} / 警告 ${result.summary?.warn || 0} / 失败 ${result.summary?.fail || 0}`
  }
  catch (error) {
    diagnosticsFailed.value = true
    diagnosticsMessage.value = `生成环境报告失败：${error?.message || error}`
  }
  finally {
    diagnosticsBusy.value = ''
  }
}

async function openDiagnosticsDirectory() {
  try {
    const result = await window.tarou?.openDiagnosticsDirectory()
    if (!result?.ok) {
      diagnosticsFailed.value = true
      diagnosticsMessage.value = result?.error || '打开报告目录失败'
      return
    }
    diagnosticsFailed.value = false
    diagnosticsMessage.value = `已打开报告目录：${result.path || ''}`
  }
  catch (error) {
    diagnosticsFailed.value = true
    diagnosticsMessage.value = `打开报告目录失败：${error?.message || error}`
  }
}

let gameCacheRefreshTimer = null
onMounted(() => {
  gameCacheRefreshTimer = setInterval(() => void refreshGameCache(), 4000)
})
onUnmounted(() => {
  if (gameCacheRefreshTimer)
    clearInterval(gameCacheRefreshTimer)
})

function refreshCacheInfo() {
  cacheInfo.value = cacheStats()
}

function clearUiCache() {
  resetTranslationCache()
  const removed = clearRendererCaches()
  refreshCacheInfo()
  cacheMessage.value = removed ? `已清理 ${removed} 项界面缓存` : '暂无可清理的界面缓存'
}
const proxyModes = [
  { value: 'system', label: '跟随系统', desc: '使用操作系统当前的代理设置，无需填写地址。' },
  { value: 'direct', label: '直连', desc: '游戏页面直接连接网络，不使用任何代理服务器。' },
  { value: 'manual', label: '手动代理', desc: '为游戏页面指定 HTTP / HTTPS / SOCKS4 / SOCKS5 代理服务器。' },
  { value: 'pac', label: 'PAC', desc: '通过 PAC 脚本决定哪些游戏请求使用代理。' },
]
const proxyModeDesc = computed(() => proxyModes.find(mode => mode.value === proxyConfig.value.mode)?.desc || '')

async function loadProxy() {
  proxyLoading.value = true
  proxyError.value = ''
  proxyMessage.value = ''
  try {
    const status = await window.tarou?.getProxyStatus()
    if (status?.config) {
      proxyConfig.value = {
        mode: status.config.mode || 'system',
        server: status.config.server || '',
        bypassRules: status.config.bypassRules || '',
        pacUrl: status.config.pacUrl || '',
      }
      proxyResolved.value = status.resolved || ''
    }
  }
  catch (error) {
    proxyError.value = `读取代理配置失败：${error?.message || error}`
  }
  finally {
    proxyLoading.value = false
  }
}

async function saveProxy() {
  if (proxyLoading.value || proxySaving.value)
    return
  proxySaving.value = true
  proxyError.value = ''
  proxyMessage.value = ''
  try {
    const result = await window.tarou?.setProxyConfig({ ...proxyConfig.value })
    if (!result?.ok) {
      proxyError.value = result?.error || '保存代理配置失败'
      return
    }
    proxyConfig.value = {
      mode: result.config.mode,
      server: result.config.server,
      bypassRules: result.config.bypassRules,
      pacUrl: result.config.pacUrl,
    }
    proxyResolved.value = result.resolved || ''
    proxyMessage.value = '代理已保存并应用，游戏页面已刷新'
  }
  catch (error) {
    proxyError.value = `保存代理配置失败：${error?.message || error}`
  }
  finally {
    proxySaving.value = false
  }
}

onMounted(loadProxy)
onMounted(refreshCacheInfo)
onMounted(loadShortcuts)
onUnmounted(stopShortcutRecording)

onMounted(async () => {
  try {
    const info = await window.tarou?.getLogInfo()
    if (info)
      logInfo.value = info
  }
  catch {}
})

async function openLogDirectory() {
  try {
    const result = await window.tarou?.openLogDirectory()
    if (!result?.ok) {
      backupFailed.value = true
      backupMessage.value = `打开日志目录失败：${result?.error || '未知错误'}`
    }
  }
  catch (error) {
    backupFailed.value = true
    backupMessage.value = `打开日志目录失败：${error?.message || error}`
  }
}
const soundOptions = [
  { key: 'drop', label: '掉落' },
  { key: 'win', label: '胜利' },
  { key: 'lose', label: '失败' },
  { key: 'tip', label: '提示' },
  { key: 'hell', label: 'Hell 提醒' },
  { key: 'warning', label: '警告 / 到线' },
]

onMounted(async () => {
  try {
    const status = await window.tarou?.getNotificationStatus()
    if (status)
      notificationStatus.value = { ...status, loaded: true }
    else
      notificationStatus.value = { ...notificationStatus.value, loaded: true }
  }
  catch {
    notificationStatus.value = { ...notificationStatus.value, loaded: true }
  }
})

const lastSavedText = computed(() => storage.value.lastSavedAt ? formatTime(storage.value.lastSavedAt, true) : '尚未写入')

function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(2)} MB`
}

function action(type) {
  window.tarou?.gameAction(type)
}

function setUaMode(mode) {
  window.tarou?.setUaMode(mode)
}

function setGameWindowCount(count) {
  window.tarou?.setGameWindowCount(count)
}

function setGameCaptureMode(mode) {
  window.tarou?.setGameCaptureMode(mode)
}

function setGameCropMode(mode) {
  window.tarou?.setGameCropMode(mode)
}

function setAlwaysOnTop(value) {
  window.tarou?.setWindowAlwaysOnTop(value)
}

function setWindowOpacity(value) {
  window.tarou?.setWindowOpacity(value)
}

function acceleratorFromEvent(event) {
  const mods = []
  if (event.ctrlKey) mods.push('CommandOrControl')
  if (event.altKey) mods.push('Alt')
  if (event.shiftKey) mods.push('Shift')
  if (event.metaKey) mods.push('Super')
  const code = event.code || ''
  let key = ''
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3)
  else if (/^Digit[0-9]$/.test(code)) key = code.slice(5)
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code
  else {
    const map = {
      ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
      Escape: 'Esc', Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter',
      Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
      Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
      Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
      Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.',
      Slash: '/', Backquote: '`',
    }
    key = map[code] || (event.key && event.key.length === 1 ? event.key.toUpperCase() : '')
  }
  if (!key)
    return ''
  mods.push(key)
  return mods.join('+')
}

async function loadShortcuts() {
  try {
    const data = await window.tarou?.getShortcuts()
    if (data) {
      shortcutData.value = data
      quickUrlDraft.value = data.quickUrl || ''
    }
  }
  catch (error) {
    shortcutFailed.value = true
    shortcutMessage.value = `读取快捷键设置失败：${error?.message || error}`
  }
}

function stopShortcutRecording() {
  if (shortcutKeyHandler)
    window.removeEventListener('keydown', shortcutKeyHandler, true)
  shortcutKeyHandler = null
  if (shortcutRecordingId.value)
    window.tarou?.setShortcutRecording(false)
  shortcutRecordingId.value = ''
}

async function saveShortcutBindings(bindings, extra = {}) {
  try {
    const result = await window.tarou?.saveShortcuts({ bindings, ...extra })
    if (!result?.ok) {
      shortcutFailed.value = true
      shortcutMessage.value = result?.error || '保存快捷键失败'
      return false
    }
    shortcutData.value = {
      ...shortcutData.value,
      bindings: result.bindings || {},
      quickUrl: result.quickUrl ?? shortcutData.value.quickUrl,
      errors: result.errors || [],
    }
    if (result.quickUrl !== undefined)
      quickUrlDraft.value = result.quickUrl || ''
    if (result.errors?.length) {
      shortcutFailed.value = true
      shortcutMessage.value = `已保存，但：${result.errors.join('；')}`
    }
    else {
      shortcutFailed.value = false
      shortcutMessage.value = '快捷键已保存'
    }
    return true
  }
  catch (error) {
    shortcutFailed.value = true
    shortcutMessage.value = `保存快捷键失败：${error?.message || error}`
    return false
  }
}

function startShortcutRecording(actionId) {
  if (shortcutRecordingId.value === actionId) {
    stopShortcutRecording()
    return
  }
  stopShortcutRecording()
  shortcutRecordingId.value = actionId
  shortcutMessage.value = ''
  shortcutFailed.value = false
  window.tarou?.setShortcutRecording(true)
  shortcutKeyHandler = (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
      stopShortcutRecording()
      shortcutMessage.value = '已取消录制'
      shortcutFailed.value = false
      return
    }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key))
      return
    const accelerator = acceleratorFromEvent(event)
    if (!accelerator) {
      shortcutFailed.value = true
      shortcutMessage.value = '不支持该按键，请换一个组合'
      return
    }
    void addShortcutBinding(actionId, accelerator)
  }
  window.addEventListener('keydown', shortcutKeyHandler, true)
}

async function addShortcutBinding(actionId, accelerator) {
  const bindings = JSON.parse(JSON.stringify(shortcutData.value.bindings || {}))
  const list = bindings[actionId] || []
  if (list.includes(accelerator)) {
    shortcutFailed.value = true
    shortcutMessage.value = '该按键已绑定到此功能'
    stopShortcutRecording()
    return
  }
  bindings[actionId] = [...list, accelerator]
  const ok = await saveShortcutBindings(bindings)
  stopShortcutRecording()
  if (ok)
    shortcutMessage.value = `已绑定 ${accelerator}`
}

async function removeShortcutBinding(actionId, accelerator) {
  const bindings = JSON.parse(JSON.stringify(shortcutData.value.bindings || {}))
  bindings[actionId] = (bindings[actionId] || []).filter(item => item !== accelerator)
  await saveShortcutBindings(bindings)
}

async function resetShortcuts() {
  const bindings = {}
  for (const action of shortcutData.value.actions || [])
    bindings[action.id] = [...(action.defaultBindings || [])]
  const ok = await saveShortcutBindings(bindings)
  if (ok)
    shortcutMessage.value = '已恢复默认快捷键'
}

async function saveQuickUrl() {
  const ok = await saveShortcutBindings(shortcutData.value.bindings || {}, { quickUrl: quickUrlDraft.value })
  if (ok)
    shortcutMessage.value = '速达地址已保存'
}

function setDataLanguage(language) {
  window.tarou?.setDataLanguage(language)
}

function openExternal() {
  if (connection.value.url)
    window.tarou?.openExternal(connection.value.url)
}

function startClear() {
  clearMessage.value = ''
  clearFailed.value = false
  confirmingClear.value = true
}

function cancelClear() {
  confirmingClear.value = false
}

async function confirmClear() {
  if (clearing.value) return
  clearing.value = true
  clearMessage.value = ''
  clearFailed.value = false
  try {
    const ok = await window.tarou?.clearLocalData()
    clearFailed.value = !ok
    clearMessage.value = ok ? '已清空玩家、战斗、采集记录和累计统计（设置与窗口位置保留）' : '清空失败，请查看日志'
  }
  catch (error) {
    clearFailed.value = true
    clearMessage.value = `清空失败：${error?.message || error}`
  }
  finally {
    clearing.value = false
    confirmingClear.value = false
  }
}

async function runBackupAction(label, task) {
  if (backupBusy.value)
    return
  backupBusy.value = label
  backupMessage.value = ''
  backupFailed.value = false
  try {
    const result = await task()
    if (!result || result.canceled)
      return
    if (!result.ok) {
      backupFailed.value = true
      backupMessage.value = `${label}失败：${result.error || '未知错误'}`
      return
    }
    if (label === '导出备份') {
      backupMessage.value = `已导出 ${result.count} 项数据（${formatBytes(result.size)}）到 ${result.path}`
    }
    else if (label === '导入备份') {
      backupMessage.value = `已导入 ${result.count} 项数据（${result.mode === 'replace' ? '覆盖' : '合并'}），应用即将重启…`
    }
    else if (label === '导入扩展数据') {
      backupMessage.value = `已导入 ${result.imported} 项核心状态${result.skipped ? `，跳过 ${result.skipped} 个未知键` : ''}，应用即将重启…`
    }
    else if (label === '备份数据库') {
      backupMessage.value = `数据库已备份（${formatBytes(result.size)}，${result.count} 项）到 ${result.path}`
    }
    else if (label === '恢复数据库') {
      backupMessage.value = '数据库已恢复，应用即将重启…'
    }
    else {
      backupMessage.value = `${label}成功`
    }
  }
  catch (error) {
    backupFailed.value = true
    backupMessage.value = `${label}失败：${error?.message || error}`
  }
  finally {
    backupBusy.value = ''
  }
}

function exportBackup() {
  return runBackupAction('导出备份', () => window.tarou?.exportBackup())
}

function importBackup(mode) {
  return runBackupAction('导入备份', () => window.tarou?.importBackup({ mode, restart: true }))
}

function importExtensionData() {
  return runBackupAction('导入扩展数据', () => window.tarou?.importExtensionData())
}

function backupDatabase() {
  return runBackupAction('备份数据库', () => window.tarou?.backupDatabase())
}

function restoreDatabase() {
  return runBackupAction('恢复数据库', () => window.tarou?.restoreDatabase())
}

function soundLabel(key) {
  return soundOptions.find(sound => sound.key === key)?.label || key
}

async function testNotification() {
  if (notificationBusy.value)
    return
  notificationBusy.value = 'test'
  notificationMessage.value = ''
  notificationFailed.value = false
  try {
    const result = await window.tarou?.testNotification({ message: '维萨西娅系统通知测试：如果看到这条通知，说明通知功能正常。' })
    if (!result?.ok) {
      notificationFailed.value = true
      notificationMessage.value = '测试通知发送失败'
    }
    else if (!result.supported) {
      notificationFailed.value = true
      notificationMessage.value = '已尝试发送，但当前系统不支持系统通知'
    }
    else {
      notificationMessage.value = '测试通知已发送，请查看系统通知中心'
    }
  }
  catch (error) {
    notificationFailed.value = true
    notificationMessage.value = `测试通知失败：${error?.message || error}`
  }
  finally {
    notificationBusy.value = ''
  }
}

async function playSound(sound) {
  if (notificationBusy.value)
    return
  notificationBusy.value = sound
  notificationMessage.value = ''
  notificationFailed.value = false
  try {
    const result = await window.tarou?.playNotificationSound(sound)
    if (!result?.ok) {
      notificationFailed.value = true
      notificationMessage.value = `提示音播放失败：${result?.error || '未知错误'}`
    }
    else {
      notificationMessage.value = `已播放提示音：${soundLabel(sound)}（音量 ${Math.round((result.volume || 0) * 100)}%）`
    }
  }
  catch (error) {
    notificationFailed.value = true
    notificationMessage.value = `提示音播放失败：${error?.message || error}`
  }
  finally {
    notificationBusy.value = ''
  }
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">SETTINGS</div>
        <h1>设置</h1>
        <p>游戏视口、User-Agent、游戏独立代理、本地持久化与通知调试选项。云功能暂不在本阶段范围内。</p>
      </div>
    </header>

    <nav class="settings-tabs">
      <button
        v-for="category in settingsCategories" :key="category.id"
        class="settings-tab" :class="{ active: activeCategory === category.id }"
        @click="activeCategory = category.id"
      >{{ category.label }}</button>
    </nav>

    <div class="settings-grid">
      <section v-show="showCategory('game')" class="card settings-card">
        <div class="card-heading">
          <div>
            <h3>游戏页面</h3>
            <p>内嵌 Chromium 使用当前配置的独立持久化分区 <code>{{ profile.partition }}</code></p>
          </div>
          <AppIcon name="gamepad" :size="18" class="muted-icon" />
        </div>
        <div class="info-row">
          <span class="info-label">首页地址</span>
          <span class="info-value mono">{{ state.homeUrl || '—' }}</span>
        </div>
        <div class="info-row">
          <span class="info-label">当前页面</span>
          <span class="info-value mono">{{ connection.url || '尚未加载' }}</span>
        </div>
        <div class="button-row">
          <button class="btn primary" @click="action('home')"><AppIcon name="home" :size="14" /> 打开我的主页</button>
          <button class="btn" @click="action('reload')"><AppIcon name="reload" :size="14" /> 刷新</button>
          <button class="btn" @click="action('back')"><AppIcon name="back" :size="14" /> 后退</button>
          <button class="btn" @click="action('forward')"><AppIcon name="forward" :size="14" /> 前进</button>
          <button class="btn" :disabled="!connection.url" @click="openExternal"><AppIcon name="external" :size="14" /> 浏览器打开</button>
        </div>
      </section>

      <section v-show="showCategory('game')" class="card settings-card">
        <div class="card-heading">
          <div>
            <h3>页面模式</h3>
            <p>移动端 UA 适合窄栏竖屏布局；桌面端 UA 适合宽屏窗口。</p>
          </div>
          <AppIcon name="monitor" :size="18" class="muted-icon" />
        </div>
        <div class="ua-options">
          <button class="ua-option" :class="{ active: connection.uaMode === 'mobile' }" @click="setUaMode('mobile')">
            <div class="ua-title">移动端布局 <span class="recommend">推荐</span></div>
            <div class="ua-desc">Android Chrome Mobile UA，窄栏下操作更自然。</div>
          </button>
          <button class="ua-option" :class="{ active: connection.uaMode !== 'mobile' }" @click="setUaMode('desktop')">
            <div class="ua-title">桌面端布局</div>
            <div class="ua-desc">Windows Chrome UA，适合把游戏栏拉宽后使用。</div>
          </button>
        </div>
        <p class="note">切换后会立即重新加载游戏页面，登录态仍保存在同一个分区中。</p>
        <div class="window-count-row">
          <span class="window-count-label">游戏窗口显示数量</span>
          <div class="window-count-options">
            <button class="window-count-btn" :class="{ active: gameWindowCount === 1 }" @click="setGameWindowCount(1)">单窗口</button>
            <button class="window-count-btn" :class="{ active: gameWindowCount === 2 }" @click="setGameWindowCount(2)">双窗口并排</button>
          </div>
        </div>
        <div class="window-count-row">
          <span class="window-count-label">数据采集方式</span>
          <div class="window-count-options">
            <button class="window-count-btn" :class="{ active: gameCaptureMode === 'active' }" @click="setGameCaptureMode('active')">当前聚焦窗口</button>
            <button class="window-count-btn" :class="{ active: gameCaptureMode === 'all' }" @click="setGameCaptureMode('all')">两个窗口同时采集</button>
          </div>
        </div>
        <p v-if="gameCaptureMode === 'all'" class="note">两个窗口同时采集会对 1.8 秒内完全相同的接口响应与 1.2 秒内完全相同的 WebSocket 帧自动去重，避免同账号重复计数。</p>
        <div class="window-count-row">
          <span class="window-count-label">游戏画面裁切</span>
          <div class="window-count-options">
            <button class="window-count-btn" :class="{ active: gameCropMode === 'off' }" @click="setGameCropMode('off')">关闭</button>
            <button class="window-count-btn" :class="{ active: gameCropMode === 'auto' }" @click="setGameCropMode('auto')">自动</button>
            <button class="window-count-btn" :class="{ active: gameCropMode === 'compact' }" @click="setGameCropMode('compact')">紧凑</button>
            <button class="window-count-btn" :class="{ active: gameCropMode === 'standard' }" @click="setGameCropMode('standard')">标准</button>
          </div>
        </div>
        <p class="note">裁切会隐藏 Mobage 平台栏与右侧游戏栏；紧凑档还会隐藏游戏页头页脚，并按窗格宽度缩放游戏画面；自动档在窄窗格使用紧凑、宽窗格使用标准。当前：{{ gameSingleSlot === 0 ? '窗格 1' : '窗格 2' }}为单窗格保留窗。快捷键 Ctrl+Shift+C 可循环切换。</p>
      </section>

      <section v-show="showCategory('shortcuts')" class="card settings-card shortcut-card">
        <div class="card-heading">
          <div>
            <h3>快捷键与窗口</h3>
            <p>全局快捷键在程序隐藏或最小化时仍然生效；应用内快捷键在主窗口聚焦时生效，双游戏窗格也适用。</p>
          </div>
          <AppIcon name="bolt" :size="18" class="muted-icon" />
        </div>
        <div class="shortcut-window-row">
          <div class="shortcut-window-control">
            <span class="window-count-label">窗口置顶</span>
            <button class="window-count-btn" :class="{ active: windowUi.alwaysOnTop }" @click="setAlwaysOnTop(!windowUi.alwaysOnTop)">{{ windowUi.alwaysOnTop ? '已置顶' : '未置顶' }}</button>
          </div>
          <div class="shortcut-window-control">
            <span class="window-count-label">窗口透明度 {{ windowOpacityPercent }}%</span>
            <input class="opacity-range" type="range" min="30" max="100" step="10" :value="windowOpacityPercent" @input="setWindowOpacity(Number($event.target.value) / 100)">
          </div>
        </div>
        <div class="quick-row">
          <label class="proxy-field">
            <span>速达地址 <em>快捷键 Ctrl+Shift+G</em></span>
            <input v-model="quickUrlDraft" placeholder="https://game.granbluefantasy.jp/#mypage">
            <small>在当前采集窗格打开该地址；留空则禁用速达。</small>
          </label>
          <button class="btn compact primary" @click="saveQuickUrl"><AppIcon name="check" :size="13" /> 保存速达</button>
        </div>
        <div class="shortcut-list">
          <div v-for="action in shortcutData.actions" :key="action.id" class="shortcut-row">
            <div class="shortcut-info">
              <div class="shortcut-label">{{ action.label }} <span class="shortcut-scope" :class="{ global: action.scope === 'global' }">{{ action.scope === 'global' ? '全局' : '应用内' }}</span></div>
              <div class="shortcut-desc">{{ action.description }}</div>
            </div>
            <div class="shortcut-bindings">
              <span v-for="accel in (shortcutData.bindings[action.id] || [])" :key="accel" class="shortcut-chip">
                {{ accel }}
                <button class="shortcut-chip-x" title="删除绑定" @click="removeShortcutBinding(action.id, accel)">×</button>
              </span>
              <button class="btn compact" :class="{ primary: shortcutRecordingId === action.id }" @click="startShortcutRecording(action.id)">{{ shortcutRecordingId === action.id ? '按下按键…' : '录制' }}</button>
            </div>
          </div>
        </div>
        <div v-if="shortcutErrors.length" class="storage-error">全局快捷键注册问题：{{ shortcutErrors.join('；') }}</div>
        <div v-if="shortcutMessage" class="clear-message" :class="{ failed: shortcutFailed }"><AppIcon :name="shortcutFailed ? 'info' : 'check'" :size="14" /> {{ shortcutMessage }}</div>
        <div class="button-row">
          <button class="btn compact" @click="resetShortcuts"><AppIcon name="reload" :size="13" /> 恢复默认快捷键</button>
        </div>
        <p class="note">录制时直接按下组合键，Esc 取消；同一按键被其他功能占用时会提示并拒绝保存。默认老板键为 Ctrl+Shift+H，窗口置顶 Ctrl+Shift+T，透明度 Ctrl+Alt+Up / Down，交换窗格 Ctrl+Shift+X。</p>
      </section>

      <section v-show="showCategory('appearance')" class="card settings-card appearance-card">
        <div class="card-heading">
          <div>
            <h3>外观与主题</h3>
            <p>切换深色、浅色或跟随系统主题，并选择界面强调色。</p>
          </div>
          <AppIcon name="sparkles" :size="18" class="muted-icon" />
        </div>
        <div class="appearance-row">
          <span class="window-count-label">界面主题</span>
          <div class="window-count-options">
            <button class="window-count-btn" :class="{ active: appearance.theme === 'dark' }" @click="setTheme('dark')">深色</button>
            <button class="window-count-btn" :class="{ active: appearance.theme === 'light' }" @click="setTheme('light')">浅色</button>
            <button class="window-count-btn" :class="{ active: appearance.theme === 'system' }" @click="setTheme('system')">跟随系统</button>
          </div>
        </div>
        <div class="appearance-row">
          <span class="window-count-label">强调色</span>
          <div class="accent-options">
            <button
              v-for="item in accentOptions" :key="item.id"
              class="accent-swatch" :class="{ active: appearance.accent === item.id }"
              :style="{ '--swatch': item.color }"
              :title="item.label"
              @click="setAccent(item.id)"
            ><span /></button>
          </div>
        </div>
        <p class="note">主题和强调色保存在当前账户配置的设置中；浅色主题会同时调整标题栏与界面配色。</p>
        <div v-if="appearanceMessage" class="clear-message"><AppIcon name="check" :size="14" /> {{ appearanceMessage }}</div>
      </section>

      <section v-show="showCategory('appearance')" class="card settings-card performance-card">
        <div class="card-heading">
          <div>
            <h3>性能与兼容</h3>
            <p>低占用模式减少界面阴影与动画；硬件加速控制 Chromium GPU 渲染。</p>
          </div>
          <AppIcon name="bolt" :size="18" class="muted-icon" />
        </div>
        <div class="appearance-row">
          <div>
            <span class="window-count-label">低占用模式</span>
            <p class="note">关闭部分阴影与过渡动画，降低界面开销；不影响游戏页面渲染。</p>
          </div>
          <button class="window-count-btn" :class="{ active: appearance.lowUsage }" @click="setLowUsage(!appearance.lowUsage)">{{ appearance.lowUsage ? '已开启' : '关闭' }}</button>
        </div>
        <div class="appearance-row">
          <div>
            <span class="window-count-label">GPU 硬件加速</span>
            <p class="note">关闭后改用软件渲染，适合排查显卡驱动导致的画面异常；需要重启程序生效。</p>
          </div>
          <button class="window-count-btn" :class="{ active: performance.hardwareAcceleration }" :disabled="performanceBusy" @click="toggleHardwareAcceleration">{{ performance.hardwareAcceleration ? '已开启' : '已关闭' }}</button>
        </div>
        <div class="appearance-row">
          <div>
            <span class="window-count-label">图形后端</span>
            <p class="note">默认由 Chromium 自动选择；仅在排查显卡驱动或画面异常时修改，需要重启程序生效。</p>
          </div>
          <select v-model="graphicsBackendDraft" class="perf-select" :disabled="performanceBusy">
            <option v-for="item in graphicsOptions" :key="item.id" :value="item.id">{{ item.label }}</option>
          </select>
        </div>
        <div class="appearance-row">
          <div>
            <span class="window-count-label">显卡选择</span>
            <p class="note">双显卡设备可选择高性能独显或节能核显；需要重启程序生效。</p>
          </div>
          <select v-model="gpuPreferenceDraft" class="perf-select" :disabled="performanceBusy">
            <option v-for="item in gpuOptions" :key="item.id" :value="item.id">{{ item.label }}</option>
          </select>
        </div>
        <div class="button-row">
          <button class="btn compact" :disabled="performanceBusy" @click="saveGraphicsSettings"><AppIcon name="check" :size="13" /> 保存图形设置</button>
        </div>
        <div class="appearance-row">
          <div>
            <span class="window-count-label">进程显示名</span>
            <p class="note">用于窗口标题与系统通知显示名；留空使用默认名称。不会修改安装目录中的可执行文件名。</p>
          </div>
          <div class="perf-inline">
            <input v-model="processNameDraft" class="perf-input" maxlength="40" placeholder="留空使用默认名称" :disabled="performanceBusy">
            <button class="btn compact" :disabled="performanceBusy" @click="saveProcessName"><AppIcon name="check" :size="13" /> 保存</button>
          </div>
        </div>
        <div v-if="performanceMessage" class="clear-message" :class="{ failed: performanceFailed }"><AppIcon :name="performanceFailed ? 'info' : 'check'" :size="14" /> {{ performanceMessage }}</div>
        <div v-if="hardwareRestartRequired" class="button-row">
          <button class="btn compact primary" @click="restartApp"><AppIcon name="reload" :size="13" /> 立即重启程序</button>
        </div>
        <p class="note">硬件加速开关保存在全局 preferences.json，不随账户配置切换；低占用模式保存在当前配置设置中。</p>
      </section>

      <section v-show="showCategory('game')" class="card settings-card language-card">
        <div class="card-heading">
          <div>
            <h3>数据面板翻译</h3>
            <p>只翻译本应用内置面板的数据文本，不修改嵌入的游戏页面；专有名词译名参考碧蓝幻想中文维基 gbf.huijiwiki.com。</p>
          </div>
          <AppIcon name="layers" :size="18" class="muted-icon" />
        </div>
        <div class="ua-options">
          <button class="ua-option" :class="{ active: (state.dataLanguage || 'zh') === 'zh' }" @click="setDataLanguage('zh')">
            <div class="ua-title">中文翻译 <span class="recommend">推荐</span></div>
            <div class="ua-desc">技能说明、活动任务、Boss/副本名、wiki 已收录角色名优先显示中文；未收录内容保留原文。</div>
          </button>
          <button class="ua-option" :class="{ active: state.dataLanguage === 'en' }" @click="setDataLanguage('en')">
            <div class="ua-title">English</div>
            <div class="ua-desc">角色、召唤石、武器与 Boss 优先显示 Wiki 英文名称；未收录的说明文本保留原文。</div>
          </button>
          <button class="ua-option" :class="{ active: state.dataLanguage === 'original' }" @click="setDataLanguage('original')">
            <div class="ua-title">原文（日本語）</div>
            <div class="ua-desc">保留游戏接口返回的原始文本，便于对照专有名词或排查解析问题。</div>
          </button>
        </div>
        <p class="note">当前覆盖：队伍技能与职业能力、战斗记录、活动任务、探险队区域、掉落备忘与副本名。用户昵称、聊天内容与标记备注不会被翻译。</p>
        <p class="note">离线翻译包 v{{ translationPack.version }}：角色 {{ translationPack.characters }} · 召唤石 {{ translationPack.summons }} · 武器 {{ translationPack.weapons }} · 物品 {{ translationPack.items }} · 技能 {{ translationPack.skills }} · 状态 {{ translationPack.statuses }}。词库与规则全部随程序安装，不联网也可使用；本地缓存只用于加速，不承担翻译数据存储。</p>
      </section>

      <section v-show="showCategory('network')" class="card settings-card proxy-card">
        <div class="card-heading">
          <div>
            <h3>游戏代理</h3>
            <p>仅影响当前配置的游戏分区 <code>{{ profile.partition }}</code> 与登录弹窗，不影响应用界面与本机数据。</p>
          </div>
          <span class="storage-pill"><span class="storage-dot" />{{ proxyLoading ? '读取中…' : `当前：${proxyResolved || '—'}` }}</span>
        </div>
        <div class="proxy-modes">
          <button
            v-for="mode in proxyModes" :key="mode.value"
            class="proxy-mode-btn" :class="{ active: proxyConfig.mode === mode.value }"
            :disabled="proxySaving" @click="proxyConfig.mode = mode.value"
          >
            {{ mode.label }}
          </button>
        </div>
        <p class="proxy-desc">{{ proxyModeDesc }}</p>
        <div v-if="proxyConfig.mode === 'manual'" class="proxy-form">
          <label class="proxy-field">
            <span>服务器地址 <em>HTTP / HTTPS / SOCKS4 / SOCKS5</em></span>
            <input v-model="proxyConfig.server" :disabled="proxySaving" placeholder="http://127.0.0.1:7890">
            <small>省略协议时默认使用 HTTP；不支持用户名和密码认证。</small>
          </label>
          <label class="proxy-field">
            <span>绕过代理 <em>选填</em></span>
            <input v-model="proxyConfig.bypassRules" :disabled="proxySaving" placeholder="localhost;127.0.0.1;*.example.com">
            <small>匹配的地址直接连接，多个规则用分号分隔。</small>
          </label>
        </div>
        <div v-if="proxyConfig.mode === 'pac'" class="proxy-form single">
          <label class="proxy-field">
            <span>PAC 地址</span>
            <input v-model="proxyConfig.pacUrl" :disabled="proxySaving" placeholder="http://127.0.0.1:7890/proxy.pac">
            <small>仅支持 HTTP / HTTPS 的 PAC 地址。</small>
          </label>
        </div>
        <div v-if="proxyError" class="storage-error">{{ proxyError }}</div>
        <div v-if="proxyMessage" class="clear-message"><AppIcon name="check" :size="14" /> {{ proxyMessage }}</div>
        <div class="persistence-footer">
          <p class="note">保存后立即应用到游戏 session 并刷新游戏页面；配置保存在本地 SQLite 的 <code>gameProxy</code>。</p>
          <div class="button-row">
            <button class="btn" :disabled="proxyLoading || proxySaving" @click="loadProxy"><AppIcon name="reload" :size="14" /> 重新读取</button>
            <button class="btn primary" :disabled="proxyLoading || proxySaving" @click="saveProxy"><AppIcon name="check" :size="14" /> {{ proxySaving ? '应用中…' : '保存并应用' }}</button>
          </div>
        </div>
      </section>

      <section v-show="showCategory('data')" class="card settings-card persistence-card">
        <div class="card-heading">
          <div>
            <h3>本地持久化</h3>
            <p>使用 SQLite 保存玩家资料、战斗状态、采集事件、累计统计和应用设置，重启后自动恢复。</p>
          </div>
          <span class="storage-pill" :class="{ ok: storage.enabled && !storage.error, bad: Boolean(storage.error) }">
            <span class="storage-dot" />
            {{ storage.enabled ? (storage.error ? '保存异常' : '运行中') : '未启用' }}
          </span>
        </div>
        <div class="storage-layout">
          <div class="storage-info">
            <div class="info-row"><span class="info-label">数据库</span><span class="info-value mono">{{ storage.path || '—' }}</span></div>
            <div class="info-row"><span class="info-label">数据大小</span><span class="info-value">{{ formatBytes(storage.sizeBytes) }}</span></div>
            <div class="info-row"><span class="info-label">最近保存</span><span class="info-value">{{ lastSavedText }}</span></div>
            <div class="info-row"><span class="info-label">已存数据</span><span class="info-value key-list"><span v-if="!storageKeys.length && !storage.coreKeys" class="muted">暂无，采集到数据后自动写入</span><span v-for="key in storageKeys" :key="key" class="key-chip">{{ keyLabels[key] || key }}</span><span v-if="storage.coreKeys" class="key-chip core">核心状态 {{ storage.coreKeys }} 项</span></span></div>
            <p v-if="storage.error" class="storage-error">{{ storage.error }}</p>
          </div>
          <div class="storage-aside">
            <div class="storage-tip"><AppIcon name="database" :size="15" /><span>真实游戏与演示模式使用不同数据库文件，避免演示数据污染正式记录。</span></div>
            <div class="storage-tip"><AppIcon name="shield" :size="15" /><span>数据只保存在本机，当前版本不向云端上传任何内容。</span></div>
          </div>
        </div>
        <div class="cache-row">
          <div class="cache-text">
            <span>本地界面缓存</span>
            <small>{{ cacheInfo.count }} 项 · {{ formatBytes(cacheInfo.bytes) }} · 翻译结果与数据面板快照，重启后自动复用</small>
          </div>
          <button class="btn compact" @click="clearUiCache">清理界面缓存</button>
        </div>
        <div v-if="cacheMessage" class="clear-message"><AppIcon name="check" :size="14" /> {{ cacheMessage }}</div>
        <div class="persistence-footer">
          <p class="note">清空操作会移除玩家资料、战斗、采集事件和累计统计，保留应用设置与窗口位置。</p>
          <div v-if="!confirmingClear" class="button-row">
            <button class="btn danger-ghost" :disabled="!storage.enabled" @click="startClear"><AppIcon name="trash" :size="14" /> 清空游戏数据</button>
          </div>
          <div v-else class="confirm-row">
            <span>确定要清空本地游戏数据吗？</span>
            <button class="btn" :disabled="clearing" @click="cancelClear">取消</button>
            <button class="btn danger" :disabled="clearing" @click="confirmClear">{{ clearing ? '清空中…' : '确认清空' }}</button>
          </div>
        </div>
        <div v-if="clearMessage" class="clear-message" :class="{ failed: clearFailed }"><AppIcon :name="clearFailed ? 'info' : 'check'" :size="14" /> {{ clearMessage }}</div>
      </section>

      <section v-show="showCategory('data')" class="card settings-card game-cache-card">
        <div class="card-heading">
          <div>
            <h3>游戏资源缓存</h3>
            <p>把游戏页面可缓存的图片、音频与脚本等资源保存到程序安装目录，下次进入游戏时由浏览器缓存直接复用。</p>
          </div>
          <span class="storage-pill" :class="{ ok: gameCache.enabled, warn: gameCache.enabled && gameCache.mode === 'fallback', bad: !gameCache.enabled && Boolean(gameCache.error) }">
            <span class="storage-dot" />
            {{ gameCacheModeLabel }}
          </span>
        </div>
        <div class="info-row"><span class="info-label">缓存位置</span><span class="info-value mono">{{ gameCache.path || gameCache.preferredPath || '—' }}</span></div>
        <div class="info-row"><span class="info-label">缓存大小</span><span class="info-value">{{ formatBytes(gameCache.sizeBytes || 0) }} · {{ gameCache.files || 0 }} 个文件</span></div>
        <div class="info-row"><span class="info-label">会话命中率</span><span class="info-value">{{ ((Number(gameCache.hitRate) || 0) * 100).toFixed(1) }}% · 命中 {{ gameCache.hits || 0 }} / 未命中 {{ gameCache.misses || 0 }}</span></div>
        <div class="info-row"><span class="info-label">分区目录</span><span class="info-value mono">{{ profile.partition }} → {{ gameCache.httpPath ? 'Cache' : '未链接' }}{{ gameCache.codePath ? ' · Code Cache' : '' }}</span></div>
        <p v-if="gameCache.error" class="storage-error">{{ gameCache.error }}</p>
        <p class="note">缓存保存在用户数据目录的 <code>game-cache</code> 文件夹（位于程序用户数据目录下的 <code>game-cache</code>），重装或覆盖安装程序不会删除，且所有账户配置共享；由 Chromium 按服务器缓存规则自动复用和校验，不会缓存需要实时请求的接口。</p>
        <p class="note">清理缓存只会让下次进入游戏重新下载静态资源，不会退出登录、不会删除 SQLite 数据或设置。</p>
        <div v-if="cacheCheck" class="cache-check-panel">
          <div class="cache-check-head">
            <strong>缓存体检结果</strong>
            <div class="cache-check-summary">
              <span class="diag-status PASS">通过 {{ cacheCheck.summary?.pass || 0 }}</span>
              <span class="diag-status INFO">信息 {{ cacheCheck.summary?.info || 0 }}</span>
              <span class="diag-status WARN">警告 {{ cacheCheck.summary?.warn || 0 }}</span>
              <span class="diag-status FAIL">失败 {{ cacheCheck.summary?.fail || 0 }}</span>
            </div>
          </div>
          <div class="diag-check-list">
            <div v-for="item in cacheCheck.checks || []" :key="item.id" class="diag-check-row">
              <span class="diag-status" :class="item.status">{{ item.status }}</span>
              <span class="diag-check-label">{{ item.label }}</span>
              <span class="diag-check-detail">{{ item.detail }}</span>
            </div>
          </div>
        </div>
        <div v-if="gameCacheMessage" class="clear-message" :class="{ failed: gameCacheFailed }"><AppIcon :name="gameCacheFailed ? 'info' : 'check'" :size="14" /> {{ gameCacheMessage }}</div>
        <div class="button-row">
          <button class="btn compact" :disabled="Boolean(gameCacheBusy)" @click="refreshGameCache"><AppIcon name="reload" :size="13" /> 刷新</button>
          <button class="btn compact" :disabled="cacheCheckBusy" @click="runCacheCheck"><AppIcon name="shield" :size="13" /> {{ cacheCheckBusy ? '体检中…' : '缓存体检' }}</button>
          <button class="btn compact" :disabled="!gameCache.path && !gameCache.preferredPath" @click="openGameCacheDirectory"><AppIcon name="external" :size="13" /> 打开缓存目录</button>
          <button class="btn compact danger-ghost" :disabled="Boolean(gameCacheBusy)" @click="clearGameCache"><AppIcon name="trash" :size="13" /> {{ gameCacheBusy ? '清理中…' : '清理资源缓存' }}</button>
        </div>
      </section>

      <section v-show="showCategory('diagnostics')" class="card settings-card core-card">
        <div class="card-heading">
          <div>
            <h3>核心解析器</h3>
            <p>原版 packages/core 的状态层、parser、battle、party、drop 等模块已运行在主进程。</p>
          </div>
          <span class="storage-pill" :class="{ ok: core.ready && !core.lastError, bad: Boolean(core.lastError) }">
            <span class="storage-dot" />
            {{ core.ready ? (core.lastError ? '有错误' : '运行中') : '未就绪' }}
          </span>
        </div>
        <div class="core-counts">
          <div class="core-count"><span>队伍编成</span><strong>{{ coreCounts.decks || 0 }}</strong></div>
          <div class="core-count"><span>战斗记录</span><strong>{{ coreCounts.battleRecords || 0 }}</strong></div>
          <div class="core-count"><span>活动状态</span><strong>{{ coreCounts.events || 0 }}</strong></div>
          <div class="core-count"><span>副本配置</span><strong>{{ coreCounts.quests || 0 }}</strong></div>
          <div class="core-count"><span>副本设置</span><strong>{{ coreCounts.questSettings || 0 }}</strong></div>
          <div class="core-count"><span>神器列表</span><strong>{{ coreCounts.artifacts || 0 }}</strong></div>
          <div class="core-count"><span>抽卡记录</span><strong>{{ coreCounts.gachaRecords || 0 }}</strong></div>
          <div class="core-count"><span>待上传掉落</span><strong>{{ coreCounts.pendingDrops || 0 }}</strong></div>
          <div class="core-count"><span>通知素材</span><strong>{{ coreCounts.notificationItems || 0 }}</strong></div>
          <div class="core-count"><span>战斗备忘</span><strong>{{ coreCounts.battleMemos || 0 }}</strong></div>
        </div>
        <p v-if="core.lastError" class="storage-error">最近错误：{{ core.lastError }}</p>
        <p v-else class="note">核心状态以 <code>core:*</code> 前缀保存在同一个 SQLite 中，重启后自动恢复。</p>
      </section>

      <section v-show="showCategory('diagnostics')" class="card settings-card notice-card">
        <div class="card-heading">
          <div>
            <h3>通知与提示音</h3>
            <p>原版核心通知已接入 Electron 系统通知与游戏提示音，可在此测试通知发送和各类音效。</p>
          </div>
          <span class="storage-pill" :class="{ ok: notificationStatus.supported, bad: notificationStatus.loaded && !notificationStatus.supported }">
            <span class="storage-dot" />
            {{ notificationStatus.loaded ? (notificationStatus.supported ? '系统通知可用' : '系统通知不可用') : '检测中…' }}
          </span>
        </div>
        <div class="notice-grid">
          <div class="notice-group">
            <h4>系统通知</h4>
            <p>通知使用应用图标，静默显示；点击系统通知会聚焦主窗口。核心在战斗胜负、到线、Hell、掉落目标等时机触发通知。</p>
            <div class="button-row">
              <button class="btn primary" :disabled="Boolean(notificationBusy)" @click="testNotification"><AppIcon name="info" :size="14" /> {{ notificationBusy === 'test' ? '发送中…' : '测试通知' }}</button>
            </div>
            <div class="notice-meta">核心音量：{{ Math.round((notificationStatus.volume ?? 0) * 100) }}% · 平台：{{ notificationStatus.platform || 'win32' }}</div>
          </div>
          <div class="notice-group">
            <h4>提示音</h4>
            <p>提示音来自游戏官方 CDN，按核心状态 volume 播放；音效播放失败时静默降级，不影响通知显示。</p>
            <div class="sound-row">
              <button v-for="sound in soundOptions" :key="sound.key" class="btn sound-btn" :disabled="Boolean(notificationBusy)" @click="playSound(sound.key)">{{ sound.label }}</button>
            </div>
          </div>
        </div>
        <div v-if="notificationMessage" class="clear-message" :class="{ failed: notificationFailed }"><AppIcon :name="notificationFailed ? 'info' : 'check'" :size="14" /> {{ notificationMessage }}</div>
      </section>

      <section v-show="showCategory('data')" class="card settings-card backup-card">
        <div class="card-heading">
          <div>
            <h3>数据与备份</h3>
            <p>导出或导入全部本地数据，兼容原版扩展 storage JSON，并支持 SQLite 数据库文件备份与恢复。</p>
          </div>
          <span class="storage-pill"><span class="storage-dot" />{{ backupBusy ? `${backupBusy}中…` : '就绪' }}</span>
        </div>
        <div class="backup-grid">
          <div class="backup-group">
            <h4>JSON 备份</h4>
            <p>包含原型数据与 <code>core:*</code> 核心状态，可用于合并或覆盖导入。</p>
            <div class="button-row">
              <button class="btn primary" :disabled="Boolean(backupBusy)" @click="exportBackup"><AppIcon name="download" :size="14" /> 导出备份</button>
              <button class="btn" :disabled="Boolean(backupBusy)" @click="importBackup('merge')"><AppIcon name="upload" :size="14" /> 合并导入</button>
              <button class="btn danger-ghost" :disabled="Boolean(backupBusy)" @click="importBackup('replace')"><AppIcon name="upload" :size="14" /> 覆盖导入</button>
            </div>
          </div>
          <div class="backup-group">
            <h4>兼容与数据库</h4>
            <p>支持导入原版 Chrome 扩展 storage JSON；SQLite 备份为 <code>.db</code> 文件。</p>
            <div class="button-row">
              <button class="btn" :disabled="Boolean(backupBusy)" @click="importExtensionData"><AppIcon name="upload" :size="14" /> 导入扩展数据</button>
              <button class="btn" :disabled="Boolean(backupBusy)" @click="backupDatabase"><AppIcon name="database" :size="14" /> 备份数据库</button>
              <button class="btn danger-ghost" :disabled="Boolean(backupBusy)" @click="restoreDatabase"><AppIcon name="database" :size="14" /> 恢复数据库</button>
            </div>
          </div>
        </div>
        <div v-if="backupMessage" class="clear-message" :class="{ failed: backupFailed }"><AppIcon :name="backupFailed ? 'info' : 'check'" :size="14" /> {{ backupMessage }}</div>
        <p class="note">导入 JSON 备份与扩展数据后应用会自动重启；覆盖导入和恢复数据库会弹出系统确认框。导出文件和数据库备份保存在你选择的位置。</p>
        <div class="log-row">
          <div class="log-info">
            <span class="info-label">运行日志</span>
            <span class="log-path" :title="logInfo.file || logInfo.dir">{{ logInfo.file || logInfo.dir || '—' }}</span>
          </div>
          <button class="btn compact" @click="openLogDirectory"><AppIcon name="terminal" :size="13" /> 打开日志目录</button>
        </div>
      </section>

      <section v-show="showCategory('diagnostics')" class="card settings-card diagnostics-card">
        <div class="card-heading">
          <div>
            <h3>运行诊断与环境报告</h3>
            <p>生成 TXT / JSON 报告，包含系统、程序路径、磁盘、GPU 渲染状态、代理、缓存体检、账户配置、用户脚本与网络检测；不读取账号密码、Cookies、书签内容或聊天记录。</p>
          </div>
          <AppIcon name="activity" :size="18" class="muted-icon" />
        </div>
        <div v-if="diagnosticsResult" class="diagnostics-result">
          <div class="diag-summary-row">
            <span class="diag-status" :class="diagnosticsResult.overall">{{ diagnosticsResult.overall }}</span>
            <span class="diag-status PASS">通过 {{ diagnosticsResult.summary?.pass || 0 }}</span>
            <span class="diag-status INFO">信息 {{ diagnosticsResult.summary?.info || 0 }}</span>
            <span class="diag-status WARN">警告 {{ diagnosticsResult.summary?.warn || 0 }}</span>
            <span class="diag-status FAIL">失败 {{ diagnosticsResult.summary?.fail || 0 }}</span>
          </div>
          <div class="diag-report-paths">
            <div><span>TXT 报告</span><code>{{ diagnosticsResult.txtPath }}</code></div>
            <div><span>JSON 报告</span><code>{{ diagnosticsResult.jsonPath }}</code></div>
          </div>
          <div class="diag-check-list">
            <div v-for="item in diagnosticsResult.checks || []" :key="item.id" class="diag-check-row">
              <span class="diag-status" :class="item.status">{{ item.status }}</span>
              <span class="diag-check-label">{{ item.label }}</span>
              <span class="diag-check-detail">{{ item.detail }}</span>
            </div>
          </div>
        </div>
        <div v-if="diagnosticsMessage" class="clear-message" :class="{ failed: diagnosticsFailed }"><AppIcon :name="diagnosticsFailed ? 'info' : 'check'" :size="14" /> {{ diagnosticsMessage }}</div>
        <div class="button-row">
          <button class="btn primary" :disabled="diagnosticsBusy" @click="generateDiagnostics"><AppIcon name="activity" :size="14" /> {{ diagnosticsBusy ? '检测中…' : '生成环境报告' }}</button>
          <button class="btn" @click="openDiagnosticsDirectory"><AppIcon name="external" :size="14" /> 打开报告目录</button>
        </div>
        <p class="note">报告保存在用户数据目录的 <code>diagnostics</code> 文件夹；DNS / TCP 检测直连，HTTPS 检测使用系统代理，与游戏分区代理独立。</p>
      </section>

      <div v-show="showCategory('about')" class="settings-full">
        <UpdateSettings :app-version="state.app?.version || '0.1.0'" />
        <UserScriptSettings />
        <section class="card settings-card">
          <div class="card-heading">
            <div>
              <h3>关于维萨西娅</h3>
              <p>维萨西娅（Versusia）是面向 Windows 的《碧蓝幻想》桌面助手，将游戏视口、实时解析、本地数据库与养成档案整合在同一工作台。</p>
            </div>
            <AppIcon name="info" :size="18" class="muted-icon" />
          </div>
          <ul class="feature-list">
            <li><AppIcon name="check" :size="14" /> 双游戏视口、多账户配置与 CDP 网络 / WebSocket 实时采集</li>
            <li><AppIcon name="check" :size="14" /> 战斗解析、战斗记录编成快照与 JSON / CSV 导出</li>
            <li><AppIcon name="check" :size="14" /> 掉落统计、素材分类与长期素材目标通知</li>
            <li><AppIcon name="check" :size="14" /> 队伍信息、角色 / 武器 / 召唤石全部 Wiki 数据与养成筛选排序</li>
            <li><AppIcon name="check" :size="14" /> 角色与召唤石评分、灰机 Wiki 数据库更新与文档同步</li>
            <li><AppIcon name="check" :size="14" /> 神器、禁祸、抽卡记录、肉鸽地图、成员标记与用户脚本</li>
            <li><AppIcon name="check" :size="14" /> SQLite 本地持久化、JSON / 数据库备份恢复、日志与诊断报告</li>
            <li><AppIcon name="check" :size="14" /> 快捷键、老板键、窗口置顶 / 透明度、画面裁切与独立游戏代理</li>
            <li><AppIcon name="check" :size="14" /> 本地资源缓存协议与界面 / 游戏性能优化</li>
          </ul>
          <div class="info-row"><span class="info-label">程序名称</span><span class="info-value">维萨西娅（Versusia）</span></div>
          <div class="info-row"><span class="info-label">当前版本</span><span class="info-value">v{{ state.app?.version || '0.1.0' }}</span></div>
          <div class="info-row"><span class="info-label">运行环境</span><span class="info-value">Electron {{ versions.electron || '—' }} · Chromium {{ versions.chrome || '—' }} · Node {{ versions.node || '—' }}</span></div>
          <div class="info-row"><span class="info-label">数据保存</span><span class="info-value">业务数据与账号状态保存在本地 SQLite 与独立游戏分区，用户数据目录为 %APPDATA%\Versusia，不向云端上传。</span></div>
          <div class="info-row"><span class="info-label">数据来源</span><span class="info-value">游戏接口实时解析 · 灰机 Wiki（角色 / 武器 / 召唤石 / 素材） · gamewith（角色 / 召唤石评分）</span></div>
        </section>

      </div>
    </div>
  </div>
</template>

<style scoped>
.settings-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; padding: 5px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); position: sticky; top: -8px; z-index: 5; }
.settings-tab { height: 30px; padding: 0 13px; border-radius: 8px; border: 1px solid transparent; background: transparent; color: var(--muted); font-size: calc(11px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.settings-tab:hover { color: var(--text-2); background: rgba(255,255,255,0.05); }
.settings-tab.active { color: #cfe5ff; border-color: rgba(90,162,255,0.32); background: rgba(90,162,255,0.12); }
.settings-full { flex-basis: 100%; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.settings-full .settings-card { grid-column: auto; }
.appearance-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--border); }
.appearance-row > div { flex: 1; min-width: 180px; display: flex; flex-direction: column; gap: 3px; }
.appearance-row .note { margin: 0; }
.accent-options { display: flex; gap: 7px; }
.accent-swatch { width: 26px; height: 26px; padding: 3px; border-radius: 8px; border: 1px solid var(--border); background: transparent; cursor: pointer; display: grid; place-items: center; }
.accent-swatch span { width: 100%; height: 100%; border-radius: 5px; background: var(--swatch); }
.accent-swatch.active { border-color: var(--swatch); box-shadow: 0 0 0 2px color-mix(in srgb, var(--swatch) 25%, transparent); }
.perf-select { height: 31px; min-width: 190px; border-radius: 8px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text); font-size: calc(11px * var(--ui-font-scale)); padding: 0 8px; outline: none; }
.perf-inline { display: flex; align-items: center; gap: 7px; }
.perf-input { width: 190px; height: 31px; border-radius: 8px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text); font-size: calc(11px * var(--ui-font-scale)); padding: 0 9px; outline: none; }
.settings-grid { display: flex; flex-wrap: wrap; gap: 14px; align-items: stretch; }
.settings-grid > .settings-card { flex: 1 1 420px; min-width: 0; }
.settings-card { display: flex; flex-direction: column; gap: 12px; }
.persistence-card, .core-card, .backup-card, .notice-card, .proxy-card, .language-card, .game-cache-card, .diagnostics-card { flex-basis: 100%; width: 100%; }
.cache-check-panel, .diagnostics-result { display: flex; flex-direction: column; gap: 8px; padding: 11px 12px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.05); }
.cache-check-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.cache-check-head strong { font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text-2); }
.cache-check-summary, .diag-summary-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.diag-status { display: inline-flex; align-items: center; justify-content: center; min-width: 40px; padding: 2px 6px; border-radius: 5px; font-size: calc(9.5px * var(--ui-font-scale)); font-weight: 600; letter-spacing: 0.02em; }
.diag-status.PASS { color: #96e6b8; background: rgba(74,222,128,0.09); border: 1px solid rgba(74,222,128,0.16); }
.diag-status.INFO { color: #9ac8ff; background: rgba(90,162,255,0.09); border: 1px solid rgba(90,162,255,0.16); }
.diag-status.WARN { color: #f2cf88; background: rgba(240,197,107,0.09); border: 1px solid rgba(240,197,107,0.16); }
.diag-status.FAIL { color: #ff9c9c; background: rgba(255,107,107,0.09); border: 1px solid rgba(255,107,107,0.18); }
.diag-check-list { display: flex; flex-direction: column; gap: 5px; max-height: 260px; overflow-y: auto; padding-right: 3px; }
.diag-check-row { display: grid; grid-template-columns: 44px 110px minmax(0, 1fr); gap: 8px; align-items: start; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.5; padding: 3px 0; border-bottom: 1px solid rgba(255,255,255,0.035); }
.diag-check-row:last-child { border-bottom: none; }
.diag-check-label { color: var(--text-2); }
.diag-check-detail { color: var(--faint); word-break: break-all; }
.diag-report-paths { display: flex; flex-direction: column; gap: 4px; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.diag-report-paths > div { display: flex; gap: 8px; align-items: baseline; }
.diag-report-paths span { flex: none; width: 68px; color: var(--faint); }
.diag-report-paths code { min-width: 0; word-break: break-all; }
.storage-pill.warn { color: #f2cf88; background: rgba(240, 197, 107, 0.08); border-color: rgba(240, 197, 107, 0.16); }
.proxy-modes { display: flex; flex-wrap: wrap; gap: 6px; }
.proxy-mode-btn { height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.03); color: var(--muted); font-size: calc(11px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.proxy-mode-btn:hover:not(:disabled) { background: rgba(255,255,255,0.06); color: var(--text-2); }
.proxy-mode-btn.active { color: #cfe5ff; border-color: rgba(90,162,255,0.42); background: rgba(90,162,255,0.12); box-shadow: inset 0 0 0 1px rgba(90,162,255,0.1); }
.proxy-mode-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.proxy-desc { margin: 0; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.6; color: var(--muted); }
.proxy-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 11px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); }
.proxy-form.single { grid-template-columns: 1fr; }
.proxy-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.proxy-field > span { display: flex; justify-content: space-between; gap: 6px; align-items: center; }
.proxy-field em { font-style: normal; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.proxy-field input { width: 100%; box-sizing: border-box; height: 31px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); background: rgba(0,0,0,0.18); color: var(--text); font-family: inherit; font-size: calc(11px * var(--ui-font-scale)); padding: 0 9px; outline: none; }
.proxy-field input:focus { border-color: rgba(90,162,255,0.45); }
.proxy-field input:disabled { opacity: 0.55; cursor: not-allowed; }
.proxy-field small { font-size: calc(9.5px * var(--ui-font-scale)); line-height: 1.5; color: var(--faint); }
.notice-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.notice-group { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); }
.notice-group h4 { margin: 0; font-size: calc(12px * var(--ui-font-scale)); font-weight: 600; color: var(--text); }
.notice-group p { margin: 0; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.6; color: var(--muted); }
.notice-meta { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); }
.sound-row { display: flex; flex-wrap: wrap; gap: 6px; }
.sound-btn { height: 28px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 10px; }
.backup-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.backup-group { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); }
.backup-group h4 { margin: 0; font-size: calc(12px * var(--ui-font-scale)); font-weight: 600; color: var(--text); }
.backup-group p { margin: 0; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.6; color: var(--muted); }
.info-row { display: flex; gap: 12px; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,0.045); font-size: calc(12px * var(--ui-font-scale)); }
.info-row:last-of-type { border-bottom: none; }
.info-label { width: 76px; flex: none; color: var(--muted); }
.info-value { min-width: 0; color: var(--text-2); word-break: break-all; line-height: 1.6; }
.info-value.mono { font-family: var(--mono); font-size: calc(11px * var(--ui-font-scale)); }
.button-row { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 4px; }
.window-count-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 10px; border-top: 1px solid var(--border); flex-wrap: wrap; }
.window-count-label { font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); }
.window-count-options { display: flex; gap: 6px; }
.window-count-btn { height: 28px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--muted); font-family: inherit; font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; }
.window-count-btn:hover { color: var(--text-2); background: rgba(255,255,255,0.05); }
.window-count-btn.active { color: #cfe5ff; border-color: rgba(90, 162, 255, 0.42); background: rgba(90, 162, 255, 0.12); }
.shortcut-window-row { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; padding-bottom: 10px; border-bottom: 1px solid var(--border); }
.shortcut-window-control { display: flex; align-items: center; gap: 10px; }
.opacity-range { width: 150px; accent-color: #5aa2ff; }
.quick-row { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
.quick-row .proxy-field { flex: 1; min-width: 220px; }
.shortcut-list { display: flex; flex-direction: column; gap: 8px; }
.shortcut-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 11px; border-radius: 9px; background: rgba(255,255,255,0.028); border: 1px solid rgba(255,255,255,0.045); flex-wrap: wrap; }
.shortcut-info { min-width: 180px; flex: 1; }
.shortcut-label { font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text-2); display: flex; align-items: center; gap: 6px; }
.shortcut-scope { font-size: calc(9px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; color: #9ac8ff; background: rgba(90, 162, 255, 0.12); }
.shortcut-scope.global { color: #f2cf88; background: rgba(240, 197, 107, 0.12); }
.shortcut-desc { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); margin-top: 2px; line-height: 1.5; }
.shortcut-bindings { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.shortcut-chip { display: inline-flex; align-items: center; gap: 4px; font-family: var(--mono); font-size: calc(10px * var(--ui-font-scale)); padding: 3px 5px 3px 8px; border-radius: 6px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); color: var(--text-2); }
.shortcut-chip-x { border: none; background: transparent; color: var(--faint); cursor: pointer; padding: 0 3px; font-size: calc(12px * var(--ui-font-scale)); line-height: 1; }
.shortcut-chip-x:hover { color: #ff9c9c; }
.ua-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
.ua-option { text-align: left; padding: 11px 12px; border-radius: 10px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); color: inherit; cursor: pointer; font-family: inherit; transition: border-color 0.15s, background 0.15s; }
.ua-option:hover { background: rgba(255,255,255,0.05); }
.ua-option.active { border-color: rgba(90, 162, 255, 0.45); background: rgba(90, 162, 255, 0.09); }
.ua-title { display: flex; align-items: center; gap: 6px; font-size: calc(12px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.ua-desc { margin-top: 4px; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.55; color: var(--muted); }
.recommend { font-size: calc(9px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; color: #8cc4ff; background: rgba(90, 162, 255, 0.13); font-weight: 600; }
.note { margin: 0; font-size: calc(11px * var(--ui-font-scale)); color: var(--faint); line-height: 1.6; }
.btn.compact { height: 26px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 9px; }
.cache-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 10px; border-top: 1px solid var(--border); }
.cache-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.cache-text span { font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text-2); }
.cache-text small { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); line-height: 1.5; }
.log-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
.log-info { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; font-size: calc(11px * var(--ui-font-scale)); }
.log-path { min-width: 0; color: var(--faint); font-family: var(--mono); font-size: calc(10px * var(--ui-font-scale)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.storage-pill { display: inline-flex; align-items: center; gap: 6px; flex: none; font-size: calc(10.5px * var(--ui-font-scale)); padding: 4px 9px; border-radius: 999px; color: var(--muted); background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07); }
.storage-pill.ok { color: #96e6b8; background: rgba(74, 222, 128, 0.07); border-color: rgba(74, 222, 128, 0.14); }
.storage-pill.bad { color: #ff9c9c; background: rgba(255, 107, 107, 0.09); border-color: rgba(255, 107, 107, 0.18); }
.storage-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.storage-layout { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.7fr); gap: 18px; align-items: stretch; }
.storage-info { min-width: 0; }
.storage-aside { display: flex; flex-direction: column; gap: 8px; }
.storage-tip { display: flex; align-items: flex-start; gap: 8px; padding: 10px 11px; border-radius: 9px; background: rgba(255,255,255,0.028); border: 1px solid rgba(255,255,255,0.045); font-size: calc(11px * var(--ui-font-scale)); line-height: 1.6; color: var(--muted); }
.storage-tip svg { flex: none; margin-top: 2px; color: #8fb8e8; }
.storage-error { margin: 8px 0 0; font-size: calc(11px * var(--ui-font-scale)); color: #ff9c9c; word-break: break-word; }
.key-list { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.key-chip { font-size: calc(10px * var(--ui-font-scale)); padding: 2px 7px; border-radius: 5px; background: rgba(90, 162, 255, 0.1); color: #a9d0ff; }
.key-chip.core { background: rgba(240, 197, 107, 0.09); color: #f2cf88; }
.core-counts { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
.core-count { display: flex; flex-direction: column; gap: 4px; padding: 10px 11px; border-radius: 9px; background: rgba(255,255,255,0.032); border: 1px solid rgba(255,255,255,0.045); }
.core-count span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.core-count strong { font-size: calc(17px * var(--ui-font-scale)); font-weight: 650; font-variant-numeric: tabular-nums; }
.muted { color: var(--faint); }
.persistence-footer { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding-top: 12px; border-top: 1px solid var(--border); flex-wrap: wrap; }
.confirm-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text-2); }
.btn.danger-ghost { color: #ff9c9c; border-color: rgba(255, 107, 107, 0.22); background: rgba(255, 107, 107, 0.06); }
.btn.danger-ghost:hover:not(:disabled) { background: rgba(255, 107, 107, 0.12); color: #ffb3b3; }
.btn.danger { color: #fff; background: linear-gradient(180deg, #e25555, #c94141); border-color: rgba(255, 140, 140, 0.3); }
.btn.danger:hover:not(:disabled) { background: linear-gradient(180deg, #ef6464, #d64b4b); color: #fff; }
.clear-message { display: flex; align-items: center; gap: 6px; font-size: calc(11.5px * var(--ui-font-scale)); color: #96e6b8; }
.clear-message.failed { color: #ff9c9c; }
.feature-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.feature-list li { display: flex; align-items: center; gap: 8px; font-size: calc(12px * var(--ui-font-scale)); color: var(--text-2); }
.feature-list li svg { color: var(--green); flex: none; }
.feature-list li.pending { color: var(--muted); }
.feature-list li.pending svg { color: var(--faint); }
code { font-family: var(--mono); font-size: calc(10.5px * var(--ui-font-scale)); background: rgba(255,255,255,0.07); padding: 1px 5px; border-radius: 4px; color: #d7e4f5; }

@media (max-width: 1000px) {
  .settings-grid { grid-template-columns: 1fr; }
  .settings-card:last-child, .persistence-card, .core-card, .backup-card, .notice-card, .proxy-card, .language-card, .game-cache-card, .diagnostics-card { grid-column: auto; }
  .settings-full { grid-column: auto; }
  .diag-check-row { grid-template-columns: 44px 90px minmax(0, 1fr); }
  .storage-layout { grid-template-columns: 1fr; }
  .backup-grid, .notice-grid, .proxy-form { grid-template-columns: 1fr; }
  .core-counts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
