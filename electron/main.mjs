import { app, BrowserWindow, WebContentsView, ipcMain, shell, Menu, clipboard, screen, dialog, Notification, globalShortcut, session, net, powerSaveBlocker, nativeTheme, protocol, Tray, nativeImage } from 'electron'
import path from 'node:path'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { load } from 'cheerio'
import { createDemoServer } from './demo-server.mjs'
import { createStorage } from './storage.mjs'
import { BACKUP_FORMAT, LEGACY_BACKUP_FORMAT, buildBackup, extractExtensionEntries, isPlainRecord, normalizeBackupEntries } from './backup.mjs'
import { canCoreUserScriptConnect, clearMarkedUsers, getCoreBattleRecordLimit, getCoreBattleRecords, getCoreCombatSnapshot, getCoreSnapshot, setCoreCharacterLbPlans, getCoreStateKeys, getCoreUserScriptLimits, getCoreViewSnapshot, getCoreVolume, importMarkedUsers, initCoreRuntime, matchesCoreUserScript, mergeCoreBossBuffMeta, normalizeCoreGameProxyConfig, parseCoreGameEvent, parseCoreUserScript, parseCoreUserScriptInput, parseCoreWebSocket, removeMarkedUser, resetCoreState, setCoreBattleRecordLimit, setCoreItemNames, upsertMarkedUser, validateCoreUserScriptUrl } from '../dist-main/core.mjs'
import { buildUserScriptSource } from './userscripts.mjs'
import { checkDesktopUpdates, normalizeReleaseRepository, UPDATE_REPOSITORY } from './update.mjs'
import { createLogger, installConsoleCapture } from './logger.mjs'
import { checkGameCache, getDirectoryStats, resolveGameCacheRoot, setupGameCache } from './game-cache.mjs'
import { generateDiagnosticsReport } from './diagnostics.mjs'
import { APP_DISPLAY_NAME, prepareUserDataDirectory } from './branding.mjs'
import { CHARACTER_RATINGS_SYNC_INTERVAL_MS, fetchGamewithCharacterRatings, fetchGamewithSummonRatings } from './character-ratings.mjs'
import { fetchHuijiDatabaseSnapshot } from './wiki-database.mjs'
import { extractEvokerRoot, getMaterialInventoryTotalPages, parseEvokerDomainPayload, parsePolarisLevelPayload } from '../shared/game-progress.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const rootDir = path.join(__dirname, '..')
const APP_ICON_PATH = path.join(rootDir, 'assets', 'icon.ico')
const APP_WINDOW_ICON_PATH = path.join(rootDir, 'assets', 'icon-256.png')
prepareUserDataDirectory()

const GAME_HOSTS = ['game.granbluefantasy.jp', 'gbf.game.mbga.jp', 'steam.granbluefantasy.com']
const GAME_HOME_URL = 'https://game.granbluefantasy.jp/#mypage'
const DEFAULT_PROFILE_ID = 'default'
const DEFAULT_GAME_PARTITION = 'persist:versusia-game'
let GAME_PARTITION = DEFAULT_GAME_PARTITION
let GAME_PARTITIONS = [GAME_PARTITION]
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.169 Mobile Safari/537.36'
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36'
const MAX_EVENTS = 120
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
const MAX_REQUEST_CHARS = 256 * 1024
const PERSIST_DEBOUNCE_MS = 350
const DEFAULT_GAME_PROXY = { mode: 'direct', server: '', bypassRules: '', pacUrl: '' }
const EMBEDDED_LOGIN_SUFFIXES = ['granbluefantasy.jp', 'granbluefantasy.com', 'steam.granbluefantasy.com', 'mobage.jp', 'gree.net', 'gree.com', 'cygames.jp', 'cygames.co.jp', 'dmm.com', 'dmm.co.jp', 'dmmgames.com']
const GAME_PROXY_MODES = ['system', 'direct', 'manual', 'pac']
const GAME_SOUND_URI = 'https://prd-game-a-granbluefantasy.akamaized.net/assets/sound'
const NOTIFICATION_SOUNDS = {
  drop: 'treasure_se_6',
  win: 'win_se_1',
  lose: 'gameover_se_1',
  tip: 'chat_se_1',
  hell: 'raid_appear_highlevel_se_1',
  warning: 'help_se_2',
}
const CORE_PREFIX = 'core:'
const CORE_FLUSH_DEBOUNCE_MS = 200
const DEFAULT_QUICK_URL = GAME_HOME_URL
const SHORTCUT_ACTIONS = [
  { id: 'bossKey', label: '老板键（隐藏 / 恢复主窗口）', description: '系统级热键，隐藏主窗口；再次按下恢复。', scope: 'global', defaultBindings: ['CommandOrControl+Shift+H'] },
  { id: 'quickAccess', label: '打开速达地址', description: '在当前游戏窗格打开设置中的速达地址。', scope: 'app', defaultBindings: ['CommandOrControl+Shift+G'] },
  { id: 'toggleTopmost', label: '窗口置顶', description: '切换主窗口是否保持在其他窗口之上。', scope: 'app', defaultBindings: ['CommandOrControl+Shift+T'] },
  { id: 'opacityDown', label: '窗口透明度 -10%', description: '降低主窗口不透明度，最低 30%。', scope: 'app', defaultBindings: ['CommandOrControl+Alt+Down'] },
  { id: 'opacityUp', label: '窗口透明度 +10%', description: '提高主窗口不透明度，最高 100%。', scope: 'app', defaultBindings: ['CommandOrControl+Alt+Up'] },
  { id: 'swapPanes', label: '交换左右游戏窗格', description: '交换两个游戏窗格的左右位置。', scope: 'app', defaultBindings: ['CommandOrControl+Shift+X'] },
  { id: 'toggleSecondPane', label: '打开 / 关闭第二游戏窗格', description: '单窗格时打开第二窗格，双窗格时保留当前采集窗格。', scope: 'app', defaultBindings: [] },
  { id: 'cycleCrop', label: '切换游戏画面裁切模式', description: '在关闭 / 自动 / 紧凑 / 标准之间循环。', scope: 'app', defaultBindings: ['CommandOrControl+Shift+C'] },
  { id: 'toggleWorkbench', label: '显示 / 隐藏右侧工作台', description: '隐藏或恢复右侧功能侧栏与面板，让游戏视口占据更多空间。', scope: 'app', defaultBindings: ['CommandOrControl+Shift+B'] },
]
const DEFAULT_SHORTCUT_BINDINGS = Object.fromEntries(SHORTCUT_ACTIONS.map(action => [action.id, [...action.defaultBindings]]))
const GAME_CROP_MODES = ['off', 'auto', 'compact', 'standard']
const APPEARANCE_THEMES = ['dark', 'light', 'system']
const APPEARANCE_ACCENTS = ['blue', 'teal', 'gold', 'violet', 'pink']
const UPDATE_MIRROR_PREFIX = 'https://gh-proxy.com/'
const GRAPHICS_BACKENDS = ['default', 'd3d11', 'opengl', 'vulkan', 'swiftshader']
const GPU_PREFERENCES = ['auto', 'high-performance', 'low-power']

function setupIconCacheProtocol() {
  const cacheDir = path.join(app.getPath('userData'), 'icon-cache')
  try { fs.mkdirSync(cacheDir, { recursive: true }) } catch {}
  const mimeFor = ext => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' }[ext] || 'application/octet-stream')
  const allowedHost = host => host === 'granbluefantasy.jp' || host.endsWith('.granbluefantasy.jp') || host.endsWith('.akamaized.net') || host === 'granbluefantasy.com' || host.endsWith('.granbluefantasy.com')
  try {
    protocol.handle('tarou-icon', async (request) => {
      try {
        const requestUrl = new URL(request.url)
        const remote = requestUrl.searchParams.get('url') || ''
        let parsed = null
        try { parsed = new URL(remote) } catch {}
        if (!parsed || parsed.protocol !== 'https:' || !allowedHost(parsed.hostname))
          return new Response(null, { status: 400 })
        const ext = path.extname(parsed.pathname).slice(1).toLowerCase() || 'png'
        if (!['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext))
          return new Response(null, { status: 400 })
        const file = path.join(cacheDir, `${createHash('sha1').update(remote).digest('hex')}.${ext}`)
        if (fs.existsSync(file)) {
          const data = fs.readFileSync(file)
          return new Response(data, { headers: { 'content-type': mimeFor(ext), 'cache-control': 'public, max-age=31536000' } })
        }
        const response = await net.fetch(remote, { headers: { 'user-agent': DESKTOP_UA, referer: 'https://game.granbluefantasy.jp/' } })
        if (!response.ok)
          return new Response(null, { status: response.status || 502 })
        const buffer = Buffer.from(await response.arrayBuffer())
        if (buffer.length > 0 && buffer.length <= 3 * 1024 * 1024) {
          try { fs.writeFileSync(file, buffer) } catch {}
        }
        return new Response(buffer, { headers: { 'content-type': response.headers.get('content-type') || mimeFor(ext), 'cache-control': 'public, max-age=31536000' } })
      }
      catch (error) {
        console.warn('[icon-cache] 读取失败:', error?.message || error)
        return new Response(null, { status: 404 })
      }
    })
    console.log('[icon-cache] 本地图标缓存目录:', cacheDir)
  }
  catch (error) {
    console.warn('[icon-cache] 初始化失败:', error?.message || error)
  }
}

try {
  protocol.registerSchemesAsPrivileged([{ scheme: 'tarou-icon', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }])
}
catch {}

const args = process.argv.slice(1)
const isDemo = args.includes('--demo')
const screenshotDir = args.find(arg => arg.startsWith('--screenshot-dir='))?.slice('--screenshot-dir='.length) || ''
const gameCacheDirArg = args.find(arg => arg.startsWith('--game-cache-dir='))?.slice('--game-cache-dir='.length) || ''
const screenshotDelayArg = args.find(arg => arg.startsWith('--screenshot-delay='))
const screenshotDelay = screenshotDelayArg ? Number(screenshotDelayArg.split('=')[1]) || 7000 : 7000
const initialView = args.find(arg => arg.startsWith('--view='))?.slice('--view='.length) || 'dashboard'
const initialTab = args.find(arg => arg.startsWith('--tab='))?.slice('--tab='.length) || ''
const profileArg = args.find(arg => arg.startsWith('--profile='))?.slice('--profile='.length) || ''

let mainWindow = null
let profilesRegistry = null
let currentProfile = null
let profilesRegistryPath = ''
let gameViews = [null, null]
let gameLoadedSlots = [false, false]
let activeGameSlot = 0
let currentGameWindowCount = 2
let currentGameSingleSlot = 0
let currentGamePaneOrder = [0, 1]
let currentGameCropMode = 'off'
let currentGameCaptureMode = 'active'
let currentAlwaysOnTop = false
let currentWindowOpacity = 1
let currentQuickUrl = DEFAULT_QUICK_URL
let currentShortcutBindings = normalizeShortcutBindings(null)
let currentTheme = 'dark'
let currentAccent = 'blue'
let currentLowUsage = false
let appPreferences = { hardwareAcceleration: true, updateMirror: false, skippedVersion: '', updateRepository: UPDATE_REPOSITORY, graphicsBackend: 'default', gpuPreference: 'auto', processNameAlias: '' }
let preferencesFilePath = ''
let initialHardwareAcceleration = true
let initialGraphicsBackend = 'default'
let initialGpuPreference = 'auto'
let initialProcessNameAlias = ''
let shortcutRecording = false
let bossKeyHidden = false
let bossKeyRestore = { main: false }
let demoServer = null
const captureAttachedSlots = new Set()
let lastBoundsSlots = [null, null]
let eventSeq = 0
let broadcastTimer = null
let lastBroadcastAt = 0
let currentHomeUrl = GAME_HOME_URL
let currentUaMode = 'mobile'
let currentDataLanguage = 'zh'
let currentUrl = ''
let currentTitle = ''
let profileFetchAttemptedFor = ''
const npcDetailFetchAttempted = new Set()
const npcDetailFetchInFlight = new Set()
const npcDetailFetchFailedAt = new Map()
let npcDetailScheduleTimer = null
let npcDetailScheduleSlot = null
const itemNameFetchAttempted = new Set()
const itemNameFetchInFlight = new Set()
const itemNameFetchFailedAt = new Map()
let itemNameScheduleTimer = null
let itemNameScheduleSlot = null
let itemNamePendingFlush = {}
let itemNameFlushTimer = null
const bossConditionMetaCache = new Map()
let bossConditionTimer = null
let bossConditionFetchSeq = 0
let bossConditionFetching = false
let bossConditionRetryKey = ''
let bossConditionRetryAt = 0
let bossConditionFetchSlot = null
const BOSS_META_STORAGE_KEY = 'gameStatusMeta'
let persistence = null
let persistTimer = null
let persistRetryTimer = null
let windowSaveTimer = null
let quitting = false
let tray = null
let powerSaveBlockerId = null
let coreReady = false
let coreFlushTimer = null
let coreRetryTimer = null
let coreSyncTimer = null
let coreSyncPending = false
let workbenchHidden = false
let workbenchWindowRestore = null
let characterRatingsSyncState = { fetchedAt: 0, ratings: {}, byName: {}, summonRatings: {}, summonByName: {}, syncing: false }
let characterRatingsSyncPromise = null
let databaseUpdatePromise = null
let databaseSyncState = { fetchedAt: 0, huiji: null, gamewithFetchedAt: 0, warnings: [] }
const windowFrameOffset = { width: 0, height: 0 }
const corePendingWrites = new Map()
const corePendingDeletes = new Set()
const activeNotifications = new Set()
let userScripts = []
let userScriptValues = {}
const userScriptMenus = new Map()
let logger = null
let restoreConsole = null
let gameCacheSetup = null
let gameCacheStatsTimer = null
const crashHistory = new Map()

const pendingRequests = new Map()
const webSocketUrls = new Map()
const dirtyKeys = new Set()

function createDefaultPlayer() {
  return {
    uid: '',
    name: '',
    title: '',
    guildName: '',
    sex: '',
    stone: null,
    tickets: { single: null, ten: null },
    imgPc: '',
    profileUpdatedAt: 0,
  }
}

function createDefaultStats() {
  return {
    captured: 0,
    parsed: 0,
    wsFrames: 0,
    battleActions: 0,
  }
}

const state = {
  app: {
    version: app.getVersion(),
    demo: isDemo,
    platform: process.platform,
    versions: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
    },
  },
  homeUrl: GAME_HOME_URL,
  dataLanguage: currentDataLanguage,
  gameWindowCount: currentGameWindowCount,
  gameSingleSlot: currentGameSingleSlot,
  gamePaneOrder: [...currentGamePaneOrder],
  gameCropMode: currentGameCropMode,
  gameCaptureMode: currentGameCaptureMode,
  windowUi: {
    alwaysOnTop: currentAlwaysOnTop,
    opacity: currentWindowOpacity,
  },
  shortcutErrors: [],
  appearance: {
    theme: 'dark',
    accent: 'blue',
    lowUsage: false,
  },
  performance: {
    hardwareAcceleration: true,
    lowUsage: false,
    graphicsBackend: 'default',
    gpuPreference: 'auto',
    processNameAlias: '',
  },
  profile: {
    id: DEFAULT_PROFILE_ID,
    name: '默认配置',
    partition: DEFAULT_GAME_PARTITION,
  },
  bookmarks: {
    folders: [],
    bookmarks: [],
  },
  connection: {
    attached: false,
    loading: true,
    url: '',
    title: '',
    uaMode: currentUaMode,
    activeSlot: activeGameSlot,
    lastError: '',
  },
  player: createDefaultPlayer(),
  stats: createDefaultStats(),
  events: [],
  battle: null,
  storage: {
    enabled: true,
    engine: 'SQLite',
    path: '',
    sizeBytes: 0,
    keys: [],
    coreKeys: 0,
    lastSavedAt: 0,
    error: '',
  },
  gameCache: {
    enabled: false,
    mode: 'default',
    path: '',
    preferredPath: '',
    fallbackPath: '',
    httpPath: '',
    codePath: '',
    sizeBytes: 0,
    files: 0,
    hits: 0,
    misses: 0,
    hitRate: 0,
    error: '',
    updatedAt: 0,
  },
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
}

const battleActionLabels = new Map([
  ['tower_party_change', '塔战换队'],
  ['normal_attack_result', '普通攻击'],
  ['summon_result', '召唤石'],
  ['fatal_chain_result', 'Fatal Chain'],
  ['ability_result', '技能'],
  ['group_gauge_action_result', '连锁技能'],
  ['temporary_item_result', '蓝绿药'],
  ['event_temporary_item_result', '活动药'],
  ['user_recovery', '回复药'],
])

function isAllowedHost(hostname) {
  return GAME_HOSTS.includes(hostname) || (isDemo && (hostname === '127.0.0.1' || hostname === 'localhost'))
}

function userAgentFor(mode) {
  return mode === 'desktop' ? DESKTOP_UA : MOBILE_UA
}

function classifyEndpoint(pathname) {
  if (pathname.startsWith('/profile/content/index/'))
    return { kind: 'profile', label: '玩家资料' }
  if (pathname === '/gacha/list' || pathname.startsWith('/gacha/'))
    return { kind: 'gacha', label: '抽卡数据' }
  if (/\/rest\/(?:raid|multiraid)\/start\.json/.test(pathname))
    return { kind: 'battle-start', label: '战斗开始' }
  const actionMatch = pathname.match(/\/rest\/(?:raid|multiraid)\/(\w+)\.json/)
  if (actionMatch && battleActionLabels.has(actionMatch[1]))
    return { kind: 'battle-action', label: battleActionLabels.get(actionMatch[1]) }
  if (/\/result(?:multi)?\/content\//.test(pathname))
    return { kind: 'battle-result', label: '战斗结算' }
  if (pathname.includes('/user/content/index'))
    return { kind: 'home', label: '首页数据' }
  if (pathname.includes('/party/') || pathname.includes('/deck'))
    return { kind: 'party', label: '队伍数据' }
  if (pathname.includes('/quest/') || pathname.includes('/rest/quest/'))
    return { kind: 'quest', label: '副本数据' }
  if (pathname.includes('/artifact'))
    return { kind: 'artifact', label: '神器数据' }
  if (pathname.includes('/arcarum3/'))
    return { kind: 'dungeon', label: '肉鸽数据' }
  if (/\/teamraid\d+\//.test(pathname) || pathname.includes('/teamforce/') || pathname.includes('/vyrnsampo/'))
    return { kind: 'event', label: '活动数据' }
  return { kind: 'other', label: '其他接口' }
}

function previewText(value, max = 5000) {
  if (value === null || value === undefined)
    return ''
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  if (!text)
    return ''
  return text.length > max ? `${text.slice(0, max)}\n… 已截断（共 ${text.length} 字符）` : text
}

function finiteOrNull(value) {
  if (value === null || value === undefined || value === '')
    return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function sanitizePlayer(raw) {
  const base = createDefaultPlayer()
  if (!raw || typeof raw !== 'object')
    return base
  return {
    uid: typeof raw.uid === 'string' ? raw.uid : '',
    name: typeof raw.name === 'string' ? raw.name : '',
    title: typeof raw.title === 'string' ? raw.title : '',
    guildName: typeof raw.guildName === 'string' ? raw.guildName : '',
    sex: raw.sex === '0' || raw.sex === '1' || raw.sex === 0 || raw.sex === 1 ? String(raw.sex) : '',
    stone: finiteOrNull(raw.stone),
    tickets: {
      single: finiteOrNull(raw.tickets?.single),
      ten: finiteOrNull(raw.tickets?.ten),
    },
    imgPc: typeof raw.imgPc === 'string' ? raw.imgPc : '',
    profileUpdatedAt: Number.isFinite(Number(raw.profileUpdatedAt)) ? Number(raw.profileUpdatedAt) : 0,
  }
}

function sanitizeStats(raw) {
  const base = createDefaultStats()
  if (!raw || typeof raw !== 'object')
    return base
  for (const key of Object.keys(base)) {
    const value = Number(raw[key])
    if (Number.isFinite(value) && value >= 0)
      base[key] = Math.floor(value)
  }
  return base
}

function sanitizeEvent(raw, index) {
  if (!raw || typeof raw !== 'object' || typeof raw.url !== 'string')
    return null
  return {
    id: Number.isFinite(Number(raw.id)) ? Number(raw.id) : index + 1,
    at: Number.isFinite(Number(raw.at)) ? Number(raw.at) : Date.now(),
    method: typeof raw.method === 'string' ? raw.method : 'GET',
    status: Number.isFinite(Number(raw.status)) ? Number(raw.status) : 0,
    url: raw.url,
    path: typeof raw.path === 'string' ? raw.path : '',
    kind: typeof raw.kind === 'string' ? raw.kind : 'other',
    label: typeof raw.label === 'string' ? raw.label : '其他接口',
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    requestPreview: typeof raw.requestPreview === 'string' ? raw.requestPreview : '',
    responsePreview: typeof raw.responsePreview === 'string' ? raw.responsePreview : '',
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : '',
    duration: Number.isFinite(Number(raw.duration)) ? Number(raw.duration) : null,
    size: Number.isFinite(Number(raw.size)) ? Number(raw.size) : 0,
  }
}

function sanitizeDropGoals(raw) {
  if (!Array.isArray(raw))
    return []
  const result = []
  const seen = new Set()
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== 'object')
      continue
    const key = typeof item.key === 'string' ? item.key.trim().slice(0, 220) : ''
    if (!key || seen.has(key))
      continue
    seen.add(key)
    const target = Math.max(1, Math.min(999999, Math.floor(Number(item.target) || 1)))
    const startedAt = Number.isFinite(Number(item.startedAt)) && Number(item.startedAt) > 0 ? Number(item.startedAt) : Date.now()
    result.push({
      key,
      imgId: typeof item.imgId === 'string' ? item.imgId.slice(0, 260) : '',
      name: typeof item.name === 'string' ? item.name.slice(0, 200) : '',
      target,
      startedAt,
      notified: Boolean(item.notified),
      notifiedDate: typeof item.notifiedDate === 'string' ? item.notifiedDate.slice(0, 10) : '',
      createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : startedAt,
    })
  }
  return result
}

function sanitizePartyLoadouts(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}
  const result = {}
  for (const [rawPriority, rawEntry] of Object.entries(raw).slice(0, 100)) {
    const priority = String(rawPriority || '').trim().slice(0, 60)
    if (!priority || !rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry))
      continue
    const entry = {}
    if (Array.isArray(rawEntry.weapons)) {
      const weapons = rawEntry.weapons.slice(0, 10).map((item) => {
        if (!item)
          return null
        const rawId = typeof item === 'object' ? item.id : item
        const id = Number(rawId)
        if (!Number.isSafeInteger(id) || id <= 0)
          return null
        const rawLevel = typeof item === 'object' ? Number(item.skillLevel) : NaN
        const skillLevel = Number.isFinite(rawLevel) ? Math.max(1, Math.min(20, Math.round(rawLevel))) : 15
        return { id, skillLevel }
      })
      while (weapons.length < 10)
        weapons.push(null)
      entry.weapons = weapons
    }
    if (rawEntry.summons && typeof rawEntry.summons === 'object' && !Array.isArray(rawEntry.summons)) {
      const rawSummons = rawEntry.summons
      const readId = value => {
        const id = Number(value)
        return Number.isSafeInteger(id) && id > 0 ? id : null
      }
      entry.summons = {
        main: readId(rawSummons.main),
        sub: Array.from({ length: 4 }, (_, index) => readId(Array.isArray(rawSummons.sub) ? rawSummons.sub[index] : null)),
        assist: Array.from({ length: 2 }, (_, index) => readId(Array.isArray(rawSummons.assist) ? rawSummons.assist[index] : null)),
        supporter: readId(rawSummons.supporter),
      }
    }
    if (entry.weapons || entry.summons)
      result[priority] = entry
  }
  return result
}

function loadCharacterRatingsSync() {
  try {
    const stored = persistence?.get('characterRatingsSync', null)
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      const ratings = stored.ratings && typeof stored.ratings === 'object' && !Array.isArray(stored.ratings) ? stored.ratings : {}
      const byName = stored.byName && typeof stored.byName === 'object' && !Array.isArray(stored.byName) ? stored.byName : {}
      const summonRatings = stored.summonRatings && typeof stored.summonRatings === 'object' && !Array.isArray(stored.summonRatings) ? stored.summonRatings : {}
      const summonByName = stored.summonByName && typeof stored.summonByName === 'object' && !Array.isArray(stored.summonByName) ? stored.summonByName : {}
      characterRatingsSyncState = {
        fetchedAt: Number(stored.fetchedAt) || 0,
        ratings,
        byName,
        summonRatings,
        summonByName,
        syncing: false,
      }
    }
  }
  catch {}
  return publicCharacterRatingsPayload()
}

function loadDatabaseSync() {
  try {
    const stored = persistence?.get('databaseSync', null)
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      databaseSyncState = {
        fetchedAt: Number(stored.fetchedAt) || 0,
        huiji: stored.huiji && typeof stored.huiji === 'object' ? stored.huiji : null,
        gamewithFetchedAt: Number(stored.gamewithFetchedAt) || 0,
        warnings: Array.isArray(stored.warnings) ? stored.warnings.map(String).slice(0, 20) : [],
      }
    }
  }
  catch {}
  return databaseSyncState
}

async function syncDatabase() {
  if (databaseUpdatePromise)
    return databaseUpdatePromise
  databaseUpdatePromise = (async () => {
    const startedAt = Date.now()
    const warnings = []
    const [huijiResult, gamewithResult] = await Promise.allSettled([
      fetchHuijiDatabaseSnapshot(),
      syncCharacterRatings(true),
    ])
    let huiji = null
    if (huijiResult.status === 'fulfilled') {
      huiji = huijiResult.value
    }
    else {
      const message = huijiResult.reason?.message || String(huijiResult.reason)
      warnings.push(`huiji：${message}`)
    }
    let ratingsPayload = publicCharacterRatingsPayload()
    if (gamewithResult.status === 'fulfilled') {
      ratingsPayload = gamewithResult.value
      if (Number(ratingsPayload.fetchedAt) < startedAt)
        warnings.push('gamewith：评分数据未更新（可能网络失败或页面解析为空）')
    }
    else {
      warnings.push(`gamewith：${gamewithResult.reason?.message || gamewithResult.reason}`)
    }
    databaseSyncState = {
      fetchedAt: Date.now(),
      huiji,
      gamewithFetchedAt: Number(ratingsPayload.fetchedAt) || 0,
      warnings,
    }
    try {
      persistence?.set('databaseSync', databaseSyncState)
      refreshStorageInfo()
    }
    catch (error) {
      console.warn('[database] 保存更新状态失败:', error?.message || error)
    }
    return {
      ...ratingsPayload,
      databaseSync: databaseSyncState,
      warnings,
    }
  })()
  try {
    return await databaseUpdatePromise
  }
  finally {
    databaseUpdatePromise = null
  }
}

function publicCharacterRatingsPayload() {
  return {
    fetchedAt: characterRatingsSyncState.fetchedAt || 0,
    ratings: characterRatingsSyncState.ratings || {},
    byName: characterRatingsSyncState.byName || {},
    summonRatings: characterRatingsSyncState.summonRatings || {},
    summonByName: characterRatingsSyncState.summonByName || {},
    syncing: Boolean(characterRatingsSyncPromise),
  }
}

function broadcastCharacterRatings() {
  if (!mainWindow || mainWindow.isDestroyed() || workbenchHidden)
    return
  try {
    mainWindow.webContents.send('character-ratings:updated', publicCharacterRatingsPayload())
  }
  catch {}
}

async function syncCharacterRatings(force = false) {
  const last = Number(characterRatingsSyncState.fetchedAt) || 0
  if (!force && last && Date.now() - last < CHARACTER_RATINGS_SYNC_INTERVAL_MS)
    return publicCharacterRatingsPayload()
  if (characterRatingsSyncPromise)
    return characterRatingsSyncPromise
  characterRatingsSyncPromise = (async () => {
    try {
      const [characterResult, summonResult] = await Promise.allSettled([
        fetchGamewithCharacterRatings(),
        fetchGamewithSummonRatings(),
      ])
      if (characterResult.status !== 'fulfilled' && summonResult.status !== 'fulfilled')
        throw characterResult.reason || summonResult.reason || new Error('同步失败')
      const fetchedCharacter = characterResult.status === 'fulfilled' ? characterResult.value : null
      const fetchedSummon = summonResult.status === 'fulfilled' ? summonResult.value : null
      if (characterResult.status === 'rejected')
        console.warn('[ratings] 角色评分同步失败:', characterResult.reason?.message || characterResult.reason)
      if (summonResult.status === 'rejected')
        console.warn('[ratings] 召唤石评分同步失败:', summonResult.reason?.message || summonResult.reason)
      const previous = characterRatingsSyncState
      const merged = {
        fetchedAt: Date.now(),
        ratings: { ...(previous.ratings || {}), ...(fetchedCharacter?.ratings || {}) },
        byName: { ...(previous.byName || {}), ...(fetchedCharacter?.byName || {}) },
        summonRatings: { ...(previous.summonRatings || {}), ...(fetchedSummon?.ratings || {}) },
        summonByName: { ...(previous.summonByName || {}), ...(fetchedSummon?.byName || {}) },
        syncing: false,
      }
      characterRatingsSyncState = merged
      try {
        persistence?.set('characterRatingsSync', { fetchedAt: merged.fetchedAt, ratings: merged.ratings, byName: merged.byName, summonRatings: merged.summonRatings, summonByName: merged.summonByName })
        refreshStorageInfo()
      }
      catch (error) {
        console.warn('[ratings] 保存角色评分失败:', error?.message || error)
      }
      broadcastCharacterRatings()
      return publicCharacterRatingsPayload()
    }
    catch (error) {
      console.warn('[ratings] 从 gamewith 同步角色评分失败:', error?.message || error)
      return publicCharacterRatingsPayload()
    }
    finally {
      characterRatingsSyncPromise = null
    }
  })()
  return characterRatingsSyncPromise
}

function sanitizeCharacterLbPlans(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return {}
  const result = {}
  for (const [characterId, plan] of Object.entries(raw).slice(0, 2000)) {
    const id = String(characterId || '').slice(0, 40)
    if (!id || !plan || typeof plan !== 'object' || Array.isArray(plan))
      continue
    const levels = {}
    for (const [nodeId, level] of Object.entries(plan.levels || {}).slice(0, 200)) {
      const key = String(nodeId || '').slice(0, 80)
      const value = Math.max(0, Math.min(99, Math.floor(Number(level) || 0)))
      if (key)
        levels[key] = value
    }
    result[id] = {
      levels,
      updatedAt: Number.isFinite(Number(plan.updatedAt)) ? Number(plan.updatedAt) : Date.now(),
    }
  }
  return result
}

function normalizeBattle(raw) {
  if (!raw || typeof raw !== 'object' || !raw.boss || typeof raw.boss !== 'object')
    return null
  const hp = finiteOrNull(raw.boss.hp) ?? 0
  const hpMax = finiteOrNull(raw.boss.hpMax) ?? 0
  const hpPercent = finiteOrNull(raw.boss.hpPercent) ?? (hpMax ? hp / hpMax : 0)
  return {
    active: raw.active !== false,
    finished: Boolean(raw.finished),
    result: typeof raw.result === 'string' ? raw.result : '',
    kind: raw.kind === 'multiraid' ? 'multiraid' : 'raid',
    raidId: String(raw.raidId ?? ''),
    questId: String(raw.questId ?? ''),
    boss: {
      name: typeof raw.boss.name === 'string' ? raw.boss.name : '未知 Boss',
      hp,
      hpMax,
      hpPercent: Math.max(0, Math.min(1, hpPercent)),
      lv: finiteOrNull(raw.boss.lv),
      attribute: finiteOrNull(raw.boss.attribute),
    },
    turn: finiteOrNull(raw.turn) ?? 0,
    timer: finiteOrNull(raw.timer) ?? 0,
    startedAt: finiteOrNull(raw.startedAt) ?? Date.now(),
    updatedAt: finiteOrNull(raw.updatedAt) ?? Date.now(),
    totalMembers: Math.max(1, finiteOrNull(raw.totalMembers) ?? 1),
    members: Array.isArray(raw.members) ? raw.members.slice(0, 30).filter(item => item && typeof item === 'object') : [],
    logs: Array.isArray(raw.logs) ? raw.logs.slice(-50).filter(item => item && typeof item === 'object') : [],
    lastChat: raw.lastChat && typeof raw.lastChat === 'object' ? raw.lastChat : null,
    gauge: raw.gauge ?? null,
  }
}

function applyGameCacheState(info) {
  state.gameCache.enabled = Boolean(info?.enabled)
  state.gameCache.mode = info?.mode || 'default'
  state.gameCache.path = info?.path || ''
  state.gameCache.preferredPath = info?.preferredPath || ''
  state.gameCache.fallbackPath = info?.fallbackPath || ''
  state.gameCache.httpPath = info?.httpPath || ''
  state.gameCache.codePath = info?.codePath || ''
  state.gameCache.error = info?.error || ''
}

async function refreshGameCacheInfo({ broadcast = true } = {}) {
  if (!gameCacheSetup)
    return state.gameCache
  const stats = await getDirectoryStats(gameCacheSetup.path)
  state.gameCache.sizeBytes = stats.bytes
  state.gameCache.files = stats.files
  state.gameCache.updatedAt = Date.now()
  if (broadcast)
    broadcastState(true)
  return state.gameCache
}

function migrateLegacyGameCache(legacyRoot, persistentRoot) {
  if (!legacyRoot || !persistentRoot || path.resolve(legacyRoot) === path.resolve(persistentRoot))
    return false
  try {
    if (!fs.existsSync(legacyRoot))
      return false
    if (fs.existsSync(path.join(persistentRoot, 'http')) || fs.existsSync(path.join(persistentRoot, 'code')))
      return false
    fs.mkdirSync(persistentRoot, { recursive: true })
    fs.cpSync(legacyRoot, persistentRoot, { recursive: true, force: false, errorOnExist: false })
    console.log(`[game-cache] 已迁移旧缓存到持久化目录: ${legacyRoot} -> ${persistentRoot}`)
    return true
  }
  catch (error) {
    console.warn('[game-cache] 迁移旧缓存失败，继续使用持久化目录:', error?.message || error)
    return false
  }
}

function defaultProfileRecord() {
  return { id: DEFAULT_PROFILE_ID, name: '默认配置', partition: DEFAULT_GAME_PARTITION, createdAt: 0 }
}

function getProfilesFilePath() {
  return path.join(app.getPath('userData'), isDemo ? 'profiles-demo.json' : 'profiles.json')
}

function sanitizeProfileRecord(raw, index = 0) {
  if (!raw || typeof raw !== 'object')
    return null
  const id = typeof raw.id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(raw.id) ? raw.id : null
  if (!id)
    return null
  const isDefaultProfile = id === DEFAULT_PROFILE_ID
  const partition = isDefaultProfile
    ? DEFAULT_GAME_PARTITION
    : (typeof raw.partition === 'string' && /^persist:[a-z0-9_-]+$/i.test(raw.partition) ? raw.partition : `persist:versusia-profile-${id}`)
  const name = typeof raw.name === 'string' && raw.name.trim()
    ? raw.name.trim().slice(0, 40)
    : (isDefaultProfile ? '默认配置' : `配置 ${index + 1}`)
  return { id, name, partition, createdAt: Number(raw.createdAt) || 0 }
}

function applyCurrentProfile(profile) {
  currentProfile = profile
  GAME_PARTITION = profile.partition
  GAME_PARTITIONS = [GAME_PARTITION]
  state.profile = { id: profile.id, name: profile.name, partition: profile.partition }
}

function saveProfilesRegistry() {
  if (!profilesRegistry)
    return false
  try {
    fs.mkdirSync(path.dirname(profilesRegistryPath), { recursive: true })
    fs.writeFileSync(profilesRegistryPath, JSON.stringify(profilesRegistry, null, 2), 'utf8')
    return true
  }
  catch (error) {
    console.warn('[profile] 保存配置列表失败:', error?.message || error)
    return false
  }
}

function loadProfilesRegistry() {
  profilesRegistryPath = getProfilesFilePath()
  let parsed = null
  try {
    if (fs.existsSync(profilesRegistryPath))
      parsed = JSON.parse(fs.readFileSync(profilesRegistryPath, 'utf8'))
  }
  catch (error) {
    console.warn('[profile] 读取配置列表失败，使用默认配置:', error?.message || error)
  }
  const list = []
  if (parsed && Array.isArray(parsed.profiles)) {
    for (const item of parsed.profiles) {
      const record = sanitizeProfileRecord(item, list.length)
      if (record && !list.some(profile => profile.id === record.id))
        list.push(record)
    }
  }
  if (!list.some(profile => profile.id === DEFAULT_PROFILE_ID))
    list.unshift(defaultProfileRecord())
  let activeId = typeof parsed?.activeId === 'string' ? parsed.activeId : DEFAULT_PROFILE_ID
  let defaultId = typeof parsed?.defaultId === 'string' ? parsed.defaultId : DEFAULT_PROFILE_ID
  if (!list.some(profile => profile.id === activeId))
    activeId = DEFAULT_PROFILE_ID
  if (!list.some(profile => profile.id === defaultId))
    defaultId = DEFAULT_PROFILE_ID
  if (profileArg && list.some(profile => profile.id === profileArg))
    activeId = profileArg
  profilesRegistry = { activeId, defaultId, profiles: list }
  const current = list.find(profile => profile.id === activeId) || list[0]
  applyCurrentProfile(current)
  saveProfilesRegistry()
  console.log(`[profile] 当前账户配置: ${current.name} (${current.id})，分区 ${current.partition}`)
  return profilesRegistry
}

function profilePartitionName(profile) {
  return String(profile?.partition || DEFAULT_GAME_PARTITION).replace(/^persist:/, '') || 'versusia-game'
}

function profileDbPath(profile) {
  const userData = app.getPath('userData')
  const isDefault = !profile || profile.id === DEFAULT_PROFILE_ID || profile.id === 'default'
  const primary = path.join(userData, isDemo
    ? (isDefault ? 'versusia-demo.db' : `versusia-demo-${profile.id}.db`)
    : (isDefault ? 'versusia.db' : `versusia-${profile.id}.db`))
  if (fs.existsSync(primary))
    return primary
  const legacyNames = isDemo
    ? [isDefault ? 'grancypher-demo.db' : `grancypher-demo-${profile.id}.db`, isDefault ? 'tarou-demo.db' : `tarou-demo-${profile.id}.db`]
    : [isDefault ? 'grancypher.db' : `grancypher-${profile.id}.db`, isDefault ? 'tarou.db' : `tarou-${profile.id}.db`]
  for (const name of legacyNames) {
    const candidate = path.join(userData, name)
    if (fs.existsSync(candidate))
      return candidate
  }
  return primary
}

function publicProfiles() {
  const registry = profilesRegistry || { activeId: DEFAULT_PROFILE_ID, defaultId: DEFAULT_PROFILE_ID, profiles: [defaultProfileRecord()] }
  return {
    activeId: registry.activeId,
    defaultId: registry.defaultId,
    profiles: registry.profiles.map((profile, index) => ({
      ...profile,
      order: index,
      isActive: profile.id === registry.activeId,
      isDefault: profile.id === registry.defaultId,
      partitionName: profilePartitionName(profile),
      dbPath: profileDbPath(profile),
      dbExists: fs.existsSync(profileDbPath(profile)),
    })),
  }
}

function findProfile(id) {
  return profilesRegistry?.profiles.find(profile => profile.id === id) || null
}

function validateProfileName(name, excludeId = '') {
  const trimmed = String(name || '').trim().slice(0, 40)
  if (!trimmed)
    throw new Error('请输入配置名称')
  if (profilesRegistry.profiles.some(profile => profile.id !== excludeId && profile.name.toLowerCase() === trimmed.toLowerCase()))
    throw new Error('已存在同名配置')
  return trimmed
}

function generateProfileId() {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

function relaunchWithProfile(profileId) {
  const profile = findProfile(profileId)
  if (!profile)
    return { ok: false, error: '配置不存在' }
  profilesRegistry.activeId = profileId
  saveProfilesRegistry()
  try {
    flushAllPendingWrites()
  }
  catch {}
  setTimeout(() => {
    const relaunchArgs = process.argv.slice(1).filter(arg => !arg.startsWith('--profile='))
    relaunchArgs.push(`--profile=${profileId}`)
    app.relaunch({ args: relaunchArgs })
    app.exit(0)
  }, 350)
  return { ok: true, restarting: true, profile: publicProfiles().profiles.find(profile => profile.id === profileId) }
}

function deleteProfileFiles(profile) {
  const db = profileDbPath(profile)
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.rmSync(db + suffix, { force: true }) } catch {}
  }
  const partitionDir = path.join(app.getPath('userData'), 'Partitions', profilePartitionName(profile))
  try { fs.rmSync(partitionDir, { recursive: true, force: true }) } catch {}
}

function createDefaultBookmarks() {
  const now = Date.now()
  const folderId = 'folder-gbf'
  return {
    folders: [{ id: folderId, name: '碧蓝幻想', createdAt: now }],
    bookmarks: [
      { id: 'bm-mypage', title: '我的主页', url: 'https://game.granbluefantasy.jp/#mypage', folderId, iconType: 'text', icon: '🏠', color: '#5aa2ff', createdAt: now },
      { id: 'bm-party', title: '队伍编成', url: 'https://game.granbluefantasy.jp/#party/index/0/npc/0', folderId, iconType: 'text', icon: '⚔', color: '#f0c56b', createdAt: now },
      { id: 'bm-quest', title: '任务', url: 'https://game.granbluefantasy.jp/#quest', folderId, iconType: 'text', icon: '🗺', color: '#4ade80', createdAt: now },
      { id: 'bm-gacha', title: '抽卡', url: 'https://game.granbluefantasy.jp/#gacha', folderId, iconType: 'text', icon: '💎', color: '#ff78be', createdAt: now },
    ],
  }
}

function normalizeBookmarks(value) {
  const source = isPlainRecord(value) ? value : null
  if (!source)
    return createDefaultBookmarks()
  const folders = []
  if (Array.isArray(source.folders)) {
    for (const raw of source.folders) {
      if (!isPlainRecord(raw))
        continue
      const id = typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : `f${folders.length + 1}`
      if (folders.some(folder => folder.id === id))
        continue
      const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : '未命名文件夹'
      folders.push({ id, name, createdAt: Number(raw.createdAt) || 0 })
    }
  }
  const folderIds = new Set(folders.map(folder => folder.id))
  const bookmarks = []
  if (Array.isArray(source.bookmarks)) {
    for (const raw of source.bookmarks) {
      if (!isPlainRecord(raw))
        continue
      const url = normalizeQuickUrl(raw.url)
      if (!url)
        continue
      const id = typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : `b${bookmarks.length + 1}`
      if (bookmarks.some(bookmark => bookmark.id === id))
        continue
      const iconType = ['text', 'image', 'default'].includes(raw.iconType) ? raw.iconType : 'default'
      const icon = typeof raw.icon === 'string' ? raw.icon.trim().slice(0, 300) : ''
      const folderId = typeof raw.folderId === 'string' && folderIds.has(raw.folderId) ? raw.folderId : ''
      const color = typeof raw.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(raw.color) ? raw.color : '#5aa2ff'
      let title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 80) : ''
      if (!title) {
        try { title = new URL(url).hostname } catch { title = url }
      }
      bookmarks.push({ id, title, url, folderId, iconType, icon, color, createdAt: Number(raw.createdAt) || 0 })
    }
  }
  return { folders, bookmarks }
}

function openBookmarkWindow(url, title = '') {
  const win = new BrowserWindow({
    width: 420,
    height: 760,
    minWidth: 320,
    minHeight: 480,
    title: title || `${APP_DISPLAY_NAME} 书签窗口`,
    autoHideMenuBar: true,
    backgroundColor: '#0a1019',
    icon: getWindowIconImage() || APP_WINDOW_ICON_PATH,
    webPreferences: {
      partition: GAME_PARTITION,
      preload: path.join(__dirname, 'game-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  })
  try {
    win.webContents.setUserAgent(userAgentFor(currentUaMode))
  }
  catch {}
  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    try {
      const target = new URL(targetUrl)
      if (!['http:', 'https:'].includes(target.protocol))
        return { action: 'deny' }
      if (shouldOpenInEmbeddedPopup(target.hostname)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 760,
            autoHideMenuBar: true,
            icon: getWindowIconImage() || APP_WINDOW_ICON_PATH,
            webPreferences: {
              partition: GAME_PARTITION,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: false,
              backgroundThrottling: false,
            },
          },
        }
      }
      shell.openExternal(target.href).catch(() => {})
    }
    catch {}
    return { action: 'deny' }
  })
  guardGameNavigation(win.webContents)
  win.webContents.on('did-create-window', attachChildWindowGuard)
  win.loadURL(url).catch((error) => console.warn('[bookmark] 窗口加载失败:', error?.message || error))
  return win
}

function getPreferencesFilePath() {
  return path.join(app.getPath('userData'), 'preferences.json')
}

function loadAppPreferences() {
  preferencesFilePath = getPreferencesFilePath()
  try {
    if (fs.existsSync(preferencesFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(preferencesFilePath, 'utf8'))
      if (isPlainRecord(parsed)) {
        appPreferences = {
          hardwareAcceleration: parsed.hardwareAcceleration !== false,
          updateMirror: Boolean(parsed.updateMirror),
          skippedVersion: typeof parsed.skippedVersion === 'string' ? parsed.skippedVersion : '',
          updateRepository: typeof parsed.updateRepository === 'string' && parsed.updateRepository.trim() ? parsed.updateRepository.trim().slice(0, 120) : UPDATE_REPOSITORY,
          graphicsBackend: GRAPHICS_BACKENDS.includes(parsed.graphicsBackend) ? parsed.graphicsBackend : 'default',
          gpuPreference: GPU_PREFERENCES.includes(parsed.gpuPreference) ? parsed.gpuPreference : 'auto',
          processNameAlias: typeof parsed.processNameAlias === 'string' ? parsed.processNameAlias.trim().slice(0, 40) : '',
        }
      }
    }
  }
  catch (error) {
    console.warn('[preferences] 读取偏好失败，使用默认值:', error?.message || error)
  }
  initialHardwareAcceleration = appPreferences.hardwareAcceleration
  initialGraphicsBackend = appPreferences.graphicsBackend
  initialGpuPreference = appPreferences.gpuPreference
  initialProcessNameAlias = appPreferences.processNameAlias
  state.performance.hardwareAcceleration = appPreferences.hardwareAcceleration
  state.performance.graphicsBackend = appPreferences.graphicsBackend
  state.performance.gpuPreference = appPreferences.gpuPreference
  state.performance.processNameAlias = appPreferences.processNameAlias
}

function applyProcessNameAlias() {
  const alias = appPreferences.processNameAlias
  if (!alias)
    return
  try {
    const userData = app.getPath('userData')
    let sessionData = ''
    try { sessionData = app.getPath('sessionData') } catch {}
    app.setName(alias)
    app.setPath('userData', userData)
    if (sessionData) {
      try { app.setPath('sessionData', sessionData) } catch {}
    }
    console.log('[preferences] 进程显示名伪装已启用:', alias)
  }
  catch (error) {
    console.warn('[preferences] 应用进程显示名失败:', error?.message || error)
  }
}

function applyGraphicsPreferences() {
  try {
    const backend = appPreferences.graphicsBackend
    if (backend === 'd3d11') app.commandLine.appendSwitch('use-angle', 'd3d11')
    else if (backend === 'opengl') app.commandLine.appendSwitch('use-angle', 'gl')
    else if (backend === 'vulkan') app.commandLine.appendSwitch('use-angle', 'vulkan')
    else if (backend === 'swiftshader') app.commandLine.appendSwitch('use-angle', 'swiftshader')
    if (appPreferences.gpuPreference === 'high-performance') app.commandLine.appendSwitch('force_high_performance_gpu')
    else if (appPreferences.gpuPreference === 'low-power') app.commandLine.appendSwitch('force_low_power_gpu')
    if (appPreferences.hardwareAcceleration) {
      app.commandLine.appendSwitch('enable-gpu-rasterization')
      app.commandLine.appendSwitch('enable-zero-copy')
    }
  }
  catch (error) {
    console.warn('[preferences] 应用图形设置失败:', error?.message || error)
  }
}

function saveAppPreferences() {
  try {
    fs.mkdirSync(path.dirname(preferencesFilePath), { recursive: true })
    fs.writeFileSync(preferencesFilePath, JSON.stringify(appPreferences, null, 2), 'utf8')
    return true
  }
  catch (error) {
    console.warn('[preferences] 保存偏好失败:', error?.message || error)
    return false
  }
}

function applyNativeTheme() {
  try {
    nativeTheme.themeSource = APPEARANCE_THEMES.includes(currentTheme) ? currentTheme : 'dark'
  }
  catch {}
  if (!mainWindow || mainWindow.isDestroyed())
    return
  const dark = nativeTheme.shouldUseDarkColors
  try {
    mainWindow.setBackgroundColor(dark ? '#0b0f16' : '#eef2f7')
  }
  catch {}
  try {
    if (typeof mainWindow.setTitleBarOverlay === 'function') {
      mainWindow.setTitleBarOverlay({
        color: dark ? '#0d121a' : '#f4f8fc',
        symbolColor: dark ? '#c9d4e3' : '#2a3a52',
        height: 44,
      })
    }
  }
  catch {}
}

function initGameCache() {
  const userDataDir = app.getPath('userData')
  const persistentRoot = path.join(userDataDir, 'game-cache')
  const root = resolveGameCacheRoot({
    isPackaged: app.isPackaged,
    exePath: app.getPath('exe'),
    rootDir,
    userDataDir,
    overrideDir: gameCacheDirArg,
  })
  let preferredRoot = persistentRoot
  let preferredMode = 'persistent'
  if (gameCacheDirArg) {
    preferredRoot = path.resolve(gameCacheDirArg)
    preferredMode = 'override'
  }
  else {
    // 旧版本在安装目录下保存 game-cache；首次启动新版本时复制到用户数据目录，重装程序也不会丢失。
    migrateLegacyGameCache(root.path, persistentRoot)
  }
  const fallbackRoot = path.join(app.getPath('temp'), 'tarou-game-cache')
  gameCacheSetup = setupGameCache({
    userDataDir,
    preferredRoot,
    fallbackRoot,
    preferredMode,
    partitionName: profilePartitionName(currentProfile),
  })
  applyGameCacheState(gameCacheSetup)
  if (gameCacheSetup.enabled) {
    const modeLabel = gameCacheSetup.mode === 'persistent' ? '用户数据目录（重装保留）' : gameCacheSetup.mode === 'override' ? '指定目录' : '回退目录'
    console.log(`[game-cache] 资源缓存已启用（${modeLabel}）: ${gameCacheSetup.path}`, gameCacheSetup.error ? `（部分回退：${gameCacheSetup.error}）` : '')
  }
  else {
    console.warn(`[game-cache] 未启用本地资源缓存，继续使用 Chromium 默认缓存: ${gameCacheSetup.error || '未知原因'}`)
  }
  if (gameCacheStatsTimer)
    clearTimeout(gameCacheStatsTimer)
  gameCacheStatsTimer = setTimeout(() => {
    gameCacheStatsTimer = null
    void refreshGameCacheInfo()
  }, 1600)
  return gameCacheSetup
}

function refreshStorageInfo() {
  if (!persistence)
    return
  try {
    const info = persistence.info()
    state.storage.enabled = true
    state.storage.engine = 'SQLite'
    state.storage.path = persistence.dbPath
    state.storage.sizeBytes = info.sizeBytes
    state.storage.keys = info.keys.filter(key => !key.startsWith(CORE_PREFIX))
    state.storage.coreKeys = info.keys.filter(key => key.startsWith(CORE_PREFIX)).length
    state.storage.lastSavedAt = info.lastSavedAt || 0
  }
  catch (error) {
    state.storage.error = String(error?.message || error)
  }
}

function loadPersistedState() {
  if (!persistence)
    return
  try {
    const storedSettings = persistence.get('settings', null)
    if (storedSettings && typeof storedSettings === 'object' && ['mobile', 'desktop'].includes(storedSettings.uaMode)) {
      currentUaMode = storedSettings.uaMode
      state.connection.uaMode = currentUaMode
    }
    if (storedSettings && typeof storedSettings === 'object' && ['zh', 'en', 'original'].includes(storedSettings.dataLanguage)) {
      currentDataLanguage = storedSettings.dataLanguage
      state.dataLanguage = currentDataLanguage
    }
    if (storedSettings && typeof storedSettings === 'object') {
      currentGameWindowCount = Number(storedSettings.gameWindowCount) === 1 ? 1 : 2
      state.gameWindowCount = currentGameWindowCount
      currentGameSingleSlot = Number(storedSettings.gameSingleSlot) === 1 ? 1 : 0
      if (currentGameWindowCount === 1 && currentGameSingleSlot === 1)
        activeGameSlot = 1
      state.gameSingleSlot = currentGameSingleSlot
      const storedOrder = Array.isArray(storedSettings.gamePaneOrder) ? storedSettings.gamePaneOrder : null
      currentGamePaneOrder = storedOrder && storedOrder.length === 2 && storedOrder.includes(0) && storedOrder.includes(1) && storedOrder[0] !== storedOrder[1]
        ? [storedOrder[0] === 1 ? 1 : 0, storedOrder[1] === 1 ? 1 : 0]
        : [0, 1]
      state.gamePaneOrder = [...currentGamePaneOrder]
      currentGameCropMode = GAME_CROP_MODES.includes(storedSettings.gameCropMode) ? storedSettings.gameCropMode : 'off'
      state.gameCropMode = currentGameCropMode
      currentGameCaptureMode = storedSettings.gameCaptureMode === 'all' ? 'all' : 'active'
      state.gameCaptureMode = currentGameCaptureMode
      currentAlwaysOnTop = Boolean(storedSettings.alwaysOnTop)
      const storedOpacity = Number(storedSettings.windowOpacity)
      currentWindowOpacity = Number.isFinite(storedOpacity) ? Math.max(0.3, Math.min(1, Math.round(storedOpacity * 10) / 10)) : 1
      state.windowUi.alwaysOnTop = currentAlwaysOnTop
      state.windowUi.opacity = currentWindowOpacity
      currentQuickUrl = typeof storedSettings.quickUrl === 'string' ? normalizeQuickUrl(storedSettings.quickUrl) : DEFAULT_QUICK_URL
      currentShortcutBindings = normalizeShortcutBindings(storedSettings.shortcuts)
      currentTheme = APPEARANCE_THEMES.includes(storedSettings.theme) ? storedSettings.theme : 'dark'
      currentAccent = APPEARANCE_ACCENTS.includes(storedSettings.accent) ? storedSettings.accent : 'blue'
      currentLowUsage = Boolean(storedSettings.lowUsage)
      state.appearance = { theme: currentTheme, accent: currentAccent, lowUsage: currentLowUsage }
      state.performance.lowUsage = currentLowUsage
    }
    state.player = sanitizePlayer(persistence.get('player', null))
    state.stats = sanitizeStats(persistence.get('stats', null))
    const storedEvents = persistence.get('events', null)
    if (Array.isArray(storedEvents)) {
      state.events = storedEvents
        .map((event, index) => sanitizeEvent(event, index))
        .filter(Boolean)
        .slice(0, MAX_EVENTS)
      eventSeq = state.events.reduce((max, event) => Math.max(max, event.id), 0)
    }
    state.battle = normalizeBattle(persistence.get('battle', null))
    const storedBookmarks = persistence.get('bookmarks', null)
    if (storedBookmarks == null) {
      state.bookmarks = createDefaultBookmarks()
      markDirty('bookmarks')
    }
    else {
      state.bookmarks = normalizeBookmarks(storedBookmarks)
    }
    refreshStorageInfo()
    console.log(`[storage] 已恢复 ${state.events.length} 条事件，玩家=${state.player.name || '未识别'}，战斗=${state.battle ? '有' : '无'}`)
  }
  catch (error) {
    console.warn('[storage] 加载本地数据失败:', error?.message || error)
    state.storage.error = String(error?.message || error)
  }
}

function captureWindowPlacement() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized())
    return null
  const bounds = typeof mainWindow.getNormalBounds === 'function' ? mainWindow.getNormalBounds() : mainWindow.getBounds()
  return {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.max(920, Math.round(bounds.width - windowFrameOffset.width)),
    height: Math.max(620, Math.round(bounds.height - windowFrameOffset.height)),
    maximized: mainWindow.isMaximized(),
  }
}

function resolveWindowBounds() {
  const defaults = { width: 1280, height: 820 }
  const saved = persistence?.get('window', null)
  if (!saved || typeof saved !== 'object')
    return defaults
  const displays = screen.getAllDisplays().map(display => display.workArea)
  const primary = screen.getPrimaryDisplay().workArea
  const maxWidth = Math.max(primary.width, ...displays.map(area => area.width))
  const maxHeight = Math.max(primary.height, ...displays.map(area => area.height))
  const width = Math.min(Math.max(920, Number(saved.width) || defaults.width), maxWidth)
  const height = Math.min(Math.max(620, Number(saved.height) || defaults.height), maxHeight)
  const x = Number(saved.x)
  const y = Number(saved.y)
  if (!Number.isFinite(x) || !Number.isFinite(y))
    return { width, height }
  const visible = displays.some(area =>
    x + width > area.x + 120 && x < area.x + area.width - 120 && y + 60 > area.y && y < area.y + area.height - 60)
  if (!visible)
    return { width, height }
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

function getPersistValue(key) {
  switch (key) {
    case 'player': return state.player
    case 'battle': return state.battle
    case 'events': return state.events
    case 'bookmarks': return state.bookmarks
    case 'stats': return state.stats
    case 'settings': return {
      uaMode: currentUaMode,
      dataLanguage: currentDataLanguage,
      gameWindowCount: currentGameWindowCount,
      gameSingleSlot: currentGameSingleSlot,
      gamePaneOrder: [...currentGamePaneOrder],
      gameCropMode: currentGameCropMode,
      gameCaptureMode: currentGameCaptureMode,
      alwaysOnTop: currentAlwaysOnTop,
      windowOpacity: currentWindowOpacity,
      quickUrl: currentQuickUrl,
      shortcuts: normalizeShortcutBindings(currentShortcutBindings),
      theme: currentTheme,
      accent: currentAccent,
      lowUsage: currentLowUsage,
    }
    case 'window': return captureWindowPlacement() ?? undefined
    default: return undefined
  }
}

function markDirty(...keys) {
  if (!persistence)
    return
  for (const key of keys)
    dirtyKeys.add(key)
  if (persistTimer)
    return
  persistTimer = setTimeout(() => {
    persistTimer = null
    flushDirty()
  }, PERSIST_DEBOUNCE_MS)
}

function flushDirty() {
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  if (!persistence || !dirtyKeys.size)
    return
  const keys = [...dirtyKeys]
  dirtyKeys.clear()
  const payload = {}
  for (const key of keys) {
    try {
      const value = getPersistValue(key)
      if (value !== undefined)
        payload[key] = value
    }
    catch (error) {
      console.warn(`[storage] 序列化 ${key} 失败:`, error?.message || error)
    }
  }
  if (!Object.keys(payload).length)
    return
  try {
    persistence.setMany(payload)
    state.storage.error = ''
    refreshStorageInfo()
    broadcastState()
  }
  catch (error) {
    console.error('[storage] 写入失败:', error?.message || error)
    state.storage.error = String(error?.message || error)
    for (const key of keys)
      dirtyKeys.add(key)
    if (!persistRetryTimer) {
      persistRetryTimer = setTimeout(() => {
        persistRetryTimer = null
        flushDirty()
      }, 3000)
    }
  }
}

function scheduleWindowPlacementSave() {
  if (!persistence)
    return
  if (windowSaveTimer)
    clearTimeout(windowSaveTimer)
  windowSaveTimer = setTimeout(() => {
    windowSaveTimer = null
    markDirty('window')
  }, 450)
}

function saveWindowPlacementNow() {
  if (!persistence)
    return
  if (windowSaveTimer) {
    clearTimeout(windowSaveTimer)
    windowSaveTimer = null
  }
  const placement = captureWindowPlacement()
  if (!placement)
    return
  try {
    persistence.set('window', placement)
    refreshStorageInfo()
  }
  catch (error) {
    console.warn('[storage] 保存窗口位置失败:', error?.message || error)
  }
}

function createCoreStorageAdapter() {
  function readRaw(key) {
    if (corePendingWrites.has(key))
      return corePendingWrites.get(key)
    if (corePendingDeletes.has(key))
      return null
    if (!persistence)
      return null
    const stored = persistence.get(CORE_PREFIX + key, null)
    if (stored === null || stored === undefined)
      return null
    return typeof stored === 'string' ? stored : JSON.stringify(stored)
  }

  return {
    async get(key) {
      return readRaw(key)
    },
    async set(key, value) {
      corePendingWrites.set(key, String(value))
      corePendingDeletes.delete(key)
      scheduleCoreFlush()
    },
    async remove(key) {
      corePendingWrites.delete(key)
      corePendingDeletes.add(key)
      scheduleCoreFlush()
    },
    async clear() {
      clearCoreStorageKeys()
    },
    async keys() {
      const result = new Set()
      if (persistence) {
        for (const key of persistence.keys()) {
          if (key.startsWith(CORE_PREFIX))
            result.add(key.slice(CORE_PREFIX.length))
        }
      }
      for (const key of corePendingWrites.keys())
        result.add(key)
      for (const key of corePendingDeletes)
        result.delete(key)
      return [...result]
    },
    onChanged() {
      return () => {}
    },
  }
}

function scheduleCoreFlush() {
  if (coreFlushTimer)
    return
  coreFlushTimer = setTimeout(() => {
    coreFlushTimer = null
    flushCoreWrites()
  }, CORE_FLUSH_DEBOUNCE_MS)
}

function flushCoreWrites() {
  if (coreFlushTimer) {
    clearTimeout(coreFlushTimer)
    coreFlushTimer = null
  }
  if (!persistence)
    return
  if (!corePendingWrites.size && !corePendingDeletes.size)
    return
  const entries = {}
  for (const [key, value] of corePendingWrites)
    entries[CORE_PREFIX + key] = value
  const deleteKeys = [...corePendingDeletes].map(key => CORE_PREFIX + key)
  corePendingWrites.clear()
  corePendingDeletes.clear()
  try {
    if (Object.keys(entries).length)
      persistence.setMany(entries)
    if (deleteKeys.length)
      persistence.remove(deleteKeys)
    refreshStorageInfo()
    broadcastState()
  }
  catch (error) {
    console.warn('[core storage] 写入失败:', error?.message || error)
    for (const [key, value] of Object.entries(entries))
      corePendingWrites.set(key.slice(CORE_PREFIX.length), value)
    for (const key of deleteKeys)
      corePendingDeletes.add(key.slice(CORE_PREFIX.length))
    if (!coreRetryTimer) {
      coreRetryTimer = setTimeout(() => {
        coreRetryTimer = null
        scheduleCoreFlush()
      }, 3000)
    }
  }
}

function clearCoreStorageKeys() {
  if (persistence) {
    const keys = persistence.keys().filter(key => key.startsWith(CORE_PREFIX))
    if (keys.length)
      persistence.remove(keys)
  }
  corePendingWrites.clear()
  corePendingDeletes.clear()
  if (coreFlushTimer) {
    clearTimeout(coreFlushTimer)
    coreFlushTimer = null
  }
  if (coreRetryTimer) {
    clearTimeout(coreRetryTimer)
    coreRetryTimer = null
  }
}

function syncCoreStateToPrototype() {
  if (!coreReady)
    return
  let snapshot
  try {
    snapshot = getCoreSnapshot()
  }
  catch (error) {
    state.core.lastError = `读取核心状态: ${error?.message || error}`
    return
  }
  if (!snapshot)
    return

  const corePlayer = snapshot.player || {}
  const nextPlayer = { ...state.player, tickets: { ...state.player.tickets } }
  if (corePlayer.uid) nextPlayer.uid = corePlayer.uid
  if (corePlayer.name) nextPlayer.name = corePlayer.name
  if (typeof corePlayer.title === 'string') nextPlayer.title = corePlayer.title
  if (typeof corePlayer.guildName === 'string') nextPlayer.guildName = corePlayer.guildName
  if (corePlayer.sex === '0' || corePlayer.sex === '1') nextPlayer.sex = corePlayer.sex
  if (corePlayer.stone !== null && Number.isFinite(corePlayer.stone)) nextPlayer.stone = corePlayer.stone
  if (corePlayer.single !== null && Number.isFinite(corePlayer.single)) nextPlayer.tickets.single = corePlayer.single
  if (corePlayer.ten !== null && Number.isFinite(corePlayer.ten)) nextPlayer.tickets.ten = corePlayer.ten
  if (corePlayer.imgPc) nextPlayer.imgPc = corePlayer.imgPc
  if (JSON.stringify(nextPlayer) !== JSON.stringify(state.player)) {
    if (!state.player.profileUpdatedAt && nextPlayer.name)
      nextPlayer.profileUpdatedAt = Date.now()
    state.player = nextPlayer
    markDirty('player')
  }

  const coreBattle = snapshot.battle
  if (coreBattle && coreBattle.bossName) {
    const existing = state.battle
    const next = existing
      ? { ...existing, boss: { ...existing.boss }, members: existing.members || [], logs: existing.logs || [] }
      : {
          active: true,
          finished: false,
          result: '',
          kind: 'raid',
          raidId: '',
          questId: '',
          boss: { name: coreBattle.bossName, hp: 0, hpMax: 0, hpPercent: 0, lv: null, attribute: null },
          turn: 0,
          timer: 0,
          startedAt: Date.now(),
          updatedAt: Date.now(),
          totalMembers: 1,
          members: [],
          logs: [],
          lastChat: null,
          gauge: null,
        }
    let changed = !existing
    if (next.raidId !== (coreBattle.battleId || '')) { next.raidId = coreBattle.battleId || ''; changed = true }
    if (coreBattle.shareId && next.shareId !== coreBattle.shareId) { next.shareId = coreBattle.shareId; changed = true }
    if (next.questId !== (coreBattle.questId || '')) { next.questId = coreBattle.questId || ''; changed = true }
    if (next.boss.name !== coreBattle.bossName) { next.boss.name = coreBattle.bossName; changed = true }
    if (next.boss.hp !== coreBattle.hp) { next.boss.hp = coreBattle.hp; changed = true }
    if (next.boss.hpMax !== coreBattle.hpMax) { next.boss.hpMax = coreBattle.hpMax; changed = true }
    if (next.boss.hpPercent !== coreBattle.hpPercent) { next.boss.hpPercent = coreBattle.hpPercent; changed = true }
    if (coreBattle.lv !== null && next.boss.lv !== coreBattle.lv) { next.boss.lv = coreBattle.lv; changed = true }
    if (coreBattle.attribute !== null && next.boss.attribute !== coreBattle.attribute) { next.boss.attribute = coreBattle.attribute; changed = true }
    if (next.turn !== coreBattle.turn) { next.turn = coreBattle.turn; changed = true }
    if (next.timer !== coreBattle.timer) { next.timer = coreBattle.timer; changed = true }
    if (next.totalMembers !== coreBattle.totalMembers) { next.totalMembers = coreBattle.totalMembers; changed = true }
    if (Array.isArray(coreBattle.members) && coreBattle.members.length) {
      const signature = list => list.map(member => `${member.userId}:${member.nickname}:${member.isHost ? 1 : 0}`).join('|')
      const coreMembers = coreBattle.members.map(member => ({
        userId: member.userId,
        nickname: member.nickname,
        isHost: member.isHost,
        jobId: member.jobId ?? null,
      }))
      if (signature(next.members) !== signature(coreMembers)) {
        next.members = coreMembers
        changed = true
      }
    }
    if (changed) {
      if (!existing && !next.logs.length)
        next.logs = [{ at: Date.now(), text: `进入战斗：${coreBattle.bossName}` }]
      next.updatedAt = Date.now()
      state.battle = next
      markDirty('battle')
    }
  }

  state.core.ready = true
  state.core.counts = { ...snapshot.counts }
}

function scheduleCoreSync() {
  coreSyncPending = true
  if (workbenchHidden)
    return
  if (coreSyncTimer)
    return
  coreSyncTimer = setTimeout(() => {
    coreSyncTimer = null
    if (!coreSyncPending)
      return
    coreSyncPending = false
    try {
      syncCoreStateToPrototype()
      state.core.lastError = ''
    }
    catch (error) {
      state.core.lastError = String(error?.message || error)
      console.warn('[core sync]', state.core.lastError)
    }
    state.core.lastUpdatedAt = Date.now()
    state.core.version = (state.core.version || 0) + 1
  }, 200)
}

function processCoreCapture({ url, requestData, responseData }) {
  if (!coreReady)
    return
  try {
    parseCoreGameEvent({ url, requestData: requestData || null, responseData })
    state.core.lastError = ''
  }
  catch (error) {
    let path = url
    try { path = new URL(url).pathname }
    catch {}
    state.core.lastError = `${path}: ${error?.message || error}`
    console.warn('[core parser]', state.core.lastError)
  }
  scheduleCoreSync()
}

function processCoreWebSocket(payload) {
  if (!coreReady || !payload || typeof payload !== 'object')
    return
  try {
    parseCoreWebSocket(payload)
    state.core.lastError = ''
  }
  catch (error) {
    state.core.lastError = `WebSocket: ${error?.message || error}`
    console.warn('[core parser]', state.core.lastError)
  }
  scheduleCoreSync()
}

function getPublicState() {
  return {
    ...state,
    events: state.events.map(event => ({
      ...event,
      requestPreview: '',
      responsePreview: '',
    })),
  }
}

function broadcastState(immediate = false) {
  if (!mainWindow || mainWindow.isDestroyed() || workbenchHidden)
    return
  const send = () => {
    broadcastTimer = null
    lastBroadcastAt = Date.now()
    if (!mainWindow || mainWindow.isDestroyed())
      return
    try {
      mainWindow.webContents.send('app:state', getPublicState())
    }
    catch {
      // 窗口正在关闭时忽略广播失败
    }
  }
  if (immediate) {
    if (broadcastTimer) {
      clearTimeout(broadcastTimer)
      broadcastTimer = null
    }
    send()
    return
  }
  if (broadcastTimer)
    return
  const delay = Math.max(40, 200 - (Date.now() - lastBroadcastAt))
  broadcastTimer = setTimeout(send, delay)
}

function pushEvent(event) {
  state.events.unshift({
    id: ++eventSeq,
    at: Date.now(),
    method: 'GET',
    status: 0,
    mimeType: '',
    duration: null,
    size: 0,
    ...event,
  })
  if (state.events.length > MAX_EVENTS)
    state.events.length = MAX_EVENTS
  markDirty('events')
}

function handleProfile(json) {
  if (!json || typeof json.data !== 'string')
    return '玩家资料响应格式异常'
  let raw = json.data
  try {
    raw = decodeURIComponent(raw)
  }
  catch {
    // 保留原始模板内容
  }
  const $ = load(raw)
  const name = $('.txt-user-name').first().text().trim()
  const sexClass = $('.btn-change-sex').first().attr('class') || ''
  const sexMatch = sexClass.match(/(?:^|\s)type-([01])(?=\s|$)/)
  const imgPc = $('.img-pc').first().attr('data-image-name') || ''
  const title = $('.prt-title-name').first().text().trim()
  if (name)
    state.player.name = name
  if (title)
    state.player.title = title
  const guildBox = $('.prt-my-guild').first()
  if (guildBox.length) {
    const guildText = guildBox.text().replace(/\s+/g, ' ').trim()
    const noGuild = guildBox.find('.txt-notjoin').length || /所属(?:無し|なし)|未加入|未所属|騎空団に所属していません/.test(guildText)
    let guildName = ''
    if (!noGuild) {
      for (const selector of ['.txt-guild-name', '.prt-guild-name', '.btn-guild-name', '.guild-name', 'a[href*="guild/"]']) {
        const value = guildBox.find(selector).first().text().replace(/\s+/g, ' ').trim()
        if (value && !/所属(?:無し|なし)|未加入|未所属|騎空団を作る/.test(value)) {
          guildName = value
          break
        }
      }
    }
    state.player.guildName = guildName
  }
  if (sexMatch)
    state.player.sex = sexMatch[1]
  if (imgPc)
    state.player.imgPc = imgPc
  state.player.profileUpdatedAt = Date.now()
  markDirty('player')
  if (!name)
    return '玩家资料：未找到角色名称'
  return `玩家资料：${name}${sexMatch ? ` · ${sexMatch[1] === '1' ? '男性' : '女性'}` : ''}`
}

function handleGacha(json) {
  if (!json)
    return '抽卡数据为空'
  const parts = []
  const stone = Number(json.stone_num)
  if (Number.isFinite(stone)) {
    state.player.stone = stone
    parts.push(`宝晶石 ${stone.toLocaleString()}`)
  }
  const lineups = json?.legend?.lineup || []
  const ticketNumber = (className, imageName, ticketId) => {
    const lineup = lineups.find(item => item.class_name === className) || lineups.find(item => item.text_btn_image === imageName)
    const item = lineup?.legend_gacha_ticket_list?.find(ticket => Number(ticket.ticket_id) === ticketId)
    return item ? Number(item.ticket_num) : null
  }
  const ten = ticketNumber('prt-title-legend10', 'text_legend10', 20010)
  const single = ticketNumber('prt-title-legend', 'text_legend', 20011)
  if (single !== null)
    state.player.tickets.single = single
  if (ten !== null)
    state.player.tickets.ten = ten
  if (single !== null || ten !== null)
    parts.push(`单抽券 ${single ?? '—'} / 十连券 ${ten ?? '—'}`)
  markDirty('player')
  return parts.length ? `抽卡资源：${parts.join(' · ')}` : '抽卡数据已更新'
}

function handleBattleStart(json, kind) {
  if (!json || !Array.isArray(json.boss?.param) || !json.boss.param.length)
    return '战斗开始响应缺少 Boss 数据'
  const boss = json.boss.param.find(item => Number(item.hp) !== 0) || json.boss.param[0]
  const hp = Number(boss.hp) || 0
  const hpMax = Number(boss.hpmax) || 0
  const members = (json.multi_raid_member_info || []).map(member => ({
    userId: String(member.user_id ?? ''),
    nickname: member.nickname || member.user_name || '未知玩家',
    jobId: member.job_id ?? null,
    isHost: Boolean(member.is_host),
  }))
  const bossName = boss.name?.ja || boss.name?.en || boss.monster || '未知 Boss'
  state.battle = {
    active: true,
    finished: false,
    result: '',
    kind,
    raidId: String(json.raid_id ?? ''),
    questId: String(json.quest_id ?? ''),
    shareId: String(json.twitter?.battle_id ?? json.share_id ?? ''),
    boss: {
      name: bossName,
      hp,
      hpMax,
      hpPercent: hpMax ? hp / hpMax : 0,
      lv: boss.Lv ?? boss.level ?? null,
      attribute: boss.attribute ?? null,
    },
    turn: Number(json.turn ?? 0),
    timer: Number(json.timer ?? 0),
    startedAt: Date.now(),
    updatedAt: Date.now(),
    totalMembers: Math.max(Number(json.multi_raid_member_info?.length) || 1, members.length),
    members,
    logs: [{ at: Date.now(), text: `进入战斗：${bossName}` }],
    lastChat: null,
    gauge: null,
  }
  markDirty('battle')
  return `进入战斗：${bossName} · ${hp.toLocaleString()} / ${hpMax.toLocaleString()}`
}

function handleBattleAction(json, label) {
  if (!state.battle)
    return `${label}：当前没有活动战斗`
  const battle = state.battle
  const scenario = Array.isArray(json?.scenario) ? json.scenario : []
  const gauge = [...scenario].reverse().find(item => item.cmd === 'boss_gauge' && (item.pos ?? 0) === 0)
  const dead = scenario.some(item => item.cmd === 'die' && item.to === 'boss')
  if (gauge) {
    if (gauge.name?.ja)
      battle.boss.name = gauge.name.ja
    const hp = Number(gauge.hp)
    if (Number.isFinite(hp))
      battle.boss.hp = hp
  }
  if (dead)
    battle.boss.hp = 0
  if (gauge || dead)
    battle.boss.hpPercent = battle.boss.hpMax ? Math.max(0, battle.boss.hp / battle.boss.hpMax) : 0
  if (json?.status?.turn !== undefined)
    battle.turn = Number(json.status.turn)
  if (json?.status?.timer !== undefined)
    battle.timer = Number(json.status.timer)
  if (scenario.some(item => item.cmd === 'win' && item.is_last_raid)) {
    battle.finished = true
    battle.result = 'win'
  }
  if (scenario.some(item => item.cmd === 'lose')) {
    battle.finished = true
    battle.result = 'lose'
  }
  battle.updatedAt = Date.now()
  battle.logs.push({
    at: Date.now(),
    text: `${label} · Boss HP ${battle.boss.hp.toLocaleString()}（${(battle.boss.hpPercent * 100).toFixed(1)}%）· 回合 ${battle.turn}`,
  })
  if (battle.logs.length > 50)
    battle.logs.splice(0, battle.logs.length - 50)
  state.stats.battleActions += 1
  markDirty('battle', 'stats')
  return `${label}：Boss HP ${battle.boss.hp.toLocaleString()} · 回合 ${battle.turn}`
}

async function fetchNpcDetailsFromGame(ids, preferredSlot = null) {
  if (isDemo)
    return
  const now = Date.now()
  const pending = [...new Set(ids.map(Number).filter(id => id > 0
    && !npcDetailFetchAttempted.has(id)
    && !npcDetailFetchInFlight.has(id)
    && now - (npcDetailFetchFailedAt.get(id) || 0) > 15000))]
  if (!pending.length)
    return
  const preferredView = (preferredSlot === 0 || preferredSlot === 1) ? getGameView(preferredSlot) : null
  const view = preferredView || getActiveGameView()
  const wc = view?.webContents
  if (!wc || wc.isDestroyed())
    return
  let cursor = 0
  const fetchOne = async (id) => {
    npcDetailFetchInFlight.add(id)
    try {
      let result = null
      try {
        result = await wc.executeJavaScript(`(async () => {
        try {
          const props = document.querySelector('#server-props')
          const version = props ? JSON.parse(props.textContent || '{}').version || '' : ''
          const headers = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json, text/javascript, */*; q=0.01' }
          if (version) headers['X-VERSION'] = String(version)
          const response = await fetch('/npc/npc/' + ${JSON.stringify(id)}, { headers, credentials: 'same-origin' })
          const text = await response.text()
          return { status: response.status, auth: text.includes('require_auth'), text: response.status === 200 ? text : '' }
        } catch {
          return { status: 0, auth: false, text: '' }
        }
      })()`).catch(() => null)
      }
      catch {
        result = null
      }
      if (result && result.status === 200 && !result.auth) {
        npcDetailFetchAttempted.add(id)
        npcDetailFetchFailedAt.delete(id)
        if (result.text) {
          try {
            const data = JSON.parse(result.text)
            processCoreCapture({
              url: `https://game.granbluefantasy.jp/npc/npc/${id}`,
              requestData: null,
              responseData: data,
            })
          }
          catch {}
        }
      }
      else {
        npcDetailFetchFailedAt.set(id, Date.now())
      }
    }
    finally {
      npcDetailFetchInFlight.delete(id)
    }
  }
  const worker = async () => {
    while (cursor < pending.length) {
      const id = pending[cursor++]
      await fetchOne(id)
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, pending.length) }, () => worker()))
}

let evokerDomainFetchInFlight = false

async function fetchEvokerDomainLevelsFromGame(wc) {
  if (evokerDomainFetchInFlight || !wc || wc.isDestroyed())
    return
  evokerDomainFetchInFlight = true
  try {
    let snapshot = null
    try { snapshot = getCoreViewSnapshot() } catch {}
    const evokers = (snapshot?.characters || [])
      .filter(character => String(character.masterId || '').startsWith('304016') && character.paramId)
      .map(character => ({ paramId: Number(character.paramId), masterId: Number(character.masterId) }))
    if (!evokers.length)
      return
    const results = await wc.executeJavaScript(`(async () => {
      const evokers = ${JSON.stringify(evokers)}
      const props = document.querySelector('#server-props')
      const version = props ? JSON.parse(props.textContent || '{}').version || '' : ''
      const headers = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json, text/javascript, */*; q=0.01' }
      if (version) headers['X-VERSION'] = String(version)
      const out = []
      for (const evoker of evokers) {
        const candidates = [evoker.masterId, evoker.paramId].filter(Boolean)
        for (const id of candidates) {
          try {
            const response = await fetch('/rest/npcevoker/evoker_list/' + id + '/1', { headers, credentials: 'same-origin' })
            if (!response.ok) continue
            const data = await response.json()
            out.push({ usedId: id, paramId: evoker.paramId, masterId: evoker.masterId, data })
          } catch {}
        }
      }
      return out
    })()`).catch(() => [])
    const processed = new Set()
    for (const item of Array.isArray(results) ? results : []) {
      const key = item.paramId || item.masterId || item.usedId
      if (processed.has(key))
        continue
      if (!extractEvokerRoot(item.data))
        continue
      const parsed = parseEvokerDomainPayload(item.data)
      if (parsed.warnings.length)
        console.warn('[materials] 至贤领域响应校验:', parsed.warnings.join('；'))
      if (parsed.domainLevel === null && parsed.requirementTitleLevel === null)
        continue
      processed.add(key)
      processCoreCapture({
        url: `https://game.granbluefantasy.jp/rest/npcevoker/evoker_list/${item.usedId}/1`,
        requestData: null,
        responseData: item.data,
      })
    }
  }
  finally {
    evokerDomainFetchInFlight = false
  }
}

async function fetchEternalPolarisLevelsFromGame(wc) {
  if (!wc || wc.isDestroyed())
    return
  let snapshot = null
  try { snapshot = getCoreViewSnapshot() } catch {}
  const eternals = (snapshot?.characters || [])
    .filter(character => /^304003\d000$/.test(String(character.masterId || '')))
    .map(character => ({ masterId: Number(character.masterId), paramId: Number(character.paramId) }))
    .filter(character => Number.isSafeInteger(character.masterId) && character.masterId > 0)
  if (!eternals.length)
    return
  const results = await wc.executeJavaScript(`(async () => {
    const eternals = ${JSON.stringify(eternals)}
    const props = document.querySelector('#server-props')
    const version = props ? JSON.parse(props.textContent || '{}').version || '' : ''
    const headers = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json, text/javascript, */*; q=0.01' }
    if (version) headers['X-VERSION'] = String(version)
    const out = []
    for (const eternal of eternals) {
      const candidates = [eternal.masterId, eternal.paramId].filter(Boolean)
      for (const id of candidates) {
        try {
          const response = await fetch('/rest/npcnumbers/numbers_list/' + id, { headers, credentials: 'same-origin' })
          if (!response.ok) continue
          const data = await response.json()
          out.push({ usedId: id, masterId: eternal.masterId, paramId: eternal.paramId, data })
        } catch {}
      }
    }
    return out
  })()`).catch(() => [])
  const processed = new Set()
  for (const item of Array.isArray(results) ? results : []) {
    const key = item.masterId || item.paramId || item.usedId
    if (processed.has(key))
      continue
    const parsed = parsePolarisLevelPayload(item.data)
    if (!parsed.recognized) {
      if (parsed.hasLevelField)
        console.warn('[materials] 极星响应字段无效，保留既有进度:', item.usedId)
      continue
    }
    processed.add(key)
    processCoreCapture({
      url: `https://game.granbluefantasy.jp/rest/npcnumbers/numbers_list/${item.usedId}`,
      requestData: null,
      responseData: item.data,
    })
  }
}

let materialInventoryFetchPromise = null
let materialInventoryFetchTimer = null
let lastMaterialInventoryFetchAt = 0

async function fetchMaterialInventoryFromGame(slot = null) {
  if (!coreReady)
    return { ok: false, error: '核心尚未就绪' }
  if (isDemo)
    return { ok: false, error: '演示模式没有游戏素材库存' }
  if (materialInventoryFetchPromise)
    return materialInventoryFetchPromise
  lastMaterialInventoryFetchAt = Date.now()
  materialInventoryFetchPromise = (async () => {
    const preferredView = (slot === 0 || slot === 1) ? getGameView(slot) : null
    const view = preferredView || getActiveGameView()
    const wc = view?.webContents
    if (!wc || wc.isDestroyed())
      return { ok: false, error: '游戏视口不可用' }
    let result = null
    try {
      result = await wc.executeJavaScript(`(async () => {
        try {
          const props = document.querySelector('#server-props')
          const version = props ? JSON.parse(props.textContent || '{}').version || '' : ''
          const headers = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json, text/javascript, */*; q=0.01' }
          if (version) headers['X-VERSION'] = String(version)
          const response = await fetch('/item/article_list/1', { headers, credentials: 'same-origin' })
          const text = await response.text()
          let data = null
          try { data = JSON.parse(text) } catch {}
          return { status: response.status, auth: text.includes('require_auth'), data, preview: text.slice(0, 160) }
        } catch (error) {
          return { status: 0, auth: false, data: null, error: String(error) }
        }
      })()`).catch(() => null)
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
    if (!result || result.status !== 200 || result.auth || !result.data) {
      if (result?.auth)
        return { ok: false, error: '需要先登录游戏账号' }
      return { ok: false, error: result?.error || `读取素材库存失败（HTTP ${result?.status ?? 0}）` }
    }
    try {
      // page=1 作为刷新起点重置库存，再按响应中的总页数顺序拉取并合并后续页。
      processCoreCapture({
        url: 'https://game.granbluefantasy.jp/item/article_list/1',
        requestData: null,
        responseData: result.data,
      })
      const totalPages = getMaterialInventoryTotalPages(result.data)
      if (totalPages > 1) {
        const rest = await wc.executeJavaScript(`(async () => {
          const props = document.querySelector('#server-props')
          const version = props ? JSON.parse(props.textContent || '{}').version || '' : ''
          const headers = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json, text/javascript, */*; q=0.01' }
          if (version) headers['X-VERSION'] = String(version)
          const out = []
          for (let page = 2; page <= ${totalPages}; page++) {
            try {
              const response = await fetch('/item/article_list/' + page, { headers, credentials: 'same-origin' })
              if (!response.ok) continue
              const text = await response.text()
              if (text.includes('require_auth')) continue
              let data = null
              try { data = JSON.parse(text) } catch {}
              if (data) out.push({ page, data })
            } catch {}
          }
          return out
        })()`).catch(() => [])
        const pages = (Array.isArray(rest) ? rest : [])
          .filter(item => item && Number.isInteger(item.page) && item.page >= 2 && item.data)
          .sort((a, b) => a.page - b.page)
        for (const item of pages) {
          processCoreCapture({
            url: `https://game.granbluefantasy.jp/item/article_list/${item.page}`,
            requestData: null,
            responseData: item.data,
          })
        }
      }
      const snapshot = getCoreViewSnapshot()
      const count = snapshot?.materials ? Object.keys(snapshot.materials).length : 0
      try {
        await fetchEvokerDomainLevelsFromGame(wc)
      }
      catch (error) {
        console.warn('[materials] 读取十贤者至贤领域失败:', error?.message || error)
      }
      try {
        await fetchEternalPolarisLevelsFromGame(wc)
      }
      catch (error) {
        console.warn('[materials] 读取十天众极星之光迹失败:', error?.message || error)
      }
      if (!count)
        return { ok: false, error: '库存接口返回了数据，但未能解析出素材数量' }
      return { ok: true, count, updatedAt: snapshot?.materialsUpdatedAt || Date.now() }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })()
  try {
    return await materialInventoryFetchPromise
  }
  finally {
    materialInventoryFetchPromise = null
  }
}

function scheduleMaterialInventoryFetch(delay = 1200, slot = null) {
  if (isDemo || !coreReady || screenshotDir)
    return
  if (Date.now() - lastMaterialInventoryFetchAt < 120000)
    return
  if (materialInventoryFetchTimer)
    return
  materialInventoryFetchTimer = setTimeout(() => {
    materialInventoryFetchTimer = null
    void fetchMaterialInventoryFromGame(slot)
  }, Math.max(300, delay))
}

function extractConditionText(value) {
  if (typeof value === 'string')
    return value
  if (value && typeof value === 'object') {
    for (const key of ['ja', 'name', 'zh', 'cn', 'en']) {
      if (typeof value[key] === 'string' && value[key].trim())
        return value[key]
    }
  }
  return value === null || value === undefined ? '' : String(value)
}

function extractBossConditionMeta(payload) {
  const root = payload?.condition && typeof payload.condition === 'object' ? payload.condition : payload
  if (!root || typeof root !== 'object')
    return []
  const arrays = []
  if (Array.isArray(root.buff))
    arrays.push(root.buff)
  if (Array.isArray(root.debuff))
    arrays.push(root.debuff)
  if (Array.isArray(payload?.buff))
    arrays.push(payload.buff)
  if (Array.isArray(payload?.debuff))
    arrays.push(payload.debuff)
  if (Array.isArray(root.passive_effect))
    arrays.push(root.passive_effect)
  if (Array.isArray(payload?.enemy_passive_effect))
    arrays.push(payload.enemy_passive_effect)
  const meta = []
  const seen = new Set()
  for (const list of arrays) {
    for (const raw of list) {
      if (!raw || typeof raw !== 'object')
        continue
      const status = String(raw.status ?? raw.status_id ?? raw.id ?? '')
      if (!status)
        continue
      const name = extractConditionText(raw.name ?? raw.buff_name ?? raw.status_name ?? raw.title ?? '').trim()
      const detail = extractConditionText(raw.detail ?? raw.description ?? raw.comment ?? raw.effect ?? raw.explain ?? raw.explanation ?? '').trim()
      if (!name && !detail)
        continue
      const key = `${status}|${name}|${detail}`
      if (seen.has(key))
        continue
      seen.add(key)
      meta.push({ status, ...(name ? { name } : {}), ...(detail ? { detail } : {}) })
    }
  }
  return meta
}

function currentBossBuffsFromCore() {
  try {
    const snapshot = getCoreCombatSnapshot()
    return snapshot?.combat?.buffs?.boss || []
  }
  catch {
    return []
  }
}

function loadBossConditionMetaCache() {
  if (!persistence)
    return
  try {
    const stored = persistence.get(BOSS_META_STORAGE_KEY, null)
    if (!stored || typeof stored !== 'object' || Array.isArray(stored))
      return
    for (const [status, raw] of Object.entries(stored)) {
      if (!status || !raw || typeof raw !== 'object')
        continue
      const item = {
        status,
        ...(typeof raw.name === 'string' && raw.name.trim() ? { name: raw.name.trim() } : {}),
        ...(typeof raw.detail === 'string' && raw.detail.trim() ? { detail: raw.detail.trim() } : {}),
      }
      if (item.name || item.detail)
        bossConditionMetaCache.set(status, item)
    }
  }
  catch (error) {
    console.warn('[game-cache] 读取敌方 Buff 资料缓存失败:', error?.message || error)
  }
}

function saveBossConditionMetaCache() {
  if (!persistence)
    return
  try {
    const entries = [...bossConditionMetaCache.entries()].slice(-500)
    const payload = Object.fromEntries(entries.map(([status, item]) => [status, {
      ...(item.name ? { name: item.name } : {}),
      ...(item.detail ? { detail: item.detail } : {}),
    }]))
    persistence.set(BOSS_META_STORAGE_KEY, payload)
  }
  catch (error) {
    console.warn('[game-cache] 保存敌方 Buff 资料缓存失败:', error?.message || error)
  }
}

function applyBossConditionMeta(metaList, { broadcast = true } = {}) {
  if (!Array.isArray(metaList) || !metaList.length)
    return 0
  let cacheChanged = false
  for (const item of metaList) {
    if (!item?.status)
      continue
    const status = String(item.status)
    const base = status.split('_')[0]
    const previous = bossConditionMetaCache.get(status) || {}
    const next = { ...previous, ...item, status }
    if (previous.name !== next.name || previous.detail !== next.detail)
      cacheChanged = true
    bossConditionMetaCache.set(status, next)
    if (base && !bossConditionMetaCache.has(base))
      bossConditionMetaCache.set(base, { ...item, status: base })
  }
  if (cacheChanged)
    saveBossConditionMetaCache()
  let merged = 0
  try {
    merged = mergeCoreBossBuffMeta(metaList)
  }
  catch (error) {
    console.warn('[game-cache] 合并敌方 Buff 信息失败:', error?.message || error)
  }
  if (merged > 0) {
    syncCoreStateToPrototype()
    state.core.lastUpdatedAt = Date.now()
    state.core.version = (state.core.version || 0) + 1
    if (broadcast)
      broadcastState(true)
  }
  return merged
}

function applyCachedBossConditionMeta() {
  const buffs = currentBossBuffsFromCore()
  if (!buffs.length)
    return 0
  const cached = []
  for (const buff of buffs) {
    const status = String(buff?.status || '')
    const item = bossConditionMetaCache.get(status) || bossConditionMetaCache.get(status.split('_')[0])
    if (item)
      cached.push({ ...item, status })
  }
  return cached.length ? applyBossConditionMeta(cached) : 0
}

function scheduleBossConditionFetch(slot = null) {
  if (isDemo || !state.battle?.raidId)
    return
  bossConditionFetchSlot = (slot === 0 || slot === 1) ? slot : null
  if (bossConditionTimer)
    clearTimeout(bossConditionTimer)
  bossConditionTimer = setTimeout(() => {
    bossConditionTimer = null
    void fetchBossConditionDetails(bossConditionFetchSlot)
  }, 650)
}

async function fetchBossConditionDetails(preferredSlot = null) {
  if (isDemo)
    return
  const raidId = state.battle?.raidId
  if (!raidId)
    return
  const buffs = currentBossBuffsFromCore()
  if (!buffs.length)
    return
  applyCachedBossConditionMeta()
  const missing = buffs.filter((buff) => {
    const status = String(buff?.status || '')
    if (!status)
      return false
    if (bossConditionMetaCache.has(status) || bossConditionMetaCache.has(status.split('_')[0]))
      return false
    return !(buff?.name && buff.name !== status)
  })
  if (!missing.length)
    return
  const retryKey = missing.map(buff => String(buff.status)).sort().join(',')
  if (bossConditionFetching || (retryKey === bossConditionRetryKey && Date.now() < bossConditionRetryAt))
    return
  const seq = ++bossConditionFetchSeq
  bossConditionFetching = true
  const preferredView = (preferredSlot === 0 || preferredSlot === 1) ? getGameView(preferredSlot) : null
  const view = preferredView || getActiveGameView()
  const wc = view?.webContents
  if (!wc || wc.isDestroyed()) {
    bossConditionFetching = false
    return
  }
  const kind = state.battle?.kind === 'multiraid' ? 'multiraid' : 'raid'
  const url = `/rest/${kind}/condition/${encodeURIComponent(raidId)}/1/0.json`
  let result = null
  try {
    result = await wc.executeJavaScript(`(async () => {
      try {
        const props = document.querySelector('#server-props')
        const version = props ? JSON.parse(props.textContent || '{}').version || '' : ''
        const headers = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json, text/javascript, */*; q=0.01' }
        if (version) headers['X-VERSION'] = String(version)
        const response = await fetch(${JSON.stringify(url)}, { headers, credentials: 'same-origin' })
        const text = await response.text()
        return { status: response.status, auth: text.includes('require_auth'), text: response.status === 200 ? text : '' }
      } catch (error) {
        return { status: 0, auth: false, text: '', error: String(error) }
      }
    })()`).catch(() => null)
  }
  catch {
    result = null
  }
  finally {
    bossConditionFetching = false
  }
  if (seq !== bossConditionFetchSeq || !result || result.status !== 200 || result.auth || !result.text) {
    bossConditionRetryKey = retryKey
    bossConditionRetryAt = Date.now() + 15000
    return
  }
  let payload = null
  try {
    payload = JSON.parse(result.text)
  }
  catch {
    bossConditionRetryKey = retryKey
    bossConditionRetryAt = Date.now() + 15000
    return
  }
  const meta = extractBossConditionMeta(payload)
  if (!meta.length) {
    bossConditionRetryKey = retryKey
    const pending = payload?.condition_count && Object.values(payload.condition_count).some(value => Number(value) > 0)
    bossConditionRetryAt = Date.now() + (pending ? 1200 : 15000)
    return
  }
  bossConditionRetryKey = ''
  bossConditionRetryAt = 0
  applyBossConditionMeta(meta)
}

function collectMissingNpcDetailIds() {
  const ids = new Set()
  const hasNamedAbility = item => Array.isArray(item?.ability) && item.ability.some(ability => ability?.name)
  try {
    const snapshot = getCoreViewSnapshot()
    const decks = snapshot?.party?.decks || []
    const deck = decks.find(item => item.priority === snapshot?.party?.currentPriority) || decks[0]
    for (const npc of deck?.npcs || []) {
      if (hasNamedAbility(npc))
        continue
      const id = Number(npc?.paramId)
      if (id > 0)
        ids.add(id)
    }
  }
  catch {}
  try {
    const combat = getCoreCombatSnapshot()?.combat
    for (const player of combat?.record?.players || []) {
      if (!player?.isNpc || hasNamedAbility(player))
        continue
      const id = Number(player.paramId)
      if (id > 0)
        ids.add(id)
    }
    for (const npc of combat?.record?.deckNpcs || []) {
      if (hasNamedAbility(npc))
        continue
      const id = Number(npc?.paramId)
      if (id > 0)
        ids.add(id)
    }
  }
  catch {}
  return [...ids]
}

function fetchCurrentDeckNpcDetails(preferredSlot = null) {
  if (!coreReady || isDemo)
    return
  const ids = collectMissingNpcDetailIds()
  if (ids.length)
    void fetchNpcDetailsFromGame(ids, preferredSlot)
}

function scheduleCurrentDeckNpcDetails(delay = 250, slot = null) {
  if (isDemo)
    return
  npcDetailScheduleSlot = (slot === 0 || slot === 1) ? slot : null
  if (npcDetailScheduleTimer)
    clearTimeout(npcDetailScheduleTimer)
  npcDetailScheduleTimer = setTimeout(() => {
    npcDetailScheduleTimer = null
    fetchCurrentDeckNpcDetails(npcDetailScheduleSlot)
  }, delay)
}

function parseRewardItemKey(key) {
  const match = String(key || '').match(/^(\d+)_(\d+)$/)
  if (!match)
    return null
  const kind = Number(match[1])
  const id = Number(match[2])
  if (!Number.isSafeInteger(kind) || !Number.isSafeInteger(id) || kind <= 0 || id <= 0)
    return null
  return { key: `${kind}_${id}`, kind, id }
}

function collectMissingItemNameKeys() {
  const keys = []
  const seen = new Set()
  let snapshot = null
  try { snapshot = getCoreViewSnapshot() } catch {}
  const cached = snapshot?.itemNames && typeof snapshot.itemNames === 'object' ? snapshot.itemNames : {}
  const add = (key) => {
    const parsed = parseRewardItemKey(key)
    if (!parsed)
      return
    if (cached[parsed.key] || seen.has(parsed.key))
      return
    seen.add(parsed.key)
    keys.push(parsed)
  }
  for (const reward of snapshot?.drop?.dailyCost?.rewardList || [])
    add(reward?.key)
  for (const item of snapshot?.drop?.notificationItems || []) {
    const match = String(item || '').match(/^\/item\/([^/]+)\/([^/]+)\/(\d+)\.jpg/i)
    if (!match)
      continue
    const kind = match[1] === 'normal' ? 4 : match[1] === 'article' ? 10 : 0
    if (kind)
      add(`${kind}_${match[3]}`)
  }
  return keys.slice(0, 80)
}

function extractItemName(payload) {
  if (!payload || typeof payload !== 'object')
    return ''
  const root = payload.data && typeof payload.data === 'object' ? payload.data : payload
  const candidates = [
    root?.name,
    root?.item_name,
    payload?.name,
    payload?.data?.name,
    payload?.data?.item?.name,
    payload?.item?.name,
  ]
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim())
      return value.trim()
  }
  return ''
}

function flushPendingItemNames() {
  if (itemNameFlushTimer) {
    clearTimeout(itemNameFlushTimer)
    itemNameFlushTimer = null
  }
  const entries = itemNamePendingFlush
  itemNamePendingFlush = {}
  if (!Object.keys(entries).length)
    return
  try {
    const changed = setCoreItemNames(entries)
    if (changed > 0) {
      syncCoreStateToPrototype()
      state.core.lastUpdatedAt = Date.now()
      state.core.version = (state.core.version || 0) + 1
      broadcastState(true)
    }
  }
  catch (error) {
    console.warn('[game-cache] 写入素材名称失败:', error?.message || error)
  }
}

function queueItemName(key, name) {
  if (!key || !name)
    return
  itemNamePendingFlush[key] = name
  if (itemNameFlushTimer)
    return
  itemNameFlushTimer = setTimeout(() => {
    itemNameFlushTimer = null
    flushPendingItemNames()
  }, 240)
}

async function fetchMissingItemNames(preferredSlot = null) {
  if (!coreReady || isDemo)
    return
  const now = Date.now()
  const pending = collectMissingItemNameKeys().filter(item => !itemNameFetchAttempted.has(item.key)
    && !itemNameFetchInFlight.has(item.key)
    && now - (itemNameFetchFailedAt.get(item.key) || 0) > 6000)
  if (!pending.length)
    return
  const preferredView = (preferredSlot === 0 || preferredSlot === 1) ? getGameView(preferredSlot) : null
  const view = preferredView || getActiveGameView()
  const wc = view?.webContents
  if (!wc || wc.isDestroyed())
    return
  let cursor = 0
  const fetchOne = async (item) => {
    itemNameFetchInFlight.add(item.key)
    try {
      let result = null
      try {
        result = await wc.executeJavaScript(`(async () => {
          try {
            const itemId = ${Number(item.id)}
            const itemKind = ${Number(item.kind)}
            // 优先调用游戏自身的 item_detail 模块，它会带上会话/防刷参数并复用游戏内缓存。
            const req = window.require || window.requirejs
            if (typeof req === 'function') {
              try {
                const mod = await new Promise(resolve => {
                  try { req(['view/common/item_detail'], value => resolve(value), () => resolve(null)) } catch { resolve(null) }
                })
                if (mod && typeof mod.getData === 'function') {
                  const detail = await new Promise(resolve => {
                    try {
                      const pending = mod.getData(itemId, itemKind)
                      if (pending && typeof pending.then === 'function')
                        pending.then(value => resolve(value), () => resolve(null))
                      else if (pending && typeof pending.done === 'function')
                        pending.done(value => resolve(value)).fail(() => resolve(null))
                      else
                        resolve(null)
                    } catch { resolve(null) }
                  })
                  if (detail) {
                    const payload = typeof detail.toJSON === 'function' ? detail.toJSON() : detail
                    return { status: 200, auth: false, text: JSON.stringify(payload) }
                  }
                }
              } catch {}
            }
            const props = document.querySelector('#server-props')
            const version = props ? JSON.parse(props.textContent || '{}').version || '' : ''
            const headers = { 'Content-Type': 'application/json; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json, text/javascript, */*; q=0.01' }
            if (version) headers['X-VERSION'] = String(version)
            const response = await fetch('/result/detail', {
              method: 'POST',
              headers,
              credentials: 'same-origin',
              body: JSON.stringify({ item_id: itemId, item_kind: itemKind, special_token: Math.floor(Math.random() * 10000) }),
            })
            const text = await response.text()
            return { status: response.status, auth: text.includes('require_auth'), text: response.status === 200 ? text : '' }
          } catch (error) {
            return { status: 0, auth: false, text: '', error: String(error) }
          }
        })()`).catch(() => null)
      }
      catch {
        result = null
      }
      if (result && result.status === 200 && !result.auth && result.text) {
        let payload = null
        try { payload = JSON.parse(result.text) } catch {}
        const name = extractItemName(payload)
        if (name) {
          itemNameFetchAttempted.add(item.key)
          itemNameFetchFailedAt.delete(item.key)
          queueItemName(item.key, name)
          return
        }
      }
      if (result && result.status > 0)
        itemNameFetchFailedAt.set(item.key, Date.now())
    }
    finally {
      itemNameFetchInFlight.delete(item.key)
    }
  }
  const worker = async () => {
    while (cursor < pending.length) {
      const item = pending[cursor++]
      await fetchOne(item)
      await new Promise(resolve => setTimeout(resolve, 60))
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, pending.length) }, () => worker()))
  flushPendingItemNames()
}

function scheduleMissingItemNamesFetch(delay = 500, slot = null) {
  if (isDemo)
    return
  itemNameScheduleSlot = (slot === 0 || slot === 1) ? slot : null
  if (itemNameScheduleTimer)
    clearTimeout(itemNameScheduleTimer)
  itemNameScheduleTimer = setTimeout(() => {
    itemNameScheduleTimer = null
    void fetchMissingItemNames(itemNameScheduleSlot)
  }, delay)
}

async function fetchOwnProfileForTitle() {
  const uid = state.player.uid
  if (!uid || state.player.title || profileFetchAttemptedFor === uid)
    return
  const view = getActiveGameView()
  const wc = view?.webContents
  if (!wc || wc.isDestroyed())
    return
  profileFetchAttemptedFor = uid
  try {
    await wc.executeJavaScript(`(async () => {
      try {
        const uid = ${JSON.stringify(uid)}
        const props = document.querySelector('#server-props')
        const version = props ? JSON.parse(props.textContent || '{}').version || '' : ''
        const headers = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json, text/javascript, */*; q=0.01' }
        if (version) headers['X-VERSION'] = String(version)
        const response = await fetch('/profile/content/index/' + uid + '?uid=' + uid, { headers })
        return response.status
      } catch {
        return 0
      }
    })()`).catch(() => {})
  }
  catch {
    // ignore
  }
}

function processCapture({ url, method, status, mimeType, requestBody, responseBody, duration, slot = null }) {
  let target
  try {
    target = new URL(url)
  }
  catch {
    return
  }
  if (!isAllowedHost(target.hostname))
    return

  const uid = target.searchParams.get('uid')
  if (uid && /^\d+$/.test(uid) && uid !== '0' && uid !== state.player.uid)
    state.player.uid = uid

  let json = null
  try {
    json = JSON.parse(responseBody)
  }
  catch {
    // 非 JSON 响应保留原始文本
  }

  const info = classifyEndpoint(target.pathname)
  let summary = ''
  let recognized = true
  switch (info.kind) {
    case 'profile':
      summary = handleProfile(json)
      recognized = Boolean(state.player.name)
      break
    case 'gacha':
      summary = handleGacha(json)
      break
    case 'battle-start':
      summary = handleBattleStart(json, target.pathname.includes('multiraid') ? 'multiraid' : 'raid')
      break
    case 'battle-action':
      summary = handleBattleAction(json, info.label)
      break
    default:
      summary = `${info.label}响应已捕获`
      recognized = info.kind !== 'other'
      break
  }

  state.stats.captured += 1
  if (recognized)
    state.stats.parsed += 1
  markDirty('stats')

  processCoreCapture({
    url,
    requestData: requestBody,
    responseData: json ?? responseBody,
  })

  if (info.kind === 'battle-start' || info.kind === 'battle-action') {
    scheduleBossConditionFetch(slot)
    scheduleCurrentDeckNpcDetails(info.kind === 'battle-start' ? 180 : 500, slot)
  }
  if (info.kind === 'battle-result') {
    scheduleMissingItemNamesFetch(350, slot)
    scheduleMaterialInventoryFetch(1200, slot)
  }
  if (info.kind === 'home') {
    scheduleMissingItemNamesFetch(1200, slot)
    scheduleMaterialInventoryFetch(1800, slot)
  }

  if (target.pathname.includes('/party/deck')) {
    try {
      const deck = json?.deck
      const ids = Object.values(deck?.npc || {})
        .map(item => Number(item?.param?.id))
        .filter(id => id > 0)
      if (ids.length)
        setTimeout(() => { void fetchNpcDetailsFromGame(ids) }, 700)
    }
    catch {}
  }
  if (target.pathname.includes('/user/content/index')) {
    setTimeout(() => {
      if (!coreReady)
        return
      try {
        const snapshot = getCoreViewSnapshot()
        const decks = snapshot?.party?.decks || []
        const deck = decks.find(item => item.priority === snapshot?.party?.currentPriority) || decks[0]
        const ids = (deck?.npcs || []).map(npc => Number(npc.paramId)).filter(id => id > 0)
        if (ids.length)
          void fetchNpcDetailsFromGame(ids)
      }
      catch {}
    }, 2200)
  }

  if (target.pathname.includes('/user/content/index') && !state.player.title) {
    setTimeout(() => { void fetchOwnProfileForTitle() }, 1200)
  }

  pushEvent({
    method: method || 'GET',
    status: status || 0,
    url,
    path: target.pathname,
    kind: info.kind,
    label: info.label,
    summary,
    mimeType: mimeType || '',
    duration,
    size: Buffer.byteLength(responseBody || '', 'utf8'),
    requestPreview: requestBody ? previewText(requestBody, 3000) : '',
    responsePreview: previewText(responseBody, 6000),
  })
  console.log(`[capture] ${status} ${method} ${target.pathname} → ${info.kind} | ${summary}`)
  broadcastState()
}

function handleWsPayloadData(payloadData, wsUrl) {
  if (!payloadData || !payloadData.startsWith('42'))
    return
  let parsed
  try {
    parsed = JSON.parse(payloadData.slice(2))
  }
  catch {
    return
  }
  if (!Array.isArray(parsed))
    return
  const [eventName, data] = parsed
  state.stats.wsFrames += 1
  let summary = `事件 ${eventName}`
  if (eventName === 'bossUpdate') {
    const hp = Number(data?.bossUpdate?.param?.boss1_hp)
    if (state.battle && Number.isFinite(hp)) {
      state.battle.boss.hp = hp
      state.battle.boss.hpPercent = state.battle.boss.hpMax ? hp / state.battle.boss.hpMax : 0
      state.battle.updatedAt = Date.now()
      state.battle.logs.push({ at: Date.now(), text: `WebSocket：Boss 血量更新 ${hp.toLocaleString()}` })
      if (state.battle.logs.length > 50)
        state.battle.logs.splice(0, state.battle.logs.length - 50)
    }
    summary = `Boss 血量 ${Number.isFinite(hp) ? hp.toLocaleString() : '未知'}`
  }
  else if (eventName === 'battleFinish') {
    if (state.battle) {
      state.battle.boss.hp = 0
      state.battle.boss.hpPercent = 0
      state.battle.finished = true
      state.battle.result = state.battle.result || 'finish'
      state.battle.updatedAt = Date.now()
      state.battle.logs.push({ at: Date.now(), text: 'WebSocket：战斗结束' })
    }
    summary = '战斗结束'
  }
  else if (eventName === 'memberJoin') {
    const member = data?.memberJoin?.member
    if (state.battle && member) {
      const exists = state.battle.members.some(item => String(item.userId) === String(member.user_id))
      if (!exists) {
        state.battle.members.push({
          userId: String(member.user_id ?? ''),
          nickname: member.nickname || member.user_name || '未知玩家',
          jobId: member.job_id ?? null,
          isHost: false,
        })
      }
      state.battle.totalMembers = Math.max(state.battle.totalMembers, state.battle.members.length)
      state.battle.updatedAt = Date.now()
      state.battle.logs.push({ at: Date.now(), text: `WebSocket：${member.nickname || '玩家'} 加入战斗` })
    }
    summary = `${member?.nickname || '玩家'} 加入战斗`
  }
  else if (eventName === 'chatAdd' || eventName === 'raidPost') {
    const chat = data?.[eventName]
    const nickname = chat?.nickname || chat?.user_name || '玩家'
    const content = chat?.commentData?.content || chat?.content || ''
    if (state.battle) {
      state.battle.lastChat = { nickname, content, at: Date.now() }
      state.battle.updatedAt = Date.now()
    }
    summary = `${nickname}：${content}`
  }
  else if (eventName === 'uniqueGaugeUp') {
    const gauge = data?.uniqueGaugeUp?.param?.after_gauge
    if (state.battle && gauge !== undefined && gauge !== null)
      state.battle.gauge = gauge
    summary = `特殊槽 ${gauge ?? '—'}`
  }

  processCoreWebSocket(data)

  pushEvent({
    method: 'WS',
    status: 101,
    url: wsUrl || 'ws://game.granbluefantasy.jp/socket/uri/raid',
    kind: 'ws',
    label: `WS · ${eventName}`,
    summary,
    mimeType: 'websocket',
    responsePreview: previewText(payloadData, 4000),
    size: Buffer.byteLength(payloadData, 'utf8'),
    recognized: true,
  })
  if (state.battle)
    markDirty('battle')
  markDirty('stats')
  broadcastState()
}

function shouldCaptureEntry(entry) {
  if (!entry?.url)
    return false
  let target
  try {
    target = new URL(entry.url)
  }
  catch {
    return false
  }
  if (!isAllowedHost(target.hostname))
    return false
  if (!['http:', 'https:'].includes(target.protocol))
    return false
  if (entry.type && !['XHR', 'Fetch'].includes(entry.type))
    return false
  if (entry.mimeType && /^(image|audio|video|font)\//.test(entry.mimeType))
    return false
  return true
}

function getGameView(slot = activeGameSlot) {
  return gameViews[slot] || null
}

function getActiveGameView() {
  return getGameView(activeGameSlot)
}

const recentCaptureSignatures = new Map()
const recentWebSocketSignatures = new Map()

function isRecentDuplicate(map, key, ttl = 1500) {
  const now = Date.now()
  const last = map.get(key)
  if (last && now - last < ttl)
    return true
  map.set(key, now)
  if (map.size > 200) {
    for (const [entryKey, timestamp] of map) {
      if (now - timestamp > ttl)
        map.delete(entryKey)
    }
  }
  return false
}

function recordCacheResponse(entry, response) {
  if (!entry || !response)
    return
  const url = response.url || entry.url || ''
  const type = entry.type || ''
  const isStatic = ['Script', 'Stylesheet', 'Image', 'Font', 'Media', 'Other'].includes(type)
    || /\.(?:js|css|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|mp3|ogg|m4a|mp4)(?:\?|#|$)/i.test(url)
  if (!isStatic)
    return
  const hit = Boolean(response.fromDiskCache || response.fromMemoryCache || response.fromPrefetchCache)
  if (hit)
    state.gameCache.hits = (state.gameCache.hits || 0) + 1
  else
    state.gameCache.misses = (state.gameCache.misses || 0) + 1
  const total = state.gameCache.hits + state.gameCache.misses
  state.gameCache.hitRate = total > 0 ? state.gameCache.hits / total : 0
}

async function onDebuggerMessage(slot, sender, method, params) {
  if (!params || !sender || sender.isDestroyed())
    return
  if (currentGameCaptureMode !== 'all' && slot !== activeGameSlot)
    return
  const requestKey = `${slot}:${params.requestId}`
  if (method === 'Network.requestWillBeSent') {
    const request = params.request || {}
    pendingRequests.set(requestKey, {
      url: request.url,
      method: request.method || 'GET',
      postData: request.postData || '',
      type: params.type || '',
      startTime: params.timestamp || Date.now() / 1000,
      status: 0,
      mimeType: '',
    })
    if (pendingRequests.size > 600) {
      const cutoff = Date.now() / 1000 - 60
      for (const [id, item] of pendingRequests) {
        if (item.startTime < cutoff)
          pendingRequests.delete(id)
      }
    }
    return
  }
  if (method === 'Network.responseReceived') {
    const entry = pendingRequests.get(requestKey)
    if (entry) {
      entry.url = params.response?.url || entry.url
      entry.status = params.response?.status ?? entry.status
      entry.mimeType = params.response?.mimeType || entry.mimeType
      entry.type = params.type || entry.type
      recordCacheResponse(entry, params.response)
    }
    return
  }
  if (method === 'Network.loadingFinished') {
    const entry = pendingRequests.get(requestKey)
    pendingRequests.delete(requestKey)
    if (!entry || !shouldCaptureEntry(entry) || !sender || sender.isDestroyed())
      return
    const timestamp = Number(params.timestamp) || Date.now() / 1000
    const duration = entry.startTime ? Math.round(Math.max(0, timestamp - entry.startTime) * 1000) : null
    try {
      const result = await sender.debugger.sendCommand('Network.getResponseBody', { requestId: params.requestId })
      let body = result?.body || ''
      if (result?.base64Encoded) {
        try {
          body = Buffer.from(body, 'base64').toString('utf8')
        }
        catch {
          return
        }
      }
      if (Buffer.byteLength(body, 'utf8') > MAX_RESPONSE_BYTES) {
        console.warn('[capture] response too large, skipped:', entry.url)
        return
      }
      if (currentGameCaptureMode === 'all') {
        const signature = createHash('sha1').update(entry.method || '').update('\0').update(entry.url || '').update('\0').update(body).digest('hex')
        if (isRecentDuplicate(recentCaptureSignatures, signature, 1800))
          return
      }
      const requestBody = entry.postData && entry.postData.length <= MAX_REQUEST_CHARS ? entry.postData : ''
      processCapture({
        url: entry.url,
        method: entry.method,
        status: entry.status,
        mimeType: entry.mimeType,
        requestBody,
        responseBody: body,
        duration,
        slot,
      })
    }
    catch (error) {
      console.warn('[capture] getResponseBody failed:', entry.url, error?.message || error)
    }
    return
  }
  if (method === 'Network.loadingFailed') {
    pendingRequests.delete(requestKey)
    return
  }
  if (method === 'Network.webSocketCreated') {
    webSocketUrls.set(requestKey, params.url)
    return
  }
  if (method === 'Network.webSocketFrameReceived') {
    const payload = params.response?.payloadData || ''
    if (currentGameCaptureMode === 'all' && payload) {
      const wsSignature = createHash('sha1').update(webSocketUrls.get(requestKey) || '').update('\0').update(payload).digest('hex')
      if (isRecentDuplicate(recentWebSocketSignatures, wsSignature, 1200))
        return
    }
    handleWsPayloadData(payload, webSocketUrls.get(requestKey))
    return
  }
  if (method === 'Network.webSocketClosed' || method === 'Network.webSocketFrameError') {
    if (method === 'Network.webSocketClosed')
      webSocketUrls.delete(requestKey)
  }
}

function shouldCaptureSlot(slot) {
  return isSlotEnabled(slot) && (currentGameCaptureMode === 'all' || slot === activeGameSlot)
}

function syncCaptureAttachments() {
  for (let slot = 0; slot < gameViews.length; slot++) {
    const view = gameViews[slot]
    if (!view || view.webContents.isDestroyed())
      continue
    if (shouldCaptureSlot(slot)) {
      attachCapture(slot)
      continue
    }
    if (!captureAttachedSlots.has(slot))
      continue
    captureAttachedSlots.delete(slot)
    try { view.webContents.debugger.detach() } catch {}
    if (slot === activeGameSlot) {
      state.connection.attached = false
      broadcastState(true)
    }
  }
}

function attachCapture(slot = activeGameSlot) {
  const view = getGameView(slot)
  if (!view || captureAttachedSlots.has(slot) || !shouldCaptureSlot(slot))
    return
  const webContents = view.webContents
  if (!webContents || webContents.isDestroyed())
    return
  try {
    webContents.debugger.attach('1.3')
    captureAttachedSlots.add(slot)
    if (slot === activeGameSlot) {
      state.connection.attached = true
      state.connection.lastError = ''
    }
    webContents.debugger.on('message', (_event, method, params) => onDebuggerMessage(slot, webContents, method, params))
    webContents.debugger.on('detach', (_event, reason) => {
      captureAttachedSlots.delete(slot)
      if (!shouldCaptureSlot(slot))
        return
      if (slot === activeGameSlot) {
        state.connection.attached = false
        state.connection.lastError = reason || 'detached'
        console.warn('[capture] debugger detached:', reason)
        broadcastState(true)
      }
      setTimeout(() => {
        const current = getGameView(slot)
        if (current && current.webContents && !current.webContents.isDestroyed() && shouldCaptureSlot(slot))
          attachCapture(slot)
      }, 1500)
    })
    console.log('[capture] CDP attached slot', slot + 1)
    if (slot === activeGameSlot)
      broadcastState(true)
    // 不等待 Network.enable 完成就继续加载页面，避免 WebContentsView 首次启用时阻塞页面加载。
    webContents.debugger.sendCommand('Network.enable', {
      maxTotalBufferSize: 32 * 1024 * 1024,
      maxResourceBufferSize: 8 * 1024 * 1024,
      maxPostDataSize: MAX_REQUEST_CHARS,
    }).catch((error) => {
      if (quitting)
        return
      console.warn('[capture] Network.enable failed:', error?.message || error)
    })
  }
  catch (error) {
    captureAttachedSlots.delete(slot)
    if (slot === activeGameSlot) {
      state.connection.attached = false
      state.connection.lastError = String(error?.message || error)
      console.warn('[capture] attach failed:', state.connection.lastError)
      broadcastState(true)
    }
    setTimeout(() => {
      const current = getGameView(slot)
      if (current && current.webContents && !current.webContents.isDestroyed() && shouldCaptureSlot(slot))
        attachCapture(slot)
    }, 2000)
  }
}

function applyUserAgent() {
  const userAgent = userAgentFor(currentUaMode)
  try {
    app.userAgentFallback = userAgent
  }
  catch {
    // ignore
  }
  for (const view of gameViews) {
    try {
      view?.webContents.setUserAgent(userAgent)
      view?.webContents.session?.setUserAgent?.(userAgent)
    }
    catch {
      // ignore
    }
  }
}

function loadGame(slot = activeGameSlot) {
  const view = getGameView(slot)
  if (!view || !view.webContents || view.webContents.isDestroyed())
    return
  applyUserAgent()
  syncCaptureAttachments()
  if (slot === activeGameSlot) {
    state.connection.loading = true
    state.connection.lastError = ''
    broadcastState(true)
  }
  view.webContents.loadURL(currentHomeUrl).catch((error) => {
    const code = error?.code || error?.errno
    if (quitting || code === -3 || code === 'ERR_ABORTED')
      return
    if (slot === activeGameSlot) {
      state.connection.loading = false
      state.connection.lastError = String(error?.message || error)
      broadcastState(true)
    }
    console.warn('[game] load failed:', error?.message || error)
  })
}

function normalizeShortcutKey(key) {
  if (key == null)
    return ''
  const raw = String(key)
  if (!raw)
    return ''
  if (/^[a-z]$/i.test(raw))
    return raw.toUpperCase()
  if (/^[0-9]$/.test(raw))
    return raw
  if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(raw))
    return raw.toUpperCase()
  const alias = {
    arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right',
    escape: 'Esc', esc: 'Esc', ' ': 'Space', space: 'Space',
    enter: 'Enter', return: 'Enter', tab: 'Tab', backspace: 'Backspace',
    delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End',
    pageup: 'PageUp', pagedown: 'PageDown',
  }
  const lower = raw.toLowerCase()
  if (alias[lower])
    return alias[lower]
  const special = ['Up', 'Down', 'Left', 'Right', 'Esc', 'Space', 'Enter', 'Tab', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown']
  const matched = special.find(item => item.toLowerCase() === lower)
  if (matched)
    return matched
  if (raw.length === 1)
    return raw
  return ''
}

function codeToShortcutKey(code, fallbackKey) {
  const value = String(code || '')
  if (/^Key[A-Z]$/.test(value))
    return value.slice(3)
  if (/^Digit[0-9]$/.test(value))
    return value.slice(5)
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(value))
    return value
  const map = {
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    Escape: 'Esc', Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter',
    Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
    Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.',
    Slash: '/', Backquote: '`', NumpadAdd: 'Plus', NumpadSubtract: '-',
    NumpadMultiply: '*', NumpadDivide: '/',
  }
  if (map[value])
    return map[value]
  return normalizeShortcutKey(fallbackKey)
}

function normalizeAccelerator(value) {
  if (typeof value !== 'string')
    return ''
  const parts = value.split('+').map(part => part.trim()).filter(Boolean)
  if (!parts.length)
    return ''
  const mods = []
  let key = ''
  for (const part of parts) {
    const lower = part.toLowerCase()
    if (['commandorcontrol', 'cmdorctrl', 'command', 'cmd', 'control', 'ctrl'].includes(lower)) {
      if (!mods.includes('CommandOrControl'))
        mods.push('CommandOrControl')
    }
    else if (lower === 'alt' || lower === 'option') {
      if (!mods.includes('Alt'))
        mods.push('Alt')
    }
    else if (lower === 'shift') {
      if (!mods.includes('Shift'))
        mods.push('Shift')
    }
    else if (lower === 'super' || lower === 'meta' || lower === 'win') {
      if (!mods.includes('Super'))
        mods.push('Super')
    }
    else {
      key = part
    }
  }
  const normalizedKey = normalizeShortcutKey(key)
  if (!normalizedKey)
    return ''
  const ordered = []
  for (const mod of ['CommandOrControl', 'Alt', 'Shift', 'Super']) {
    if (mods.includes(mod))
      ordered.push(mod)
  }
  ordered.push(normalizedKey)
  return ordered.join('+')
}

function normalizeShortcutBindings(value) {
  const source = isPlainRecord(value) ? value : {}
  const result = {}
  for (const action of SHORTCUT_ACTIONS) {
    const raw = source[action.id]
    const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? [raw] : action.defaultBindings)
    const out = []
    for (const item of list) {
      const normalized = normalizeAccelerator(item)
      if (normalized && !out.includes(normalized))
        out.push(normalized)
    }
    result[action.id] = out
  }
  return result
}

function inputEventToAccelerator(input) {
  if (!input)
    return ''
  const mods = []
  if (input.control)
    mods.push('CommandOrControl')
  if (input.alt)
    mods.push('Alt')
  if (input.shift)
    mods.push('Shift')
  if (input.meta)
    mods.push('Super')
  const key = codeToShortcutKey(input.code, input.key)
  if (!key)
    return ''
  mods.push(key)
  return mods.join('+')
}

function findShortcutAction(accelerator, { globalOnly = false, appOnly = false } = {}) {
  if (!accelerator)
    return null
  for (const action of SHORTCUT_ACTIONS) {
    if (globalOnly && action.scope !== 'global')
      continue
    if (appOnly && action.scope !== 'app')
      continue
    const bindings = currentShortcutBindings[action.id] || []
    if (bindings.includes(accelerator))
      return action.id
  }
  return null
}

function normalizeQuickUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw)
    return ''
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
      return ''
    if (url.username || url.password)
      return ''
    return url.href
  }
  catch {
    try {
      const url = new URL(`https://${raw}`)
      if (url.protocol !== 'http:' && url.protocol !== 'https:')
        return ''
      if (url.username || url.password)
        return ''
      return url.href
    }
    catch {
      return ''
    }
  }
}

function classifyNavigationUrl(value) {
  const url = normalizeQuickUrl(value)
  if (!url)
    return { kind: 'invalid', url: '' }
  try {
    const target = new URL(url)
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password)
      return { kind: 'invalid', url: '' }
    if (isAllowedHost(target.hostname))
      return { kind: 'internal', url: target.href }
    return { kind: 'external', url: target.href }
  }
  catch {
    return { kind: 'invalid', url: '' }
  }
}

function openExternalUrl(url) {
  try {
    shell.openExternal(url).catch(() => {})
    return true
  }
  catch {
    return false
  }
}

function guardGameNavigation(wc) {
  const guard = (event, url) => {
    const target = classifyNavigationUrl(url)
    if (target.kind === 'internal')
      return
    event.preventDefault()
    if (target.kind === 'external')
      openExternalUrl(target.url)
  }
  wc.on('will-navigate', guard)
  wc.on('will-redirect', guard)
}

function attachChildWindowGuard(child) {
  try {
    const childWc = child?.webContents
    if (!childWc || childWc.isDestroyed?.())
      return
    guardGameNavigation(childWc)
    childWc.on('did-create-window', attachChildWindowGuard)
  }
  catch {}
}

function isSlotEnabled(slot) {
  if (slot !== 0 && slot !== 1)
    return false
  return currentGameWindowCount === 2 || slot === currentGameSingleSlot
}

function applyCropToSlot(slot) {
  const view = gameViews[slot]
  if (!view || view.webContents.isDestroyed())
    return
  try {
    view.webContents.send('game:crop-config', { mode: currentGameCropMode })
  }
  catch {}
}

function applyCropToAllViews() {
  for (let slot = 0; slot < gameViews.length; slot++)
    applyCropToSlot(slot)
}

function setGameCropMode(mode) {
  const next = GAME_CROP_MODES.includes(mode) ? mode : 'off'
  if (next === currentGameCropMode)
    return currentGameCropMode
  currentGameCropMode = next
  state.gameCropMode = currentGameCropMode
  markDirty('settings')
  applyCropToAllViews()
  broadcastState(true)
  return currentGameCropMode
}

function cycleGameCropMode() {
  const index = GAME_CROP_MODES.indexOf(currentGameCropMode)
  const next = GAME_CROP_MODES[(index + 1) % GAME_CROP_MODES.length]
  return setGameCropMode(next)
}

function applyWindowUi() {
  if (!mainWindow || mainWindow.isDestroyed())
    return
  try {
    mainWindow.setAlwaysOnTop(currentAlwaysOnTop)
  }
  catch {}
  try {
    mainWindow.setOpacity(currentWindowOpacity)
  }
  catch {}
}

function setWindowAlwaysOnTop(value) {
  currentAlwaysOnTop = Boolean(value)
  state.windowUi.alwaysOnTop = currentAlwaysOnTop
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.setAlwaysOnTop(currentAlwaysOnTop)
    }
    catch {}
  }
  markDirty('settings')
  broadcastState(true)
  return currentAlwaysOnTop
}

function setWindowOpacity(value) {
  const numeric = Number(value)
  const next = Number.isFinite(numeric)
    ? Math.max(0.3, Math.min(1, Math.round(numeric * 10) / 10))
    : 1
  currentWindowOpacity = next
  state.windowUi.opacity = currentWindowOpacity
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.setOpacity(currentWindowOpacity)
    }
    catch {}
  }
  markDirty('settings')
  broadcastState(true)
  return currentWindowOpacity
}

function toggleBossKey() {
  if (!mainWindow || mainWindow.isDestroyed())
    return false
  if (!bossKeyHidden) {
    const mainVisible = mainWindow.isVisible() && !mainWindow.isMinimized()
    bossKeyRestore = { main: mainVisible }
    bossKeyHidden = true
    try { mainWindow.hide() } catch {}
    console.log('[shortcuts] 老板键：隐藏窗口')
    return true
  }
  bossKeyHidden = false
  if (bossKeyRestore.main) {
    try {
      mainWindow.show()
      mainWindow.focus()
    }
    catch {}
  }
  if (!bossKeyRestore.main) {
    try {
      mainWindow.show()
      mainWindow.focus()
    }
    catch {}
  }
  console.log('[shortcuts] 老板键：恢复窗口')
  return true
}

function openQuickAccess() {
  const target = classifyNavigationUrl(currentQuickUrl)
  if (target.kind === 'invalid')
    return false
  if (target.kind === 'external')
    return openExternalUrl(target.url)
  const view = getGameView(activeGameSlot)
  if (!view || view.webContents.isDestroyed())
    return false
  try {
    view.webContents.loadURL(target.url).catch(() => {})
    return true
  }
  catch {
    return false
  }
}

function setGamePaneCount(count, singleSlot) {
  currentGameWindowCount = Number(count) === 1 ? 1 : 2
  state.gameWindowCount = currentGameWindowCount
  if (currentGameWindowCount === 1) {
    if (singleSlot === 0 || singleSlot === 1)
      currentGameSingleSlot = singleSlot
    else if (!isSlotEnabled(activeGameSlot))
      currentGameSingleSlot = activeGameSlot === 1 ? 1 : 0
    state.gameSingleSlot = currentGameSingleSlot
    const hiddenSlot = currentGameSingleSlot === 0 ? 1 : 0
    const hidden = gameViews[hiddenSlot]
    if (hidden && !hidden.webContents.isDestroyed()) {
      hidden.setVisible(false)
      try { hidden.webContents.setBackgroundThrottling?.(true) } catch {}
    }
    if (!isSlotEnabled(activeGameSlot))
      switchActiveGameSlot(currentGameSingleSlot)
  }
  else {
    state.gameSingleSlot = currentGameSingleSlot
    for (let slot = 0; slot < 2; slot++) {
      const view = gameViews[slot]
      if (view && !view.webContents.isDestroyed() && gameLoadedSlots[slot] && lastBoundsSlots[slot] && isSlotEnabled(slot)) {
        try { view.webContents.setBackgroundThrottling?.(false) } catch {}
        view.setVisible(true)
      }
    }
  }
  markDirty('settings')
  syncCaptureAttachments()
  broadcastState(true)
  return currentGameWindowCount
}

function closeGameSlot(slot) {
  if (currentGameWindowCount !== 2)
    return currentGameWindowCount
  const other = slot === 0 ? 1 : 0
  return setGamePaneCount(1, other)
}

function openSecondPane() {
  if (currentGameWindowCount === 2)
    return currentGameWindowCount
  return setGamePaneCount(2)
}

function toggleSecondPane() {
  if (currentGameWindowCount === 2) {
    const slotToClose = activeGameSlot === 0 ? 1 : 0
    return closeGameSlot(slotToClose)
  }
  return openSecondPane()
}

function swapGamePanes() {
  currentGamePaneOrder = currentGamePaneOrder[0] === 0 ? [1, 0] : [0, 1]
  state.gamePaneOrder = [...currentGamePaneOrder]
  markDirty('settings')
  broadcastState(true)
  return state.gamePaneOrder
}

function registerGlobalShortcuts() {
  try {
    globalShortcut.unregisterAll()
  }
  catch {}
  const errors = []
  const seen = new Set()
  for (const action of SHORTCUT_ACTIONS) {
    if (action.scope !== 'global')
      continue
    for (const accelerator of currentShortcutBindings[action.id] || []) {
      if (seen.has(accelerator)) {
        errors.push(`快捷键冲突：${accelerator}`)
        continue
      }
      seen.add(accelerator)
      try {
        const ok = globalShortcut.register(accelerator, () => runShortcutAction(action.id))
        if (!ok)
          errors.push(`${accelerator} 注册失败（可能被其他程序占用）`)
      }
      catch (error) {
        errors.push(`${accelerator} 注册失败：${error?.message || error}`)
      }
    }
  }
  state.shortcutErrors = errors
  if (errors.length)
    console.warn('[shortcuts] 全局快捷键注册问题:', errors.join('; '))
  return errors
}

function handleBeforeInputEvent(event, input) {
  if (shortcutRecording || !input || input.type !== 'keyDown')
    return
  if (!mainWindow || mainWindow.isDestroyed())
    return
  const accelerator = inputEventToAccelerator(input)
  if (!accelerator)
    return
  const actionId = findShortcutAction(accelerator, { appOnly: true })
  if (!actionId)
    return
  event.preventDefault()
  runShortcutAction(actionId)
}

function runShortcutAction(actionId) {
  switch (actionId) {
    case 'bossKey':
      toggleBossKey()
      break
    case 'quickAccess':
      openQuickAccess()
      break
    case 'toggleTopmost':
      setWindowAlwaysOnTop(!currentAlwaysOnTop)
      break
    case 'opacityDown':
      setWindowOpacity(currentWindowOpacity - 0.1)
      break
    case 'opacityUp':
      setWindowOpacity(currentWindowOpacity + 0.1)
      break
    case 'swapPanes':
      swapGamePanes()
      break
    case 'toggleSecondPane':
      toggleSecondPane()
      break
    case 'cycleCrop':
      cycleGameCropMode()
      break
    case 'toggleWorkbench':
      if (mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send('app:toggle-workbench')
      break
    default:
      break
  }
}

function createGameView(slot = 0) {
  if (gameViews[slot])
    return gameViews[slot]
  const partition = GAME_PARTITIONS[slot] || GAME_PARTITION
  const view = new WebContentsView({
    webPreferences: {
      partition,
      preload: path.join(__dirname, 'game-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
      additionalArguments: [`--tarou-game-slot=${slot}`],
    },
  })
  gameViews[slot] = view
  view.setBackgroundColor('#0a1019')
  attachRendererRecovery(`游戏视口 ${slot + 1}`, () => getGameView(slot)?.webContents)
  mainWindow.contentView.addChildView(view)
  if (lastBoundsSlots[slot])
    view.setBounds(lastBoundsSlots[slot])
  view.setVisible(false)

  const wc = view.webContents

  guardGameNavigation(wc)

  wc.setWindowOpenHandler(({ url }) => {
    let target
    try {
      target = new URL(url)
    }
    catch {
      return { action: 'deny' }
    }
    if (!['http:', 'https:'].includes(target.protocol))
      return { action: 'deny' }
    if (shouldOpenInEmbeddedPopup(target.hostname)) {
      // GREE 登录依赖移动 UA 与 window.opener 的 web_message 回传；
      // 弹窗需与游戏视口保持相同的非沙箱设置，否则 Electron 会把 opener 置空。
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 760,
          autoHideMenuBar: true,
          icon: getWindowIconImage() || APP_WINDOW_ICON_PATH,
          titleBarStyle: 'default',
          webPreferences: {
            partition,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            backgroundThrottling: false,
          },
        },
      }
    }
    shell.openExternal(url).catch(() => {})
    return { action: 'deny' }
  })

  wc.on('did-create-window', (child) => {
    try {
      child.webContents.setUserAgent(userAgentFor(currentUaMode))
    }
    catch {
      // ignore
    }
    attachChildWindowGuard(child)
  })

  wc.on('did-start-loading', () => {
    userScriptMenus.delete(slot)
    if (slot !== activeGameSlot)
      return
    state.connection.loading = true
    broadcastState()
  })
  wc.on('did-finish-load', () => {
    if (slot !== activeGameSlot)
      return
    state.connection.loading = false
    state.connection.url = wc.getURL()
    state.connection.title = wc.getTitle()
    broadcastState(true)
  })
  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (slot !== activeGameSlot || !isMainFrame || errorCode === -3)
      return
    state.connection.loading = false
    state.connection.lastError = `${errorDescription} (${errorCode})`
    console.warn('[game] did-fail-load:', validatedURL, errorDescription, errorCode)
    broadcastState(true)
  })
  wc.on('did-navigate', (_event, url) => {
    if (slot !== activeGameSlot)
      return
    currentUrl = url
    state.connection.url = url
    state.connection.title = wc.getTitle()
    pendingRequests.clear()
    broadcastState(true)
  })
  wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (!isMainFrame)
      return
    if (slot !== activeGameSlot)
      switchActiveGameSlot(slot)
    currentUrl = url
    state.connection.url = url
    broadcastState()
  })
  wc.on('page-title-updated', (_event, title) => {
    if (slot !== activeGameSlot)
      return
    currentTitle = title
    state.connection.title = title
    broadcastState()
  })
  wc.on('focus', () => {
    if (slot !== activeGameSlot)
      switchActiveGameSlot(slot)
  })
  wc.on('before-input-event', handleBeforeInputEvent)
  wc.on('dom-ready', () => applyCropToSlot(slot))
  wc.on('did-finish-load', () => applyCropToSlot(slot))

  wc.on('context-menu', (_event, params) => {
    const template = []
    if (workbenchHidden) {
      template.push(
        {
          label: '显示工作台 (Ctrl+Shift+B)',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed())
              mainWindow.webContents.send('app:toggle-workbench')
          },
        },
        { type: 'separator' },
      )
    }
    if (params.isEditable) {
      template.push(
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { type: 'separator' },
      )
    }
    template.push(
      { label: '后退', enabled: wc.navigationHistory?.canGoBack?.() ?? true, click: () => { try { wc.goBack() } catch {} } },
      { label: '前进', enabled: wc.navigationHistory?.canGoForward?.() ?? true, click: () => { try { wc.goForward() } catch {} } },
      { label: '刷新', click: () => wc.reload() },
      { type: 'separator' },
    )
    if (params.linkURL) {
      template.push({
        label: '复制链接地址',
        click: () => clipboard.writeText(params.linkURL),
      })
    }
    if (params.srcURL) {
      template.push({
        label: '复制图片地址',
        click: () => clipboard.writeText(params.srcURL),
      })
    }
    const scriptMenus = [...(userScriptMenus.get(slot)?.values() || [])]
    if (scriptMenus.length) {
      template.push({ type: 'separator' })
      template.push({
        label: '用户脚本菜单',
        submenu: scriptMenus.map(item => ({
          label: `${item.scriptName ? `${item.scriptName} · ` : ''}${item.caption}`,
          click: () => {
            try { wc.send('userscripts:menu-invoke', { scriptId: item.scriptId, id: item.id }) } catch {}
          },
        })),
      })
    }
    template.push({
      label: '打开到浏览器',
      click: () => shell.openExternal(wc.getURL()).catch(() => {}),
    })
    Menu.buildFromTemplate(template).popup({ window: mainWindow })
  })

  return view
}

const CORE_KEY_SET = new Set(getCoreStateKeys())

function fileTimestamp() {
  const date = new Date()
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function flushAllPendingWrites() {
  flushDirty()
  flushCoreWrites()
}

function collectBackup() {
  if (!persistence)
    throw new Error('本地存储不可用')
  const entries = {}
  for (const entry of persistence.entries())
    entries[entry.key] = entry.value
  return buildBackup(entries, state.app.version)
}

function applyImportedEntries(entries, mode) {
  if (!persistence)
    throw new Error('本地存储不可用')
  flushAllPendingWrites()
  if (mode === 'replace')
    persistence.replaceAll(entries)
  else
    persistence.setMany(entries)
  refreshStorageInfo()
  broadcastState(true)
}

function scheduleRelaunch(delay = 900) {
  setTimeout(() => {
    app.relaunch()
    app.exit(0)
  }, delay)
}

function validateSqliteFile(file) {
  const header = fs.readFileSync(file).subarray(0, 16)
  return header.toString('latin1') === 'SQLite format 3\u0000'
}

function restoreDatabaseFile(source) {
  if (!persistence)
    throw new Error('本地存储不可用')
  const target = persistence.dbPath
  flushAllPendingWrites()
  const currentBackup = `${target}.before-restore.db`
  fs.copyFileSync(target, currentBackup)
  persistence.close()
  persistence = null
  try {
    fs.copyFileSync(source, target)
    for (const suffix of ['-wal', '-shm']) {
      try {
        fs.rmSync(target + suffix, { force: true })
      }
      catch {}
    }
  }
  catch (error) {
    try {
      fs.copyFileSync(currentBackup, target)
      persistence = createStorage(target)
    }
    catch {}
    throw error
  }
}

function resolveNotificationIcon(iconUrl) {
  const fallback = path.join(rootDir, 'assets', 'icon-48.png')
  if (typeof iconUrl === 'string' && iconUrl && !/^https?:/i.test(iconUrl)) {
    const candidate = iconUrl.startsWith('/')
      ? path.join(rootDir, iconUrl.slice(1))
      : path.resolve(rootDir, iconUrl)
    if (fs.existsSync(candidate))
      return candidate
  }
  return fs.existsSync(fallback) ? fallback : undefined
}

async function playNotificationSound(sound) {
  const name = NOTIFICATION_SOUNDS[sound]
  if (!name)
    return false
  if (!mainWindow || mainWindow.isDestroyed())
    return false
  const url = `${GAME_SOUND_URI}/se/${name}.mp3`
  const volume = getCoreVolume()
  const script = `(() => {
    try {
      const audio = new Audio(${JSON.stringify(url)});
      audio.volume = ${volume};
      const result = audio.play();
      if (result && typeof result.catch === 'function') result.catch(() => {});
      return true;
    } catch { return false; }
  })()`
  try {
    const result = await mainWindow.webContents.executeJavaScript(script, true)
    console.log('[notify] play sound:', sound, 'volume', volume, 'started', result)
    return true
  }
  catch (error) {
    console.warn('[notify] 提示音播放失败:', sound, error?.message || error)
    return false
  }
}

async function showSystemNotification(payload) {
  const message = typeof payload?.message === 'string' ? payload.message.trim().slice(0, 300) : ''
  if (!message)
    return false
  const sound = typeof payload?.sound === 'string' ? payload.sound : undefined
  if (sound)
    void playNotificationSound(sound)
  if (!Notification.isSupported()) {
    console.warn('[notify] 当前系统不支持通知:', message)
    return false
  }
  try {
    const icon = resolveNotificationIcon(payload?.iconUrl)
    const notification = new Notification({
      title: APP_DISPLAY_NAME,
      body: message,
      silent: true,
      ...(icon ? { icon } : {}),
    })
    activeNotifications.add(notification)
    notification.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized())
          mainWindow.restore()
        mainWindow.show()
        mainWindow.focus()
      }
    })
    notification.on('close', () => activeNotifications.delete(notification))
    notification.on('failed', (_event, error) => {
      console.warn('[notify] 系统通知显示失败:', error)
      activeNotifications.delete(notification)
    })
    notification.show()
    console.log('[notify] shown:', message, sound ? `(sound=${sound})` : '')
    return true
  }
  catch (error) {
    console.warn('[notify] 创建系统通知失败:', error?.message || error)
    return false
  }
}

function applyHiddenWorkbenchWindowWidth(dockWidth) {
  if (!mainWindow || mainWindow.isDestroyed())
    return
  const targetContentWidth = Math.round(Number(dockWidth) || 0)
  if (!targetContentWidth)
    return
  if (!workbenchWindowRestore) {
    workbenchWindowRestore = {
      bounds: mainWindow.getBounds(),
      maximized: mainWindow.isMaximized(),
      fullScreen: mainWindow.isFullScreen(),
    }
  }
  const outer = mainWindow.getBounds()
  const content = mainWindow.getContentBounds()
  const chromeWidth = Math.max(0, outer.width - content.width)
  const targetOuterWidth = Math.max(320, targetContentWidth + chromeWidth)
  if (mainWindow.isFullScreen()) {
    try { mainWindow.setFullScreen(false) } catch {}
  }
  if (mainWindow.isMaximized()) {
    try { mainWindow.unmaximize() } catch {}
  }
  const base = mainWindow.getBounds()
  const display = screen.getDisplayMatching(base).workArea
  const height = Math.min(base.height, display.height)
  let x = base.x
  if (x + targetOuterWidth > display.x + display.width)
    x = Math.max(display.x, display.x + display.width - targetOuterWidth)
  if (x < display.x)
    x = display.x
  const y = Math.min(Math.max(base.y, display.y), display.y + display.height - height)
  mainWindow.setMinimumSize(targetOuterWidth, Math.min(480, height))
  mainWindow.setBounds({ x, y, width: targetOuterWidth, height })
}

function restoreWorkbenchWindowLayout() {
  const saved = workbenchWindowRestore
  workbenchWindowRestore = null
  if (!mainWindow || mainWindow.isDestroyed())
    return
  mainWindow.setMinimumSize(920, 620)
  if (!saved)
    return
  if (saved.bounds) {
    const display = screen.getDisplayMatching(saved.bounds).workArea
    const bounds = {
      x: Math.min(Math.max(saved.bounds.x, display.x), Math.max(display.x, display.x + display.width - Math.min(saved.bounds.width, display.width))),
      y: Math.min(Math.max(saved.bounds.y, display.y), Math.max(display.y, display.y + display.height - Math.min(saved.bounds.height, display.height))),
      width: Math.min(saved.bounds.width, display.width),
      height: Math.min(saved.bounds.height, display.height),
    }
    mainWindow.setBounds(bounds)
  }
  if (saved.fullScreen) {
    try { mainWindow.setFullScreen(true) } catch {}
  }
  else if (saved.maximized) {
    try { mainWindow.maximize() } catch {}
  }
}

function pickGameProxyConfig(config) {
  return {
    mode: GAME_PROXY_MODES.includes(config.mode) ? config.mode : 'system',
    server: config.server || '',
    bypassRules: config.bypassRules || '',
    pacUrl: config.pacUrl || '',
  }
}

function readGameProxyConfig() {
  const saved = persistence?.get('gameProxy', null)
  if (!isPlainRecord(saved))
    return { ...DEFAULT_GAME_PROXY }
  try {
    return pickGameProxyConfig(normalizeCoreGameProxyConfig({ ...DEFAULT_GAME_PROXY, ...saved }))
  }
  catch (error) {
    console.warn('[proxy] 本地代理配置无效，回退为默认直连:', error?.message || error)
    return { ...DEFAULT_GAME_PROXY }
  }
}

function shouldOpenInEmbeddedPopup(hostname) {
  const host = hostname.toLowerCase()
  return EMBEDDED_LOGIN_SUFFIXES.some(suffix => host === suffix || host.endsWith(`.${suffix}`))
}

function buildElectronProxyConfig(config) {
  if (config.mode === 'direct')
    return { mode: 'direct' }
  if (config.mode === 'manual') {
    const url = new URL(config.server)
    const proxyRules = url.protocol === 'socks4:' || url.protocol === 'socks5:'
      ? `${url.protocol}//${url.host}`
      : url.host
    return {
      mode: 'fixed_servers',
      proxyRules,
      ...(config.bypassRules ? { proxyBypassRules: config.bypassRules } : {}),
    }
  }
  if (config.mode === 'pac')
    return { mode: 'pac_script', pacScript: config.pacUrl }
  return { mode: 'system' }
}

async function applyGameProxy(config) {
  const proxy = buildElectronProxyConfig(config)
  for (const partition of GAME_PARTITIONS) {
    const gameSession = session.fromPartition(partition)
    await gameSession.setProxy(proxy)
    try {
      await gameSession.closeAllConnections()
    }
    catch {}
  }
}

async function resolveGameProxy() {
  try {
    return await session.fromPartition(GAME_PARTITION).resolveProxy('https://game.granbluefantasy.jp')
  }
  catch (error) {
    return `解析失败: ${error?.message || error}`
  }
}

function validateUserScriptSyntax(code) {
  try {
    // 仅编译不执行，用于提前发现语法错误
    new Function(code)
  }
  catch (error) {
    throw new Error(`脚本语法错误：${error?.message || error}`)
  }
}

function persistUserScriptValues() {
  if (!persistence)
    return
  try {
    persistence.set('userscriptValues', userScriptValues)
    refreshStorageInfo()
  }
  catch (error) {
    console.warn('[userscript] 保存脚本存储失败:', error?.message || error)
  }
}

function loadUserScripts() {
  const stored = persistence?.get('userScripts', [])
  const storedValues = persistence?.get('userscriptValues', null)
  userScriptValues = isPlainRecord(storedValues) ? JSON.parse(JSON.stringify(storedValues)) : {}
  const list = []
  if (Array.isArray(stored)) {
    const limits = getCoreUserScriptLimits()
    for (const record of stored.slice(0, limits.maxScripts)) {
      try {
        if (!isPlainRecord(record) || typeof record.id !== 'string' || !/^[\w-]{1,64}$/.test(record.id) || typeof record.enabled !== 'boolean')
          continue
        if (typeof record.name !== 'string' || typeof record.code !== 'string' || !['code', 'url'].includes(record.source))
          continue
        const parsed = parseCoreUserScriptInput({
          id: record.id,
          name: record.name,
          source: record.source,
          sourceUrl: typeof record.sourceUrl === 'string' ? record.sourceUrl : '',
          code: record.code,
        })
        list.push({ ...parsed.input, id: record.id, enabled: record.enabled, metadata: parsed.metadata })
      }
      catch (error) {
        console.warn('[userscript] 忽略无效脚本记录:', error?.message || error)
      }
    }
  }
  userScripts = list
}

function serializeUserScripts() {
  return userScripts.map(script => ({
    id: script.id,
    name: script.name,
    source: script.source,
    sourceUrl: script.sourceUrl,
    code: script.code,
    enabled: script.enabled,
  }))
}

function persistUserScripts() {
  if (!persistence)
    return
  persistence.set('userScripts', serializeUserScripts())
  refreshStorageInfo()
}

function publicUserScripts() {
  return userScripts.map(script => ({
    ...script,
    metadata: JSON.parse(JSON.stringify(script.metadata || {})),
  }))
}

function reloadGameView() {
  gameViews.forEach((view, slot) => {
    if (view && !view.webContents.isDestroyed() && gameLoadedSlots[slot]) {
      try {
        view.webContents.reload()
      }
      catch {}
    }
  })
}

function switchActiveGameSlot(slot) {
  const next = slot === 1 ? 1 : 0
  if (!isSlotEnabled(next) && next !== activeGameSlot)
    return activeGameSlot
  if (next === activeGameSlot)
    return activeGameSlot
  activeGameSlot = next
  pendingRequests.clear()
  webSocketUrls.clear()
  const view = getGameView(next)
  let wc = null
  try {
    wc = view && !view.webContents.isDestroyed() ? view.webContents : null
  }
  catch {}
  state.connection.activeSlot = next
  state.connection.attached = captureAttachedSlots.has(next)
  state.connection.loading = Boolean(wc?.isLoading())
  state.connection.url = wc ? wc.getURL() : ''
  state.connection.title = wc ? wc.getTitle() : ''
  state.connection.lastError = ''
  syncCaptureAttachments()
  broadcastState(true)
  return activeGameSlot
}

function userScriptHosts() {
  const hosts = [...GAME_HOSTS]
  if (isDemo) {
    hosts.push('127.0.0.1', 'localhost')
    if (demoServer?.url) {
      try {
        hosts.push(new URL(demoServer.url).host)
      }
      catch {}
    }
  }
  return hosts
}

function getUserScriptsForRunAt(payload) {
  const url = typeof payload?.url === 'string' ? payload.url : ''
  const runAt = typeof payload?.runAt === 'string' ? payload.runAt : ''
  if (!url || !runAt)
    return []
  const hosts = userScriptHosts()
  const result = []
  for (const script of userScripts) {
    if (!script.enabled || script.metadata.runAt !== runAt)
      continue
    if (!matchesCoreUserScript(script.metadata, url, hosts))
      continue
    result.push({ id: script.id, source: buildUserScriptSource(script, userScriptValues[script.id] || {}) })
  }
  return result
}

async function fetchUserScriptDraft(url) {
  try {
    const validUrl = validateCoreUserScriptUrl(url)
    const limits = getCoreUserScriptLimits()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), limits.downloadTimeout || 60000)
    try {
      const response = await net.fetch(validUrl, { signal: controller.signal, credentials: 'omit' })
      if (!response.ok)
        throw new Error(`下载失败：HTTP ${response.status}`)
      const buffer = await response.arrayBuffer()
      if (buffer.byteLength > limits.maxCodeBytes)
        throw new Error('脚本代码不能超过 2 MiB')
      const code = new TextDecoder().decode(buffer)
      validateUserScriptSyntax(code)
      const metadata = parseCoreUserScript(code)
      const filename = decodeURIComponent(new URL(validUrl).pathname.split('/').filter(Boolean).pop() || '用户脚本').slice(0, 160)
      const parsed = parseCoreUserScriptInput({
        name: metadata.name || filename,
        source: 'url',
        sourceUrl: validUrl,
        code,
      })
      return { ok: true, code, name: parsed.input.name, metadata: parsed.metadata, sourceUrl: parsed.input.sourceUrl }
    }
    finally {
      clearTimeout(timer)
    }
  }
  catch (error) {
    if (error?.name === 'AbortError')
      return { ok: false, error: '下载脚本超时（60 秒）' }
    return { ok: false, error: String(error?.message || error) }
  }
}

function saveUserScriptRecord(value) {
  const parsed = parseCoreUserScriptInput(value)
  validateUserScriptSyntax(parsed.input.code)
  const limits = getCoreUserScriptLimits()
  const input = parsed.input
  const index = input.id ? userScripts.findIndex(script => script.id === input.id) : -1
  if (input.id && index === -1)
    throw new Error('脚本不存在，请重新读取列表')
  if (!input.id && userScripts.length >= limits.maxScripts)
    throw new Error(`最多添加 ${limits.maxScripts} 个脚本`)
  const id = index === -1
    ? `us_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    : userScripts[index].id
  const saved = {
    ...input,
    id,
    enabled: index === -1 ? true : userScripts[index].enabled,
    metadata: parsed.metadata,
  }
  if (index === -1)
    userScripts.push(saved)
  else
    userScripts[index] = saved
  persistUserScripts()
  reloadGameView()
  return publicUserScripts()
}

function removeUserScriptRecord(id) {
  if (typeof id !== 'string' || !userScripts.some(script => script.id === id))
    throw new Error('脚本不存在，请重新读取列表')
  userScripts = userScripts.filter(script => script.id !== id)
  persistUserScripts()
  reloadGameView()
  return publicUserScripts()
}

function setUserScriptEnabledRecord(id, enabled) {
  const script = userScripts.find(item => item.id === id)
  if (!script)
    throw new Error('脚本不存在，请重新读取列表')
  script.enabled = Boolean(enabled)
  persistUserScripts()
  reloadGameView()
  return publicUserScripts()
}

async function updateUserScriptRecord(id) {
  const script = userScripts.find(item => item.id === id)
  if (!script)
    throw new Error('脚本不存在，请重新读取列表')
  if (script.source !== 'url')
    throw new Error('代码脚本请通过编辑更新')
  const draft = await fetchUserScriptDraft(script.sourceUrl)
  if (!draft.ok)
    throw new Error(draft.error)
  const parsed = parseCoreUserScriptInput({
    id: script.id,
    name: script.name,
    source: 'url',
    sourceUrl: script.sourceUrl,
    code: draft.code,
  })
  validateUserScriptSyntax(parsed.input.code)
  script.code = parsed.input.code
  script.metadata = parsed.metadata
  persistUserScripts()
  reloadGameView()
  return publicUserScripts()
}

async function handleUserScriptGmRequest(payload) {
  try {
    if (!isPlainRecord(payload))
      throw new Error('无效的用户脚本请求')
    const script = userScripts.find(item => item.id === payload.scriptId && item.enabled)
    if (!script)
      throw new Error('脚本不存在或已停用')
    const url = validateCoreUserScriptUrl(payload.url)
    if (!canCoreUserScriptConnect(script.metadata, url, String(payload.documentUrl || '')))
      throw new Error('请求地址未被 @connect 允许')
    const limits = getCoreUserScriptLimits()
    const timeout = Math.min(limits.maxTimeout || 120000, Math.max(1000, Number(payload.timeout) || limits.requestTimeout || 30000))
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    try {
      const method = String(payload.method || 'GET').toUpperCase()
      const headers = {}
      if (isPlainRecord(payload.headers)) {
        for (const [key, value] of Object.entries(payload.headers)) {
          if (typeof key === 'string' && key.length <= 128 && typeof value === 'string' && value.length <= 4096)
            headers[key] = value
        }
      }
      const init = { method, headers, signal: controller.signal, redirect: 'follow' }
      if (payload.data != null && !['GET', 'HEAD'].includes(method)) {
        const body = typeof payload.data === 'string' ? payload.data : JSON.stringify(payload.data)
        if (Buffer.byteLength(body, 'utf8') > (limits.maxRequestBytes || 1048576))
          throw new Error('请求体超过大小限制')
        init.body = body
      }
      const response = await net.fetch(url, init)
      const buffer = await response.arrayBuffer()
      if (buffer.byteLength > (limits.maxResponseBytes || 8388608))
        throw new Error('响应体超过大小限制')
      const responseText = new TextDecoder().decode(buffer)
      const responseHeaders = [...response.headers.entries()].map(([key, value]) => `${key}: ${value}`).join('\r\n')
      return { ok: true, status: response.status, statusText: response.statusText, responseText, responseHeaders, finalUrl: response.url }
    }
    finally {
      clearTimeout(timer)
    }
  }
  catch (error) {
    const timeout = error?.name === 'AbortError'
    return { ok: false, error: timeout ? '请求超时' : String(error?.message || error), timeout }
  }
}

function seedDemoUserScript() {
  if (!isDemo || userScripts.length)
    return
  const code = [
    '// ==UserScript==',
    '// @name 演示注入脚本',
    '// @version 1.0.0',
    '// @description 验证用户脚本注入、GM_addStyle、unsafeWindow 与 GM_xmlhttpRequest',
    '// @match *://*/*',
    '// @grant unsafeWindow',
    '// @grant GM_addStyle',
    '// @grant GM_getValue',
    '// @grant GM_setValue',
    '// @grant GM_registerMenuCommand',
    '// @grant GM_xmlhttpRequest',
    '// @connect 127.0.0.1',
    '// @run-at document-idle',
    '// ==/UserScript==',
    '(function () {',
    '  unsafeWindow.__tarouDemoScript = { injected: true, at: Date.now(), title: document.title };',
    "  GM_addStyle('#tarou-demo-script-badge { outline: 1px solid rgba(95, 214, 200, 0.5); }');",
    "  var badge = document.createElement('div');",
    "  badge.id = 'tarou-demo-script-badge';",
    "  var count = Number(GM_getValue('launchCount', 0)) + 1;",
    "  GM_setValue('launchCount', count);",
    "  badge.textContent = '用户脚本已注入 · 第 ' + count + ' 次';",
    "  badge.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;padding:6px 10px;border-radius:8px;background:rgba(13,18,27,0.92);color:#8fe6b3;font:12px sans-serif;border:1px solid rgba(95,214,200,0.35);box-shadow:0 4px 16px rgba(0,0,0,0.35)'; ",
    '  document.body.appendChild(badge);',
    "  GM_registerMenuCommand('切换演示徽章显示', function () { badge.style.display = badge.style.display === 'none' ? '' : 'none'; });",
    '  GM_xmlhttpRequest({',
    "    method: 'GET',",
    "    url: location.origin + '/gacha/list?uid=123456789',",
    "    onload: function (response) { badge.textContent = '用户脚本已注入 · 第 ' + count + ' 次 · GM_xmlhttpRequest ' + response.status; },",
    "    onerror: function (error) { badge.textContent = '用户脚本已注入 · 第 ' + count + ' 次 · GM 请求失败 ' + (error && error.error ? error.error : ''); }",
    '  });',
    '})();',
  ].join('\n')
  try {
    validateUserScriptSyntax(code)
    const parsed = parseCoreUserScriptInput({ name: '演示注入脚本', source: 'code', sourceUrl: '', code })
    userScripts.push({ ...parsed.input, id: 'demo-userscript', enabled: true, metadata: parsed.metadata })
    persistUserScripts()
    console.log('[userscript] 已预置演示脚本')
  }
  catch (error) {
    console.warn('[userscript] 预置演示脚本失败:', error?.message || error)
  }
}

function attachRendererRecovery(label, getWebContents) {
  try {
    const target = getWebContents()
    if (!target)
      return
    target.on('render-process-gone', (_event, details) => {
      console.error(`[crash] ${label} 渲染进程退出:`, details)
      if (quitting || details?.reason === 'clean-exit')
        return
      const now = Date.now()
      const history = (crashHistory.get(label) || []).filter(time => now - time < 60_000)
      history.push(now)
      crashHistory.set(label, history)
      if (history.length > 3) {
        console.error(`[crash] ${label} 60 秒内崩溃超过 3 次，停止自动重载`)
        return
      }
      setTimeout(() => {
        if (quitting)
          return
        try {
          const current = getWebContents()
          if (current && !current.isDestroyed()) {
            console.log(`[crash] 自动重载 ${label}`)
            current.reload()
          }
        }
        catch (error) {
          console.warn(`[crash] 自动重载 ${label} 失败:`, error?.message || error)
        }
      }, 1200)
    })
    target.on('unresponsive', () => console.warn(`[crash] ${label} 页面无响应`))
    target.on('responsive', () => console.log(`[crash] ${label} 页面恢复响应`))
  }
  catch (error) {
    console.warn(`[crash] 绑定 ${label} 恢复监听失败:`, error?.message || error)
  }
}

function setupIpc() {
  ipcMain.handle('app:get-state', () => getPublicState())

  ipcMain.on('ui:set-workbench-visible', (_event, visible, dockWidth) => {
    const restore = Boolean(visible)
    if (workbenchHidden === !restore) {
      if (!restore && workbenchWindowRestore)
        applyHiddenWorkbenchWindowWidth(dockWidth)
      return
    }
    workbenchHidden = !restore
    if (workbenchHidden) {
      applyHiddenWorkbenchWindowWidth(dockWidth)
    }
    else {
      restoreWorkbenchWindowLayout()
      if (coreSyncPending)
        scheduleCoreSync()
      broadcastState(true)
    }
  })

  ipcMain.handle('bookmarks:get', () => state.bookmarks)

  ipcMain.handle('bookmarks:save', (_event, value) => {
    try {
      const next = normalizeBookmarks(value)
      state.bookmarks = next
      markDirty('bookmarks')
      broadcastState(true)
      return { ok: true, bookmarks: next }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('bookmarks:open', async (_event, payload = {}) => {
    const target = classifyNavigationUrl(payload?.url)
    if (target.kind === 'invalid')
      return { ok: false, error: '书签地址无效' }
    if (target.kind === 'external') {
      if (!openExternalUrl(target.url))
        return { ok: false, error: '无法打开系统浏览器' }
      return { ok: true, mode: 'external', url: target.url }
    }
    const url = target.url
    if (payload?.mode === 'window') {
      try {
        openBookmarkWindow(url, typeof payload.title === 'string' ? payload.title : '')
        return { ok: true, mode: 'window' }
      }
      catch (error) {
        return { ok: false, error: String(error?.message || error) }
      }
    }
    const requestedSlot = payload?.slot === 1 ? 1 : (payload?.slot === 0 ? 0 : activeGameSlot)
    const targetSlot = isSlotEnabled(requestedSlot) ? requestedSlot : activeGameSlot
    let view = getGameView(targetSlot)
    if (!view)
      view = createGameView(targetSlot)
    if (!view || view.webContents.isDestroyed())
      return { ok: false, error: '游戏窗格尚未加载' }
    try {
      view.webContents.loadURL(url).catch((error) => console.warn('[bookmark] 加载失败:', error?.message || error))
      return { ok: true, mode: 'active', slot: targetSlot }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('profiles:list', () => ({ ok: true, ...publicProfiles() }))

  ipcMain.handle('profiles:create', (_event, name) => {
    try {
      const profileName = validateProfileName(name)
      const id = generateProfileId()
      const profile = { id, name: profileName, partition: `persist:tarou-profile-${id}`, createdAt: Date.now() }
      profilesRegistry.profiles.push(profile)
      if (!saveProfilesRegistry())
        throw new Error('写入配置文件失败')
      console.log(`[profile] 新建配置: ${profile.name} (${profile.id})`)
      return { ok: true, ...publicProfiles(), createdId: id }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('profiles:rename', (_event, payload = {}) => {
    try {
      const profile = findProfile(payload?.id)
      if (!profile)
        throw new Error('配置不存在')
      const name = validateProfileName(payload?.name, profile.id)
      profile.name = name
      if (!saveProfilesRegistry())
        throw new Error('写入配置文件失败')
      if (currentProfile?.id === profile.id) {
        applyCurrentProfile(profile)
        broadcastState(true)
      }
      return { ok: true, ...publicProfiles() }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('profiles:set-default', (_event, id) => {
    const profile = findProfile(id)
    if (!profile)
      return { ok: false, error: '配置不存在' }
    profilesRegistry.defaultId = profile.id
    saveProfilesRegistry()
    return { ok: true, ...publicProfiles() }
  })

  ipcMain.handle('profiles:switch', (_event, id) => {
    const profile = findProfile(id)
    if (!profile)
      return { ok: false, error: '配置不存在' }
    if (profile.id === profilesRegistry.activeId && profile.id === currentProfile?.id)
      return { ok: true, restarting: false, alreadyActive: true, ...publicProfiles() }
    return { ...relaunchWithProfile(profile.id) }
  })

  ipcMain.handle('profiles:delete', (_event, id) => {
    const profile = findProfile(id)
    if (!profile)
      return { ok: false, error: '配置不存在' }
    if (profile.id === DEFAULT_PROFILE_ID)
      return { ok: false, error: '初始默认配置不能删除' }
    if (profile.id === profilesRegistry.activeId)
      return { ok: false, error: '当前正在使用的配置不能删除，请先切换到其他配置' }
    if (profile.id === profilesRegistry.defaultId)
      return { ok: false, error: '默认启动配置不能删除，请先修改默认配置' }
    deleteProfileFiles(profile)
    profilesRegistry.profiles = profilesRegistry.profiles.filter(item => item.id !== profile.id)
    saveProfilesRegistry()
    return { ok: true, ...publicProfiles() }
  })

  ipcMain.handle('profiles:move', (_event, payload = {}) => {
    const list = profilesRegistry.profiles
    const index = list.findIndex(profile => profile.id === payload?.id)
    if (index < 0)
      return { ok: false, error: '配置不存在' }
    const targetIndex = payload?.direction === 'up' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= list.length)
      return { ok: true, ...publicProfiles() }
    const [item] = list.splice(index, 1)
    list.splice(targetIndex, 0, item)
    saveProfilesRegistry()
    return { ok: true, ...publicProfiles() }
  })

  ipcMain.handle('profiles:open-folder', async (_event, id) => {
    const profile = findProfile(id)
    if (!profile)
      return { ok: false, error: '配置不存在' }
    const partitionDir = path.join(app.getPath('userData'), 'Partitions', profilePartitionName(profile))
    try {
      fs.mkdirSync(partitionDir, { recursive: true })
      const error = await shell.openPath(partitionDir)
      return error ? { ok: false, error } : { ok: true, path: partitionDir }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('profiles:create-shortcut', (_event, id) => {
    const profile = findProfile(id)
    if (!profile)
      return { ok: false, error: '配置不存在' }
    try {
      const desktop = app.getPath('desktop')
      const safeName = profile.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || profile.id
      const shortcutPath = path.join(desktop, `${APP_DISPLAY_NAME} - ${safeName}.lnk`)
      const target = process.execPath
      const args = app.isPackaged ? `--profile=${profile.id}` : `"${rootDir}" --profile=${profile.id}`
      const ok = shell.writeShortcutLink(shortcutPath, 'create', {
        target,
        args,
        description: `${APP_DISPLAY_NAME} 账户配置 - ${profile.name}`,
        icon: target,
        iconIndex: 0,
      })
      if (!ok)
        return { ok: false, error: '创建桌面快捷方式失败' }
      return { ok: true, path: shortcutPath }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })



  ipcMain.on('game:set-bounds', (_event, payload) => {
    if (!mainWindow || mainWindow.isDestroyed() || !payload)
      return
    const list = Array.isArray(payload) ? payload : [payload]
    const [winWidth, winHeight] = mainWindow.getContentSize()
    for (let slot = 0; slot < 2; slot++) {
      const raw = list[slot]
      if (!raw || typeof raw !== 'object') {
        const hidden = gameViews[slot]
        if (hidden && !hidden.webContents.isDestroyed()) {
          hidden.setVisible(false)
          try { hidden.webContents.setBackgroundThrottling?.(true) } catch {}
        }
        lastBoundsSlots[slot] = null
        continue
      }
      const x = Math.max(0, Math.min(winWidth - 1, Math.round(Number(raw.x) || 0)))
      const y = Math.max(0, Math.min(winHeight - 1, Math.round(Number(raw.y) || 0)))
      const width = Math.max(0, Math.min(winWidth - x, Math.round(Number(raw.width) || 0)))
      const height = Math.max(0, Math.min(winHeight - y, Math.round(Number(raw.height) || 0)))
      if (width < 1 || height < 1)
        continue
      const prev = lastBoundsSlots[slot]
      if (prev && prev.x === x && prev.y === y && prev.width === width && prev.height === height)
        continue
      const bounds = { x, y, width, height }
      lastBoundsSlots[slot] = bounds
      const view = createGameView(slot)
      view.setBounds(bounds)
      const shouldShow = isSlotEnabled(slot)
      try { view.webContents.setBackgroundThrottling?.(!shouldShow) } catch {}
      if (!gameLoadedSlots[slot]) {
        if (shouldShow) {
          gameLoadedSlots[slot] = true
          view.setVisible(true)
          loadGame(slot)
        }
      }
      else {
        view.setVisible(shouldShow)
      }
    }
  })

  ipcMain.on('game:slot-focus', (_event, slot) => {
    if ((slot === 0 || slot === 1) && isSlotEnabled(slot))
      switchActiveGameSlot(slot)
  })

  setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isFocused())
      return
    for (let slot = 0; slot < gameViews.length; slot++) {
      if (!isSlotEnabled(slot))
        continue
      const view = gameViews[slot]
      try {
        if (view && !view.webContents.isDestroyed() && view.webContents.isFocused()) {
          if (slot !== activeGameSlot)
            switchActiveGameSlot(slot)
          break
        }
      }
      catch {}
    }
  }, 350)

  ipcMain.on('game:set-visible', (_event, visible) => {
    gameViews.forEach((view, slot) => {
      if (view && !view.webContents.isDestroyed()) {
        const show = Boolean(visible) && isSlotEnabled(slot)
        try { view.webContents.setBackgroundThrottling?.(!show) } catch {}
        view.setVisible(show)
      }
    })
  })

  ipcMain.handle('game:set-capture-mode', (_event, value) => {
    currentGameCaptureMode = value === 'all' ? 'all' : 'active'
    state.gameCaptureMode = currentGameCaptureMode
    markDirty('settings')
    syncCaptureAttachments()
    broadcastState(true)
    return currentGameCaptureMode
  })

  ipcMain.handle('game:set-window-count', (_event, value) => {
    const count = Number(value) === 1 ? 1 : 2
    return setGamePaneCount(count, count === 1 && currentGameWindowCount === 2 ? activeGameSlot : undefined)
  })

  ipcMain.handle('game:close-slot', (_event, slot) => closeGameSlot(slot === 1 ? 1 : 0))
  ipcMain.handle('game:open-second-pane', () => openSecondPane())
  ipcMain.handle('game:swap-panes', () => swapGamePanes())
  ipcMain.handle('game:set-crop-mode', (_event, mode) => setGameCropMode(mode))
  ipcMain.handle('game:cycle-crop-mode', () => cycleGameCropMode())

  ipcMain.handle('window:set-always-on-top', (_event, value) => setWindowAlwaysOnTop(value))
  ipcMain.handle('window:set-opacity', (_event, value) => setWindowOpacity(value))

  ipcMain.handle('shortcuts:get', () => ({
    actions: SHORTCUT_ACTIONS.map(action => ({
      id: action.id,
      label: action.label,
      description: action.description,
      scope: action.scope,
      defaultBindings: [...action.defaultBindings],
    })),
    bindings: normalizeShortcutBindings(currentShortcutBindings),
    quickUrl: currentQuickUrl,
    errors: [...(state.shortcutErrors || [])],
  }))

  ipcMain.handle('shortcuts:save', (_event, payload) => {
    const input = isPlainRecord(payload) ? payload : {}
    const bindings = normalizeShortcutBindings(input.bindings ?? currentShortcutBindings)
    const seen = new Map()
    const errors = []
    for (const action of SHORTCUT_ACTIONS) {
      for (const accelerator of bindings[action.id] || []) {
        if (seen.has(accelerator))
          errors.push(`${accelerator} 已被“${seen.get(accelerator)}”占用`)
        else
          seen.set(accelerator, action.label)
      }
    }
    if (errors.length)
      return { ok: false, error: errors.join('；'), bindings: normalizeShortcutBindings(currentShortcutBindings) }
    if ('quickUrl' in input) {
      const rawUrl = typeof input.quickUrl === 'string' ? input.quickUrl.trim() : ''
      if (rawUrl && !normalizeQuickUrl(rawUrl))
        return { ok: false, error: '速达地址必须是有效的 http / https 网址', bindings: normalizeShortcutBindings(currentShortcutBindings) }
      currentQuickUrl = normalizeQuickUrl(rawUrl)
    }
    currentShortcutBindings = bindings
    markDirty('settings')
    const registerErrors = registerGlobalShortcuts()
    broadcastState(true)
    return {
      ok: true,
      bindings: normalizeShortcutBindings(currentShortcutBindings),
      quickUrl: currentQuickUrl,
      errors: registerErrors,
    }
  })

  ipcMain.handle('shortcuts:set-recording', (_event, value) => {
    shortcutRecording = Boolean(value)
    return shortcutRecording
  })

  ipcMain.on('game:get-crop-sync', (event) => {
    event.returnValue = currentGameCropMode
  })

  ipcMain.handle('game:set-active-slot', (_event, slot) => switchActiveGameSlot(slot))

  ipcMain.handle('game:action', async (_event, action, payload, slot) => {
    const targetSlot = slot === 0 || slot === 1 ? slot : activeGameSlot
    const view = getGameView(targetSlot)
    if (!view || view.webContents.isDestroyed())
      return false
    const wc = view.webContents
    try {
      if (action === 'back') {
        if (wc.navigationHistory?.canGoBack?.())
          wc.navigationHistory.goBack()
        else
          wc.goBack()
      }
      else if (action === 'forward') {
        if (wc.navigationHistory?.canGoForward?.())
          wc.navigationHistory.goForward()
        else
          wc.goForward()
      }
      else if (action === 'reload') {
        wc.reload()
      }
      else if (action === 'home') {
        if (targetSlot === activeGameSlot)
          currentUrl = currentHomeUrl
        wc.loadURL(currentHomeUrl)
      }
      else if (action === 'navigate' && typeof payload === 'string') {
        const target = classifyNavigationUrl(payload)
        if (target.kind === 'invalid')
          return false
        if (target.kind === 'external')
          return openExternalUrl(target.url)
        wc.loadURL(target.url)
      }
      else if (action === 'quick-access') {
        openQuickAccess()
      }
      return true
    }
    catch (error) {
      console.warn('[game] action failed:', action, error?.message || error)
      return false
    }
  })

  ipcMain.handle('game:set-ua-mode', async (_event, mode) => {
    currentUaMode = mode === 'desktop' ? 'desktop' : 'mobile'
    state.connection.uaMode = currentUaMode
    markDirty('settings')
    applyUserAgent()
    gameViews.forEach((view) => {
      if (view && !view.webContents.isDestroyed())
        view.webContents.reload()
    })
    broadcastState(true)
    return currentUaMode
  })

  ipcMain.handle('data:set-language', (_event, language) => {
    currentDataLanguage = ['zh', 'en', 'original'].includes(language) ? language : 'zh'
    state.dataLanguage = currentDataLanguage
    markDirty('settings')
    broadcastState(true)
    return currentDataLanguage
  })

  ipcMain.handle('character-ratings:get', () => publicCharacterRatingsPayload())

  ipcMain.handle('character-ratings:sync', () => syncDatabase())

  ipcMain.handle('database:update', () => syncDatabase())

  ipcMain.handle('database:get-status', () => databaseSyncState)

  ipcMain.handle('party:get-loadouts', () => {
    return sanitizePartyLoadouts(persistence?.get('partyLoadouts', null))
  })

  ipcMain.handle('party:save-loadouts', (_event, loadouts) => {
    if (!persistence)
      return { ok: false, error: '本地存储不可用' }
    try {
      const cleaned = sanitizePartyLoadouts(loadouts)
      persistence.set('partyLoadouts', cleaned)
      refreshStorageInfo()
      return { ok: true, loadouts: cleaned }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('character:get-lb-plans', () => {
    const stored = persistence?.get('characterLbPlans', null)
    return sanitizeCharacterLbPlans(stored)
  })

  ipcMain.handle('character:save-lb-plans', (_event, plans) => {
    if (!persistence)
      return { ok: false, error: '本地存储不可用' }
    try {
      const cleaned = sanitizeCharacterLbPlans(plans)
      persistence.set('characterLbPlans', cleaned)
      if (coreReady)
        setCoreCharacterLbPlans(cleaned)
      refreshStorageInfo()
      return { ok: true, plans: cleaned }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('drop:get-goals', () => {
    const stored = persistence?.get('dropGoals', null)
    return sanitizeDropGoals(stored)
  })

  ipcMain.handle('drop:save-goals', (_event, goals) => {
    if (!persistence)
      return { ok: false, error: '本地存储不可用' }
    try {
      const list = sanitizeDropGoals(goals)
      persistence.set('dropGoals', list)
      refreshStorageInfo()
      return { ok: true, goals: list }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('materials:refresh', async () => {
    try {
      return await fetchMaterialInventoryFromGame(activeGameSlot)
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('notify:send', async (_event, options = {}) => {
    const message = typeof options?.message === 'string' ? options.message.trim().slice(0, 300) : ''
    if (!message)
      return { ok: false, error: '通知内容为空' }
    const sound = typeof options?.sound === 'string' && NOTIFICATION_SOUNDS[options.sound] ? options.sound : undefined
    const ok = await showSystemNotification({ message, sound })
    return { ok, supported: Notification.isSupported() }
  })

  ipcMain.handle('notify:status', () => ({
    supported: Notification.isSupported(),
    volume: getCoreVolume(),
    platform: process.platform,
  }))

  ipcMain.handle('notify:test', async (_event, options = {}) => {
    const message = typeof options?.message === 'string' && options.message.trim()
      ? options.message.trim().slice(0, 200)
      : `这是一条 ${APP_DISPLAY_NAME} 系统通知测试`
    await showSystemNotification({ message })
    return { ok: true, supported: Notification.isSupported() }
  })

  ipcMain.handle('notify:play-sound', async (_event, sound) => {
    if (typeof sound !== 'string' || !NOTIFICATION_SOUNDS[sound])
      return { ok: false, error: '不支持的提示音' }
    const ok = await playNotificationSound(sound)
    return ok ? { ok: true, sound, volume: getCoreVolume() } : { ok: false, error: '提示音播放失败' }
  })

  function runPatientMutation(mutate, ...args) {
    try {
      mutate(...args)
      state.core.version = (state.core.version || 0) + 1
      broadcastState(true)
      return { ok: true }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  }

  ipcMain.handle('patient:upsert', (_event, user) => runPatientMutation(upsertMarkedUser, user))
  ipcMain.handle('patient:remove', (_event, id) => runPatientMutation(removeMarkedUser, id))
  ipcMain.handle('patient:clear', () => runPatientMutation(clearMarkedUsers))
  ipcMain.handle('patient:import', (_event, list) => runPatientMutation(importMarkedUsers, list))

  ipcMain.handle('core:get-snapshot', () => {
    if (!coreReady)
      return null
    try {
      return getCoreViewSnapshot()
    }
    catch (error) {
      state.core.lastError = `读取界面快照: ${error?.message || error}`
      console.warn('[core]', state.core.lastError)
      return null
    }
  })

  ipcMain.handle('app:get-event-detail', (_event, id) => {
    const target = Number(id)
    return state.events.find(event => event.id === target) || null
  })

  ipcMain.handle('app:clear-events', () => {
    state.events.length = 0
    markDirty('events')
    flushDirty()
    broadcastState(true)
    return true
  })

  ipcMain.handle('storage:clear-data', () => {
    if (!persistence)
      return false
    if (persistTimer) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    if (persistRetryTimer) {
      clearTimeout(persistRetryTimer)
      persistRetryTimer = null
    }
    dirtyKeys.clear()
    try {
      clearCoreStorageKeys()
      resetCoreState()
      scheduleCoreFlush()
      persistence.remove(['player', 'battle', 'events', 'stats'])
      state.player = createDefaultPlayer()
      state.battle = null
      state.events.length = 0
      state.stats = createDefaultStats()
      eventSeq = 0
      state.core.lastError = ''
      state.core.version = (state.core.version || 0) + 1
      try {
        const snapshot = getCoreSnapshot()
        state.core.counts = { ...snapshot.counts }
        state.core.ready = coreReady
      }
      catch {}
      refreshStorageInfo()
      broadcastState(true)
      return true
    }
    catch (error) {
      console.error('[storage] 清空数据失败:', error?.message || error)
      state.storage.error = String(error?.message || error)
      broadcastState(true)
      return false
    }
  })

  ipcMain.handle('battle-records:get-limit', () => {
    try {
      return { ok: true, limit: getCoreBattleRecordLimit() }
    }
    catch (error) {
      return { ok: false, limit: 10, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('battle-records:set-limit', (_event, value) => {
    try {
      const limit = setCoreBattleRecordLimit(value)
      if (coreReady) {
        syncCoreStateToPrototype()
        state.core.lastUpdatedAt = Date.now()
        state.core.version = (state.core.version || 0) + 1
        scheduleCoreSync()
        broadcastState(true)
      }
      return { ok: true, limit }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('battle-records:export', async (_event, options = {}) => {
    if (!coreReady)
      return { ok: false, error: '核心尚未就绪' }
    let records
    try {
      records = getCoreBattleRecords()
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
    const format = options?.format === 'csv' ? 'csv' : 'json'
    const baseName = `versusia-battle-records-${fileTimestamp()}`
    const defaultPath = path.join(app.getPath('documents') || app.getPath('downloads'), `${baseName}.${format}`)
    const result = await dialog.showSaveDialog(mainWindow, {
      title: `导出${APP_DISPLAY_NAME}战斗记录`,
      defaultPath,
      filters: format === 'csv'
        ? [{ name: 'CSV 表格', extensions: ['csv'] }]
        : [{ name: 'JSON 文件', extensions: ['json'] }],
    })
    if (result.canceled || !result.filePath)
      return { ok: false, canceled: true }
    try {
      let text = ''
      if (format === 'json') {
        text = JSON.stringify({
          app: APP_DISPLAY_NAME,
          exportedAt: new Date().toISOString(),
          recordLimit: getCoreBattleRecordLimit(),
          count: records.length,
          records,
        }, null, 2)
      }
      else {
        const escapeCell = (value) => {
          const raw = value === null || value === undefined ? '' : String(value)
          return /",|\r|\n/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw
        }
        const headers = ['开始时间', '副本ID', '任务ID', '副本名称', '回合数', '总伤害', '贡献点', '胜利', '单挑', 'MVP/玩家', '队伍职业']
        const lines = [headers.map(escapeCell).join(',')]
        for (const record of records) {
          const mvpText = Array.isArray(record.mvpMembers)
            ? record.mvpMembers.map(member => `${member.rank ? '#' + member.rank + ' ' : ''}${member.nickname || member.userId || ''}(${member.contribution ?? member.point ?? 0})`).join(' | ')
            : ''
          const jobText = Array.isArray(record.player)
            ? record.player.map(player => player.is_npc ? (player.masterId || 'NPC') : (player.jobId || '主角')).join(' | ')
            : ''
          const row = [
            record.startTimestamp ? new Date(Number(record.startTimestamp)).toLocaleString('zh-CN', { hour12: false }) : '',
            record.raid_id || '',
            record.quest_id || '',
            record.raid_name || '',
            Number(record.turn) || 0,
            record.damage || '0',
            Number(record.point) || 0,
            record.isWin ? '是' : '否',
            record.isSolo ? '是' : '否',
            mvpText,
            jobText,
          ]
          lines.push(row.map(escapeCell).join(','))
        }
        text = `\uFEFF${lines.join('\r\n')}\r\n`
      }
      fs.writeFileSync(result.filePath, text, 'utf8')
      return { ok: true, path: result.filePath, count: records.length, format, size: Buffer.byteLength(text, 'utf8') }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('storage:export-backup', async () => {
    if (!persistence)
      return { ok: false, error: '本地存储不可用' }
    const defaultPath = path.join(app.getPath('documents') || app.getPath('downloads'), `versusia-backup-${fileTimestamp()}.json`)
    const result = await dialog.showSaveDialog(mainWindow, {
      title: `导出 ${APP_DISPLAY_NAME} JSON 备份`,
      defaultPath,
      filters: [{ name: `${APP_DISPLAY_NAME} JSON 备份`, extensions: ['json'] }],
    })
    if (result.canceled || !result.filePath)
      return { ok: false, canceled: true }
    try {
      const backup = collectBackup()
      const text = JSON.stringify(backup, null, 2)
      fs.writeFileSync(result.filePath, text, 'utf8')
      return { ok: true, path: result.filePath, count: backup.entryCount, size: Buffer.byteLength(text, 'utf8'), exportedAt: backup.exportedAt }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('storage:import-backup', async (_event, options = {}) => {
    if (!persistence)
      return { ok: false, error: '本地存储不可用' }
    const mode = options?.mode === 'replace' ? 'replace' : 'merge'
    const restart = options?.restart !== false
    const result = await dialog.showOpenDialog(mainWindow, {
      title: `导入 ${APP_DISPLAY_NAME} JSON 备份`,
      properties: ['openFile'],
      filters: [{ name: `${APP_DISPLAY_NAME} JSON 备份`, extensions: ['json'] }],
    })
    if (result.canceled || !result.filePaths?.length)
      return { ok: false, canceled: true }
    try {
      const text = fs.readFileSync(result.filePaths[0], 'utf8')
      const parsed = JSON.parse(text)
      if (!isPlainRecord(parsed) || (parsed.format !== BACKUP_FORMAT && parsed.format !== LEGACY_BACKUP_FORMAT))
        throw new Error(`不是 ${APP_DISPLAY_NAME} 备份文件（缺少 format 标记）`)
      const entries = normalizeBackupEntries(parsed.entries)
      if (mode === 'replace') {
        const confirm = await dialog.showMessageBox(mainWindow, {
          type: 'warning',
          title: '覆盖导入备份',
          message: '确认用备份覆盖当前全部本地数据？',
          detail: '当前数据将被替换，导入完成后应用会自动重启。',
          buttons: ['取消', '覆盖并导入'],
          defaultId: 0,
          cancelId: 0,
        })
        if (confirm.response !== 1)
          return { ok: false, canceled: true }
      }
      applyImportedEntries(entries, mode)
      if (restart)
        scheduleRelaunch()
      return { ok: true, count: Object.keys(entries).length, mode, restart, exportedAt: parsed.exportedAt || '' }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('storage:import-extension', async () => {
    if (!persistence)
      return { ok: false, error: '本地存储不可用' }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '导入原版扩展 storage 数据',
      properties: ['openFile'],
      filters: [{ name: '扩展 storage JSON', extensions: ['json'] }],
    })
    if (result.canceled || !result.filePaths?.length)
      return { ok: false, canceled: true }
    try {
      const parsed = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'))
      const { entries, skipped } = extractExtensionEntries(parsed, CORE_KEY_SET)
      applyImportedEntries(entries, 'merge')
      scheduleRelaunch()
      return { ok: true, imported: Object.keys(entries).length, skipped, restart: true }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('storage:backup-db', async () => {
    if (!persistence)
      return { ok: false, error: '本地存储不可用' }
    const defaultPath = path.join(app.getPath('documents') || app.getPath('downloads'), `versusia-backup-${fileTimestamp()}.db`)
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '备份 SQLite 数据库',
      defaultPath,
      filters: [{ name: 'SQLite 数据库', extensions: ['db'] }],
    })
    if (result.canceled || !result.filePath)
      return { ok: false, canceled: true }
    try {
      const size = persistence.backupTo(result.filePath)
      return { ok: true, path: result.filePath, size, count: persistence.keys().length }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('storage:restore-db', async () => {
    if (!persistence)
      return { ok: false, error: '本地存储不可用' }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '恢复 SQLite 数据库',
      properties: ['openFile'],
      filters: [{ name: 'SQLite 数据库', extensions: ['db', 'sqlite'] }],
    })
    if (result.canceled || !result.filePaths?.length)
      return { ok: false, canceled: true }
    const source = result.filePaths[0]
    try {
      if (!validateSqliteFile(source))
        throw new Error('所选文件不是有效的 SQLite 数据库')
      const confirm = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: '恢复 SQLite 数据库',
        message: '确认用所选数据库覆盖当前本地数据？',
        detail: '当前数据库会先备份为 .before-restore.db，恢复完成后应用会自动重启。',
        buttons: ['取消', '覆盖并重启'],
        defaultId: 0,
        cancelId: 0,
      })
      if (confirm.response !== 1)
        return { ok: false, canceled: true }
      restoreDatabaseFile(source)
      scheduleRelaunch()
      return { ok: true, restart: true }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('core:get-combat-snapshot', () => {
    if (!coreReady)
      return null
    try {
      return getCoreCombatSnapshot()
    }
    catch (error) {
      state.core.lastError = `读取战斗快照: ${error?.message || error}`
      console.warn('[core]', state.core.lastError)
      return null
    }
  })

  ipcMain.handle('proxy:get-status', async () => ({
    config: readGameProxyConfig(),
    resolved: await resolveGameProxy(),
    modes: GAME_PROXY_MODES,
  }))

  ipcMain.handle('proxy:set-config', async (_event, value) => {
    if (!isPlainRecord(value))
      return { ok: false, error: '无效的游戏代理配置' }
    try {
      const normalized = pickGameProxyConfig(normalizeCoreGameProxyConfig(value))
      await applyGameProxy(normalized)
      if (persistence) {
        persistence.set('gameProxy', normalized)
        refreshStorageInfo()
      }
      gameViews.forEach((view, slot) => {
        if (view && !view.webContents.isDestroyed() && gameLoadedSlots[slot]) {
          try {
            view.webContents.reload()
          }
          catch {}
        }
      })
      const resolved = await resolveGameProxy()
      console.log('[proxy] 已应用:', normalized.mode, normalized.server || normalized.pacUrl || '', '->', resolved)
      return { ok: true, config: normalized, resolved }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.on('userscripts:get-sync', (event, payload) => {
    try {
      event.returnValue = getUserScriptsForRunAt(payload)
    }
    catch {
      event.returnValue = []
    }
  })

  ipcMain.handle('userscripts:list', () => ({ ok: true, scripts: publicUserScripts() }))

  ipcMain.handle('userscripts:save', (_event, value) => {
    try {
      return { ok: true, scripts: saveUserScriptRecord(value) }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('userscripts:remove', (_event, id) => {
    try {
      return { ok: true, scripts: removeUserScriptRecord(id) }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('userscripts:set-enabled', (_event, id, enabled) => {
    try {
      return { ok: true, scripts: setUserScriptEnabledRecord(id, enabled) }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('userscripts:download', async (_event, url) => {
    return await fetchUserScriptDraft(url)
  })

  ipcMain.handle('userscripts:update', async (_event, id) => {
    try {
      return { ok: true, scripts: await updateUserScriptRecord(id) }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('userscripts:gm-request', async (_event, payload) => {
    return await handleUserScriptGmRequest(payload)
  })

  ipcMain.on('userscripts:gm-storage', (_event, payload) => {
    try {
      if (!isPlainRecord(payload))
        return
      const scriptId = typeof payload.scriptId === 'string' ? payload.scriptId : ''
      const script = userScripts.find(item => item.id === scriptId)
      if (!script)
        return
      const op = payload.op
      const key = typeof payload.key === 'string' ? payload.key.slice(0, 256) : ''
      if (!key || ['__proto__', 'constructor', 'prototype'].includes(key))
        return
      if (!isPlainRecord(userScriptValues[scriptId]))
        userScriptValues[scriptId] = {}
      if (op === 'set') {
        const value = payload.value === undefined ? null : payload.value
        let serialized = ''
        try { serialized = JSON.stringify(value) } catch { return }
        if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') > 256 * 1024)
          return
        userScriptValues[scriptId][key] = JSON.parse(serialized)
        persistUserScriptValues()
      }
      else if (op === 'delete') {
        if (Object.prototype.hasOwnProperty.call(userScriptValues[scriptId], key)) {
          delete userScriptValues[scriptId][key]
          persistUserScriptValues()
        }
      }
    }
    catch (error) {
      console.warn('[userscript] GM 存储处理失败:', error?.message || error)
    }
  })

  ipcMain.on('userscripts:menu-event', (_event, payload) => {
    if (!isPlainRecord(payload))
      return
    const slot = payload.slot === 1 ? 1 : (payload.slot === 0 ? 0 : null)
    if (slot === null)
      return
    const scriptId = typeof payload.scriptId === 'string' ? payload.scriptId : ''
    const id = typeof payload.id === 'string' ? payload.id : ''
    if (!scriptId || !id)
      return
    if (payload.op === 'register') {
      const script = userScripts.find(item => item.id === scriptId)
      if (!script || !script.enabled)
        return
      if (!userScriptMenus.has(slot))
        userScriptMenus.set(slot, new Map())
      userScriptMenus.get(slot).set(`${scriptId}:${id}`, {
        scriptId,
        id,
        caption: String(payload.caption || '脚本菜单').slice(0, 80),
        scriptName: script.name || '',
      })
      console.log(`[userscript] 注册菜单命令: ${script.name || script.id} → ${String(payload.caption || '').slice(0, 80)}`)
    }
    else if (payload.op === 'unregister') {
      userScriptMenus.get(slot)?.delete(`${scriptId}:${id}`)
    }
  })

  ipcMain.handle('game-cache:check', async () => {
    try {
      return await checkGameCache({
        userDataDir: app.getPath('userData'),
        cacheRoot: gameCacheSetup?.path || state.gameCache.path,
        partitionName: profilePartitionName(currentProfile),
        expectedHttpPath: gameCacheSetup?.httpPath || state.gameCache.httpPath,
        expectedCodePath: gameCacheSetup?.codePath || state.gameCache.codePath,
      })
    }
    catch (error) {
      return {
        ok: false,
        error: String(error?.message || error),
        checks: [],
        summary: { pass: 0, info: 0, warn: 0, fail: 1 },
        stats: { bytes: 0, files: 0 },
      }
    }
  })

  ipcMain.handle('diagnostics:generate', async () => {
    try {
      const cacheCheck = await checkGameCache({
        userDataDir: app.getPath('userData'),
        cacheRoot: gameCacheSetup?.path || state.gameCache.path,
        partitionName: profilePartitionName(currentProfile),
        expectedHttpPath: gameCacheSetup?.httpPath || state.gameCache.httpPath,
        expectedCodePath: gameCacheSetup?.codePath || state.gameCache.codePath,
      })
      const proxyConfig = readGameProxyConfig()
      let proxyResolved = ''
      try {
        proxyResolved = await resolveGameProxy()
      }
      catch (error) {
        proxyResolved = `解析失败: ${error?.message || error}`
      }
      return await generateDiagnosticsReport({
        rootDir,
        state,
        persistence,
        logger,
        gameCacheSetup,
        currentProfile,
        userScripts,
        cacheCheck,
        proxyConfig,
        proxyResolved,
        profilesInfo: publicProfiles(),
        profilesFilePath: getProfilesFilePath(),
      })
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('diagnostics:open-dir', async () => {
    try {
      const dir = path.join(app.getPath('userData'), 'diagnostics')
      fs.mkdirSync(dir, { recursive: true })
      const error = await shell.openPath(dir)
      return error ? { ok: false, error } : { ok: true, path: dir }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })


  ipcMain.handle('logs:info', () => ({
    dir: logger?.dir || '',
    file: logger?.currentFile || '',
  }))

  ipcMain.handle('game-cache:info', async () => {
    await refreshGameCacheInfo({ broadcast: false })
    return { ...state.gameCache }
  })

  ipcMain.handle('game-cache:open-dir', async () => {
    const cachePath = gameCacheSetup?.path || state.gameCache.path || state.gameCache.preferredPath
    if (!cachePath)
      return { ok: false, error: '游戏资源缓存目录尚未初始化' }
    try {
      fs.mkdirSync(cachePath, { recursive: true })
      const error = await shell.openPath(cachePath)
      return error ? { ok: false, error } : { ok: true, path: cachePath }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('game-cache:clear', async () => {
    try {
      const gameSession = session.fromPartition(GAME_PARTITION)
      await gameSession.clearCache()
      try {
        await gameSession.clearCodeCaches({ urls: [] })
      }
      catch {}
      await refreshGameCacheInfo()
      return { ok: true, info: { ...state.gameCache } }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('logs:open-dir', async () => {
    if (!logger)
      return { ok: false, error: '运行日志尚未初始化' }
    try {
      fs.mkdirSync(logger.dir, { recursive: true })
      const error = await shell.openPath(logger.dir)
      return error ? { ok: false, error } : { ok: true }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('update:check', async () => {
    try {
      const repository = appPreferences.updateRepository || UPDATE_REPOSITORY
      if (!repository)
        return { ok: false, error: '请先配置 GitHub 发布仓库（owner/repo）', preferences: { ...appPreferences } }
      const result = await checkDesktopUpdates({
        currentVersion: app.getVersion(),
        repository,
        fetchImpl: (url, init) => net.fetch(url, init),
      })
      if (appPreferences.skippedVersion && result.latestVersion === appPreferences.skippedVersion) {
        result.skipped = true
        result.hasUpdate = false
        result.downloadUrl = ''
      }
      if (result.hasUpdate && appPreferences.updateMirror && result.downloadUrl) {
        result.downloadUrl = `${UPDATE_MIRROR_PREFIX}${result.downloadUrl}`
        result.mirror = true
      }
      return { ok: true, ...result, preferences: { ...appPreferences } }
    }
    catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  })

  ipcMain.handle('update:get-preferences', () => ({ ok: true, ...appPreferences }))

  ipcMain.handle('update:set-preferences', (_event, payload = {}) => {
    if (isPlainRecord(payload)) {
      if ('updateMirror' in payload)
        appPreferences.updateMirror = Boolean(payload.updateMirror)
      if ('skippedVersion' in payload)
        appPreferences.skippedVersion = typeof payload.skippedVersion === 'string' ? payload.skippedVersion.trim() : ''
      if ('updateRepository' in payload) {
        const raw = typeof payload.updateRepository === 'string' ? payload.updateRepository.trim() : ''
        if (raw) {
          try {
            appPreferences.updateRepository = normalizeReleaseRepository(raw)
          }
          catch (error) {
            return { ok: false, error: String(error?.message || error), ...appPreferences }
          }
        }
        else {
          appPreferences.updateRepository = ''
        }
      }
      saveAppPreferences()
    }
    return { ok: true, ...appPreferences }
  })

  ipcMain.handle('appearance:set', (_event, payload = {}) => {
    if (isPlainRecord(payload)) {
      if (APPEARANCE_THEMES.includes(payload.theme))
        currentTheme = payload.theme
      if (APPEARANCE_ACCENTS.includes(payload.accent))
        currentAccent = payload.accent
      if ('lowUsage' in payload)
        currentLowUsage = Boolean(payload.lowUsage)
      state.appearance = { theme: currentTheme, accent: currentAccent, lowUsage: currentLowUsage }
      state.performance.lowUsage = currentLowUsage
      markDirty('settings')
      applyNativeTheme()
      broadcastState(true)
    }
    return { ok: true, appearance: { ...state.appearance } }
  })

  ipcMain.handle('performance:set-hardware-acceleration', (_event, enabled) => {
    appPreferences.hardwareAcceleration = Boolean(enabled)
    const saved = saveAppPreferences()
    state.performance.hardwareAcceleration = appPreferences.hardwareAcceleration
    broadcastState(true)
    return { ok: saved, hardwareAcceleration: appPreferences.hardwareAcceleration, restartRequired: appPreferences.hardwareAcceleration !== initialHardwareAcceleration }
  })

  ipcMain.handle('performance:set-graphics', (_event, payload = {}) => {
    if (isPlainRecord(payload)) {
      if (GRAPHICS_BACKENDS.includes(payload.graphicsBackend))
        appPreferences.graphicsBackend = payload.graphicsBackend
      if (GPU_PREFERENCES.includes(payload.gpuPreference))
        appPreferences.gpuPreference = payload.gpuPreference
      saveAppPreferences()
      state.performance.graphicsBackend = appPreferences.graphicsBackend
      state.performance.gpuPreference = appPreferences.gpuPreference
      broadcastState(true)
    }
    return {
      ok: true,
      graphicsBackend: appPreferences.graphicsBackend,
      gpuPreference: appPreferences.gpuPreference,
      restartRequired: appPreferences.graphicsBackend !== initialGraphicsBackend || appPreferences.gpuPreference !== initialGpuPreference,
    }
  })

  ipcMain.handle('performance:set-process-name', (_event, alias) => {
    const cleaned = typeof alias === 'string' ? alias.replace(/[ -]/g, '').trim().slice(0, 40) : ''
    appPreferences.processNameAlias = cleaned
    saveAppPreferences()
    state.performance.processNameAlias = cleaned
    broadcastState(true)
    return { ok: true, processNameAlias: cleaned, restartRequired: cleaned !== initialProcessNameAlias }
  })

  ipcMain.handle('app:relaunch', () => {
    flushAllPendingWrites()
    scheduleRelaunch(500)
    return { ok: true }
  })

  ipcMain.handle('app:copy-text', (_event, text) => {
    try {
      clipboard.writeText(typeof text === 'string' ? text : String(text ?? ''))
      return true
    }
    catch {
      return false
    }
  })

  ipcMain.handle('app:open-external', async (_event, url) => {
    if (typeof url !== 'string')
      return false
    try {
      const target = new URL(url)
      if (!['http:', 'https:'].includes(target.protocol))
        return false
      await shell.openExternal(target.href)
      return true
    }
    catch {
      return false
    }
  })
}

function ensureToastShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged || screenshotDir)
    return
  try {
    const startMenuDir = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')
    fs.mkdirSync(startMenuDir, { recursive: true })
    const shortcutPath = path.join(startMenuDir, `${APP_DISPLAY_NAME}.lnk`)
    const appId = 'com.versusia.desktop.app'
    const existed = fs.existsSync(shortcutPath)
    const ok = shell.writeShortcutLink(shortcutPath, existed ? 'update' : 'create', {
      target: process.execPath,
      cwd: path.dirname(process.execPath),
      description: `${APP_DISPLAY_NAME} · Versusia`,
      icon: APP_ICON_PATH,
      iconIndex: 0,
      appUserModelId: appId,
    })
    if (!ok)
      console.warn('[shortcut] 写入开始菜单快捷方式失败')
  }
  catch (error) {
    console.warn('[shortcut] 准备通知快捷方式失败:', error?.message || error)
  }
}

function getWindowIconImage() {
  let image = nativeImage.createFromPath(APP_WINDOW_ICON_PATH)
  if (image.isEmpty())
    image = nativeImage.createFromPath(APP_ICON_PATH)
  return image.isEmpty() ? undefined : image
}

function restoreMainWindowFromTray() {
  if (!mainWindow || mainWindow.isDestroyed())
    return
  bossKeyHidden = false
  try {
    if (mainWindow.isMinimized())
      mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }
  catch {}
}

function hideMainWindowToTray() {
  if (!mainWindow || mainWindow.isDestroyed())
    return
  try { mainWindow.hide() } catch {}
}

function createAppTray() {
  if (screenshotDir || (tray && !tray.isDestroyed()))
    return tray
  try {
    let image = getWindowIconImage()
    if (!image)
      return null
    const size = process.platform === 'win32' ? 32 : 22
    image = image.resize({ width: size, height: size, quality: 'best' })
    tray = new Tray(image)
    tray.setToolTip(`${APP_DISPLAY_NAME} · Versusia`)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示主窗口', click: () => restoreMainWindowFromTray() },
      { label: '隐藏到托盘', click: () => hideMainWindowToTray() },
      { type: 'separator' },
      { label: `退出 ${APP_DISPLAY_NAME}`, click: () => { quitting = true; app.quit() } },
    ]))
    tray.on('click', () => restoreMainWindowFromTray())
    tray.on('double-click', () => restoreMainWindowFromTray())
    return tray
  }
  catch (error) {
    console.warn('[tray] 创建托盘图标失败:', error?.message || error)
    return null
  }
}

function createWindow() {
  const windowBounds = resolveWindowBounds()
  if (screenshotDir) {
    const workArea = screen.getPrimaryDisplay().workAreaSize
    windowBounds.width = Math.min(1600, Math.max(1280, workArea.width - 80))
    windowBounds.height = Math.min(1000, Math.max(820, workArea.height - 80))
    delete windowBounds.x
    delete windowBounds.y
  }
  const savedWindow = persistence?.get('window', null)
  mainWindow = new BrowserWindow({
    ...windowBounds,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: '#0b0f16',
    show: false,
    title: appPreferences.processNameAlias || APP_DISPLAY_NAME,
    titleBarStyle: 'hidden',
    icon: getWindowIconImage() || APP_WINDOW_ICON_PATH,
    titleBarOverlay: {
      color: '#0d121a',
      symbolColor: '#c9d4e3',
      height: 44,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true,
    },
  })
  mainWindow.setMenuBarVisibility(false)
  applyWindowUi()
  applyNativeTheme()
  attachRendererRecovery('主窗口', () => mainWindow?.webContents)
  mainWindow.webContents.on('before-input-event', handleBeforeInputEvent)
  mainWindow.loadFile(path.join(rootDir, 'dist-renderer', 'index.html'), { query: { view: initialView, ...(initialTab ? { tab: initialTab } : {}) } })
  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
    // 记录 Windows 非客户区带来的尺寸偏差，保存时扣除，避免每次启动窗口逐渐变大
    const actual = mainWindow.getNormalBounds()
    windowFrameOffset.width = actual.width - windowBounds.width
    windowFrameOffset.height = actual.height - windowBounds.height
    if (savedWindow && typeof savedWindow === 'object' && savedWindow.maximized)
      mainWindow.maximize()
  })
  for (const eventName of ['resize', 'move', 'maximize', 'unmaximize', 'restore'])
    mainWindow.on(eventName, scheduleWindowPlacementSave)
  if (typeof mainWindow.setIcon === 'function') {
    const icon = getWindowIconImage()
    if (icon) {
      try { mainWindow.setIcon(icon) } catch {}
    }
  }
  mainWindow.on('minimize', (event) => {
    if (screenshotDir)
      return
    event.preventDefault()
    hideMainWindowToTray()
  })
  mainWindow.on('close', () => {
    saveWindowPlacementNow()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

async function saveScreenshotsAndExit() {
  if (!screenshotDir)
    return
  try {
    fs.mkdirSync(screenshotDir, { recursive: true })
    await new Promise(resolve => setTimeout(resolve, 600))
    let uiBuffer = null
    if (mainWindow && !mainWindow.isDestroyed()) {
      const image = await mainWindow.webContents.capturePage()
      uiBuffer = image.toPNG()
      fs.writeFileSync(path.join(screenshotDir, 'ui.png'), uiBuffer)
    }
    const gameShots = []
    for (let slot = 0; slot < gameViews.length; slot++) {
      const view = gameViews[slot]
      if (!view || view.webContents.isDestroyed())
        continue
      const image = await view.webContents.capturePage()
      const buffer = image.toPNG()
      fs.writeFileSync(path.join(screenshotDir, slot === 0 ? 'game.png' : `game${slot + 1}.png`), buffer)
      const bounds = view.getBounds()
      if (view.getVisible() && bounds.width > 0 && bounds.height > 0)
        gameShots.push({ buffer, bounds })
    }
    if (uiBuffer && mainWindow && !mainWindow.isDestroyed()) {
      try {
        const [width, height] = mainWindow.getContentSize()
        const esc = value => String(value || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
        const layers = gameShots.map(({ buffer, bounds }) => `<img class="game" style="left:${bounds.x}px;top:${bounds.y}px;width:${bounds.width}px;height:${bounds.height}px" src="data:image/png;base64,${buffer.toString('base64')}">`).join('')
        const html = `<!doctype html><html><head><style>html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:#0a1019}img{position:absolute;display:block}.ui{left:0;top:0;width:100%;height:100%;object-fit:fill}</style></head><body><img class="ui" src="data:image/png;base64,${uiBuffer.toString('base64')}">${layers}</body></html>`
        const composite = new BrowserWindow({
          width,
          height,
          show: false,
          frame: false,
          webPreferences: { offscreen: true, contextIsolation: true, nodeIntegration: false },
        })
        const tempHtml = path.join(app.getPath('temp'), `versusia-screenshot-${process.pid}-${Date.now()}.html`)
        try {
          fs.writeFileSync(tempHtml, html, 'utf8')
          await composite.loadFile(tempHtml)
          await new Promise(resolve => setTimeout(resolve, 350))
          const image = await composite.webContents.capturePage({ x: 0, y: 0, width, height })
          fs.writeFileSync(path.join(screenshotDir, 'full.png'), image.toPNG())
        }
        finally {
          try { fs.rmSync(tempHtml, { force: true }) } catch {}
          if (!composite.isDestroyed())
            composite.destroy()
        }
      }
      catch (error) {
        console.warn('[screenshot] composite failed:', error?.message || error)
      }
    }
    console.log('[screenshot] saved:', screenshotDir)
  }
  catch (error) {
    console.error('[screenshot] failed:', error)
  }
  finally {
    app.quit()
  }
}

process.on('uncaughtException', (error) => {
  console.error('[uncaughtException]', error)
})

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason)
})

app.setAppUserModelId('com.versusia.desktop.app')
loadAppPreferences()
applyProcessNameAlias()
applyGraphicsPreferences()
if (!appPreferences.hardwareAcceleration)
  app.disableHardwareAcceleration()
app.commandLine.appendSwitch('enable-features', 'OverlayScrollbar')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
// 保留各 WebContents 自身的 backgroundThrottling 设置：游戏视口全速运行，隐藏窗格可被后台节流。

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}
else {
  app.on('second-instance', (_event, commandLine = []) => {
    const requestedProfile = Array.isArray(commandLine)
      ? commandLine.find(arg => typeof arg === 'string' && arg.startsWith('--profile='))?.slice('--profile='.length) || ''
      : ''
    if (requestedProfile && profilesRegistry && requestedProfile !== currentProfile?.id && findProfile(requestedProfile)) {
      relaunchWithProfile(requestedProfile)
      return
    }
    if (mainWindow) {
      if (mainWindow.isMinimized())
        mainWindow.restore()
      if (!mainWindow.isVisible())
        mainWindow.show()
      mainWindow.focus()
    }
  })

  app.on('child-process-gone', (_event, details) => {
    console.error('[crash] Electron 子进程退出:', details)
  })

  app.whenReady().then(async () => {
    try {
      powerSaveBlockerId = powerSaveBlocker.start('prevent-app-suspension')
    }
    catch {}
    try {
      logger = createLogger(path.join(app.getPath('userData'), 'logs'))
      restoreConsole = installConsoleCapture(logger)
      console.log('[app] 启动', app.getName(), app.getVersion(), 'Electron', process.versions.electron)
    }
    catch (error) {
      console.warn('初始化运行日志失败:', error?.message || error)
    }
    Menu.setApplicationMenu(null)
    setupIconCacheProtocol()
    try {
      loadProfilesRegistry()
    }
    catch (error) {
      console.warn('[profile] 初始化配置失败，使用默认配置:', error?.message || error)
      applyCurrentProfile(defaultProfileRecord())
    }
    try {
      initGameCache()
    }
    catch (error) {
      console.warn('[game-cache] 初始化失败，继续使用默认缓存:', error?.message || error)
      state.gameCache.error = String(error?.message || error)
    }
    if (isDemo) {
      demoServer = await createDemoServer()
      currentHomeUrl = demoServer.url
      state.app.demo = true
      state.homeUrl = demoServer.url
    }
    else {
      state.homeUrl = GAME_HOME_URL
    }

    const dbPath = profileDbPath(currentProfile)
    try {
      persistence = createStorage(dbPath)
      loadPersistedState()
      loadCharacterRatingsSync()
      loadDatabaseSync()
      loadBossConditionMetaCache()
      refreshStorageInfo()
      applyNativeTheme()
      console.log(`[storage] 数据库: ${dbPath}（配置：${currentProfile?.name || '默认配置'}）`)
    }
    catch (error) {
      persistence = null
      state.storage.enabled = false
      state.storage.error = String(error?.message || error)
      console.error('[storage] 初始化失败:', error?.message || error)
    }

    if (persistence) {
      const coreStorage = createCoreStorageAdapter()
      coreReady = await initCoreRuntime({
        storage: coreStorage,
        notify: (payload) => {
          console.log('[core notify]', payload?.message || JSON.stringify(payload))
          void showSystemNotification(payload)
        },
        onError: (context, error) => {
          state.core.lastError = `${context}: ${error?.message || error}`
          console.warn('[core]', state.core.lastError)
        },
      })
      state.core.ready = coreReady
      if (coreReady) {
        try {
          setCoreCharacterLbPlans(sanitizeCharacterLbPlans(persistence.get('characterLbPlans', null)))
        }
        catch {}
        flushCoreWrites()
        syncCoreStateToPrototype()
        flushCoreWrites()
        refreshStorageInfo()
        state.core.version = (state.core.version || 0) + 1
        try {
          const snapshot = getCoreSnapshot()
          if (isDemo && getCoreViewSnapshot().patient.markedUsers.length === 0) {
            importMarkedUsers([
              { id: '223456789', name: '蒼空の相棒', rank: '320', comment: '多人战固定队友', rate: 3 },
              { id: '323456789', name: '碧の風', rank: '300', comment: '', rate: 1 },
            ])
            state.core.version = (state.core.version || 0) + 1
          }
          console.log(`[core] 解析器已就绪，编成 ${snapshot.counts.decks}，战斗记录 ${snapshot.counts.battleRecords}，活动 ${snapshot.counts.events}`)
        }
        catch {}
      }
      else {
        console.warn('[core] 解析器初始化失败')
      }
    }

    if (persistence) {
      loadUserScripts()
      if (isDemo)
        seedDemoUserScript()
      const startupProxy = readGameProxyConfig()
      try {
        await applyGameProxy(startupProxy)
        console.log('[proxy] 启动代理:', startupProxy.mode, startupProxy.server || startupProxy.pacUrl || '')
      }
      catch (error) {
        console.warn('[proxy] 启动应用代理失败:', error?.message || error)
      }
    }

    ensureToastShortcut()
    setupIpc()
    createWindow()
    createAppTray()
    // 启动时若仍有进行中的战斗（或恢复的战斗记录），补读缺失的角色技能。
    scheduleCurrentDeckNpcDetails(2200)
    scheduleMissingItemNamesFetch(2600)
    try {
      registerGlobalShortcuts()
    }
    catch (error) {
      console.warn('[shortcuts] 注册全局快捷键失败:', error?.message || error)
    }
    if (gameCacheSetup?.enabled)
      setTimeout(() => void refreshGameCacheInfo(), 1800)
    if (screenshotDir)
      setTimeout(saveScreenshotsAndExit, screenshotDelay)
  })

  app.on('window-all-closed', () => {
    app.quit()
  })

  app.on('before-quit', () => {
    quitting = true
    console.log('[app] 准备退出')
    flushDirty()
    flushCoreWrites()
    if (demoServer) {
      demoServer.close().catch(() => {})
      demoServer = null
    }
  })

  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    if (powerSaveBlockerId !== null) {
      try { powerSaveBlocker.stop(powerSaveBlockerId) } catch {}
      powerSaveBlockerId = null
    }
    flushDirty()
    flushCoreWrites()
    if (persistence) {
      persistence.close()
      persistence = null
    }
    if (tray && !tray.isDestroyed()) {
      try { tray.destroy() } catch {}
      tray = null
    }
  })
}
