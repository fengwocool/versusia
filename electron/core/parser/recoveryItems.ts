import dayjs from 'dayjs'
import { recoveryItemList } from '../state'

function parseQuantity(value: unknown): number | undefined {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim()))
    return
  const quantity = Number(value)
  return Number.isSafeInteger(quantity) && quantity >= 0 ? quantity : undefined
}

/** 每个本地日期保留最新一次完整库存，所有游戏账号共用历史。 */
export function updateRecoveryItems(items: { item_id: string | number, number: unknown }[]) {
  const quantity = (id: number) => parseQuantity(items.find(item => Number(item.item_id) === id)?.number)
  const now = dayjs()
  const list = recoveryItemList.value
  const start = now.startOf('day').valueOf()
  const end = now.add(1, 'day').startOf('day').valueOf()
  const today = list.find(item => item.timeStamp >= start && item.timeStamp < end)
  const record = {
    timeStamp: now.valueOf(),
    fullElixir: quantity(1) ?? 0,
    halfElixir: quantity(2) ?? 0,
    soulBalm: quantity(3) ?? 0,
    soulBerry: quantity(5) ?? 0,
  }
  if (today)
    Object.assign(today, record)
  else
    list.unshift(record)
}
