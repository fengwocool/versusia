import type { RemovableRef, UseStorageAsyncOptions } from '@vueuse/core'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { pausableWatch, StorageSerializers } from '@vueuse/core'
import { getCurrentScope, nextTick, onScopeDispose, ref, shallowRef, toRaw, toValue } from 'vue'
import { client, clientReady } from '../client'

const initialReads = new Set<Promise<void>>()
const pendingWrites = new Set<Promise<void>>()
const pendingChanges = new Set<Promise<void>>()
const pendingSerializations = new Set<Promise<void>>()
const writeErrors = new Map<string, unknown>()
const retryWrites = new Map<string, () => Promise<void>>()

function guessSerializerType(value: unknown) {
  return value == null
    ? 'any'
    : value instanceof Set
      ? 'set'
      : value instanceof Map
        ? 'map'
        : value instanceof Date
          ? 'date'
          : typeof value === 'boolean'
            ? 'boolean'
            : typeof value === 'string'
              ? 'string'
              : typeof value === 'object'
                ? 'object'
                : Number.isNaN(value)
                  ? 'any'
                  : 'number'
}

/** 三端共用的持久化 Ref，沿用现有键名与 VueUse 序列化格式。 */
export function useClientStorage<T>(
  key: string,
  initialValue: MaybeRefOrGetter<T>,
  options: UseStorageAsyncOptions<T> = {},
): RemovableRef<T> {
  const {
    flush = 'pre',
    deep = true,
    listenToStorageChanges = true,
    writeDefaults = true,
    mergeDefaults = false,
    shallow,
    onError = console.error,
  } = options
  const rawInit = structuredClone(toRaw(toValue(initialValue)))
  const type = guessSerializerType(rawInit)
  const serializer = options.serializer ?? StorageSerializers[type]
  const data = (shallow ? shallowRef : ref)(structuredClone(rawInit)) as Ref<T>
  let lastRaw: string | null | undefined
  let disposed = false
  let stopStorageChanges: (() => void) | undefined
  let writeQueue = Promise.resolve()
  let changeQueue = Promise.resolve()

  function persist(raw: string | null) {
    const operation = writeQueue.then(async () => {
      lastRaw = raw
      if (raw === null)
        await client.storage.remove(key)
      else
        await client.storage.set(key, raw)
      writeErrors.delete(key)
      retryWrites.delete(key)
    })
    void operation.catch((error) => {
      writeErrors.set(key, error)
      retryWrites.set(key, async () => persist(data.value == null ? null : await serializer.write(data.value)))
    })
    // 同一键串行写入，失败后仍允许用户继续修改。
    writeQueue = operation.catch(() => {})
    pendingWrites.add(operation)
    void operation.finally(() => pendingWrites.delete(operation)).catch(() => {})
    return operation
  }

  async function read(raw: string | null, initial = false) {
    let value = raw === null ? structuredClone(rawInit) : await serializer.read(raw) as T
    if (raw !== null && mergeDefaults) {
      if (typeof mergeDefaults === 'function')
        value = mergeDefaults(value, structuredClone(rawInit))
      else if (type === 'object' && !Array.isArray(value))
        value = { ...(rawInit as Record<string, unknown>), ...(value as Record<string, unknown>) } as T
    }
    lastRaw = raw
    data.value = value
    if (initial && raw === null && writeDefaults && rawInit !== null)
      await persist(await serializer.write(rawInit))
  }

  const { pause, resume, stop } = pausableWatch(data, () => {
    const operation = (async () => {
      try {
        const raw = data.value == null ? null : await serializer.write(data.value)
        if (raw !== lastRaw || writeErrors.has(key))
          await persist(raw)
      }
      catch (error) {
        writeErrors.set(key, error)
        retryWrites.set(key, async () => persist(data.value == null ? null : await serializer.write(data.value)))
        onError(error)
      }
    })()
    pendingSerializations.add(operation)
    void operation.finally(() => pendingSerializations.delete(operation)).catch(() => {})
  }, { flush, deep })
  pause()

  const initialRead = (async () => {
    await clientReady
    if (disposed)
      return
    if (listenToStorageChanges) {
      stopStorageChanges = client.storage.onChanged((changedKey, raw) => {
        if (changedKey !== key || raw === lastRaw)
          return
        changeQueue = changeQueue.then(async () => {
          await initialRead
          if (disposed || raw === lastRaw)
            return
          pause()
          try {
            await read(raw)
            await nextTick()
          }
          catch (error) {
            onError(error)
          }
          finally {
            resume()
          }
        })
        const change = changeQueue
        pendingChanges.add(change)
        void change.finally(() => pendingChanges.delete(change)).catch(() => {})
      })
    }
    try {
      await read(await client.storage.get(key), true)
      await nextTick()
    }
    catch (error) {
      onError(error)
    }
    finally {
      resume()
    }
  })()
  initialReads.add(initialRead)
  void initialRead.finally(() => initialReads.delete(initialRead)).catch(() => {})

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
      stop()
      stopStorageChanges?.()
    })
  }
  return data as RemovableRef<T>
}

export async function waitForClientStorageInitialization() {
  await clientReady
  while (initialReads.size > 0)
    await Promise.all([...initialReads])
}

async function drainStorageWrites() {
  await nextTick()
  while (pendingWrites.size > 0 || pendingChanges.size > 0 || pendingSerializations.size > 0) {
    await Promise.all([...pendingWrites, ...pendingChanges, ...pendingSerializations])
    await nextTick()
  }
}

export async function waitForClientStorageWrites() {
  await drainStorageWrites()
  // 先应用跨窗口变更，再按当前值重试，避免重写上次失败时的旧值。
  if (retryWrites.size) {
    await Promise.all([...retryWrites.values()].map(retry => retry()))
    await drainStorageWrites()
  }
  if (writeErrors.size)
    throw new Error(`本地数据写入失败: ${[...writeErrors.keys()].join(', ')}`)
}
