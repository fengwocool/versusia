import type { GameProxyConfig } from '@tarou/types/client'
import { GAME_HOME_URL } from './game'

export const DESKTOP_APP_IDS = {
  packaged: 'com.versusia.desktop.app',
  development: 'com.versusia.desktop.app.dev',
} as const

export const DESKTOP_GAME_PROXY = {
  storeName: 'tarou-network',
  defaults: { mode: 'system', server: '', bypassRules: '', pacUrl: '' } satisfies GameProxyConfig,
} as const

export const DESKTOP_USER_SCRIPTS = { storeName: 'tarou-userscripts' } as const

export const DESKTOP_LAYOUT = {
  bookmarkBarWidth: 80,
  zenBookmarkBarWidth: 40,
  resizeHandleWidth: 6,
  gamePaneSeparatorWidth: 5,
  minGamePaneWidth: 240,
  minFunctionPaneWidth: 240,
  defaultGamePaneWidth: 300,
  maxGamePaneWidth: 10000,
  gamePaneZoomIntervalMs: 32,
} as const

export const DESKTOP_WINDOW = {
  width: 1000,
  height: 670,
  minWidth: 620,
  minHeight: 480,
} as const

export const DESKTOP_POPUP_SHORTCUTS = {
  UserInfo: 'F3',
  Settings: 'F4',
} as const

export const DESKTOP_BROWSER = {
  homeUrl: GAME_HOME_URL,
  gamePartition: 'persist:versusia-game',
  ajaxCaptureArgument: '--tarou-ajax-capture',
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.169 Mobile Safari/537.36',
  chromiumFeatures: ['OverlayScrollbar'],
  mobageCookieHosts: ['connect.mobage.jp', 'app.mobage.jp'],
  mobageCookieNames: ['CSSID', 'CSID_P', 'CTID_P'],
} as const

export const DESKTOP_GAME_CAPTURE = {
  maxResponseBytes: 8 * 1024 * 1024,
  maxRequestChars: 256 * 1024,
} as const

export const DESKTOP_STORAGE_KEYS = {
  developerMode: 'desktopDeveloperMode',
  gamePaneWidth: 'desktopGamePaneWidth',
  windowPlacement: 'tarou-desktop-window-placement',
} as const

export const DESKTOP_INTERACTION = {
  bookmarkSortAnimationDurationMs: 200,
  bookmarkDragDelayMs: 300,
  maxBookmarkNameLength: 10,
} as const

export const DESKTOP_THEME = {
  backgroundColor: '#10141c',
  foregroundColor: '#e8edf4',
  gamePaneSeparatorColor: '#111720',
} as const
