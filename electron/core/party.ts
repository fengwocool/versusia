import type { CalculateSetting, DamageInfo, DeckJson, GameLearningAbility } from '@tarou/types/game'
import type { BuildDeck, BuildSummon, BuildWeapon, LocalDeck, LocalJobAbility, LocalNpc, SkillType } from '@tarou/types/party'
import { computed } from 'vue'
import { currentDeckPriority, localDeck, localJobAbility, localLearningAbility, localNpc } from './state'
import { formatNpcImageId } from './utils'

function findLocalDeckIndex(priority: string | number) {
  const key = String(priority)
  return localDeck.value.findIndex(deck => deck.priority === key)
}

export function findLocalDeck(priority: string | number | undefined): LocalDeck | undefined {
  if (priority != null)
    return localDeck.value[findLocalDeckIndex(priority)]
}

/** 编成只保存玩家角色 ID，展示时读取最新角色资料；快照由调用方独立拷贝。 */
export function resolveLocalDeck(deck: LocalDeck | undefined): BuildDeck | undefined {
  if (!deck)
    return
  return {
    ...deck,
    npcs: deck.npcs.map(paramId => localNpc.value.find(npc => npc.paramId === paramId) ?? {
      paramId,
      isAugment: false,
      style: 1,
    }),
  }
}

export const currentDeck = computed(() => resolveLocalDeck(findLocalDeck(currentDeckPriority.value)))

function handleDeckJson(data: DeckJson, { preserveCreateTime = true }: { preserveCreateTime?: boolean } = {}) {
  if (!data)
    return

  const hitIndex = findLocalDeckIndex(data.priority)
  const previous = localDeck.value[hitIndex]
  const damageInfo = Object.keys(data.pc.after_damage_info).length === 0 ? data.pc.damage_info : data.pc.after_damage_info

  const deck: LocalDeck = {
    priority: String(data.priority),
    attr: Number(data.pc.weapons[1].master?.attribute),
    weapons: processWeapon(data),
    summons: processSummon(data),
    leader: processLeader(data, damageInfo),
    learningAbilityList: previous?.learningAbilityList,
    npcs: processNpc(data),
    effects: processEffect(damageInfo),
    enhance: processEnhance(damageInfo),
    createTime: preserveCreateTime && previous ? previous.createTime : Date.now(),
    supporter: previous?.supporter,
  }
  if (hitIndex === -1)
    localDeck.value.push(deck)
  else
    localDeck.value[hitIndex] = deck
  currentDeckPriority.value = deck.priority
}

function handleCalculateSetting(data: CalculateSetting) {
  const hit = findLocalDeck(data?.priority)
  if (hit) {
    hit.supporter = data?.setting?.summon_id && data?.setting?.image_id
      ? {
          summonId: String(data.setting.summon_id),
          imageId: String(data.setting.image_id),
        }
      : undefined
  }
}

function updateDeckJob(priority: string, { masterId, learningAbilities }: { masterId?: string, learningAbilities?: GameLearningAbility[] }) {
  const deck = findLocalDeck(priority)
  if (!deck)
    return
  if (masterId)
    deck.leader.masterId = masterId
  if (Array.isArray(learningAbilities))
    deck.learningAbilityList = learningAbilities.map(({ learning_ability_id, icon }) => ({ learningAbilityId: learning_ability_id, icon }))
}

function mergeLearningAbilities(list: GameLearningAbility[]) {
  for (const { learning_ability_id: learningAbilityId, icon } of list) {
    const known = localLearningAbility.value.find(ability => ability.learningAbilityId === learningAbilityId)
    if (known)
      known.icon = icon
    else
      localLearningAbility.value.push({ learningAbilityId, icon })
  }
}

function changeLearningAbility(priority: string, learningAbilityId: number, equip: boolean) {
  const deck = findLocalDeck(priority)
  if (!deck || !Number.isSafeInteger(learningAbilityId) || learningAbilityId <= 0)
    return

  const list = deck.learningAbilityList ?? []
  const index = list.findIndex(ability => ability.learningAbilityId === learningAbilityId)
  if (equip && index === -1) {
    const known = localLearningAbility.value.find(ability => ability.learningAbilityId === learningAbilityId)
    if (known)
      deck.learningAbilityList = [...list, { ...known }]
  }
  else if (!equip && index !== -1) {
    list.splice(index, 1)
  }
}

function copyLearningAbilitiesToSameJob(priority: string) {
  const source = findLocalDeck(priority)
  if (!source?.leader.masterId || !source.learningAbilityList)
    return

  for (const deck of localDeck.value) {
    if (deck !== source && deck.leader.masterId === source.leader.masterId)
      deck.learningAbilityList = source.learningAbilityList.map(ability => ({ ...ability }))
  }
}

function processWeapon(data: DeckJson) {
  const { weapons } = data.pc

  const createWeapon = (weapon: typeof weapons[number], isMain: boolean): BuildWeapon => {
    return weapon
      ? {
          seriesId: Number(weapon.master?.series_id),
          masterId: Number(weapon.master?.id),
          paramId: Number((weapon.param as any)?.id ?? 0),
          imageId: weapon.param?.image_id ?? '',
          level: weapon.param?.level ?? '',
          skillLevel: (weapon.param as any)?.skill_level ?? (weapon.param as any)?.skillLevel ?? '',
          arousalForm: weapon.param?.arousal.form ?? 0,
          augmentSkill: weapon.param?.odiant.is_odiant_weapon ? weapon.param.augment_skill_icon_image[0] : undefined,
          skill: [1, 2, 3].map((num) => {
            const skillType = `skill${num}` as SkillType
            const skill = weapon[skillType]
            return skill
              ? {
                  type: skillType,
                  description: skill.description,
                  image: skill.image,
                }
              : null
          }).filter(s => s !== null),
          isMain,
        }
      : { seriesId: 0, masterId: 0, imageId: '', level: '', arousalForm: 0, skill: [], isMain }
  }

  return Array.from({ length: 13 }, (_, i) => i + 1).map(i => createWeapon(weapons[i], i === 1))
}

function processSummon(data: DeckJson) {
  const { summons, sub_summons, quick_user_summon_id } = data.pc
  const quickSummonId = Number(quick_user_summon_id)

  const createSummon = (summon: typeof summons[number], isMain: boolean, slotType: 'main' | 'sub' | 'assist'): BuildSummon => {
    const raw = summon as any
    const master = raw?.master || {}
    const skill = raw?.skill || null
    const subSkill = raw?.sub_skill || null
    return {
      paramId: Number(summon.param?.id ?? 0),
      masterId: Number(summon.master?.id ?? 0),
      rarity: Number(summon.master?.rarity ?? 0),
      imageId: summon.param?.image_id ?? '',
      attribute: master.attribute ?? null,
      skillName: String(skill?.name ?? ''),
      skillComment: String(skill?.comment ?? ''),
      subSkillName: String(subSkill?.name ?? ''),
      subSkillComment: String(subSkill?.comment ?? ''),
      isMain,
      slotType,
      isQuick: quickSummonId === Number(summon.param?.id),
    } as BuildSummon
  }

  return [
    createSummon(summons[1], true, 'main'),
    ...[2, 3, 4, 5].map(i => createSummon(summons[i], false, 'sub')),
    ...[1, 2].map(i => createSummon(sub_summons[i], false, 'assist')),
  ]
}

type LocalJobAbilityUpdate = Omit<LocalJobAbility, 'fa'> & { fa?: boolean }

/** 技能按 actionId 合并，列表未提供 FA 时保留已知设置；普通技能不继承职业标记。 */
function mergeLocalJobAbility(update: LocalJobAbilityUpdate) {
  const previous = localJobAbility.value.find(ability => ability.actionId === update.actionId)
  const ability: LocalJobAbility = { ...update, fa: update.fa ?? previous?.fa ?? false }

  if (ability.jobMasterId !== undefined) {
    localJobAbility.value = localJobAbility.value.filter(item =>
      item.jobMasterId !== ability.jobMasterId || item.actionId === ability.actionId,
    )
  }
  const index = localJobAbility.value.findIndex(item => item.actionId === ability.actionId)
  if (index === -1)
    localJobAbility.value.push(ability)
  else
    localJobAbility.value[index] = ability
}

function processLeader(data: DeckJson, damageInfo: DamageInfo) {
  const { job, param } = data.pc
  const jobFirstAbility = localJobAbility.value.find(a => a.jobMasterId === Number(job.master.id))

  const leaderAbilityList: (LocalJobAbility | null)[] = []

  leaderAbilityList[0] = jobFirstAbility ? { ...jobFirstAbility } : null
  data.pc.set_action.forEach((ab) => {
    if (!ab.set_action_id)
      return
    const hitAb = localJobAbility.value.find(a => a.actionId === ab.set_action_id)
    leaderAbilityList.push({
      name: ab.name,
      actionId: ab.set_action_id,
      description: String((ab as any).description ?? (ab as any).desc ?? (ab as any).comment ?? hitAb?.description ?? ''),
      cooldown: (ab as any).cool_time ?? (ab as any).cooldown ?? (hitAb as any)?.cooldown ?? '',
      iconId: hitAb?.iconId ?? '',
      iconType: hitAb?.iconType ?? '',
      fa: hitAb?.fa ?? false,
    })
  })

  return {
    masterId: job.master.id,
    jobName: job.master.name || '',
    imageId: param.image,
    familiarId: data.pc.familiar_id,
    normalDamage: damageInfo.assumed_normal_damage,
    advantageDamage: damageInfo.assumed_advantage_damage,
    ability: leaderAbilityList,
  }
}

export type LocalNpcUpdate = Pick<LocalNpc, 'paramId'> & Partial<LocalNpc> & { name?: string }

/** 按玩家角色合并资料；确认身份后舍弃其他玩家的同角色记录。 */
function mergeLocalNpc(update: LocalNpcUpdate) {
  if (!Number.isSafeInteger(update.paramId) || update.paramId <= 0
    || (update.masterId !== undefined && (!Number.isSafeInteger(update.masterId) || update.masterId <= 0))) {
    return
  }

  const previous = localNpc.value.find(npc => npc.paramId === update.paramId)
  const fields = Object.fromEntries(Object.entries(update).filter(([, value]) => value !== undefined)) as LocalNpcUpdate
  const { isAugment = previous?.isAugment, style = previous?.style } = fields
  if (typeof isAugment !== 'boolean' || style === undefined || !Number.isFinite(style))
    return

  if (fields.masterId !== undefined && fields.masterId !== previous?.masterId)
    localNpc.value = localNpc.value.filter(item => item.paramId === fields.paramId || item.masterId !== fields.masterId)
  if (previous)
    Object.assign(previous, fields)
  else
    localNpc.value.push({ ...fields, isAugment, style })
}

function extractNpcName(master: any, param?: any): string | undefined {
  for (const value of [master?.name, param?.name]) {
    if (typeof value === 'string' && value.trim())
      return value.trim()
    if (value && typeof value === 'object') {
      const text = value.ja || value.name || value.en || value.zh || value.cn
      if (typeof text === 'string' && text.trim())
        return text.trim()
    }
  }
  return undefined
}

function processNpc(data: DeckJson) {
  const paramIds: number[] = []
  for (let i = 1; i <= 8; i++) {
    const npc = data.npc[i]
    if (npc?.param) {
      const paramId = Number(npc.param.id)
      const name = extractNpcName(npc.master, npc.param)
      mergeLocalNpc({
        paramId,
        ...(name ? { name } : {}),
        deckImageId: formatNpcImageId(npc.param.image_id_3),
        attribute: npc.master.attribute,
        isAugment: npc.param.has_npcaugment_constant,
        style: Number(npc.param.style),
        arousalForm: npc.param.npc_arousal_form,
      })
      paramIds.push(paramId)
    }
  }
  return paramIds
}

function processEffect(damageInfo: DamageInfo) {
  return damageInfo.effect_value_info.map(e => ({ iconImg: e.icon_img, isMax: e.is_max, value: e.value }))
}

function processEnhance(damageInfo: DamageInfo) {
  return {
    enhance: damageInfo.weapon_skill_enhance_param.weapon_skill_enhance,
    enhanceMagna: damageInfo.weapon_skill_enhance_param.weapon_skill_enhance_magna,
    enhanceEvil: damageInfo.weapon_skill_enhance_param.weapon_skill_enhance_evil,
  }
}

function handleSupporterInfo(responseData: any) {
  const decksInfo = responseData.option?.auto_select?.decks_info
  if (!decksInfo?.supporter)
    return
  const priority = String(decksInfo.last_used_group_priority) + String(decksInfo.last_used_deck_priority)
  const deck = findLocalDeck(priority)
  if (deck) {
    deck.supporter = {
      imageId: String(decksInfo.supporter.summon_image_id),
      summonId: String(decksInfo.supporter.summon_id),
    }
  }
}

export const party = {
  handleDeckJson,
  handleCalculateSetting,
  handleSupporterInfo,
  updateDeckJob,
  mergeLocalJobAbility,
  mergeLocalNpc,
  mergeLearningAbilities,
  changeLearningAbility,
  copyLearningAbilitiesToSameJob,
}
