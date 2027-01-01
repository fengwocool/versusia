import type { Buff } from '@tarou/types/game'
import type { SkillType } from '@tarou/types/party'
import type { Player } from '@tarou/types/storage'
import { GAME_ASSET_URI, VARIABLE_ELEMENT_NPC_MASTER_ID } from '../constants/game'

const IMG_URI = `${GAME_ASSET_URI}/img`

// 桌面端主进程只负责解析，不直接渲染本地图标；图片地址由渲染层按需加载。
const localImageUrls: Record<string, string> = {}

interface ImageAction {
  type: string
  icon?: string
}

interface ImageWeapon {
  skill: {
    type: SkillType
    image: string
  }[]
}

export function getLocalIcon(id: string) {
  return `assets/icon/${id}.png`
}

export function getLocalImg(prop: string, type = 'common') {
  return localImageUrls[`../assets/image/${type}/${prop}.png`]
}

export function getQuestImg(questId: string | number, position: string) {
  return `${IMG_URI}/sp/quest/assets/${position}/${questId}.png`
}

export function getBossImg(type: string, id: string, size = 'm') {
  return `${IMG_URI}/sp/assets/${type}/${size}/${id}.png`
}

export function getAssetImg(type: string, id: string | number, size = 'm') {
  return `${IMG_URI}/sp/assets/${type}/${size}/${id}.jpg`
}

export function getAssetsItemImg(type: string, id: string, size = 's') {
  return `${IMG_URI}/sp/assets/item/${type}/${size}/${id}.jpg`
}

export function getGachaBanner(key: string) {
  return `${IMG_URI}/sp/banner/gacha/banner_${key}_1.png`
}

export function getArousalIcon(form: number) {
  return `${IMG_URI}/sp/ui/icon/arousal_type/type_${form}.png`
}

export function getAugmentSkillIcon(skillIcon: string) {
  return `${IMG_URI}/sp/ui/icon/augment_skill/${skillIcon}.png`
}

export function getJobIcon(id: string | number) {
  return `${IMG_URI}/sp/ui/icon/job/${id}.png`
}

/** 统计优先展示原角色和实际职业，旧记录缺少身份信息时保留原头像。 */
export function getBattlePlayerIcon(player: Player) {
  if (player.is_npc) {
    if (!player.masterId || player.masterId === VARIABLE_ELEMENT_NPC_MASTER_ID)
      return getAssetImg('npc', player.image_id, 's')
    const styleSuffix = player.image_id.endsWith('_st2') ? '_st2' : ''
    return getAssetImg('npc', `${player.masterId}_01${styleSuffix}`, 's')
  }
  return getAssetImg('leader', player.jobId ? `${player.jobId}_01` : player.image_id, 's')
}

export function getAbilityIcon(id: string) {
  return `${IMG_URI}/sp/ui/icon/ability/m/${id}.png`
}

export function getSkillIcon(weapon: ImageWeapon, skillType: SkillType) {
  const skill = weapon.skill.find(skill => skill.type === skillType)
  return `${IMG_URI}/sp/ui/icon/skill/${skill?.image}.png`
}

export function getSkillLabelIcon(id: string) {
  return `${IMG_URI}/sp/ui/icon/weapon_skill_label/${id}`
}

export function getBonusIcon(id: string) {
  return `${IMG_URI}/sp/ui/icon/bonus/${id}.png`
}

export function getArtifactIcon(id: string) {
  return `${IMG_URI}/sp/artifact/ui/icon/${id}.png`
}

export function getActionIcon(action: ImageAction) {
  if (action.icon?.startsWith('/sp'))
    return `${IMG_URI}${action.icon}`
  if (action.type === 'ability')
    return getAbilityIcon(action.icon!)
  if (action.type === 'fc')
    return getAbilityIcon(`fatal_chain_${action.icon}`)
  if (action.type === 'summon')
    return getAssetImg('summon', action.icon!, 's')
  if (action.type === 'temporary')
    return getAssetsItemImg('temporary', action.icon!, 'm')
  if (action.type === 'coopraid')
    return getAssetsItemImg('coopraid', action.icon!, 's')
  if (action.type === 'event/temporary')
    return getAssetsItemImg('event/temporary', action.icon!, 's')
  if (action.type === 'recovery')
    return getAssetsItemImg('normal', '1')
  if (action.type === 'attack')
    return getAbilityIcon('normal_attack')
  if (action.type === 'party_change')
    return getAbilityIcon('party_change')
}

export function getBuffIcon(buff: Buff, _turn: number) {
  const iconUrl = `${IMG_URI}/sp/ui/icon/status/x64/status_`
  return `${iconUrl}${buff.status.replace(/-/g, '')}.png`
}

export function getStamp(content: string) {
  return `${IMG_URI}/sp/assets/stamp/full//${content}`
}

export function getOfficialUrl(url: string) {
  if (url.startsWith('/sp'))
    return `${IMG_URI}${url}`
  return url
}

export function getGroupIcon(groupNum: number) {
  return `${IMG_URI}/sp/raid/assets/ui_exception/group_gauge/singularity_chain/icon_${groupNum}.png`
}
