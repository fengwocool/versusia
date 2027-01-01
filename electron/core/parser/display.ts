import type { DisplayItem } from '@tarou/types/storage'

export interface DisplayListEntry {
  image: string
  number: number | string
  registration_number: number | string
}

export interface DisplayListResponse {
  display_list?: Record<string, DisplayListEntry> | null
}

/** 将游戏响应中的底部素材栏数据转换为应用共用的展示类型。 */
export function getDisplayList(responseData: DisplayListResponse | null | undefined): DisplayItem[] | undefined {
  const displayList = responseData?.display_list
  if (!displayList)
    return

  return Object.entries(displayList).map(([itemKey, value]) => ({
    itemKey,
    imageId: value.image,
    number: Number(value.number),
    limit: Number(value.registration_number),
  }))
}
