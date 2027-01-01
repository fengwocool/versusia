<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import HoverTip from './HoverTip.vue'
import { abilityIcon, assetImg, augmentSkillIcon, cachedAssetUrl, hideBroken, jobIcon, officialUrl, skillLabelIcon, weaponSkillIcon } from '../gameAssets'
import { getGbfSkillColor, getGbfSkillInfo, getGbfSummonInfo, getGbfWeaponInfo, translateEffectIcon, translateGbfEntity, translateGbfText } from '../i18n/gbfZh'
import { formatNumber } from '../utils'
import { WEAPON_META } from '../i18n/wiki/weapons-meta.js'
import { SUMMON_META } from '../i18n/wiki/summons-meta.js'
import { SUMMON_SERIES } from '../i18n/wiki/summon-series.js'

const props = defineProps({
  state: { type: Object, required: true },
})

// 自定义配装功能暂时隐藏，保留代码与已保存数据结构，等待后续新方案再启用。
const CUSTOM_LOADOUT_ENABLED = false

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})

const language = computed(() => ['zh', 'en'].includes(props.state.dataLanguage) ? props.state.dataLanguage : 'zh')
const t = value => translateGbfText(value, language.value)
const party = computed(() => coreView.value?.party || { decks: [], currentPriority: '' })
const decks = computed(() => party.value.decks || [])
const selectedPriority = ref('')

watch(decks, (list) => {
  if (!list.length) {
    selectedPriority.value = ''
    return
  }
  const current = party.value.currentPriority
  if (current && list.some(deck => deck.priority === current)) {
    selectedPriority.value = current
    return
  }
  if (!list.some(deck => deck.priority === selectedPriority.value))
    selectedPriority.value = list[0].priority
}, { immediate: true })

watch(() => party.value.currentPriority, (current) => {
  if (current && decks.value.some(deck => deck.priority === current))
    selectedPriority.value = current
})

const deck = computed(() => decks.value.find(item => item.priority === selectedPriority.value) || decks.value[0] || null)
const leader = computed(() => deck.value?.leader || null)
const leaderAbilities = computed(() => (leader.value?.ability || []).filter(Boolean))
const npcs = computed(() => deck.value?.npcs || [])
const frontNpcs = computed(() => Array.from({ length: 3 }, (_, index) => npcs.value[index] || null))
const backNpcs = computed(() => Array.from({ length: 2 }, (_, index) => npcs.value[index + 3] || null))
const npcGroups = computed(() => [
  { key: 'front', title: '前排角色', count: 3, offset: 0, list: frontNpcs.value },
  { key: 'back', title: '后排角色', count: 2, offset: 3, list: backNpcs.value },
])
const customLoadouts = ref({})
const activeLoadout = computed(() => {
  const priority = deck.value?.priority
  return priority && customLoadouts.value?.[priority] ? customLoadouts.value[priority] : null
})
const hasCustomWeapons = computed(() => Array.isArray(activeLoadout.value?.weapons))
const hasCustomSummons = computed(() => Boolean(activeLoadout.value?.summons))
const weaponEditMode = ref(false)
const summonEditMode = ref(false)
const customWeaponEntries = computed(() => {
  if (!CUSTOM_LOADOUT_ENABLED)
    return null
  if (weaponEditMode.value)
    return normalizeWeaponDraft(weaponDraft.value)
  if (hasCustomWeapons.value)
    return normalizeWeaponDraft(activeLoadout.value.weapons)
  return null
})
const customSummonEntries = computed(() => {
  if (!CUSTOM_LOADOUT_ENABLED)
    return null
  if (summonEditMode.value)
    return normalizeSummonDraft(summonDraft.value)
  if (hasCustomSummons.value)
    return normalizeSummonDraft(activeLoadout.value.summons)
  return null
})

function normalizeWeaponDraftEntry(value) {
  if (!value)
    return null
  const rawId = typeof value === 'object' ? value.id : value
  const id = Number(rawId)
  if (!Number.isSafeInteger(id) || id <= 0)
    return null
  const rawLevel = typeof value === 'object' ? Number(value.skillLevel) : NaN
  return { id, skillLevel: Number.isFinite(rawLevel) ? Math.max(1, Math.min(20, Math.round(rawLevel))) : 15 }
}

function normalizeWeaponDraft(list) {
  return Array.from({ length: 10 }, (_, index) => normalizeWeaponDraftEntry(Array.isArray(list) ? list[index] : null))
}

function normalizeSummonDraft(value) {
  const raw = value && typeof value === 'object' ? value : {}
  const readId = (entry) => {
    const id = Number(entry)
    return Number.isSafeInteger(id) && id > 0 ? id : null
  }
  return {
    main: readId(raw.main),
    sub: Array.from({ length: 4 }, (_, index) => readId(Array.isArray(raw.sub) ? raw.sub[index] : null)),
    assist: Array.from({ length: 2 }, (_, index) => readId(Array.isArray(raw.assist) ? raw.assist[index] : null)),
    supporter: readId(raw.supporter),
  }
}

function weaponMetaName(id) {
  return WEAPON_META[String(id)]?.name || `武器 ${id}`
}

function summonMetaName(id) {
  return SUMMON_META[String(id)]?.name || translateGbfEntity('summon', id, language.value) || `召唤石 ${id}`
}

function wikiWeaponSkillDescription(weaponId, skillName) {
  const wiki = getGbfWeaponInfo(weaponId, language.value)
  const hit = (wiki?.skills || []).find(skill => skill.name === skillName || (skill.name && skillName && (skill.name.includes(skillName) || skillName.includes(skill.name))))
  return hit?.description || ''
}

function buildCustomWeapon(entry, isMain) {
  const normalized = normalizeWeaponDraftEntry(entry)
  if (!normalized)
    return null
  const meta = WEAPON_META[String(normalized.id)]
  const wiki = getGbfWeaponInfo(normalized.id, language.value)
  const skills = (Array.isArray(meta?.skills) ? meta.skills : []).map((skill) => {
    const name = String(skill?.n || '武器技能')
    const description = wikiWeaponSkillDescription(normalized.id, name)
    return {
      type: 'skill',
      image: '',
      fallback: name.slice(0, 1),
      name,
      title: description ? `${name}\n${description}` : name,
    }
  })
  return {
    masterId: normalized.id,
    imageId: String(normalized.id),
    isMain,
    custom: true,
    level: '',
    skillLevel: normalized.skillLevel,
    skill: skills,
    name: wiki?.name || meta?.name || weaponMetaName(normalized.id),
  }
}

function buildCustomSummon(id, slotType) {
  const numeric = Number(id)
  if (!Number.isSafeInteger(numeric) || numeric <= 0)
    return null
  return {
    masterId: numeric,
    id: numeric,
    summonId: numeric,
    imageId: String(numeric),
    slotType,
    isMain: slotType === 'main',
    isQuick: false,
    custom: true,
  }
}

function summonIdOf(summon) {
  if (!summon)
    return null
  const id = Number(summon.masterId || summon.id || summon.summonId)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

const mainWeapon = computed(() => {
  const entries = customWeaponEntries.value
  if (entries)
    return buildCustomWeapon(entries[0], true)
  return (deck.value?.weapons || []).find(weapon => weapon.isMain) || null
})
const subWeaponSlots = computed(() => {
  const entries = customWeaponEntries.value
  if (entries)
    return Array.from({ length: 9 }, (_, index) => buildCustomWeapon(entries[index + 1], false))
  const list = (deck.value?.weapons || []).filter(weapon => !weapon.isMain && weapon.imageId)
  const total = Math.max(9, list.length)
  return Array.from({ length: total }, (_, index) => list[index] || null)
})
const weaponCount = computed(() => [
  mainWeapon.value,
  ...subWeaponSlots.value,
].filter(weapon => weapon?.imageId).length)
const weaponTotal = computed(() => customWeaponEntries.value ? 10 : ((mainWeapon.value ? 1 : 0) + subWeaponSlots.value.length))
const summonList = computed(() => deck.value?.summons || [])
const mainSummon = computed(() => {
  const entries = customSummonEntries.value
  if (entries)
    return buildCustomSummon(entries.main, 'main')
  return summonList.value.find(summon => summon.slotType === 'main') || summonList.value.find(summon => summon.isMain) || null
})
const subSummonSlots = computed(() => {
  const entries = customSummonEntries.value
  if (entries)
    return Array.from({ length: 4 }, (_, index) => buildCustomSummon(entries.sub?.[index], 'sub'))
  const list = summonList.value.filter(summon => summon !== mainSummon.value && summon.slotType === 'sub' && summon.imageId)
  return Array.from({ length: 4 }, (_, index) => list[index] || null)
})
const assistSummonSlots = computed(() => {
  const entries = customSummonEntries.value
  if (entries)
    return Array.from({ length: 2 }, (_, index) => buildCustomSummon(entries.assist?.[index], 'assist'))
  const list = summonList.value.filter(summon => summon.slotType === 'assist' && summon.imageId)
  return Array.from({ length: 2 }, (_, index) => list[index] || null)
})
const summonCount = computed(() => {
  const entries = customSummonEntries.value
  if (entries) {
    return (entries.main ? 1 : 0)
      + (Array.isArray(entries.sub) ? entries.sub.filter(Boolean).length : 0)
      + (Array.isArray(entries.assist) ? entries.assist.filter(Boolean).length : 0)
  }
  return summonList.value.filter(summon => summon.imageId).length
})
const supporter = computed(() => {
  const entries = customSummonEntries.value
  if (entries)
    return buildCustomSummon(entries.supporter, 'supporter')
  return deck.value?.supporter || null
})
function summonDetailContent(item) {
  const blocks = []
  if (item.subSkillName) {
    blocks.push(`辅助技能：${t(item.subSkillName)}${item.subSkillComment ? `\n${t(item.subSkillComment)}` : ''}`)
  }
  if (item.skillName) {
    blocks.push(`召唤技能：${t(item.skillName)}${item.skillComment ? `\n${t(item.skillComment)}` : ''}`)
  }
  return blocks.join('\n\n')
}

const effects = computed(() => deck.value?.effects || [])
const enhance = computed(() => deck.value?.enhance || null)

function parseMaxPercent(text) {
  const values = [...String(text || '').matchAll(/(\d+(?:\.\d+)?)\s*[%％]/g)]
    .map(match => Number(match[1]))
    .filter(Number.isFinite)
  return values.length ? Math.max(...values) : 0
}

function customSummonSlotList(entries) {
  if (!entries)
    return []
  const list = []
  if (entries.main)
    list.push({ id: entries.main, slotType: 'main', label: '主召' })
  entries.sub.forEach((id, index) => {
    if (id)
      list.push({ id, slotType: 'sub', label: `副召${index + 1}` })
  })
  entries.assist.forEach((id, index) => {
    if (id)
      list.push({ id, slotType: 'assist', label: `辅助${index + 1}` })
  })
  if (entries.supporter)
    list.push({ id: entries.supporter, slotType: 'supporter', label: '好友' })
  return list
}

function summonAuraData(entries) {
  const totals = { main: 0, sub: 0, assist: 0, supporter: 0 }
  if (!entries)
    return { ...totals, total: 0, details: [] }
  const details = []
  for (const slot of customSummonSlotList(entries)) {
    const info = getGbfSummonInfo(slot.id, language.value)
    const description = slot.slotType === 'main'
      ? (info?.mainProtectionDescription || info?.protectionDescription || info?.subProtectionDescription || '')
      : (info?.subProtectionDescription || info?.protectionDescription || '')
    const percent = parseMaxPercent(description)
    totals[slot.slotType] += percent
    details.push({
      ...slot,
      name: summonMetaName(slot.id),
      protectionName: info?.protectionName || summonMetaName(slot.id),
      description,
      percent,
      activeName: info?.activeName || '',
      activeDescription: info?.activeDescription || '',
    })
  }
  return { ...totals, total: totals.main + totals.sub + totals.assist + totals.supporter, details }
}

function formatPercentNumber(value) {
  const rounded = Math.round((Number(value) || 0) * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : String(rounded)
}

function pickSkillTableValue(entries, level) {
  if (!entries?.length)
    return 0
  if (level <= entries[0].lv)
    return entries[0].val
  for (let index = 1; index < entries.length; index++) {
    if (level <= entries[index].lv) {
      const previous = entries[index - 1]
      const current = entries[index]
      const span = current.lv - previous.lv
      if (!span)
        return current.val
      const ratio = (level - previous.lv) / span
      return previous.val + (current.val - previous.val) * ratio
    }
  }
  return entries[entries.length - 1].val
}

function parsePercentEffectsFromDescription(description, level) {
  let text = String(description || '')
  const altCut = text.lastIndexOf('▼')
  if (altCut !== -1)
    text = text.slice(altCut + 1)
  const results = []
  const re = /([（(])\s*(SLv\s*\d+[^）)]*)[）)]/g
  let previousEnd = 0
  let match
  while ((match = re.exec(text))) {
    const table = match[2]
    if (!/[%％]/.test(table)) {
      previousEnd = re.lastIndex
      continue
    }
    let context = text.slice(previousEnd, match.index)
    previousEnd = re.lastIndex
    context = (context.split(/[▼。\n]/).pop() || context).trim()
    const entries = [...table.matchAll(/SLv\s*(\d+)\s*([0-9]+(?:\.[0-9]+)?)\s*[%％]/gi)]
      .map(item => ({ lv: Number(item[1]), val: Number(item[2]) }))
      .filter(item => Number.isFinite(item.lv) && Number.isFinite(item.val))
    if (!entries.length)
      continue
    results.push({ context, value: pickSkillTableValue(entries, level) })
  }
  return results
}

function effectIconKeyFromText(text) {
  const value = String(text || '')
  if (/奥义.*上限|奥义伤害上限/.test(value)) return 'ougi_cap'
  if (/奥义伤害/.test(value)) return 'ougi_dmg'
  if (/技能伤害上限/.test(value)) return 'skill_dmg_cap'
  if (/技能伤害/.test(value)) return 'ability_dmg'
  if (/普通攻击伤害上限/.test(value)) return 'na_dmg_cap'
  if (/暴击/.test(value)) return 'crit'
  if (/二连|DA/.test(value)) return 'da_rate'
  if (/三连|TA/.test(value)) return 'ta_rate'
  if (/背水/.test(value)) return 'enmity'
  if (/浑身/.test(value)) return 'stamina_01'
  if (/属性伤害增幅/.test(value)) return 'elem_amplify'
  if (/属性攻击|属性攻刃/.test(value)) return 'e_atk'
  if (/方阵|方陣/.test(value) && /攻刃|攻击力/.test(value)) return 'might_02'
  if (/EX/.test(value) && /攻刃|攻击力/.test(value)) return 'might_03'
  if (/攻击力|攻刃/.test(value)) return 'might_01'
  if (/HP|生命/.test(value)) return 'hp'
  if (/伤害上限/.test(value)) return 'na_dmg_cap'
  if (/防御/.test(value)) return 'def'
  if (/回复/.test(value)) return 'heal'
  if (/弱体耐性/.test(value)) return 'debuff_resist'
  if (/弱体成功率/.test(value)) return 'debuff_success'
  return 'might_01'
}

const EFFECT_ICON_FILES = {
  might_01: '01_icon_might_01.png',
  might_02: '01_icon_might_02.png',
  might_03: '01_icon_might_03.png',
  hp: '03_icon_hp.png',
  stamina_01: '01_icon_stamina_01.png',
  enmity: '01_icon_enmity_01.png',
  da_rate: '01_icon_da_rate.png',
  ta_rate: '01_icon_ta_rate.png',
  crit: '01_icon_critical.png',
  e_atk: '01_icon_e_atk_01.png',
  elem_amplify: '04_icon_elem_amplify.png',
  na_dmg_cap: '04_icon_na_dmg_cap.png',
  normal_dmg_amp: '04_icon_normal_dmg_amp.png',
  skill_dmg_cap: '04_icon_skill_dmg_cap.png',
  skill_dmg_supp: '04_icon_skill_dmg_supp.png',
  ougi_dmg: '04_icon_ca_dmg.png',
  ougi_cap: '04_icon_ca_dmg_cap.png',
  ability_dmg: '04_icon_skill_dmg_cap.png',
  def: '05_icon_def.png',
  heal: '05_icon_heal.png',
  heal_cap: '05_icon_heal_cap.png',
  debuff_resist: '02_icon_debuff_res.png',
  debuff_success: '02_icon_debuff_res.png',
}
const EFFECT_FALLBACK_LABELS = {
  ougi_dmg: '奥义伤害',
  ougi_cap: '奥义伤害上限',
  skill_dmg_cap: '技能伤害上限',
  na_dmg_cap: '普通攻击伤害上限',
  ability_dmg: '技能伤害',
  normal_dmg_amp: '普通攻击伤害增幅',
  skill_dmg_supp: '技能伤害增幅',
  debuff_success: '弱体成功率',
}

function effectIconFile(iconKey) {
  return EFFECT_ICON_FILES[iconKey] || EFFECT_ICON_FILES.might_01
}

function effectLabelForIconKey(iconKey) {
  return translateEffectIcon(effectIconFile(iconKey), language.value) || EFFECT_FALLBACK_LABELS[iconKey] || ''
}

function customWeaponPercentBreakdown(entries) {
  const grouped = new Map()
  const enhance = { enhance: 0, enhanceMagna: 0, enhanceEvil: 0 }
  for (const entry of entries || []) {
    if (!entry)
      continue
    const wiki = getGbfWeaponInfo(entry.id, language.value)
    const level = Number(entry.skillLevel) || 15
    for (const skill of wiki?.skills || []) {
      if (skill.type === '奥义')
        continue
      for (const row of parsePercentEffectsFromDescription(skill.description, level)) {
        const iconKey = effectIconKeyFromText(row.context)
        const bucket = /方阵|方陣/.test(row.context)
          ? 'enhanceMagna'
          : (/邪/.test(row.context) ? 'enhanceEvil' : 'enhance')
        enhance[bucket] += row.value
        const old = grouped.get(iconKey)
        if (old) {
          old.value += row.value
          old.details.push(`${skill.name}: ${formatPercentNumber(row.value)}%`)
        }
        else {
          grouped.set(iconKey, {
            iconKey,
            label: effectLabelForIconKey(iconKey),
            value: row.value,
            details: [`${skill.name}: ${formatPercentNumber(row.value)}%`],
          })
        }
      }
    }
  }
  const total = enhance.enhance + enhance.enhanceMagna + enhance.enhanceEvil
  return {
    enhance: { ...enhance, total },
    effects: [...grouped.values()]
      .sort((a, b) => b.value - a.value)
      .map(item => ({
        iconImg: effectIconFile(item.iconKey),
        value: `${formatPercentNumber(item.value)}％`,
        isMax: false,
        title: [`${item.label || '武器技能'}：${formatPercentNumber(item.value)}%`, ...item.details].join('\n'),
      })),
  }
}

const displayEnhance = computed(() => {
  const weaponEntries = customWeaponEntries.value
  const summonEntries = customSummonEntries.value
  if (!weaponEntries && !summonEntries) {
    if (!enhance.value)
      return null
    const enhanceValue = Number(enhance.value.enhance) || 0
    const enhanceMagna = Number(enhance.value.enhanceMagna) || 0
    const enhanceEvil = Number(enhance.value.enhanceEvil) || 0
    const total = enhanceValue + enhanceMagna + enhanceEvil
    return { enhance: enhanceValue, enhanceMagna, enhanceEvil, hasWeaponCustom: false, hasSummonCustom: false, weaponTotal: total, total, summonAura: null }
  }
  let weaponPart
  if (weaponEntries) {
    const breakdown = customWeaponPercentBreakdown(weaponEntries)
    weaponPart = {
      enhance: breakdown.enhance.enhance,
      enhanceMagna: breakdown.enhance.enhanceMagna,
      enhanceEvil: breakdown.enhance.enhanceEvil,
      hasWeaponCustom: true,
      weaponTotal: breakdown.enhance.total,
    }
  }
  else {
    const base = enhance.value || {}
    const enhanceValue = Number(base.enhance) || 0
    const enhanceMagna = Number(base.enhanceMagna) || 0
    const enhanceEvil = Number(base.enhanceEvil) || 0
    weaponPart = {
      enhance: enhanceValue,
      enhanceMagna,
      enhanceEvil,
      hasWeaponCustom: false,
      weaponTotal: enhanceValue + enhanceMagna + enhanceEvil,
    }
  }
  const summonAura = summonEntries ? summonAuraData(summonEntries) : null
  return {
    ...weaponPart,
    hasSummonCustom: Boolean(summonEntries),
    summonAura,
    total: summonAura ? summonAura.total : weaponPart.weaponTotal,
  }
})

const displayEffects = computed(() => {
  const weaponEntries = customWeaponEntries.value
  const summonEntries = customSummonEntries.value
  if (!weaponEntries && !summonEntries)
    return effects.value
  const list = []
  if (weaponEntries)
    list.push(...customWeaponPercentBreakdown(weaponEntries).effects)
  else
    list.push(...effects.value)
  if (summonEntries) {
    const aura = summonAuraData(summonEntries)
    for (const item of aura.details) {
      if (!item.percent)
        continue
      const iconKey = effectIconKeyFromText(item.description || item.protectionName)
      list.push({
        iconImg: effectIconFile(iconKey),
        value: `${formatPercentNumber(item.percent)}％`,
        isMax: false,
        title: [`${item.name} · ${item.label}加护`, `${effectLabelForIconKey(iconKey)}：${formatPercentNumber(item.percent)}%`, item.description].filter(Boolean).join('\n'),
      })
    }
  }
  return list
})

const attributeLabels = { 1: '火', 2: '水', 3: '土', 4: '风', 5: '光', 6: '暗' }
const arousalLabels = { 1: '平衡', 2: '攻击', 3: '防御', 4: '连击' }
const abilityColors = { 1: '#fb7185', 2: '#4ade80', 3: '#facc15', 4: '#60a5fa', 5: '#c084fc' }

function weaponSkillLevel(weapon) {
  if (!weapon)
    return '—'
  const value = weapon.skillLevel
  if (value === undefined || value === null || String(value).trim() === '')
    return '—'
  return String(value)
}

function weaponSkillList(weapon) {
  if (!weapon)
    return []
  const list = (weapon.skill || []).filter(skill => skill?.image || skill?.fallback || skill?.name).map(skill => ({
    image: skill.image || '',
    fallback: skill.fallback || String(skill.name || '技').slice(0, 1),
    augment: false,
    title: translateGbfText(skill.description || '', language.value) || skill.title || '武器技能',
  }))
  if (weapon.augmentSkill)
    list.push({ image: weapon.augmentSkill, augment: true, title: '追加技能' })
  return list
}

function weaponSkillIconSrc(skill) {
  return skill?.augment ? augmentSkillIcon(skill.image) : weaponSkillIcon(skill?.image)
}

function weaponTitle(weapon) {
  if (!weapon)
    return ''
  const wiki = getGbfWeaponInfo(weapon.masterId || weapon.id || weapon.weaponId, language.value)
  const lines = weapon.custom
    ? [`技能等级 SLv.${weaponSkillLevel(weapon)}`]
    : [`Lv.${weapon.level || '—'}`, `技能等级 SLv.${weaponSkillLevel(weapon)}`]
  if (wiki?.name)
    lines.unshift(wiki.name)
  if (wiki?.skills?.length) {
    for (const skill of wiki.skills) {
      lines.push(`${skill.type ? `${skill.type}：` : ''}${skill.name}`)
      if (skill.description)
        lines.push(skill.description)
    }
  }
  else {
    for (const skill of weapon.skill || []) {
      const description = t(skill.description)
      if (description)
        lines.push(description)
    }
  }
  return lines.join('\n')
}

function npcImage(npc) {
  if (!npc)
    return ''
  const id = npc.deckImageId || (npc.masterId ? `${npc.masterId}_01` : '')
  return assetImg('npc', id, 'raid_normal')
}

function npcMasterId(npc) {
  if (!npc)
    return ''
  return String(npc.masterId || String(npc.deckImageId || '').match(/^(\d+)/)?.[1] || '')
}

function npcDisplayName(npc, index) {
  if (!npc)
    return '待识别'
  const entityName = translateGbfEntity('char', npcMasterId(npc), language.value)
  if (entityName)
    return entityName
  return npc.name ? t(npc.name) : `角色 ${index + 1}`
}

function abilityDescription(ability) {
  if (!ability)
    return ''
  const manual = getGbfSkillInfo(ability.name, language.value)
  if (manual.description)
    return t(manual.description)
  if (ability.description)
    return t(ability.description)
  return ''
}

function abilityCooldown(ability) {
  if (!ability)
    return ''
  const manual = getGbfSkillInfo(ability.name, language.value)
  if (ability.cooldown !== undefined && ability.cooldown !== null && String(ability.cooldown).trim() !== '')
    return `冷却 ${t(String(ability.cooldown))}`
  return manual.cooldown ? `冷却 ${manual.cooldown}` : ''
}

function summonDisplayName(summon) {
  if (!summon)
    return ''
  return translateGbfEntity('summon', summon.masterId || summon.id || summon.summonId, language.value)
}

const npcSkillCards = computed(() => {
  return npcs.value.slice(0, 5).map((npc, index) => ({
    key: npc?.paramId || index,
    name: npc ? npcDisplayName(npc, index) : `角色 ${index + 1}`,
    role: index < 3 ? '前排' : '后排',
    abilities: (npc?.ability || [])
      .map((ability) => ({
        name: ability?.name ? t(ability.name) : '',
        description: abilityDescription(ability),
        cooldown: abilityCooldown(ability),
        color: getGbfSkillColor(ability),
      }))
      .filter((ability) => ability.name || ability.description),
  }))
})

const summonDetails = computed(() => {
  const roleOf = { main: '主召唤石', sub: '副召唤石', assist: '辅助召唤石', supporter: '好友召唤石' }
  const items = []
  const push = (summon, fallbackRole) => {
    if (!summon)
      return
    const role = roleOf[summon.slotType] || fallbackRole
    const wiki = getGbfSummonInfo(summon.masterId || summon.id || summon.summonId, language.value)
    const protectionDescription = role === '主召唤石'
      ? (wiki?.mainProtectionDescription || wiki?.subProtectionDescription)
      : (wiki?.subProtectionDescription || wiki?.mainProtectionDescription)
    items.push({
      key: `${summon.masterId || summon.id || summon.summonId || fallbackRole}-${items.length}`,
      role,
      name: summonDisplayName(summon),
      skillName: wiki?.protectionName || summon.skillName || '',
      skillComment: protectionDescription || summon.skillComment || '',
      subSkillName: summon.subSkillName || '',
      subSkillComment: summon.subSkillComment || '',
    })
  }
  push(mainSummon.value, '主召唤石')
  for (const summon of subSummonSlots.value)
    push(summon, '副召唤石')
  for (const summon of assistSummonSlots.value)
    push(summon, '辅助召唤石')
  if (supporter.value)
    push(supporter.value, '好友召唤石')
  return items
})

function refresh() {
  refreshCoreView?.()
}

const weaponTypeLabels = { 1: '剑', 2: '短剑', 3: '枪', 4: '斧', 5: '杖', 6: '铳', 7: '拳', 8: '弓', 9: '琴', 10: '刀', 99: '其他' }
const weaponSeriesOptions = [
  { id: 5, label: '天司武器' }, { id: 11, label: '限定系列' }, { id: 42, label: '终末神器' }, { id: 45, label: '破坏之标' },
  { id: 2, label: '六龙武器' }, { id: 40, label: '六龙武器·起源' }, { id: 20, label: '新世界基石' }, { id: 19, label: '星幽武器' },
  { id: 12, label: '欧米茄武器' }, { id: 9, label: '巴哈姆特武器' }, { id: 33, label: '玛格纳系列' }, { id: 6, label: '王权系列' },
  { id: 23, label: '玛格纳重生系列' }, { id: 14, label: '禁祸武器' }, { id: 39, label: '玛丽斯系列' }, { id: 17, label: '危恐系列' },
  { id: 34, label: '九柱神系列' }, { id: 36, label: '先祖系列' }, { id: 46, label: '复兴武器' }, { id: 30, label: '天星器' },
  { id: 16, label: '极星器' }, { id: 8, label: '六道武器' }, { id: 44, label: '六道神器' }, { id: 18, label: '四象武器' },
  { id: 35, label: '勇气武器' }, { id: 32, label: '超凡系列' }, { id: 37, label: '辉耀系列' }, { id: 66, label: '复古系列（经典）' },
  { id: 7, label: '英雄武器' }, { id: 43, label: '蔷薇系列' }, { id: 21, label: '宇宙系列' }, { id: 10, label: '虚无神器' },
  { id: 15, label: '星晶兽系列' }, { id: 29, label: '远古·星晶兽系列' }, { id: 13, label: '史诗武器' }, { id: 3, label: '星士系列' },
  { id: 31, label: '远古·塞菲拉武器' }, { id: 4, label: '世界系列' }, { id: 26, label: '强化素材' }, { id: 41, label: '复制品' },
  { id: 28, label: '腐朽武器' }, { id: 22, label: '依代' }, { id: 1, label: '十天光辉' }, { id: 27, label: '碧武（奥义）' },
  { id: 24, label: '联动' }, { id: 47, label: '其他' },
]
const weaponSeriesMetaById = Object.fromEntries(weaponSeriesOptions.map(item => [item.id, item.label]))

function weaponSeriesNames(meta) {
  return (Array.isArray(meta?.categories) ? meta.categories : [])
    .map(id => weaponSeriesMetaById[Number(id)] || `系列 ${id}`)
    .filter(Boolean)
}
const weaponPickerOpen = ref(false)
const weaponPickerSearch = ref('')
const weaponPickerElement = ref('')
const weaponPickerSeries = ref('')
const weaponPickerType = ref('')
const weaponPickerLimit = ref(80)
const weaponPickerSkillLevel = ref(15)
const editorOpen = ref(false)
const editorMode = ref('summons')
const editorSearch = ref('')
const editorElement = ref('')
const editorCatalogLimit = ref(80)
const editorMessage = ref('')
const activeWeaponSlot = ref(0)
const activeSummonSlot = ref('main')
const weaponDraft = ref(normalizeWeaponDraft(null))
const summonDraft = ref(normalizeSummonDraft(null))

const summonEditorSlots = computed(() => [
  { key: 'main', label: '主召唤石' },
  ...Array.from({ length: 4 }, (_, index) => ({ key: `sub-${index}`, label: `副召唤石 ${index + 1}` })),
  ...Array.from({ length: 2 }, (_, index) => ({ key: `assist-${index}`, label: `辅助召唤石 ${index + 1}` })),
  { key: 'supporter', label: '好友召唤石' },
])

const activeWeaponDraft = computed(() => normalizeWeaponDraftEntry(weaponDraft.value[activeWeaponSlot.value]))
const activeWeaponSlotLabel = computed(() => activeWeaponSlot.value === 0 ? '主手武器' : `副手武器 ${activeWeaponSlot.value}`)
const activeSummonSlotLabel = computed(() => summonEditorSlots.value.find(slot => slot.key === activeSummonSlot.value)?.label || '召唤石槽位')

const weaponPickerCatalogAll = computed(() => Object.entries(WEAPON_META)
  .filter(([, meta]) => Number(meta?.rarity) === 4)
  .map(([id, meta]) => ({
    id: Number(id),
    name: String(meta?.name || `武器 ${id}`),
    element: Number(meta?.element) || 0,
    type: Number(meta?.type) || 0,
    categories: Array.isArray(meta?.categories) ? meta.categories.map(Number) : [],
  }))
  .sort((a, b) => a.id - b.id))

const weaponPickerCatalogFiltered = computed(() => {
  const keyword = weaponPickerSearch.value.trim().toLowerCase()
  const series = weaponPickerSeries.value ? Number(weaponPickerSeries.value) : 0
  return weaponPickerCatalogAll.value.filter((item) => {
    if (keyword && !item.name.toLowerCase().includes(keyword) && !String(item.id).includes(keyword))
      return false
    if (weaponPickerElement.value && String(item.element) !== weaponPickerElement.value)
      return false
    if (weaponPickerType.value && String(item.type) !== weaponPickerType.value)
      return false
    if (series && !item.categories.includes(series))
      return false
    return true
  })
})

const weaponPickerVisibleCatalog = computed(() => weaponPickerCatalogFiltered.value.slice(0, weaponPickerLimit.value))

watch([weaponPickerSearch, weaponPickerElement, weaponPickerSeries, weaponPickerType], () => {
  weaponPickerLimit.value = 80
})

function startWeaponEditing() {
  if (!CUSTOM_LOADOUT_ENABLED || !deck.value)
    return
  weaponDraft.value = currentLoadoutDraft('weapons')
  weaponEditMode.value = true
  weaponPickerOpen.value = false
}

function openWeaponPicker(slotIndex) {
  if (!CUSTOM_LOADOUT_ENABLED || !weaponEditMode.value)
    return
  activeWeaponSlot.value = slotIndex
  const current = normalizeWeaponDraftEntry(weaponDraft.value[slotIndex])
  weaponPickerSkillLevel.value = current?.skillLevel ?? 15
  weaponPickerSearch.value = ''
  weaponPickerElement.value = ''
  weaponPickerSeries.value = ''
  weaponPickerType.value = ''
  weaponPickerLimit.value = 80
  weaponPickerOpen.value = true
}

function updatePickerSkillLevel(event) {
  weaponPickerSkillLevel.value = Math.max(1, Math.min(20, Math.round(Number(event?.target?.value) || 15)))
}

function pickWeaponForSlot(item) {
  if (!item)
    return
  const next = [...weaponDraft.value]
  const previous = normalizeWeaponDraftEntry(next[activeWeaponSlot.value])
  const skillLevel = Math.max(1, Math.min(20, Math.round(Number(weaponPickerSkillLevel.value) || previous?.skillLevel || 15)))
  next[activeWeaponSlot.value] = { id: item.id, skillLevel }
  weaponDraft.value = next
  weaponPickerOpen.value = false
}

function clearPickerSlot() {
  weaponDraft.value = weaponDraft.value.map((entry, index) => index === activeWeaponSlot.value ? null : entry)
  weaponPickerOpen.value = false
}

async function saveWeaponEditing() {
  const priority = String(deck.value?.priority || '')
  if (!priority)
    return
  const next = { ...customLoadouts.value }
  const entry = { ...(next[priority] || {}) }
  entry.weapons = normalizeWeaponDraft(weaponDraft.value).map(item => item ? { id: item.id, skillLevel: item.skillLevel } : null)
  next[priority] = entry
  try {
    const result = await window.tarou?.savePartyLoadouts?.(next)
    if (result?.ok) {
      customLoadouts.value = result.loadouts || next
      weaponEditMode.value = false
      weaponPickerOpen.value = false
    }
  }
  catch {}
}

function cancelWeaponEditing() {
  weaponEditMode.value = false
  weaponPickerOpen.value = false
  weaponDraft.value = normalizeWeaponDraft(null)
}

const summonPickerOpen = ref(false)
const summonPickerSearch = ref('')
const summonPickerElement = ref('')
const summonPickerSeries = ref('')
const summonPickerLimit = ref(80)
const summonSeriesLabels = {
  providence: '神意系列',
  genesis: '创世系列',
  omega: '玛格纳系列',
  optimus: '欧普提玛斯系列',
  'demi-optimus': '欧普提玛斯·分裂',
  odious: '禁祸系列',
  archangel: '天司系列',
  arcarum: '阿卡姆系列',
  epic: '史诗系列',
  carbuncle: '宝石兽系列',
  dynamis: '迪纳米斯系列',
  upgrader: '强化素材',
  cryptid: 'UMA系列',
  'six-dragons': '六龙系列',
  bellum: '贝尔姆系列',
  crest: '纹章系列',
  robur: '罗布尔系列',
  acies: '阿基埃斯系列',
  summer: '泳装',
  yukata: '浴衣',
  holiday: '圣诞',
  collab: '联动',
}
const summonSeriesOptions = Object.entries(summonSeriesLabels).map(([id, label]) => ({ id, label }))

function summonSeriesLabelFor(id) {
  const series = SUMMON_SERIES[String(id)] || ''
  return summonSeriesLabels[series] || series || ''
}

const summonPickerCatalogAll = computed(() => Object.entries(SUMMON_META)
  .filter(([, meta]) => Number(meta?.rarity) === 4)
  .map(([id, meta]) => ({
    id: Number(id),
    name: String(meta?.name || `召唤石 ${id}`),
    element: Number(meta?.element) || 0,
    source: Number(meta?.source) || 0,
    series: SUMMON_SERIES[String(id)] || '',
  }))
  .sort((a, b) => a.id - b.id))

const summonPickerCatalogFiltered = computed(() => {
  const keyword = summonPickerSearch.value.trim().toLowerCase()
  return summonPickerCatalogAll.value.filter((item) => {
    if (keyword && !item.name.toLowerCase().includes(keyword) && !String(item.id).includes(keyword))
      return false
    if (summonPickerElement.value && String(item.element) !== summonPickerElement.value)
      return false
    if (summonPickerSeries.value && item.series !== summonPickerSeries.value)
      return false
    return true
  })
})

const summonPickerVisibleCatalog = computed(() => summonPickerCatalogFiltered.value.slice(0, summonPickerLimit.value))

watch([summonPickerSearch, summonPickerElement, summonPickerSeries], () => {
  summonPickerLimit.value = 80
})

function startSummonEditing() {
  if (!CUSTOM_LOADOUT_ENABLED || !deck.value)
    return
  summonDraft.value = currentLoadoutDraft('summons')
  summonEditMode.value = true
  summonPickerOpen.value = false
}

function openSummonPicker(key) {
  if (!CUSTOM_LOADOUT_ENABLED || !summonEditMode.value)
    return
  activeSummonSlot.value = key
  summonPickerSearch.value = ''
  summonPickerElement.value = ''
  summonPickerSeries.value = ''
  summonPickerLimit.value = 80
  summonPickerOpen.value = true
}

function pickSummonForSlot(item) {
  if (!item)
    return
  setSummonDraftId(activeSummonSlot.value, item.id)
  summonPickerOpen.value = false
}

function clearSummonPickerSlot() {
  setSummonDraftId(activeSummonSlot.value, null)
  summonPickerOpen.value = false
}

async function saveSummonEditing() {
  const priority = String(deck.value?.priority || '')
  if (!priority)
    return
  const next = { ...customLoadouts.value }
  const entry = { ...(next[priority] || {}) }
  entry.summons = normalizeSummonDraft(summonDraft.value)
  next[priority] = entry
  try {
    const result = await window.tarou?.savePartyLoadouts?.(next)
    if (result?.ok) {
      customLoadouts.value = result.loadouts || next
      summonEditMode.value = false
      summonPickerOpen.value = false
    }
  }
  catch {}
}

function cancelSummonEditing() {
  summonEditMode.value = false
  summonPickerOpen.value = false
  summonDraft.value = normalizeSummonDraft(null)
}

const editorCatalogAll = computed(() => {
  if (editorMode.value === 'weapons') {
    return Object.entries(WEAPON_META)
      .filter(([, meta]) => Number(meta?.rarity) === 4)
      .map(([id, meta]) => ({
        id: Number(id),
        name: String(meta?.name || `武器 ${id}`),
        element: Number(meta?.element) || 0,
        type: Number(meta?.type) || 0,
      }))
      .sort((a, b) => a.id - b.id)
  }
  return Object.entries(SUMMON_META)
    .filter(([, meta]) => Number(meta?.rarity) === 4)
    .map(([id, meta]) => ({
      id: Number(id),
      name: String(meta?.name || `召唤石 ${id}`),
      element: Number(meta?.element) || 0,
      source: Number(meta?.source) || 0,
    }))
    .sort((a, b) => a.id - b.id)
})

const editorCatalogFiltered = computed(() => {
  const keyword = editorSearch.value.trim().toLowerCase()
  return editorCatalogAll.value.filter((item) => {
    if (editorElement.value && String(item.element) !== editorElement.value)
      return false
    if (!keyword)
      return true
    return item.name.toLowerCase().includes(keyword) || String(item.id).includes(keyword)
  })
})

const editorVisibleCatalog = computed(() => editorCatalogFiltered.value.slice(0, editorCatalogLimit.value))

watch([editorSearch, editorElement, editorMode], () => {
  editorCatalogLimit.value = 80
})

watch(selectedPriority, () => {
  editorOpen.value = false
  weaponEditMode.value = false
  weaponPickerOpen.value = false
  summonEditMode.value = false
  summonPickerOpen.value = false
})

function loadSummonDraftId(key) {
  const draft = summonDraft.value
  if (key === 'main')
    return draft.main
  if (key === 'supporter')
    return draft.supporter
  const [kind, rawIndex] = key.split('-')
  const index = Number(rawIndex)
  if (kind === 'sub')
    return draft.sub[index] ?? null
  if (kind === 'assist')
    return draft.assist[index] ?? null
  return null
}

function setSummonDraftId(key, id) {
  const next = {
    ...summonDraft.value,
    sub: [...summonDraft.value.sub],
    assist: [...summonDraft.value.assist],
  }
  if (key === 'main') {
    next.main = id
  }
  else if (key === 'supporter') {
    next.supporter = id
  }
  else {
    const [kind, rawIndex] = key.split('-')
    const index = Number(rawIndex)
    if (kind === 'sub')
      next.sub[index] = id
    else if (kind === 'assist')
      next.assist[index] = id
  }
  summonDraft.value = next
}

function currentLoadoutDraft(mode) {
  if (mode === 'weapons') {
    if (hasCustomWeapons.value)
      return normalizeWeaponDraft(activeLoadout.value.weapons)
    const list = normalizeWeaponDraft(null)
    const main = mainWeapon.value
    if (main) {
      const id = Number(main.masterId || main.id || main.weaponId)
      if (Number.isSafeInteger(id) && id > 0)
        list[0] = normalizeWeaponDraftEntry({ id, skillLevel: Number(main.skillLevel) || 15 })
    }
    subWeaponSlots.value.slice(0, 9).forEach((weapon, index) => {
      if (!weapon)
        return
      const id = Number(weapon.masterId || weapon.id || weapon.weaponId)
      if (Number.isSafeInteger(id) && id > 0)
        list[index + 1] = normalizeWeaponDraftEntry({ id, skillLevel: Number(weapon.skillLevel) || 15 })
    })
    return list
  }
  if (hasCustomSummons.value)
    return normalizeSummonDraft(activeLoadout.value.summons)
  return normalizeSummonDraft({
    main: summonIdOf(mainSummon.value),
    sub: subSummonSlots.value.slice(0, 4).map(summonIdOf),
    assist: assistSummonSlots.value.slice(0, 2).map(summonIdOf),
    supporter: summonIdOf(supporter.value),
  })
}

function openLoadoutEditor(mode) {
  if (!deck.value)
    return
  if (mode === 'weapons') {
    startWeaponEditing()
    return
  }
  if (mode === 'summons') {
    startSummonEditing()
    return
  }
  editorMode.value = mode
  editorSearch.value = ''
  editorElement.value = ''
  editorCatalogLimit.value = 80
  editorMessage.value = ''
  if (mode === 'weapons') {
    weaponDraft.value = currentLoadoutDraft('weapons')
    activeWeaponSlot.value = 0
  }
  else {
    summonDraft.value = currentLoadoutDraft('summons')
    activeSummonSlot.value = 'main'
  }
  editorOpen.value = true
}

function updateActiveSkillLevel(event) {
  const value = Math.max(1, Math.min(20, Math.round(Number(event?.target?.value) || 15)))
  weaponDraft.value = weaponDraft.value.map((item, index) => {
    if (index !== activeWeaponSlot.value)
      return item
    const normalized = normalizeWeaponDraftEntry(item)
    return normalized ? { ...normalized, skillLevel: value } : item
  })
}

function isCatalogSelected(id) {
  if (editorMode.value === 'weapons')
    return normalizeWeaponDraftEntry(weaponDraft.value[activeWeaponSlot.value])?.id === id
  return loadSummonDraftId(activeSummonSlot.value) === id
}

function pickCatalogItem(item) {
  if (!item)
    return
  editorMessage.value = ''
  if (editorMode.value === 'weapons') {
    const current = normalizeWeaponDraftEntry(weaponDraft.value[activeWeaponSlot.value])
    const next = [...weaponDraft.value]
    next[activeWeaponSlot.value] = { id: item.id, skillLevel: current?.skillLevel ?? 15 }
    weaponDraft.value = next
    const nextEmpty = next.findIndex((entry, index) => index > activeWeaponSlot.value && !normalizeWeaponDraftEntry(entry))
    if (nextEmpty !== -1)
      activeWeaponSlot.value = nextEmpty
    else {
      const firstEmpty = next.findIndex(entry => !normalizeWeaponDraftEntry(entry))
      if (firstEmpty !== -1)
        activeWeaponSlot.value = firstEmpty
    }
    return
  }
  setSummonDraftId(activeSummonSlot.value, item.id)
  const slots = summonEditorSlots.value
  const currentIndex = slots.findIndex(slot => slot.key === activeSummonSlot.value)
  const nextEmpty = slots.findIndex((slot, index) => index > currentIndex && !loadSummonDraftId(slot.key))
  if (nextEmpty !== -1)
    activeSummonSlot.value = slots[nextEmpty].key
  else {
    const firstEmpty = slots.findIndex(slot => !loadSummonDraftId(slot.key))
    if (firstEmpty !== -1)
      activeSummonSlot.value = slots[firstEmpty].key
  }
}

function clearActiveSlot() {
  if (editorMode.value === 'weapons') {
    weaponDraft.value = weaponDraft.value.map((entry, index) => index === activeWeaponSlot.value ? null : entry)
    return
  }
  setSummonDraftId(activeSummonSlot.value, null)
}

async function saveLoadoutDraft() {
  const priority = String(deck.value?.priority || '')
  if (!priority)
    return
  editorMessage.value = ''
  const next = { ...customLoadouts.value }
  const entry = { ...(next[priority] || {}) }
  if (editorMode.value === 'weapons') {
    entry.weapons = weaponDraft.value.map((item) => {
      const normalized = normalizeWeaponDraftEntry(item)
      return normalized ? { id: normalized.id, skillLevel: normalized.skillLevel } : null
    })
  }
  else {
    entry.summons = normalizeSummonDraft(summonDraft.value)
  }
  next[priority] = entry
  try {
    const result = await window.tarou?.savePartyLoadouts?.(next)
    if (result?.ok) {
      customLoadouts.value = result.loadouts || next
      editorOpen.value = false
    }
    else {
      editorMessage.value = result?.error ? `保存失败：${result.error}` : '保存失败'
    }
  }
  catch (error) {
    editorMessage.value = `保存失败：${error?.message || error}`
  }
}

async function resetCustomLoadout(mode) {
  const priority = String(deck.value?.priority || '')
  if (!priority)
    return
  const next = { ...customLoadouts.value }
  const entry = { ...(next[priority] || {}) }
  if (mode === 'weapons')
    delete entry.weapons
  else
    delete entry.summons
  if (Object.keys(entry).length)
    next[priority] = entry
  else
    delete next[priority]
  try {
    const result = await window.tarou?.savePartyLoadouts?.(next)
    if (result?.ok)
      customLoadouts.value = result.loadouts || next
  }
  catch {}
}

async function loadCustomLoadouts() {
  try {
    const result = await window.tarou?.getPartyLoadouts?.()
    if (result && typeof result === 'object' && !Array.isArray(result))
      customLoadouts.value = result
  }
  catch {}
}

onMounted(loadCustomLoadouts)
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">PARTY</div>
        <h1>队伍信息</h1>
        <p>读取核心状态中的当前编成：主角职业、角色、武器盘、召唤石与得意效果。</p>
      </div>
      <div class="header-actions">
        <span v-if="decks.length" class="heading-badge">{{ decks.length }} 套编成</span>
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <div v-if="!deck" class="card empty-state">
      <div class="empty-icon"><AppIcon name="users" :size="28" /></div>
      <h2>还没有读取到编成</h2>
      <p>在左侧游戏视口打开「编成」界面，或使用演示模式查看队伍信息。核心解析器会读取 <code>/party/deck</code> 并保存到本地。</p>
      <div class="empty-actions">
        <button class="btn primary" @click="refresh"><AppIcon name="reload" :size="14" /> 重新读取核心状态</button>
      </div>
    </div>

    <template v-else>
      <div v-if="decks.length > 1" class="deck-switcher">
        <button
          v-for="item in decks" :key="item.priority"
          class="deck-chip" :class="{ active: item.priority === deck.priority }"
          @click="selectedPriority = item.priority"
        >
          <span class="deck-chip-dot" :class="`attr-${item.attr || 0}`" />
          编成 {{ item.priority }}
          <span v-if="item.priority === party.currentPriority" class="current-tag">当前</span>
        </button>
      </div>

      <div class="party-layout">
        <section class="card leader-card">
          <div class="card-heading">
            <div>
              <h3>主角与职业</h3>
              <p>编成 {{ deck.priority }} · {{ attributeLabels[deck.attr] || '未知' }}属性 · 悬停技能查看描述</p>
            </div>
            <span class="heading-badge accent">{{ leader?.masterId ? (leader.jobName ? t(leader.jobName) : `职业 ${leader.masterId}`) : '职业未知' }}</span>
          </div>
          <div class="leader-body">
            <div class="leader-portrait img-shell">
              <AppIcon name="user" :size="38" />
              <img
                v-if="leader?.imageId" :src="assetImg('leader', leader.imageId, 'raid_normal')"
                alt="主角" draggable="false" @error="hideBroken"
              >
              <div v-if="leader?.masterId" class="job-badge">
                <img :src="jobIcon(leader.masterId)" alt="" @error="hideBroken">
              </div>
              <span class="attr-badge" :class="`attr-${deck.attr || 0}`">{{ attributeLabels[deck.attr] || '?' }}</span>
            </div>
            <div class="leader-info">
              <div v-if="leaderAbilities.length" class="ability-list">
                <div v-for="(ability, index) in leaderAbilities" :key="index" class="ability-row" :class="{ fa: ability.fa }" :style="{ borderLeftColor: getGbfSkillColor(ability) }">
                  <HoverTip
                    class="ability-tip"
                    :content="abilityDescription(ability)"
                    :title="ability.name ? t(ability.name) : '职业技能'"
                  >
                    <div class="ability-main">
                      <div class="ability-head">
                        <span class="ability-name">{{ ability.name ? t(ability.name) : '职业技能' }}</span>
                        <span v-if="ability.fa" class="fab">FA</span>
                        <span v-if="abilityCooldown(ability)" class="ability-cd">{{ abilityCooldown(ability) }}</span>
                      </div>
                    </div>
                  </HoverTip>
                  <img v-if="ability.iconId" :src="cachedAssetUrl(abilityIcon(ability.iconId))" alt="" @error="hideBroken">
                </div>
              </div>
              <div v-else class="empty-inline">尚未解析到主角技能</div>
              <div class="damage-grid">
                <div class="damage-item"><span>普通伤害</span><strong>{{ formatNumber(leader?.normalDamage) }}</strong></div>
                <div class="damage-item"><span>克制伤害</span><strong>{{ formatNumber(leader?.advantageDamage) }}</strong></div>
              </div>
            </div>
          </div>
        </section>

        <section class="card effect-card">
          <div class="card-heading">
            <div>
              <h3>效果与强化</h3>
              <p>{{ customWeaponEntries && customSummonEntries ? '按自定义武器盘与召唤石汇总 Wiki 百分比数据' : customWeaponEntries ? '按自定义武器盘汇总 Wiki 武器技能百分比' : customSummonEntries ? '武器效果与自定义召唤石加护 / 技能' : '武器技能强化与编成效果' }}</p>
            </div>
            <span v-if="displayEnhance" class="heading-badge" :title="displayEnhance.hasWeaponCustom ? '按 Wiki 武器技能说明计算百分比合计' : ''">
              <template v-if="displayEnhance.hasWeaponCustom || !displayEnhance.hasSummonCustom">总计 {{ formatPercentNumber(displayEnhance.weaponTotal) }}%</template>
              <template v-if="displayEnhance.hasSummonCustom">{{ displayEnhance.hasWeaponCustom ? ' · ' : '' }}加护 {{ formatPercentNumber(displayEnhance.summonAura?.total ?? 0) }}%</template>
            </span>
          </div>
          <div v-if="displayEnhance" class="enhance-row" :title="displayEnhance.hasWeaponCustom ? '自定义武器盘：按通常 / 方阵 / 邪堕分类统计武器技能百分比合计' : ''">
            <div class="enhance-item"><span>通常</span><strong>{{ formatPercentNumber(displayEnhance.enhance ?? 0) }}%</strong></div>
            <div class="enhance-item"><span>方阵</span><strong>{{ formatPercentNumber(displayEnhance.enhanceMagna ?? 0) }}%</strong></div>
            <div class="enhance-item"><span>邪堕</span><strong>{{ formatPercentNumber(displayEnhance.enhanceEvil ?? 0) }}%</strong></div>
          </div>
          <div v-if="displayEnhance?.hasSummonCustom" class="enhance-row summon-aura-row" title="自定义召唤石：按 Wiki 加护说明统计的最大百分比">
            <div class="enhance-item"><span>主召加护</span><strong>{{ formatPercentNumber(displayEnhance.summonAura?.main ?? 0) }}%</strong></div>
            <div class="enhance-item"><span>副召加护</span><strong>{{ formatPercentNumber(displayEnhance.summonAura?.sub ?? 0) }}%</strong></div>
            <div class="enhance-item"><span>辅助加护</span><strong>{{ formatPercentNumber(displayEnhance.summonAura?.assist ?? 0) }}%</strong></div>
            <div class="enhance-item"><span>好友加护</span><strong>{{ formatPercentNumber(displayEnhance.summonAura?.supporter ?? 0) }}%</strong></div>
          </div>
          <div v-if="displayEffects.length" class="effect-grid">
            <div
              v-for="(effect, index) in displayEffects" :key="effect.custom ? `${effect.name}-${index}` : index"
              class="effect-item" :class="{ custom: effect.custom }"
              :title="effect.title || translateEffectIcon(effect.iconImg, language) || '编成效果'"
            >
              <template v-if="effect.custom">
                <span class="effect-custom-badge">{{ effect.badge }}</span>
                <span class="effect-custom-name">{{ effect.name }}</span>
                <strong>{{ effect.value }}</strong>
              </template>
              <template v-else>
                <img :src="skillLabelIcon(effect.iconImg)" alt="" @error="hideBroken">
                <strong :class="{ max: effect.isMax }">{{ effect.value }}</strong>
              </template>
            </div>
          </div>
          <div v-else class="empty-inline">{{ customWeaponEntries || customSummonEntries ? '当前自定义配装没有可汇总的技能或加护数据' : '尚未解析到编成效果' }}</div>
        </section>

        <section class="card weapon-card" :class="{ editing: CUSTOM_LOADOUT_ENABLED && weaponEditMode }">
          <div class="card-heading">
            <div>
              <h3>武器盘</h3>
              <p>{{ CUSTOM_LOADOUT_ENABLED && weaponEditMode ? '编辑中：点击武器图标选择替换，保存后生效' : '主手 + 副手武器与技能' }}</p>
            </div>
            <div class="card-heading-actions">
              <span class="heading-badge">{{ weaponCount }} / {{ weaponTotal }}</span>
              <template v-if="CUSTOM_LOADOUT_ENABLED">
                <template v-if="weaponEditMode">
                  <span class="custom-tag editing">编辑中</span>
                  <button class="mini-action primary" @click="saveWeaponEditing">保存配装</button>
                  <button class="mini-action ghost" @click="cancelWeaponEditing">取消编辑</button>
                </template>
                <template v-else>
                  <span v-if="hasCustomWeapons" class="custom-tag">自定义</span>
                  <button class="mini-action" @click="startWeaponEditing">{{ hasCustomWeapons ? '编辑配装' : '自定义配装' }}</button>
                  <button v-if="hasCustomWeapons" class="mini-action ghost" @click="resetCustomLoadout('weapons')">恢复同步</button>
                </template>
              </template>
            </div>
          </div>
          <div class="weapon-layout">
            <div
              class="main-weapon img-shell" :class="{ editable: CUSTOM_LOADOUT_ENABLED && weaponEditMode }"
              :title="CUSTOM_LOADOUT_ENABLED && weaponEditMode ? '点击选择主手武器' : weaponTitle(mainWeapon)"
              @click="openWeaponPicker(0)"
            >
              <AppIcon name="swords" :size="26" />
              <img v-if="mainWeapon?.imageId" :src="assetImg('weapon', mainWeapon.imageId, 'ls')" alt="主手武器" draggable="false" @error="hideBroken">
              <span v-if="mainWeapon?.level" class="level-tag">Lv.{{ mainWeapon.level }}</span>
              <span v-if="mainWeapon" class="skill-level-tag">SLv.{{ weaponSkillLevel(mainWeapon) }}</span>
              <div v-if="weaponSkillList(mainWeapon).length" class="weapon-skill-icons main">
                <template v-for="(skill, index) in weaponSkillList(mainWeapon)" :key="index">
                  <img v-if="skill.image" :src="weaponSkillIconSrc(skill)" :title="skill.title" alt="" draggable="false" @error="hideBroken">
                  <span v-else class="weapon-skill-fallback" :title="skill.title">{{ skill.fallback }}</span>
                </template>
              </div>
              <span v-if="CUSTOM_LOADOUT_ENABLED && weaponEditMode" class="weapon-edit-hint">{{ mainWeapon ? '点击更换' : '点击选择' }}</span>
            </div>
            <div class="sub-weapons" :class="{ 'cols-4': subWeaponSlots.length > 9 }">
              <div
                v-for="(weapon, index) in subWeaponSlots" :key="index"
                class="sub-weapon img-shell" :class="{ empty: !weapon, editable: CUSTOM_LOADOUT_ENABLED && weaponEditMode }"
                :title="CUSTOM_LOADOUT_ENABLED && weaponEditMode ? '点击选择副手武器' : weaponTitle(weapon)"
                @click="openWeaponPicker(index + 1)"
              >
                <template v-if="weapon">
                  <img :src="assetImg('weapon', weapon.imageId, 'm')" alt="" draggable="false" @error="hideBroken">
                  <span v-if="weapon.level" class="level-tag">Lv.{{ weapon.level }}</span>
                  <span class="skill-level-tag">SLv.{{ weaponSkillLevel(weapon) }}</span>
                  <div v-if="weaponSkillList(weapon).length" class="weapon-skill-icons">
                    <template v-for="(skill, index) in weaponSkillList(weapon)" :key="index">
                      <img v-if="skill.image" :src="weaponSkillIconSrc(skill)" :title="skill.title" alt="" draggable="false" @error="hideBroken">
                      <span v-else class="weapon-skill-fallback" :title="skill.title">{{ skill.fallback }}</span>
                    </template>
                  </div>
                </template>
                <span v-else class="slot-index">{{ index + 1 }}</span>
                <span v-if="CUSTOM_LOADOUT_ENABLED && weaponEditMode" class="weapon-edit-hint sub">{{ weapon ? '更换' : '选择' }}</span>
              </div>
            </div>
          </div>
        </section>

        <section class="card party-npc-card">
          <div class="card-heading">
            <div>
              <h3>角色编成</h3>
              <p>前排 3 名角色与后排 2 名替补角色</p>
            </div>
            <span class="heading-badge">{{ npcs.filter(n => n.masterId || n.deckImageId).length }} 名角色</span>
          </div>
          <div class="npc-groups">
            <div v-for="group in npcGroups" :key="group.key" class="npc-group" :class="`npc-group-${group.key}`">
              <div class="npc-group-head">
                <span class="npc-group-title">{{ group.title }}</span>
                <span class="npc-group-count">{{ group.list.filter(Boolean).length }} / {{ group.count }}</span>
              </div>
              <div class="npc-grid" :class="`${group.key}-npc-grid`">
                <div v-for="(npc, index) in group.list" :key="`${group.key}-${index}`" class="npc-card" :class="{ empty: !npc, back: group.key === 'back' }">
                  <template v-if="npc">
                    <div class="npc-portrait img-shell">
                      <AppIcon name="user" :size="26" />
                      <img v-if="npcImage(npc)" :src="npcImage(npc)" alt="" draggable="false" @error="hideBroken">
                      <span v-if="npc.attribute" class="attr-badge small" :class="`attr-${npc.attribute}`">{{ attributeLabels[npc.attribute] || '?' }}</span>
                      <span v-if="npc.arousalForm" class="arousal-tag">{{ arousalLabels[npc.arousalForm] || `形态${npc.arousalForm}` }}</span>
                    </div>
                    <div class="npc-meta">
                      <span class="npc-index" :title="npc.name || ''">{{ npcDisplayName(npc, group.offset + index) }}</span>
                      <span class="npc-id">{{ npcMasterId(npc) || npc.deckImageId || `ID ${npc.paramId}` }}</span>
                    </div>
                    <div class="npc-abilities">
                      <span
                        v-for="(ability, abilityIndex) in (npc.ability || []).slice(0, 6)" :key="abilityIndex"
                        class="ability-dot" :class="{ off: !ability.fa }"
                        :style="{ background: getGbfSkillColor(ability) }"
                        :title="`${ability.name ? t(ability.name) : `技能 ${abilityIndex + 1}`}${ability.fa ? ' · FA' : ''}`"
                      />
                      <span v-if="!(npc.ability || []).length" class="no-ability">未读取技能</span>
                    </div>
                  </template>
                  <template v-else>
                    <div class="npc-portrait img-shell empty-slot"><AppIcon name="user" :size="24" /></div>
                    <div class="npc-meta"><span class="npc-index">待识别</span></div>
                  </template>
                </div>
              </div>
            </div>
          </div>
          <div v-if="npcSkillCards.length" class="npc-skill-details">
            <div class="npc-skill-details-title">角色技能详情 <span class="tip-hint">悬停技能查看描述</span></div>
            <div class="npc-skill-grid">
              <article v-for="member in npcSkillCards" :key="member.key" class="npc-skill-card">
                <div class="npc-skill-title">
                  <strong>{{ member.name }}</strong>
                  <span>{{ member.role }}</span>
                </div>
                <div v-if="member.abilities.length" class="npc-skill-list">
                  <HoverTip
                    v-for="(ability, abilityIndex) in member.abilities" :key="abilityIndex"
                    block
                    :content="ability.description || ''"
                    :title="ability.name || `技能 ${abilityIndex + 1}`"
                  >
                    <div class="npc-skill-row" :style="{ borderLeftColor: ability.color }">
                      <div class="npc-skill-head">
                        <span class="npc-skill-name">{{ ability.name || `技能 ${abilityIndex + 1}` }}</span>
                        <span v-if="ability.cooldown" class="npc-skill-cd">{{ ability.cooldown }}</span>
                      </div>
                    </div>
                  </HoverTip>
                </div>
                <div v-else class="npc-skill-empty">技能详情尚未读取</div>
              </article>
            </div>
          </div>
        </section>

        <section class="card summon-card" :class="{ editing: CUSTOM_LOADOUT_ENABLED && summonEditMode }">
          <div class="card-heading">
            <div>
              <h3>召唤石编成</h3>
              <p>{{ CUSTOM_LOADOUT_ENABLED && summonEditMode ? '编辑中：点击召唤石图标选择替换，保存后生效' : '按照游戏编成界面区分主召唤石、副召唤石与辅助召唤石' }}</p>
            </div>
            <div class="card-heading-actions">
              <span class="heading-badge">{{ summonCount }} / 7</span>
              <template v-if="CUSTOM_LOADOUT_ENABLED">
                <template v-if="summonEditMode">
                  <span class="custom-tag editing">编辑中</span>
                  <button class="mini-action primary" @click="saveSummonEditing">保存配装</button>
                  <button class="mini-action ghost" @click="cancelSummonEditing">取消编辑</button>
                </template>
                <template v-else>
                  <span v-if="hasCustomSummons" class="custom-tag">自定义</span>
                  <button class="mini-action" @click="startSummonEditing">{{ hasCustomSummons ? '编辑配装' : '自定义配装' }}</button>
                  <button v-if="hasCustomSummons" class="mini-action ghost" @click="resetCustomLoadout('summons')">恢复同步</button>
                </template>
              </template>
            </div>
          </div>
          <div class="summon-layout">
            <div class="summon-side-column">
              <div class="summon-group-title">主召唤石</div>
              <div class="main-summon img-shell" :class="{ empty: !mainSummon, editable: CUSTOM_LOADOUT_ENABLED && summonEditMode }" :title="CUSTOM_LOADOUT_ENABLED && summonEditMode ? '点击选择主召唤石' : ''" @click="openSummonPicker('main')">
                <AppIcon v-if="!mainSummon" name="sparkles" :size="26" />
                <img v-if="mainSummon?.imageId" :src="assetImg('summon', mainSummon.imageId, 'ls')" alt="主召唤石" draggable="false" @error="hideBroken">
                <span v-if="mainSummon?.isQuick" class="quick-tag">主召</span>
                <span v-if="summonDisplayName(mainSummon)" class="summon-name-overlay">{{ summonDisplayName(mainSummon) }}</span>
                <span v-if="CUSTOM_LOADOUT_ENABLED && summonEditMode" class="weapon-edit-hint">{{ mainSummon ? '点击更换' : '点击选择' }}</span>
              </div>
            </div>

            <div class="summon-group-column">
              <div class="summon-group-head">
                <span class="summon-group-title">副召唤石</span>
                <span class="summon-group-count">{{ subSummonSlots.filter(Boolean).length }} / 4</span>
              </div>
              <div class="sub-summons sub-main-grid">
                <div v-for="(summon, index) in subSummonSlots" :key="index" class="sub-summon img-shell" :class="{ empty: !summon, editable: CUSTOM_LOADOUT_ENABLED && summonEditMode }" :title="CUSTOM_LOADOUT_ENABLED && summonEditMode ? '点击选择副召唤石' : ''" @click="openSummonPicker(`sub-${index}`)">
                  <template v-if="summon">
                    <img :src="assetImg('summon', summon.imageId, 's')" alt="" draggable="false" @error="hideBroken">
                    <span v-if="summon.isQuick" class="quick-dot" title="快捷召唤" />
                    <span v-if="summonDisplayName(summon)" class="summon-name-overlay">{{ summonDisplayName(summon) }}</span>
                  </template>
                  <span v-else class="slot-index">{{ index + 1 }}</span>
                  <span v-if="CUSTOM_LOADOUT_ENABLED && summonEditMode" class="weapon-edit-hint sub">{{ summon ? '更换' : '选择' }}</span>
                </div>
              </div>
            </div>

            <div class="summon-group-column">
              <div class="summon-group-head">
                <span class="summon-group-title">辅助召唤石</span>
                <span class="summon-group-count">{{ assistSummonSlots.filter(Boolean).length }} / 2</span>
              </div>
              <div class="sub-summons assist-summons-grid">
                <div v-for="(summon, index) in assistSummonSlots" :key="index" class="sub-summon img-shell" :class="{ empty: !summon, editable: CUSTOM_LOADOUT_ENABLED && summonEditMode }" :title="CUSTOM_LOADOUT_ENABLED && summonEditMode ? '点击选择辅助召唤石' : ''" @click="openSummonPicker(`assist-${index}`)">
                  <template v-if="summon">
                    <img :src="assetImg('summon', summon.imageId, 's')" alt="" draggable="false" @error="hideBroken">
                    <span v-if="summon.isQuick" class="quick-dot" title="快捷召唤" />
                    <span v-if="summonDisplayName(summon)" class="summon-name-overlay">{{ summonDisplayName(summon) }}</span>
                  </template>
                  <span v-else class="slot-index">{{ index + 1 }}</span>
                  <span v-if="CUSTOM_LOADOUT_ENABLED && summonEditMode" class="weapon-edit-hint sub">{{ summon ? '更换' : '选择' }}</span>
                </div>
              </div>
            </div>

            <div class="summon-side-column supporter-column">
              <div class="summon-group-title">好友召唤石</div>
              <div class="supporter img-shell" :class="{ empty: !supporter, editable: CUSTOM_LOADOUT_ENABLED && summonEditMode }" :title="CUSTOM_LOADOUT_ENABLED && summonEditMode ? '点击选择好友召唤石' : ''" @click="openSummonPicker('supporter')">
                <AppIcon v-if="!supporter" name="sparkles" :size="24" />
                <img v-if="supporter?.imageId" :src="assetImg('summon', supporter.imageId, 's')" alt="好友召唤石" draggable="false" @error="hideBroken">
                <span v-if="summonDisplayName(supporter)" class="summon-name-overlay">{{ summonDisplayName(supporter) }}</span>
                <span v-if="CUSTOM_LOADOUT_ENABLED && summonEditMode" class="weapon-edit-hint sub">{{ supporter ? '更换' : '选择' }}</span>
              </div>
              <span class="supporter-hint">{{ supporter ? '好友支援' : '尚未读取' }}</span>
            </div>
          </div>
          <div v-if="summonDetails.length" class="summon-info-list">
            <div class="summon-info-title">召唤石技能与信息 <span class="tip-hint">悬停召唤石查看描述</span></div>
            <div class="summon-info-grid">
              <HoverTip
                v-for="item in summonDetails" :key="item.key"
                block
                :content="summonDetailContent(item)"
                :title="item.name || '召唤石'"
              >
                <div class="summon-info-item">
                  <span class="summon-info-role">{{ item.role }}</span>
                  <strong>{{ item.name || '未读取' }}</strong>
                  <span v-if="item.subSkillName" class="summon-info-skill">辅助技能：{{ t(item.subSkillName) }}</span>
                  <span v-if="item.skillName" class="summon-info-skill">召唤技能：{{ t(item.skillName) }}</span>
                  <span v-if="!item.skillName && !item.subSkillName" class="summon-info-empty">技能信息尚未读取</span>
                </div>
              </HoverTip>
            </div>
          </div>
        </section>


      </div>
    </template>

    <div v-if="CUSTOM_LOADOUT_ENABLED && summonPickerOpen" class="loadout-editor-mask" @click.self="summonPickerOpen = false">
      <div class="loadout-editor weapon-picker-dialog">
        <header class="editor-head">
          <div>
            <h3>选择召唤石 · {{ activeSummonSlotLabel }}</h3>
            <p>从 Wiki SSR 召唤石中选择 · 可按属性、召唤石系列筛选 · 点击召唤石立即替换当前槽位</p>
          </div>
          <button class="editor-close" @click="summonPickerOpen = false"><AppIcon name="close" :size="16" /></button>
        </header>
        <div class="weapon-picker-toolbar">
          <input v-model="summonPickerSearch" class="editor-search" type="search" placeholder="搜索召唤石名称 / ID">
          <select v-model="summonPickerElement" class="picker-select" title="按属性筛选">
            <option value="">全部属性</option>
            <option v-for="(label, id) in attributeLabels" :key="id" :value="String(id)">{{ label }}</option>
          </select>
          <select v-model="summonPickerSeries" class="picker-select" title="按召唤石系列筛选">
            <option value="">全部系列</option>
            <option v-for="item in summonSeriesOptions" :key="item.id" :value="item.id">{{ item.label }}</option>
          </select>
        </div>
        <div class="weapon-picker-meta">
          <span>共 {{ summonPickerCatalogFiltered.length }} 件 SSR 召唤石 · 已显示 {{ summonPickerVisibleCatalog.length }} 件</span>
          <button class="mini-action ghost" type="button" @click="clearSummonPickerSlot">清空当前槽位</button>
        </div>
        <div class="editor-catalog weapon-picker-catalog">
          <button
            v-for="item in summonPickerVisibleCatalog" :key="item.id"
            class="editor-catalog-item"
            :class="{ selected: loadSummonDraftId(activeSummonSlot) === item.id }"
            @click="pickSummonForSlot(item)"
          >
            <div class="editor-catalog-img img-shell">
              <img :src="assetImg('summon', item.id, 's')" alt="" draggable="false" @error="hideBroken">
            </div>
            <div class="editor-catalog-info">
              <strong>{{ item.name }}</strong>
              <span>
                <em class="editor-element-badge">{{ attributeLabels[item.element] || '—' }}</em>
                {{ item.source === 1 ? '副本 / 活动' : '扭蛋 / 特殊' }}
                <small>{{ item.series ? summonSeriesLabels[item.series] || item.series : '—' }}</small>
              </span>
            </div>
          </button>
        </div>
        <button v-if="summonPickerVisibleCatalog.length < summonPickerCatalogFiltered.length" class="btn ghost editor-more picker-more" @click="summonPickerLimit += 80">加载更多</button>
      </div>
    </div>

    <div v-if="CUSTOM_LOADOUT_ENABLED && weaponPickerOpen" class="loadout-editor-mask" @click.self="weaponPickerOpen = false">
      <div class="loadout-editor weapon-picker-dialog">
        <header class="editor-head">
          <div>
            <h3>选择武器 · {{ activeWeaponSlotLabel }}</h3>
            <p>从 Wiki SSR 武器中选择 · 可按属性、武器系列、武器种类筛选 · 点击武器立即替换当前槽位</p>
          </div>
          <button class="editor-close" @click="weaponPickerOpen = false"><AppIcon name="close" :size="16" /></button>
        </header>
        <div class="weapon-picker-toolbar">
          <input v-model="weaponPickerSearch" class="editor-search" type="search" placeholder="搜索武器名称 / ID">
          <select v-model="weaponPickerElement" class="picker-select" title="按属性筛选">
            <option value="">全部属性</option>
            <option v-for="(label, id) in attributeLabels" :key="id" :value="String(id)">{{ label }}</option>
          </select>
          <select v-model="weaponPickerSeries" class="picker-select" title="按武器系列筛选">
            <option value="">全部系列</option>
            <option v-for="item in weaponSeriesOptions" :key="item.id" :value="String(item.id)">{{ item.label }}</option>
          </select>
          <select v-model="weaponPickerType" class="picker-select" title="按武器种类筛选">
            <option value="">全部种类</option>
            <option v-for="(label, id) in weaponTypeLabels" :key="id" :value="String(id)">{{ label }}</option>
          </select>
          <label class="picker-skill-level">技能等级
            <input type="number" min="1" max="20" :value="weaponPickerSkillLevel" @input="updatePickerSkillLevel">
          </label>
        </div>
        <div class="weapon-picker-meta">
          <span>共 {{ weaponPickerCatalogFiltered.length }} 件 SSR 武器 · 已显示 {{ weaponPickerVisibleCatalog.length }} 件</span>
          <button class="mini-action ghost" type="button" @click="clearPickerSlot">清空当前槽位</button>
        </div>
        <div class="editor-catalog weapon-picker-catalog">
          <button
            v-for="item in weaponPickerVisibleCatalog" :key="item.id"
            class="editor-catalog-item"
            :class="{ selected: normalizeWeaponDraftEntry(weaponDraft[activeWeaponSlot])?.id === item.id }"
            @click="pickWeaponForSlot(item)"
          >
            <div class="editor-catalog-img img-shell">
              <img :src="assetImg('weapon', item.id, 'm')" alt="" draggable="false" @error="hideBroken">
            </div>
            <div class="editor-catalog-info">
              <strong>{{ item.name }}</strong>
              <span>
                <em class="editor-element-badge">{{ attributeLabels[item.element] || '—' }}</em>
                {{ weaponTypeLabels[item.type] || '武器' }}
                <small>{{ weaponSeriesNames(WEAPON_META[String(item.id)]).join(' / ') || '—' }}</small>
              </span>
            </div>
          </button>
        </div>
        <button v-if="weaponPickerVisibleCatalog.length < weaponPickerCatalogFiltered.length" class="btn ghost editor-more picker-more" @click="weaponPickerLimit += 80">加载更多</button>
      </div>
    </div>

    <div v-if="CUSTOM_LOADOUT_ENABLED && editorOpen" class="loadout-editor-mask" @click.self="editorOpen = false">
      <div class="loadout-editor">
        <header class="editor-head">
          <div>
            <h3>{{ editorMode === 'weapons' ? '自定义武器盘' : '自定义召唤石编成' }}</h3>
            <p>读取 Wiki SSR 数据 · 编成 {{ deck?.priority }} · 点击槽位后从下方选择装备，保存到程序</p>
          </div>
          <button class="editor-close" @click="editorOpen = false"><AppIcon name="close" :size="16" /></button>
        </header>
        <div class="editor-body">
          <section class="editor-slots">
            <div class="editor-section-title">
              <span>当前配装</span>
              <small>点击槽位切换目标</small>
            </div>
            <template v-if="editorMode === 'weapons'">
              <div class="editor-weapon-slots">
                <button
                  v-for="(slot, index) in 10" :key="index"
                  class="editor-slot" :class="{ active: activeWeaponSlot === index, filled: !!normalizeWeaponDraftEntry(weaponDraft[index]) }"
                  @click="activeWeaponSlot = index"
                >
                  <span class="editor-slot-label">{{ index === 0 ? '主手' : `副手 ${index}` }}</span>
                  <template v-if="normalizeWeaponDraftEntry(weaponDraft[index])">
                    <img :src="assetImg('weapon', normalizeWeaponDraftEntry(weaponDraft[index]).id, 'm')" alt="" draggable="false" @error="hideBroken">
                    <span class="editor-slot-level">SLv.{{ normalizeWeaponDraftEntry(weaponDraft[index]).skillLevel }}</span>
                  </template>
                  <AppIcon v-else name="swords" :size="18" />
                </button>
              </div>
              <div class="editor-active-row">
                <span>{{ activeWeaponSlotLabel }}：{{ activeWeaponDraft ? weaponMetaName(activeWeaponDraft.id) : '空槽位' }}</span>
                <label v-if="activeWeaponDraft">技能等级
                  <input type="number" min="1" max="20" :value="activeWeaponDraft.skillLevel" @input="updateActiveSkillLevel">
                </label>
              </div>
            </template>
            <template v-else>
              <div class="editor-summon-slots">
                <button
                  v-for="slot in summonEditorSlots" :key="slot.key"
                  class="editor-slot summon" :class="{ active: activeSummonSlot === slot.key, filled: !!loadSummonDraftId(slot.key) }"
                  @click="activeSummonSlot = slot.key"
                >
                  <span class="editor-slot-label">{{ slot.label }}</span>
                  <template v-if="loadSummonDraftId(slot.key)">
                    <img :src="assetImg('summon', loadSummonDraftId(slot.key), 's')" alt="" draggable="false" @error="hideBroken">
                    <span class="editor-slot-name">{{ summonMetaName(loadSummonDraftId(slot.key)) }}</span>
                  </template>
                  <AppIcon v-else name="sparkles" :size="18" />
                </button>
              </div>
              <div class="editor-active-row">
                <span>{{ activeSummonSlotLabel }}：{{ loadSummonDraftId(activeSummonSlot) ? summonMetaName(loadSummonDraftId(activeSummonSlot)) : '空槽位' }}</span>
              </div>
            </template>
          </section>
          <section class="editor-catalog-wrap">
            <div class="editor-filter-row">
              <input v-model="editorSearch" class="editor-search" type="search" :placeholder="editorMode === 'weapons' ? '搜索 SSR 武器名称 / ID' : '搜索 SSR 召唤石名称 / ID'">
              <div class="editor-element-filters">
                <button :class="{ active: editorElement === '' }" @click="editorElement = ''">全部</button>
                <button v-for="(label, id) in attributeLabels" :key="id" :class="{ active: editorElement === String(id) }" @click="editorElement = String(id)">{{ label }}</button>
              </div>
            </div>
            <div class="editor-catalog-meta">
              <span>共 {{ editorCatalogFiltered.length }} 件 SSR · 已显示 {{ editorVisibleCatalog.length }} 件</span>
              <span>{{ editorMode === 'weapons' ? 'SSR 武器' : 'SSR 召唤石' }}</span>
            </div>
            <div class="editor-catalog">
              <button
                v-for="item in editorVisibleCatalog" :key="item.id"
                class="editor-catalog-item" :class="{ selected: isCatalogSelected(item.id) }"
                @click="pickCatalogItem(item)"
              >
                <div class="editor-catalog-img img-shell">
                  <img :src="editorMode === 'weapons' ? assetImg('weapon', item.id, 'm') : assetImg('summon', item.id, 's')" alt="" draggable="false" @error="hideBroken">
                </div>
                <div class="editor-catalog-info">
                  <strong>{{ item.name }}</strong>
                  <span>
                    <em class="editor-element-badge">{{ attributeLabels[item.element] || '—' }}</em>
                    {{ editorMode === 'weapons' ? (weaponTypeLabels[item.type] || '武器') : (item.source === 1 ? '副本 / 活动' : '扭蛋 / 特殊') }}
                    <small>{{ item.id }}</small>
                  </span>
                </div>
              </button>
            </div>
            <button v-if="editorVisibleCatalog.length < editorCatalogFiltered.length" class="btn ghost editor-more" @click="editorCatalogLimit += 80">加载更多</button>
          </section>
        </div>
        <footer class="editor-foot">
          <button class="mini-action ghost" @click="clearActiveSlot">清空当前槽位</button>
          <span v-if="editorMessage" class="editor-error">{{ editorMessage }}</span>
          <div class="editor-foot-actions">
            <button class="btn ghost" @click="editorOpen = false">取消</button>
            <button class="btn primary" @click="saveLoadoutDraft">保存配装</button>
          </div>
        </footer>
      </div>
    </div>
  </div>
</template>

<style scoped>
.deck-switcher { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.deck-chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); color: var(--muted); font-size: calc(11px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.deck-chip.active { color: #dbeaff; border-color: rgba(90, 162, 255, 0.4); background: rgba(90, 162, 255, 0.1); }
.deck-chip-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--faint); }
.deck-chip-dot.attr-1 { background: #ff5b5b; } .deck-chip-dot.attr-2 { background: #4aa8ff; } .deck-chip-dot.attr-3 { background: #d9a441; }
.deck-chip-dot.attr-4 { background: #55d68b; } .deck-chip-dot.attr-5 { background: #ffe066; } .deck-chip-dot.attr-6 { background: #b48cff; }
.current-tag { font-size: calc(9px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; background: rgba(240, 197, 107, 0.12); color: var(--gold); }

.party-layout { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 14px; align-items: stretch; }
.leader-card { grid-column: 1 / span 5; grid-row: 1; min-width: 0; }
.effect-card { grid-column: 1 / span 5; grid-row: 2; min-width: 0; }
.weapon-card { grid-column: 6 / span 7; grid-row: 1 / span 2; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.party-npc-card { grid-column: 1 / -1; }
.summon-card { grid-column: 1 / -1; }
.card-heading-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; }
.mini-action { height: 27px; padding: 0 10px; border-radius: 7px; border: 1px solid rgba(90,162,255,0.38); background: rgba(90,162,255,0.13); color: #cfe5ff; font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; white-space: nowrap; }
.mini-action:hover { background: rgba(90,162,255,0.22); }
.mini-action.ghost { border-color: var(--border); background: rgba(255,255,255,0.03); color: var(--muted); }
.mini-action.primary { border-color: rgba(90,162,255,0.65); background: rgba(90,162,255,0.28); color: #e2f1ff; font-weight: 600; }
.mini-action.primary:hover { background: rgba(90,162,255,0.4); }
.mini-action.ghost:hover { color: var(--text-2); background: rgba(255,255,255,0.07); }
.custom-tag { padding: 1px 6px; border-radius: 4px; background: rgba(240,197,107,0.16); color: var(--gold); font-size: calc(9px * var(--ui-font-scale)); font-weight: 600; }
.custom-tag.editing { animation: editPulse 1.6s ease-in-out infinite; }
@keyframes editPulse { 0%, 100% { opacity: 0.75; } 50% { opacity: 1; } }

.leader-body { display: flex; gap: 14px; }
.img-shell { position: relative; overflow: hidden; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.06); display: grid; place-items: center; color: var(--faint); flex: none; }
.img-shell img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; }
.img-shell > svg { position: absolute; z-index: 0; opacity: 0.5; }
.leader-portrait { width: 112px; height: 190px; border-radius: 11px; }
.job-badge { position: absolute; z-index: 2; top: 5px; left: 5px; width: 26px; height: 26px; border-radius: 7px; background: rgba(8, 12, 20, 0.75); border: 1px solid rgba(255,255,255,0.12); overflow: hidden; }
.job-badge img { width: 100%; height: 100%; object-fit: contain; }
.attr-badge { position: absolute; z-index: 2; right: 5px; bottom: 5px; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: calc(10px * var(--ui-font-scale)); font-weight: 700; color: #fff; background: #64748b; box-shadow: 0 2px 8px rgba(0,0,0,0.4); }
.attr-badge.small { width: 18px; height: 18px; font-size: calc(9px * var(--ui-font-scale)); top: 5px; right: 5px; bottom: auto; }
.attr-1 { background: #d94848; } .attr-2 { background: #367fd1; } .attr-3 { background: #b9852d; } .attr-4 { background: #2f9e62; } .attr-5 { background: #c7aa2f; } .attr-6 { background: #7c5bd6; }
.leader-info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 10px; }
.ability-list { display: flex; flex-direction: column; gap: 5px; }
.ability-row { display: flex; align-items: flex-start; gap: 6px; padding: 6px 7px; border-radius: 7px; background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.045); border-left: 3px solid #94a3b8; font-size: calc(11px * var(--ui-font-scale)); color: var(--text-2); }
.ability-row.fa { border-color: rgba(240, 197, 107, 0.18); }
.ability-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ability-tip { flex: 1; min-width: 0; }
.ability-tip .ability-main { width: 100%; }
.tip-hint { margin-left: 6px; font-size: calc(9px * var(--ui-font-scale)); font-weight: 400; color: var(--faint); }
.ability-head { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ability-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ability-cd { flex: none; font-size: calc(8.5px * var(--ui-font-scale)); color: #9fcbff; }
.ability-desc { font-size: calc(9.5px * var(--ui-font-scale)); line-height: 1.5; color: var(--muted); white-space: normal; }
.ability-row img { width: 18px; height: 18px; object-fit: contain; flex: none; }
.fab { font-size: calc(8px * var(--ui-font-scale)); font-weight: 700; color: var(--gold); background: rgba(240, 197, 107, 0.12); padding: 1px 4px; border-radius: 3px; flex: none; }
.damage-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-top: auto; }
.damage-item { padding: 8px 9px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.045); display: flex; flex-direction: column; gap: 3px; }
.damage-item span { font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.damage-item strong { font-size: calc(14px * var(--ui-font-scale)); font-variant-numeric: tabular-nums; }

.weapon-layout { display: grid; grid-template-columns: clamp(96px, 22%, 140px) minmax(0, 1fr); gap: 12px; align-items: center; width: 100%; flex: 1; }
.main-weapon { width: 100%; height: auto; aspect-ratio: 112 / 260; border-radius: 10px; }
.weapon-card.editing .main-weapon.editable, .sub-weapon.editable { cursor: pointer; border-color: rgba(90,162,255,0.55); box-shadow: inset 0 0 0 1px rgba(90,162,255,0.25), 0 0 0 1px rgba(90,162,255,0.12); }
.weapon-card.editing .main-weapon.editable:hover, .sub-weapon.editable:hover { border-color: #5aa2ff; box-shadow: inset 0 0 22px rgba(90,162,255,0.22), 0 0 0 2px rgba(90,162,255,0.25); }
.weapon-edit-hint { position: absolute; z-index: 6; left: 50%; top: 50%; transform: translate(-50%, -50%); padding: 3px 7px; border-radius: 6px; background: rgba(7,15,28,0.86); border: 1px solid rgba(90,162,255,0.45); color: #d9ecff; font-size: calc(8.5px * var(--ui-font-scale)); white-space: nowrap; pointer-events: none; }
.weapon-edit-hint.sub { padding: 1px 4px; font-size: calc(7.5px * var(--ui-font-scale)); }
.main-weapon img { object-fit: contain; padding: 4px; }
.level-tag { position: absolute; z-index: 2; left: 4px; bottom: 4px; font-size: calc(9px * var(--ui-font-scale)); padding: 1px 4px; border-radius: 4px; background: rgba(0,0,0,0.7); color: #dbe7f7; font-family: var(--mono); }
.skill-level-tag { position: absolute; z-index: 3; right: 4px; top: 4px; font-size: calc(8px * var(--ui-font-scale)); font-weight: 700; padding: 1px 4px; border-radius: 4px; background: rgba(8,20,38,0.82); color: #cfe5ff; font-family: var(--mono); white-space: nowrap; }
.weapon-skill-icons { position: absolute; z-index: 3; left: 2px; right: 2px; bottom: 2px; display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 3px; padding: 3px 4px; border-radius: 6px; background: rgba(8,14,24,0.86); pointer-events: auto; }
.weapon-skill-icons.main { left: 4px; right: 4px; bottom: 26px; gap: 4px; padding: 4px; }
.weapon-skill-icons img { width: 24px; height: 24px; object-fit: contain; border-radius: 4px; flex: none; }
.weapon-skill-icons.main img { width: 30px; height: 30px; border-radius: 5px; }
.weapon-skill-fallback { display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 4px; background: linear-gradient(145deg, rgba(90,162,255,0.55), rgba(240,197,107,0.5)); color: #fff; font-size: calc(11px * var(--ui-font-scale)); font-weight: 700; line-height: 1; flex: none; }
.weapon-skill-icons.main .weapon-skill-fallback { width: 30px; height: 30px; border-radius: 5px; font-size: calc(13px * var(--ui-font-scale)); }
.sub-weapons { min-width: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; align-content: center; }
.sub-weapons.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.sub-weapon { width: 100%; height: auto; aspect-ratio: 68 / 62; border-radius: 6px; }
.sub-weapon img { object-fit: contain; padding: 2px; }
.sub-weapon .level-tag { font-size: calc(8px * var(--ui-font-scale)); top: 2px; bottom: auto; left: 2px; padding: 0 3px; }
.sub-weapon .skill-level-tag { font-size: calc(7px * var(--ui-font-scale)); top: 2px; right: 2px; padding: 0 3px; }
.sub-weapon.empty, .sub-summon.empty, .supporter.empty, .empty-slot { background: rgba(255,255,255,0.02); border-style: dashed; color: var(--faint); }
.slot-index { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }

.npc-groups { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); align-items: stretch; gap: 10px; }
.npc-group { display: flex; flex-direction: column; gap: 7px; padding: 9px; border-radius: 10px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.045); min-width: 0; }
.npc-group-back { background: rgba(255,255,255,0.012); }
.npc-group-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.npc-group-title { font-size: calc(11.5px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.npc-group-count { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.npc-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; align-items: start; }
.back-npc-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.npc-card { width: auto; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.npc-portrait { width: 100%; aspect-ratio: 0.8; border-radius: 10px; }
.npc-portrait img { object-fit: cover; }
.npc-card.empty .npc-portrait { opacity: 0.6; }
.arousal-tag { position: absolute; z-index: 2; left: 4px; bottom: 4px; font-size: calc(9px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; background: rgba(0,0,0,0.65); color: #ffd9a8; }
.npc-meta { display: flex; align-items: center; justify-content: space-between; gap: 4px; padding: 0 2px; }
.npc-index { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--text-2); }
.npc-id { font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.npc-abilities { display: flex; align-items: center; gap: 4px; min-height: 12px; padding: 0 2px; }
.ability-dot { width: 11px; height: 11px; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.25); }
.ability-dot.off { opacity: 0.35; }
.no-ability { font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }

.summon-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) minmax(0, 2fr) minmax(0, 1fr); gap: 10px; align-items: stretch; width: 100%; }
.summon-side-column { display: flex; flex-direction: column; align-items: stretch; gap: 6px; min-width: 0; }
.summon-side-column .summon-group-title { text-align: center; }
.summon-group-column { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.summon-group-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.summon-group-title { font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); font-weight: 600; }
.summon-group-count { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.main-summon { width: 100%; height: auto; aspect-ratio: 1 / 2.04; border-radius: 12px; }
.main-summon img, .supporter img { object-fit: contain; padding: 4px; }
.summon-card.editing .main-summon.editable, .summon-card.editing .sub-summon.editable, .summon-card.editing .supporter.editable { cursor: pointer; border-color: rgba(90,162,255,0.55); box-shadow: inset 0 0 0 1px rgba(90,162,255,0.25), 0 0 0 1px rgba(90,162,255,0.12); }
.summon-card.editing .main-summon.editable:hover, .summon-card.editing .sub-summon.editable:hover, .summon-card.editing .supporter.editable:hover { border-color: #5aa2ff; box-shadow: inset 0 0 22px rgba(90,162,255,0.22), 0 0 0 2px rgba(90,162,255,0.25); }
.quick-tag { position: absolute; z-index: 2; left: 6px; top: 6px; font-size: calc(9px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; background: rgba(90,162,255,0.28); color: #d6eaff; }
.sub-summons { display: grid; gap: 4px; width: 100%; }
.sub-main-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.assist-summons-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sub-summon { width: 100%; height: auto; aspect-ratio: 1; border-radius: 10px; }
.sub-summon img { object-fit: contain; padding: 3px; }
.quick-dot { position: absolute; top: 5px; left: 5px; width: 7px; height: 7px; border-radius: 50%; background: #5aa2ff; box-shadow: 0 0 6px rgba(90,162,255,0.8); }
.summon-name-overlay { position: absolute; z-index: 3; left: 0; right: 0; bottom: 0; padding: 10px 3px 3px; font-size: calc(8.5px * var(--ui-font-scale)); line-height: 1.25; color: #f2e6cc; text-align: center; background: linear-gradient(transparent, rgba(4,8,14,0.88)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.supporter-column { justify-content: center; }
.supporter { width: 100%; height: auto; aspect-ratio: 1; border-radius: 12px; }
.supporter-hint { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }

.enhance-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 10px; }
.enhance-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 11px; border-radius: 9px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.045); font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); }
.enhance-item strong { font-size: calc(14px * var(--ui-font-scale)); color: var(--text); font-variant-numeric: tabular-nums; }
.enhance-row.summon-aura-row { grid-template-columns: repeat(auto-fit, minmax(105px, 1fr)); margin-top: -4px; }
.enhance-row.summon-aura-row .enhance-item { padding: 7px 8px; background: rgba(90,162,255,0.055); border-color: rgba(90,162,255,0.14); }
.enhance-row.summon-aura-row .enhance-item strong { font-size: calc(12.5px * var(--ui-font-scale)); color: #cfe5ff; }
.effect-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px 10px; }
.effect-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: 7px; background: rgba(255,255,255,0.025); font-size: calc(11px * var(--ui-font-scale)); }
.effect-item img { width: 86px; height: 22px; object-fit: contain; flex: none; }
.effect-item strong { margin-left: auto; font-variant-numeric: tabular-nums; }
.effect-item strong.max { color: #ffa826; }
.effect-grid.custom { grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 5px 8px; }
.effect-item.custom { justify-content: flex-start; gap: 6px; padding: 6px 7px; min-width: 0; }
.effect-custom-badge { display: inline-grid; place-items: center; width: 20px; height: 20px; flex: none; border-radius: 5px; background: linear-gradient(145deg, rgba(90,162,255,0.55), rgba(240,197,107,0.45)); color: #fff; font-size: calc(8.5px * var(--ui-font-scale)); font-weight: 700; }
.effect-custom-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--text-2); }
.effect-item.custom strong { margin-left: auto; flex: none; color: #ffe08a; font-size: calc(9.5px * var(--ui-font-scale)); font-variant-numeric: tabular-nums; }
.empty-inline { padding: 10px; border-radius: 8px; border: 1px dashed rgba(255,255,255,0.08); color: var(--faint); font-size: calc(11px * var(--ui-font-scale)); text-align: center; }
.empty-actions { margin-top: 8px; }

.npc-skill-details { display: flex; flex-direction: column; gap: 7px; padding-top: 10px; border-top: 1px solid var(--border); }
.npc-skill-details-title { font-size: calc(11px * var(--ui-font-scale)); font-weight: 600; color: var(--muted); }
.npc-skill-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 8px; align-items: stretch; }
.npc-skill-card { padding: 8px 9px; border-radius: 9px; background: rgba(255,255,255,0.022); border: 1px solid rgba(255,255,255,0.045); min-width: 0; }
.npc-skill-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 5px; font-size: calc(11px * var(--ui-font-scale)); color: var(--text-2); }
.npc-skill-title strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.npc-skill-title span { flex: none; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }
.npc-skill-list { display: flex; flex-direction: column; gap: 4px; }
.npc-skill-row { padding: 5px 6px; border-radius: 6px; background: rgba(255,255,255,0.025); border-left: 3px solid #94a3b8; }
.npc-skill-head { display: flex; align-items: center; gap: 6px; }
.npc-skill-name { flex: 1; min-width: 0; font-size: calc(10px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.npc-skill-cd { flex: none; font-size: calc(8.5px * var(--ui-font-scale)); color: #9fcbff; }
.npc-skill-desc { margin-top: 2px; font-size: calc(9px * var(--ui-font-scale)); line-height: 1.5; color: var(--muted); }
.npc-skill-empty { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); padding: 4px 0; }
.summon-info-list { display: flex; flex-direction: column; gap: 6px; padding-top: 10px; margin-top: 10px; border-top: 1px solid var(--border); }
.summon-info-title { font-size: calc(11px * var(--ui-font-scale)); font-weight: 600; color: var(--muted); }
.summon-info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 6px; align-items: stretch; }
.summon-info-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 6px; padding: 6px 8px; border-radius: 7px; background: rgba(255,255,255,0.023); border: 1px solid rgba(255,255,255,0.04); font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); min-width: 0; }
.summon-info-role { flex: none; font-size: calc(8.5px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; background: rgba(90,162,255,0.12); color: #9fcbff; }
.summon-info-item strong { color: var(--text-2); font-weight: 600; }
.summon-info-skill { width: 100%; font-size: calc(9px * var(--ui-font-scale)); line-height: 1.5; color: var(--muted); }
.summon-info-skill small { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); }
.summon-info-empty { width: 100%; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }

.weapon-picker-dialog { width: min(1020px, 100%); height: min(84vh, 780px); }
.weapon-picker-toolbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 10px 16px 0; }
.weapon-picker-toolbar .editor-search { flex: 1 1 190px; min-width: 160px; }
.picker-select { height: 31px; max-width: 170px; border-radius: 8px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text-2); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); padding: 0 7px; outline: none; }
.picker-skill-level { display: inline-flex; align-items: center; gap: 5px; height: 31px; padding: 0 7px; border-radius: 8px; border: 1px solid var(--border); background: rgba(255,255,255,0.025); color: var(--muted); font-size: calc(9.5px * var(--ui-font-scale)); white-space: nowrap; }
.picker-skill-level input { width: 54px; height: 24px; padding: 0 5px; border-radius: 6px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); outline: none; }
.weapon-picker-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 16px 6px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.weapon-picker-catalog { padding: 0 16px 4px; }
.picker-more { margin: 4px auto 10px; }
.loadout-editor-mask { position: fixed; inset: 0; z-index: 1200; display: grid; place-items: center; padding: 22px; background: rgba(4,8,16,0.72); backdrop-filter: blur(4px); }
.loadout-editor { width: min(1080px, 100%); height: min(86vh, 820px); display: flex; flex-direction: column; border-radius: 14px; border: 1px solid var(--border); background: var(--surface); color: var(--text-2); box-shadow: 0 24px 70px rgba(0,0,0,0.5); overflow: hidden; }
.editor-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 14px 16px 12px; border-bottom: 1px solid var(--border); }
.editor-head h3 { margin: 0; font-size: calc(16px * var(--ui-font-scale)); color: var(--text); }
.editor-head p { margin: 4px 0 0; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); line-height: 1.5; }
.editor-close { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 8px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--muted); cursor: pointer; flex: none; }
.editor-close:hover { color: var(--text); background: rgba(255,255,255,0.08); }
.editor-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 310px minmax(0, 1fr); gap: 12px; padding: 12px 16px; overflow: hidden; }
.editor-slots { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 9px; padding-right: 3px; }
.editor-section-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: calc(11px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.editor-section-title small { font-size: calc(9px * var(--ui-font-scale)); font-weight: 400; color: var(--faint); }
.editor-weapon-slots { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.editor-summon-slots { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.editor-slot { position: relative; height: 72px; padding: 5px; border-radius: 9px; border: 1px solid var(--border); border-style: dashed; background: rgba(255,255,255,0.025); color: var(--faint); cursor: pointer; display: grid; place-items: center; overflow: hidden; font-family: inherit; }
.editor-slot.summon { height: 82px; }
.editor-slot:hover { border-color: rgba(90,162,255,0.45); }
.editor-slot.filled { border-style: solid; background: rgba(255,255,255,0.035); }
.editor-slot.active { border-color: #5aa2ff; box-shadow: 0 0 0 1px rgba(90,162,255,0.45), inset 0 0 18px rgba(90,162,255,0.12); }
.editor-slot img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; border-radius: 5px; pointer-events: none; }
.editor-slot > svg { opacity: 0.45; }
.editor-slot-label { position: absolute; z-index: 2; left: 4px; top: 4px; padding: 1px 4px; border-radius: 3px; background: rgba(5,10,18,0.78); color: #d8e6f8; font-size: calc(8px * var(--ui-font-scale)); }
.editor-slot-level { position: absolute; z-index: 2; right: 4px; bottom: 4px; padding: 1px 4px; border-radius: 3px; background: rgba(5,10,18,0.78); color: #cfe5ff; font-family: var(--mono); font-size: calc(8px * var(--ui-font-scale)); }
.editor-slot-name { position: absolute; z-index: 2; left: 0; right: 0; bottom: 0; padding: 10px 4px 3px; background: linear-gradient(transparent, rgba(4,8,14,0.9)); color: #f2e6cc; text-align: center; font-size: calc(8px * var(--ui-font-scale)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.editor-active-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 8px 9px; border-radius: 8px; border: 1px solid var(--border); background: rgba(255,255,255,0.025); font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.editor-active-row label { display: inline-flex; align-items: center; gap: 5px; color: var(--text-2); }
.editor-active-row input { width: 58px; height: 26px; padding: 0 5px; border-radius: 6px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text-2); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); outline: none; }
.editor-catalog-wrap { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.editor-filter-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.editor-search { flex: 1; min-width: 170px; height: 31px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text); font-family: inherit; font-size: calc(11px * var(--ui-font-scale)); outline: none; }
.editor-search:focus { border-color: rgba(90,162,255,0.55); }
.editor-element-filters { display: flex; gap: 3px; flex-wrap: wrap; }
.editor-element-filters button { height: 27px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--muted); font-family: inherit; font-size: calc(9.5px * var(--ui-font-scale)); cursor: pointer; }
.editor-element-filters button.active { border-color: rgba(90,162,255,0.48); background: rgba(90,162,255,0.16); color: #cfe5ff; }
.editor-catalog-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.editor-catalog { flex: 1; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 6px; align-content: start; padding-right: 3px; }
.editor-catalog-item { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 5px; border-radius: 8px; border: 1px solid var(--border); background: rgba(255,255,255,0.025); color: inherit; text-align: left; cursor: pointer; font-family: inherit; }
.editor-catalog-item:hover { border-color: rgba(90,162,255,0.42); background: rgba(90,162,255,0.07); }
.editor-catalog-item.selected { border-color: #5aa2ff; background: rgba(90,162,255,0.14); }
.editor-catalog-img { width: 42px; height: 42px; border-radius: 6px; flex: none; }
.editor-catalog-img img { object-fit: contain; padding: 2px; }
.editor-catalog-info { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.editor-catalog-info strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(10px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.editor-catalog-info span { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: calc(8.5px * var(--ui-font-scale)); color: var(--muted); }
.editor-catalog-info small { color: var(--faint); font-family: var(--mono); font-size: calc(8px * var(--ui-font-scale)); }
.editor-element-badge { font-style: normal; padding: 0 4px; border-radius: 3px; background: rgba(90,162,255,0.14); color: #9fcbff; }
.editor-more { align-self: center; flex: none; }
.editor-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 16px; border-top: 1px solid var(--border); }
.editor-foot-actions { display: flex; align-items: center; gap: 7px; margin-left: auto; }
.editor-error { color: #ff9c9c; font-size: calc(10px * var(--ui-font-scale)); }
@media (max-width: 760px) {
  .loadout-editor-mask { padding: 8px; }
  .loadout-editor { height: 95vh; }
  .editor-body { grid-template-columns: 1fr; overflow-y: auto; }
  .editor-slots { overflow: visible; }
  .editor-catalog { max-height: 42vh; }
}
@media (max-width: 1150px) {
  .leader-card, .effect-card, .weapon-card, .party-npc-card, .summon-card { grid-column: span 12; grid-row: auto; }
  .npc-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .back-npc-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 900px) {
  .summon-layout { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .summon-group-column { grid-column: span 1; }
  .effect-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .npc-groups { grid-template-columns: 1fr; }
}
</style>
