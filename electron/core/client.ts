import type { Client, ClientStorageChangeListener } from '@tarou/types/client'

let implementation: Client | undefined
let stopStorageChanges: (() => void) | undefined
let resolveClientReady: () => void
const storageListeners = new Set<ClientStorageChangeListener>()

/** 模块中的存储状态可以先声明，注册适配器后再读取平台数据。 */
export const clientReady = new Promise<void>((resolve) => {
  resolveClientReady = resolve
})

function emitStorageChange(key: string, value: string | null) {
  for (const listener of storageListeners)
    listener(key, value)
}

/** 在当前窗口启动时注册客户端实现，不依赖 Vue 组件上下文。 */
export function registerClient(adapter: Client) {
  stopStorageChanges?.()
  implementation = adapter
  stopStorageChanges = adapter.storage.onChanged?.(emitStorageChange)
  resolveClientReady()
}

function requireClient(): Client {
  if (!implementation)
    throw new Error('客户端接口尚未注册')
  return implementation
}

/** 共享层统一通过 client 调用；各窗口使用自己的客户端实现。 */
export const client = {
  get type() {
    return requireClient().type
  },
  get api() {
    return requireClient().api
  },
  get updates() {
    return requireClient().updates
  },
  get gameCache() {
    return requireClient().gameCache
  },
  get gameProxy() {
    return requireClient().gameProxy
  },
  get userScripts() {
    return requireClient().userScripts
  },
  notify: options => requireClient().notify(options),
  message: (options) => {
    const adapter = requireClient()
    if (!adapter.message)
      throw new Error('当前客户端不支持页内提示')
    adapter.message(options)
  },
  confirm: async (options) => {
    const adapter = requireClient()
    if (!adapter.confirm)
      throw new Error('当前客户端不支持确认弹窗')
    return await adapter.confirm(options)
  },
  prompt: async (options) => {
    const adapter = requireClient()
    if (!adapter.prompt)
      throw new Error('当前客户端不支持输入弹窗')
    return await adapter.prompt(options)
  },
  loadUrl: async (url, newPage = false) => {
    await requireClient().loadUrl(url, newPage)
  },
  copy: async (content) => {
    const adapter = requireClient()
    if (!adapter.copy)
      throw new Error('当前客户端不支持复制')
    await adapter.copy(content)
  },
  openExternalLink: (url) => {
    const adapter = requireClient()
    if (!adapter.openExternalLink)
      throw new Error('当前客户端不支持打开外部链接')
    return adapter.openExternalLink(url)
  },
  openPopup: (key) => {
    const adapter = requireClient()
    return adapter.openPopup?.(key)
  },
  storage: {
    async keys() {
      const storage = requireClient().storage
      if (!storage.keys)
        throw new Error('当前客户端不支持枚举存储键')
      return await storage.keys()
    },
    get: (key: string) => requireClient().storage.get(key),
    async set(key: string, value: string) {
      await requireClient().storage.set(key, value)
      emitStorageChange(key, value)
    },
    async remove(key: string) {
      await requireClient().storage.remove(key)
      emitStorageChange(key, null)
    },
    async clear() {
      const keys = await client.storage.keys()
      await requireClient().storage.clear()
      for (const key of keys)
        emitStorageChange(key, null)
    },
    onChanged(listener: ClientStorageChangeListener) {
      storageListeners.add(listener)
      return () => {
        storageListeners.delete(listener)
      }
    },
  },
} satisfies Client
