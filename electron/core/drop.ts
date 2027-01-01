import type { DropInfo } from '@tarou/types/api'
import { accountSessionVersion } from './account/session'
import { client } from './client'
import { accountInfo, battleMemo, battleRecord, dropRetryAt, pendingDropInfoList, token, userInfo } from './state'
import { deepClone } from './utils/game'

const RETRY_DELAY_MS = 60_000
let uploadQueue = Promise.resolve(true)

/** 与服务端的副本 ID 范围一致，无法确认时保留名称匹配。 */
export function normalizeDropQuestId(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number')
    return
  const id = String(value)
  return /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 2147483647 ? id : undefined
}

/** 管理掉落上报的去重、失败队列和分批重试。 */
export function sendDrop(dropInfo: DropInfo[]): Promise<boolean> {
  if (!token.value || !userInfo.value.uid || accountInfo.value.uid !== userInfo.value.uid)
    return Promise.resolve(false)

  addToPending(dropInfo)
  if (Date.now() < dropRetryAt.value)
    return Promise.resolve(false)

  const sessionVersion = accountSessionVersion.value
  const upload = uploadQueue.then(() => uploadPending(sessionVersion))
  // 返回原任务的结果，同时让后续调用可以在失败后继续执行。
  uploadQueue = upload.catch(() => false)
  return upload
}

async function uploadPending(sessionVersion: number): Promise<boolean> {
  // 前一批失败时，已经排队的调用也要遵守冷却时间。
  if (Date.now() < dropRetryAt.value)
    return false

  while (sessionVersion === accountSessionVersion.value) {
    if (pendingDropInfoList.value.length === 0)
      return true

    const batch = deepClone(pendingDropInfoList.value.slice(0, 1000))
    try {
      const response = await client.api.sendMultiDropInfo(batch)
      if (sessionVersion !== accountSessionVersion.value || response === undefined)
        return false
    }
    catch {
      if (sessionVersion !== accountSessionVersion.value)
        return false
      dropRetryAt.value = Date.now() + RETRY_DELAY_MS
      throw new Error('上传失败')
    }

    dropRetryAt.value = 0
    removeFromPending(batch)
  }
  return false
}

function addToPending(dropInfo: DropInfo[]) {
  const uniqueDropInfo = new Map<string, DropInfo>()
  for (const info of [...dropInfo, ...pendingDropInfoList.value]) {
    const current = uniqueDropInfo.get(info.battleId)
    if (!current)
      uniqueDropInfo.set(info.battleId, info)
    else if (!current.questId && info.questId)
      uniqueDropInfo.set(info.battleId, { ...current, questId: info.questId })
  }

  // 两处 ID 均来自 start.json。优先使用同场备忘，旧备忘缺失时再查战斗历史。
  function fillQuestId(battleId: string, value: unknown) {
    const info = uniqueDropInfo.get(battleId)
    if (!info || info.questId)
      return
    const questId = normalizeDropQuestId(value)
    if (questId)
      uniqueDropInfo.set(battleId, { ...info, questId })
  }
  for (const memo of battleMemo.value)
    fillQuestId(memo.battleId, memo.questId)
  for (const record of battleRecord.value)
    fillQuestId(String(record.raid_id), record.quest_id)

  pendingDropInfoList.value = [...uniqueDropInfo.values()]
}

function removeFromPending(dropInfo: DropInfo[]) {
  const snapshots = new Map(dropInfo.map(info => [info.battleId, JSON.stringify(info)]))
  const completed = new Set<string>()
  // 同一战斗在上传期间可能更新，只移除内容仍与发送快照一致的记录。
  pendingDropInfoList.value = pendingDropInfoList.value.filter((info) => {
    const snapshot = snapshots.get(info.battleId)
    if (snapshot === undefined || snapshot !== JSON.stringify(info))
      return true
    completed.add(info.battleId)
    return false
  })

  // 清除指定战斗备忘，并淘汰 14 天前的旧记录。
  const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000
  battleMemo.value = battleMemo.value.filter(memo => !completed.has(memo.battleId) && memo.timestamp > cutoff)
}
