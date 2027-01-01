import type { BattleRecord, NumberLimitPair } from '@tarou/types/storage'
import dayjs from 'dayjs'
import { cloneDeep } from 'lodash-es'

export function formatTime(seconds: number): string {
  if (seconds === 0)
    return ''
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60
  const formattedMinutes = minutes.toString().padStart(2, '0')
  const formattedSeconds = remainingSeconds.toString().padStart(2, '0')
  return hours > 0 ? `${hours.toString().padStart(2, '0')}:${formattedMinutes}:${formattedSeconds}` : `${formattedMinutes}:${formattedSeconds}`
}

export function formatFinishTime(finishTime: string) {
  const currentYear = new Date().getFullYear()
  const [monthDay, time] = finishTime.split(' ')
  const [month, day] = monthDay.split('/')
  const finishDate = new Date(`${currentYear}-${month}-${day}T${time}:00+09:00`)
  if (!finishDate.valueOf())
    return Date.now()
  if (finishDate.getTime() - 24 * 60 * 60 * 1000 > Date.now())
    finishDate.setFullYear(currentYear - 1)
  return finishDate.valueOf()
}

export function formatRemainingTime(remainingTime: string): number {
  const [hours, minutes, seconds] = remainingTime.split(':').map(Number)
  return Date.now() + (hours * 3600 + minutes * 60 + seconds) * 1000
}

export function imgSrcToKey(src = '') {
  const [, key] = src.split(/\/assets(?:_en)?\/img(?:_low|_mid)?\/sp\/assets/)
  return key?.replace(/\/(m|b)\//, '/s/').replace('.png', '.jpg').replace(/\/artifact\/s\/\d+(\.[^/]+)$/, '/artifact/s/301010101$1') ?? ''
}

export function imgSrcToQuestImage(src = '') {
  const index = src.indexOf('/sp/')
  return index === -1 ? '' : src.substring(index)
}

export function formatEventDate(timestamp: number): string {
  const date = dayjs(timestamp)
  let prefix = ''
  if (dayjs().subtract(1, 'day').isSame(date, 'day'))
    prefix = '昨天 '
  else if (dayjs().subtract(2, 'day').isSame(date, 'day'))
    prefix = '前天 '
  else if (dayjs().isAfter(date, 'day'))
    prefix = `${date.format('MM-DD')} `
  return `${prefix}${date.format('HH:mm')}`
}

export function getRealTimeSpeed(row: BattleRecord) {
  const seconds = row.startTimer - row.endTimer
  if (!seconds || !row.damage)
    return { time: '', speed: 0, set: '-' }
  const time = formatTime(seconds)
  const speed = Number((Number(row.damage.split(',').join('')) / (seconds / 60) / 1000000).toFixed(0))
  return { time, speed, set: `${time} / ${speed}` }
}

export function formatNpcImageId(value: string) {
  return value.match(/^skin\/(.+?)_[^_]+$/)?.[1] ?? value
}

export function deepClone<T>(value: T): T {
  return cloneDeep(value)
}

export function mergeConfig<T extends Record<string, any>>(defaultConfig: T, userConfig: Partial<T>): T {
  return Object.fromEntries(Object.entries(defaultConfig).map(([key, defaultValue]) => {
    const userValue = userConfig[key]
    return [key, isPlainObject(defaultValue) && isPlainObject(userValue) ? mergeConfig(defaultValue, userValue) : userValue ?? defaultValue]
  })) as T
}

export function parseNumberLimit(text: string): NumberLimitPair {
  const [number = 0, limit = 0] = text.split('/').map(Number)
  return { number: Number.isNaN(number) ? 0 : number, limit: Number.isNaN(limit) ? 0 : limit }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && value.constructor === Object
}
