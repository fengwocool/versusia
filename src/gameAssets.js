const IMG_URI = 'https://prd-game-a-granbluefantasy.akamaized.net/assets/img'
const ICON_CACHE_HOST = /^https:\/\/(?:[a-z0-9-]+\.)*(?:granbluefantasy\.(?:jp|com)|akamaized\.net)\//i

/** 官方资源优先走本地缓存协议：未缓存时下载到本地，之后直接读取本地文件。 */
export function cachedAssetUrl(url) {
  if (!url)
    return ''
  if (url.startsWith('tarou-icon://'))
    return url
  if (ICON_CACHE_HOST.test(url))
    return `tarou-icon://img?url=${encodeURIComponent(url)}`
  return url
}

export function assetImg(type, id, size = 'm', ext = 'jpg') {
  if (!id)
    return ''
  return cachedAssetUrl(`${IMG_URI}/sp/assets/${type}/${size}/${id}.${ext}`)
}

export function bossImg(type, id, size = 's') {
  if (!id)
    return ''
  return cachedAssetUrl(`${IMG_URI}/sp/assets/${type}/${size}/${id}.png`)
}

export function questImg(questId, position = 'lobby') {
  if (!questId)
    return ''
  return cachedAssetUrl(`${IMG_URI}/sp/quest/assets/${position}/${questId}.png`)
}

export function gachaBanner(key) {
  if (!key)
    return ''
  return cachedAssetUrl(`${IMG_URI}/sp/banner/gacha/banner_${key}_1.png`)
}

export function jobIcon(id) {
  if (!id)
    return ''
  return cachedAssetUrl(`${IMG_URI}/sp/ui/icon/job/${id}.png`)
}

export function abilityIcon(id) {
  if (!id)
    return ''
  return cachedAssetUrl(`${IMG_URI}/sp/ui/icon/ability/m/${id}.png`)
}

export function weaponSkillIcon(id) {
  if (!id)
    return ''
  const value = String(id)
  if (/^(?:https?:)?\/\//.test(value) || value.startsWith('tarou-icon://'))
    return cachedAssetUrl(value)
  return cachedAssetUrl(`${IMG_URI}/sp/ui/icon/skill/${value}${/\.(?:png|jpg|jpeg|webp)$/i.test(value) ? '' : '.png'}`)
}

export function augmentSkillIcon(id) {
  if (!id)
    return ''
  return cachedAssetUrl(`${IMG_URI}/sp/ui/icon/augment_skill/${id}.png`)
}

export function bonusIcon(id) {
  if (!id)
    return ''
  return cachedAssetUrl(`${IMG_URI}/sp/ui/icon/bonus/${id}.png`)
}

export function skillLabelIcon(id) {
  if (!id)
    return ''
  return cachedAssetUrl(`${IMG_URI}/sp/ui/icon/weapon_skill_label/${id}`)
}

export function officialUrl(path) {
  if (!path)
    return ''
  return cachedAssetUrl(path.startsWith('/sp') ? `${IMG_URI}${path}` : path)
}

export function hideBroken(event) {
  if (event?.target)
    event.target.style.opacity = '0'
}
