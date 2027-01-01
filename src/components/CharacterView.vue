<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import HoverTip from './HoverTip.vue'
import SummonCollection from './SummonCollection.vue'
import WeaponCollection from './WeaponCollection.vue'
import { abilityIcon, assetImg, bonusIcon, hideBroken, officialUrl } from '../gameAssets'
import { getGbfSkillColor, getGbfSkillInfo, translateGbfEntity, translateGbfText } from '../i18n/gbfZh'
import { WIKI_CHARACTERS } from '../i18n/wiki/characters.js'
import { CHARACTER_RATINGS, CHARACTER_RATINGS_BY_NAME } from '../i18n/wiki/character-ratings'
import { CHARACTER_META } from '../i18n/wiki/characters-meta'
import { ETERNAL_EVOKER_MATERIALS } from '../i18n/wiki/eternal-evoker-materials'
import { formatNumber } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})

const language = computed(() => ['zh', 'en'].includes(props.state.dataLanguage) ? props.state.dataLanguage : 'zh')
const t = value => translateGbfText(value, language.value)
const ownedCharacters = computed(() => Array.isArray(coreView.value?.characters) ? coreView.value.characters : [])
const characters = computed(() => {
  const list = []
  const seen = new Set()
  for (const character of ownedCharacters.value) {
    const masterId = String(character?.masterId || '')
    if (masterId)
      seen.add(masterId)
    list.push({ ...character, owned: true })
  }
  for (const [masterId, meta] of Object.entries(CHARACTER_META)) {
    if (seen.has(masterId))
      continue
    list.push({
      masterId: Number(masterId),
      paramId: `master-${masterId}`,
      owned: false,
      name: meta.name || '',
      rarity: meta.rarity || null,
      attribute: meta.element || null,
      ability: [],
      artifact: [],
      exlb: [],
      masteryBonus: [],
      lbNodes: [],
    })
  }
  return list
})
const weapons = computed(() => Array.isArray(coreView.value?.weapons) ? coreView.value.weapons : [])
const summons = computed(() => Array.isArray(coreView.value?.summons) ? coreView.value.summons : [])
const initialTab = new URLSearchParams(location.search).get('tab') || ''
const activeTab = ref(['characters', 'weapons', 'summons'].includes(initialTab) ? initialTab : 'characters')
const search = ref('')
const filter = ref('all')
const attributeFilter = ref('')
const rarityFilter = ref('3')
const limitedFilter = ref('')
const raceFilter = ref('')
const weaponFilter = ref('')
const hideUnowned = ref(true)
const sortBy = ref('id')
const sortDir = ref('asc')
const page = ref(1)
const pageSize = ref(24)
const expandedId = ref(null)
const lbPlans = ref({})
const planSaving = ref(false)
const syncedRatings = ref({ fetchedAt: 0, ratings: {}, byName: {}, syncing: false })
const ratingSyncing = ref(false)
const databaseSync = ref(null)
const databaseUpdateMessage = ref('')
const databaseUpdateWarning = ref(false)
const materialRefreshing = ref(false)
const materialMessage = ref('')
let unsubscribeRatings = null

const attributeLabels = { 1: '火', 2: '水', 3: '土', 4: '风', 5: '光', 6: '暗', 9: '特殊' }
const rarityLabels = { 3: 'SSR', 2: 'SR', 1: 'R' }
const formLabels = { 1: '平衡', 2: '攻击', 3: '防御', 4: '连击' }
const raceLabels = { 1: '人类', 2: '兽耳族', 3: '牛族', 4: '豆丁族', 5: '星晶兽', 6: '其他' }
const weaponTypeLabels = { 1: '剑', 2: '短剑', 3: '枪', 4: '斧', 5: '杖', 6: '铳', 7: '拳', 8: '弓', 9: '琴', 10: '刀', 99: '其他' }
const limitedOptions = ['常驻', '限定', '神将', '泳装', '浴衣', '圣诞', '情人节', '万圣', '周年', '盛装', '联动', '活动', '活动赠送', '主线', '四圣', '十天众', '十贤者']
const bonusGroupLabels = {
  'EXリミットボーナス': 'EX Limit Bonus',
  'エーテリアルプラス': 'Ethereal Plus',
  'エクステンドボーナス': 'Extend Bonus',
  'マスタリーボーナス': 'Mastery Bonus',
}

function charMasterId(character) {
  return String(character?.masterId || String(character?.deckImageId || '').match(/^(\d+)/)?.[1] || '')
}

function charMeta(character) {
  return CHARACTER_META[charMasterId(character)] || null
}

function charRarity(character) {
  const meta = charMeta(character)
  if (meta?.rarity)
    return Number(meta.rarity)
  const rarity = Number(character?.rarity) || 0
  if (!rarity)
    return 0
  return rarity >= 4 ? 3 : rarity >= 3 ? 2 : 1
}

function rarityLabel(character) {
  return rarityLabels[charRarity(character)] || '—'
}

function charElement(character) {
  const meta = charMeta(character)
  return Number(meta?.element) || Number(character?.attribute) || 0
}

function elementLabel(character) {
  return attributeLabels[charElement(character)] || '—'
}

function charRaces(character) {
  const meta = charMeta(character)
  if (Array.isArray(meta?.races) && meta.races.length)
    return meta.races
  return []
}

function charRaceLabel(character) {
  const races = charRaces(character)
  return races.length ? races.map(id => raceLabels[id] || '其他').join(' / ') : '—'
}

function charLimited(character) {
  return charMeta(character)?.limited || '常驻'
}

function charWeaponTypes(character) {
  const list = charMeta(character)?.weapons
  return Array.isArray(list) ? list.map(Number).filter(Boolean) : []
}

function charWeaponLabel(character) {
  const list = charWeaponTypes(character)
  return list.length ? list.map(id => weaponTypeLabels[id] || `武器${id}`).join(' / ') : '—'
}

function ratingNameKey(value) {
  return String(value || '').normalize('NFKC').replace(/[＆&]/g, '&').replace(/[･・·.\s]/g, '').trim()
}

function characterRating(character) {
  const masterId = charMasterId(character)
  const dynamic = syncedRatings.value || {}
  const byId = dynamic.ratings?.[masterId] || CHARACTER_RATINGS[masterId]
  if (byId)
    return byId
  const name = String(character?.name || '')
  if (!name)
    return null
  const keys = [ratingNameKey(name), ratingNameKey(name.replace(/[（(].*?[)）]/g, ''))]
  for (const key of keys) {
    if (!key)
      continue
    if (dynamic.byName?.[key])
      return dynamic.byName[key]
    if (CHARACTER_RATINGS_BY_NAME[key])
      return CHARACTER_RATINGS_BY_NAME[key]
  }
  return null
}

const ratingSyncTitle = computed(() => {
  const fetchedAt = Number(databaseSync.value?.fetchedAt || syncedRatings.value?.fetchedAt) || 0
  return fetchedAt ? `最近更新：${new Date(fetchedAt).toLocaleString('zh-CN')} · 点击从 huiji 与 gamewith 更新角色 / 武器 / 召唤石数据库` : '点击从 huiji 与 gamewith 更新角色 / 武器 / 召唤石数据库'
})

function ratingValue(character, field) {
  const rating = characterRating(character)
  if (!rating)
    return '—'
  const value = field === 'score' ? rating.score : field === 'farming' ? rating.farming : field === 'auto' ? rating.auto : rating.hard
  return value || '—'
}

function charName(character) {
  const translated = translateGbfEntity('char', charMasterId(character), language.value)
  if (translated)
    return translated
  const meta = charMeta(character)
  const fallback = character?.name || meta?.name || meta?.jp || character?.shortName || ''
  return fallback ? (t(fallback) || fallback) : `角色 ${charMasterId(character) || character?.paramId || ''}`
}

function characterKey(character) {
  return character?.paramId || `master-${charMasterId(character)}`
}

function charSubName(character) {
  const evo = character?.evoName ? (t(character.evoName) || character.evoName) : ''
  return evo && evo !== charName(character) ? evo : ''
}

function charImage(character) {
  const id = character?.detailImageId || character?.deckImageId || (character?.masterId ? `${character.masterId}_01` : '')
  return assetImg('npc', id, 'm')
}

function charArtifactImage(character) {
  return character?.artifactId ? assetImg('artifact', character.artifactId, 's') : ''
}

function hasBasic(character) {
  return character?.attack != null || character?.hp != null || character?.lbClass != null || character?.arousalLevel != null
}

function hasLbDetail(character) {
  return Boolean(character?.lbUpdatedAt || character?.lbNodesUpdatedAt || character?.lbNodes?.length || character?.exlb?.length || character?.masteryBonus?.length)
}

function hasArtifact(character) {
  return Boolean(character?.artifactName || character?.artifact?.length || character?.artifactId)
}

function sortValue(character) {
  switch (sortBy.value) {
    case 'rarity': return charRarity(character)
    case 'level': return Number(character.level) || 0
    case 'evolution': return Number(character.evolution) || 0
    case 'element': return charElement(character)
    case 'limited': return charLimited(character)
    case 'race': return charRaceLabel(character)
    case 'awakened': return Number(character.arousalLevel) || 0
    case 'lbClass': return Number(character.lbClass) || 0
    case 'lbPoints': return Number(character.lbPoints) || 0
    case 'attack': return attackTotal(character) || 0
    case 'hp': return hpTotal(character) || 0
    case 'updated': return Math.max(Number(character.lbUpdatedAt) || 0, Number(character.lbNodesUpdatedAt) || 0, Number(character.detailUpdatedAt) || 0, Number(character.listUpdatedAt) || 0)
    case 'name':
    default: return charName(character)
  }
}

const filteredCharacters = computed(() => {
  const query = search.value.trim().toLowerCase()
  const list = characters.value.filter((character) => {
    if (attributeFilter.value && charElement(character) !== Number(attributeFilter.value))
      return false
    if (rarityFilter.value && charRarity(character) !== Number(rarityFilter.value))
      return false
    if (limitedFilter.value && charLimited(character) !== limitedFilter.value)
      return false
    if (raceFilter.value && !charRaces(character).includes(Number(raceFilter.value)))
      return false
    if (weaponFilter.value && !charWeaponTypes(character).includes(Number(weaponFilter.value)))
      return false
    if (hideUnowned.value && character.owned === false)
      return false
    if (filter.value === 'lb' && !hasLbDetail(character))
      return false
    if (filter.value === 'artifact' && !hasArtifact(character))
      return false
    if (filter.value === 'awakened' && !(Number(character.arousalLevel) > 1))
      return false
    if (!query)
      return true
    const name = charName(character).toLowerCase()
    const masterId = charMasterId(character)
    const paramId = String(character.paramId || '')
    const rawName = String(character.name || '').toLowerCase()
    return name.includes(query) || masterId.includes(query) || paramId.includes(query) || rawName.includes(query)
  })
  const direction = sortDir.value === 'desc' ? -1 : 1
  return list.sort((a, b) => {
    if (sortBy.value === 'id') {
      let result = charElement(a) - charElement(b)
      if (result === 0)
        result = Number(charMasterId(a)) - Number(charMasterId(b))
      if (result === 0)
        result = String(a.paramId || '').localeCompare(String(b.paramId || ''))
      return result * direction
    }
    const va = sortValue(a)
    const vb = sortValue(b)
    let result = 0
    if (typeof va === 'string' || typeof vb === 'string')
      result = String(va).localeCompare(String(vb), 'zh-Hans-CN')
    else
      result = (Number(va) || 0) - (Number(vb) || 0)
    if (result === 0)
      result = charName(a).localeCompare(charName(b), 'zh-Hans-CN')
    return result * direction
  })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredCharacters.value.length / Math.max(1, Number(pageSize.value) || 24))))
const pagedCharacters = computed(() => {
  const size = Math.max(1, Number(pageSize.value) || 24)
  const start = (Math.max(1, Math.min(totalPages.value, page.value)) - 1) * size
  return filteredCharacters.value.slice(start, start + size)
})
const stats = computed(() => ({
  total: characters.value.length,
  basic: characters.value.filter(hasBasic).length,
  lbDetail: characters.value.filter(hasLbDetail).length,
  artifact: characters.value.filter(hasArtifact).length,
  awakened: characters.value.filter(item => Number(item.arousalLevel) > 1).length,
}))

watch([hideUnowned, search, filter, attributeFilter, rarityFilter, limitedFilter, raceFilter, weaponFilter, sortBy, sortDir, pageSize], () => {
  page.value = 1
  expandedId.value = null
})
watch(totalPages, (total) => {
  if (page.value > total)
    page.value = total
})
watch(page, () => {
  expandedId.value = null
})

const materialInventory = computed(() => coreView.value?.materials && typeof coreView.value.materials === 'object' ? coreView.value.materials : {})
const materialsUpdatedAt = computed(() => Number(coreView.value?.materialsUpdatedAt) || 0)
const materialInventoryCount = computed(() => Object.keys(materialInventory.value).length)

function materialDef(character) {
  return ETERNAL_EVOKER_MATERIALS[charMasterId(character)] || null
}

function materialImageUrl(material) {
  if (!material?.imgId)
    return ''
  return officialUrl(`/sp/assets/${material.imgId}.jpg`)
}

function isMaterialStageDone(character, stage) {
  if (!character || character.owned === false)
    return false
  if (stage.kind === 'star')
    return Number(character.evolution || 0) >= Number(stage.target || 0)
  if (stage.kind === 'skill4')
    return (Array.isArray(character.ability) && character.ability.length >= 4) || Number(character.level || 0) >= 80
  if (stage.kind === 'transcendence')
    return Number(character.level || 0) >= Number(stage.targetLevel || stage.target || 9999)
  if (stage.kind === 'domain')
    return Number(character.domainLevel || 0) >= Number(stage.target || 0)
  if (stage.kind === 'polaris')
    return Number(character.polarisLevel || 0) >= Number(stage.target || 0)
  return false
}

function charMaterialPlan(character) {
  const def = materialDef(character)
  if (!def)
    return []
  const inventory = materialInventory.value || {}
  const sections = def.sections.map((section) => {
    const stages = section.stages.map((stage) => {
      const done = isMaterialStageDone(character, stage)
      const materials = stage.materials.map((material) => {
        const currency = material.key === 'currency:rupee'
        const owned = currency ? null : (Number(inventory[material.key]) || 0)
        const missing = currency ? 0 : Math.max(0, Number(material.count) - owned)
        return { ...material, currency, owned, missing, enough: currency || missing === 0 }
      })
      return { ...stage, completed: done, materials }
    })
    const remaining = stages.filter(stage => !stage.completed)
    const next = remaining[0] || null
    const totals = new Map()
    for (const stage of remaining) {
      for (const material of stage.materials) {
        const old = totals.get(material.key) || { key: material.key, name: material.name, imgId: material.imgId, count: 0, currency: material.key === 'currency:rupee' }
        old.count += Number(material.count) || 0
        totals.set(material.key, old)
      }
    }
    const aggregate = [...totals.values()].map((item) => {
      const owned = item.currency ? null : (Number(inventory[item.key]) || 0)
      const missing = item.currency ? 0 : Math.max(0, item.count - owned)
      return { ...item, owned, missing, enough: item.currency || missing === 0 }
    }).sort((a, b) => (b.missing - a.missing) || a.name.localeCompare(b.name, 'zh-Hans-CN'))
    return {
      key: section.key,
      title: section.title,
      stages,
      remaining,
      next,
      aggregate,
      allDone: remaining.length === 0,
      progressUnknown: false,
    }
  })
  return sections
}

function materialSectionSummary(character) {
  const plan = charMaterialPlan(character)
  const nexts = plan.filter(section => section.next).map(section => `${section.title}：${section.next.label}`)
  if (!nexts.length)
    return plan.length ? '全部阶段已完成' : '暂无素材数据'
  return `下一阶段：${nexts[0]}`
}

const eeOverview = computed(() => ['十天众', '十贤者'].map((group) => ({
  group,
  members: Object.entries(ETERNAL_EVOKER_MATERIALS)
    .filter(([, def]) => def.group === group)
    .map(([masterId, def]) => {
      const owned = ownedCharacters.value.find(item => String(item.masterId) === String(masterId))
      const character = owned || {
        masterId: Number(masterId),
        paramId: `master-${masterId}`,
        owned: false,
        name: def.name,
        ability: [],
        artifact: [],
        exlb: [],
        masteryBonus: [],
        lbNodes: [],
      }
      return {
        masterId,
        name: charName(character),
        owned: Boolean(owned),
        level: owned?.level ?? null,
        maxLevel: owned?.maxLevel ?? null,
        evolution: owned?.evolution ?? null,
        maxEvolutionLevel: owned?.maxEvolutionLevel ?? null,
        image: charImage(character),
        summary: materialSectionSummary(character),
      }
    }),
})))
const eeOwnedCount = computed(() => eeOverview.value.reduce((sum, group) => sum + group.members.filter(member => member.owned).length, 0))

async function refreshMaterials() {
  if (materialRefreshing.value)
    return
  materialRefreshing.value = true
  materialMessage.value = ''
  try {
    const result = await window.tarou?.refreshMaterialInventory?.()
    if (result?.ok) {
      materialMessage.value = `已读取 ${result.count || 0} 种持有素材`
      await refreshCoreView()
    }
    else {
      materialMessage.value = result?.error || '读取持有素材失败'
    }
  }
  catch (error) {
    materialMessage.value = `读取持有素材失败：${error?.message || error}`
  }
  finally {
    materialRefreshing.value = false
  }
}

function toggleExpand(character) {
  const key = characterKey(character)
  expandedId.value = expandedId.value === key ? null : key
  if (expandedId.value && materialDef(character) && !materialsUpdatedAt.value && !materialRefreshing.value)
    void refreshMaterials()
}

function hpTotal(character) {
  if (character?.hp == null && character?.bonusHp == null)
    return null
  return (Number(character?.hp) || 0) + (Number(character?.bonusHp) || 0)
}

function attackTotal(character) {
  if (character?.attack == null && character?.bonusAttack == null)
    return null
  return (Number(character?.attack) || 0) + (Number(character?.bonusAttack) || 0)
}

function nodeValue(node) {
  const current = Number(node?.currentLevel) || 0
  const display = Array.isArray(node?.display) ? node.display : []
  return display[current] || ''
}

function nodeNextCost(node) {
  const current = Number(node?.currentLevel) || 0
  const max = Number(node?.maxLevel) || 0
  if (current >= max)
    return ''
  const cost = Number(node?.requireLp?.[current])
  return Number.isFinite(cost) && cost > 0 ? `${cost} LB` : ''
}

function nodeKey(node) {
  return String(node?.id || node?.name || '')
}

function nodeCostToLevel(node, level) {
  const arr = Array.isArray(node?.requireLp) ? node.requireLp : []
  let total = 0
  for (let index = 0; index < Math.max(0, Number(level) || 0); index++)
    total += Number(arr[index]) || 0
  return total
}

function planKey(character) {
  return String(character?.paramId || charMasterId(character) || '')
}

function currentLevels(character) {
  const levels = {}
  for (const node of character?.lbNodes || [])
    levels[nodeKey(node)] = Number(node.currentLevel) || 0
  return levels
}

function planLevelsFor(character) {
  const saved = lbPlans.value[planKey(character)]?.levels
  const levels = currentLevels(character)
  if (saved && typeof saved === 'object') {
    for (const node of character?.lbNodes || []) {
      const key = nodeKey(node)
      if (Object.prototype.hasOwnProperty.call(saved, key))
        levels[key] = Math.max(0, Math.min(Number(node.maxLevel) || 0, Number(saved[key]) || 0))
    }
  }
  return levels
}

function planLevel(character, node) {
  const levels = planLevelsFor(character)
  return Number(levels[nodeKey(node)]) || 0
}

function planCost(character) {
  return (character?.lbNodes || []).reduce((sum, node) => sum + nodeCostToLevel(node, planLevel(character, node)), 0)
}

function currentCost(character) {
  return (character?.lbNodes || []).reduce((sum, node) => sum + nodeCostToLevel(node, Number(node.currentLevel) || 0), 0)
}

function planRemaining(character) {
  return (Number(character?.lbPoints) || 0) - planCost(character)
}

function saveLbPlans() {
  planSaving.value = true
  const payload = JSON.parse(JSON.stringify(lbPlans.value))
  Promise.resolve(window.tarou?.saveCharacterLbPlans?.(payload)).finally(() => {
    setTimeout(() => { planSaving.value = false }, 350)
  })
}

function setPlanLevels(character, levels) {
  const key = planKey(character)
  lbPlans.value = {
    ...lbPlans.value,
    [key]: { levels, updatedAt: Date.now() },
  }
  saveLbPlans()
}

function setPlanLevel(character, node, value) {
  const levels = planLevelsFor(character)
  const max = Number(node?.maxLevel) || 0
  levels[nodeKey(node)] = Math.max(0, Math.min(max, Math.floor(Number(value) || 0)))
  setPlanLevels(character, levels)
}

function stepPlanLevel(character, node, delta) {
  setPlanLevel(character, node, planLevel(character, node) + delta)
}

function applyCurrentPlan(character) {
  setPlanLevels(character, currentLevels(character))
}

function applyMaxPlan(character) {
  const levels = {}
  for (const node of character?.lbNodes || [])
    levels[nodeKey(node)] = Number(node.maxLevel) || 0
  setPlanLevels(character, levels)
}

function clearPlan(character) {
  const levels = {}
  for (const node of character?.lbNodes || [])
    levels[nodeKey(node)] = 0
  setPlanLevels(character, levels)
}

function artifactSkills(character) {
  return Array.isArray(character?.artifact) ? character.artifact : []
}

function cleanSkillText(value) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

function characterAbilities(character) {
  return Array.isArray(character?.ability) ? character.ability.filter(item => item && (item.name || item.description)) : []
}

function abilityDescription(ability) {
  if (!ability)
    return ''
  const manual = getGbfSkillInfo(ability.name, language.value)
  if (manual?.description)
    return t(cleanSkillText(manual.description))
  if (ability.description)
    return t(cleanSkillText(ability.description))
  return ''
}

function abilityCooldown(ability) {
  if (!ability)
    return ''
  if (ability.cooldown !== undefined && ability.cooldown !== null && String(ability.cooldown).trim() !== '')
    return `冷却 ${t(String(ability.cooldown))}`
  const manual = getGbfSkillInfo(ability.name, language.value)
  return manual?.cooldown ? `冷却 ${manual.cooldown}` : ''
}

function abilityIconUrl(ability) {
  const id = ability?.iconId || ability?.rawFields?.class_name || ''
  return id ? abilityIcon(id) : ''
}

function isFinalUncap(character) {
  const evolution = Number(character?.evolution)
  if (Number.isFinite(evolution) && evolution > 0)
    return evolution >= 5
  return Boolean(character?.isAugment) && Number(character?.level || 0) >= 100
}

function isAbilityLearned(ability) {
  if (!ability)
    return true
  const raw = ability.rawFields || {}
  const value = ability.learned ?? ability.isLearned ?? ability.is_learned ?? raw.is_available ?? raw.is_learned ?? raw.learned
  if (value === undefined || value === null || value === '')
    return true
  return value !== false && value !== 0 && value !== '0' && value !== 'false'
}

function characterSpecialSkill(character) {
  const skill = character?.specialSkill
  if (!skill || (!skill.name && !skill.description))
    return null
  return {
    name: t(skill.name || '') || skill.name || '奥义',
    description: t(cleanSkillText(skill.description || '')),
    recast: skill.recast || '',
  }
}

function normalizeSkillName(value) {
  return String(value || '').replace(/[＋+]/g, '').replace(/\s+/g, '').trim()
}

function characterSkillEntries(character) {
  const wiki = WIKI_CHARACTERS[charMasterId(character)]
  const wikiSkills = Array.isArray(wiki?.skills) ? wiki.skills : []
  const activeAbilities = Array.isArray(character?.ability)
    ? character.ability.filter(item => item && (item.name || item.description))
    : []
  const entries = []
  const usedAbilities = new Set()
  let abilityCursor = 0

  if (wikiSkills.length) {
    for (const skill of wikiSkills) {
      const type = String(skill?.type || '')
      const kind = type === '奥义' ? 'ougi' : type === '技能' ? 'skill' : (type.startsWith('被动') ? 'passive' : 'passive')
      const label = kind === 'ougi' ? '奥义' : kind === 'skill' ? '技能' : '被动'
      let gameAbility = null
      if (kind === 'skill') {
        const targetJp = normalizeSkillName(skill.jpName)
        const targetZh = normalizeSkillName(skill.name)
        let matchedIndex = activeAbilities.findIndex((ability, index) => !usedAbilities.has(index)
          && ((targetJp && normalizeSkillName(ability.name) === targetJp)
            || (targetZh && normalizeSkillName(t(ability.name)) === targetZh)))
        if (matchedIndex < 0 && activeAbilities[abilityCursor] && !usedAbilities.has(abilityCursor))
          matchedIndex = abilityCursor
        if (matchedIndex >= 0) {
          usedAbilities.add(matchedIndex)
          gameAbility = activeAbilities[matchedIndex]
        }
        abilityCursor += 1
      }
      const description = cleanSkillText(skill.description || '') || (gameAbility ? abilityDescription(gameAbility) : '')
      entries.push({
        kind,
        label,
        name: t(skill.name || skill.jpName || '') || skill.name || skill.jpName || label,
        description,
        cooldown: String(skill.cooldown || '').trim() || (gameAbility ? abilityCooldown(gameAbility).replace(/^冷却\s*/, '') : ''),
        iconUrl: gameAbility ? abilityIconUrl(gameAbility) : '',
        color: gameAbility ? getGbfSkillColor(gameAbility) : '',
        learned: gameAbility ? isAbilityLearned(gameAbility) : true,
      })
    }
  }

  if (!entries.some(item => item.kind === 'ougi')) {
    const special = characterSpecialSkill(character)
    if (special) {
      entries.unshift({
        kind: 'ougi',
        label: '奥义',
        name: special.name,
        description: special.description,
        cooldown: '',
        iconUrl: '',
        color: '',
        learned: true,
      })
    }
  }
  if (!entries.some(item => item.kind === 'skill')) {
    for (const ability of activeAbilities) {
      entries.push({
        kind: 'skill',
        label: '技能',
        name: t(ability.name) || ability.name || '技能',
        description: abilityDescription(ability),
        cooldown: abilityCooldown(ability).replace(/^冷却\s*/, ''),
        iconUrl: abilityIconUrl(ability),
        color: getGbfSkillColor(ability),
        learned: isAbilityLearned(ability),
      })
    }
  }
  return entries
}

function characterSkillRows(character) {
  const entries = characterSkillEntries(character)
  return [
    { key: 'ougi', label: '奥义', items: entries.filter(item => item.kind === 'ougi') },
    { key: 'skill', label: '技能', items: entries.filter(item => item.kind === 'skill') },
    { key: 'passive', label: '被动', items: entries.filter(item => item.kind === 'passive') },
  ]
}

function skillTooltip(skill) {
  const parts = []
  if (skill.description)
    parts.push(skill.description)
  if (skill.cooldown)
    parts.push(`冷却：${skill.cooldown}`)
  return parts.join('\n') || '暂无详细描述'
}

function bonusGroups(character) {
  const groups = []
  for (const group of character?.exlb || []) {
    if (group?.bonus?.length)
      groups.push(group)
  }
  for (const group of character?.masteryBonus || []) {
    if (group?.bonus?.length)
      groups.push(group)
  }
  return groups
}

function groupLabel(type) {
  return bonusGroupLabels[type] || t(type) || type
}

function refresh() {
  refreshCoreView?.()
  void loadCharacterRatings()
}

async function loadCharacterRatings() {
  try {
    const payload = await window.tarou?.getCharacterRatings?.()
    if (payload && typeof payload === 'object')
      syncedRatings.value = { fetchedAt: Number(payload.fetchedAt) || 0, ratings: payload.ratings || {}, byName: payload.byName || {}, summonRatings: payload.summonRatings || {}, summonByName: payload.summonByName || {}, syncing: Boolean(payload.syncing) }
  }
  catch {}
}

async function loadDatabaseStatus() {
  try {
    const status = await window.tarou?.getDatabaseStatus?.()
    if (status && typeof status === 'object')
      databaseSync.value = status
  }
  catch {}
}

async function syncCharacterRatingsFromWiki() {
  if (ratingSyncing.value)
    return
  ratingSyncing.value = true
  databaseUpdateMessage.value = ''
  databaseUpdateWarning.value = false
  try {
    const payload = await (window.tarou?.updateDatabase?.() || window.tarou?.syncCharacterRatings?.())
    if (payload && typeof payload === 'object') {
      if (payload.ratings || payload.fetchedAt)
        syncedRatings.value = { fetchedAt: Number(payload.fetchedAt) || 0, ratings: payload.ratings || {}, byName: payload.byName || {}, summonRatings: payload.summonRatings || {}, summonByName: payload.summonByName || {}, syncing: Boolean(payload.syncing) }
      if (payload.databaseSync)
        databaseSync.value = payload.databaseSync
      const huiji = payload.databaseSync?.huiji || payload.huiji
      const warnings = Array.isArray(payload.warnings) ? payload.warnings : (Array.isArray(payload.databaseSync?.warnings) ? payload.databaseSync.warnings : [])
      if (huiji) {
        const parts = []
        if (huiji.characters)
          parts.push(`角色 ${huiji.characters.pages}`)
        if (huiji.weapons)
          parts.push(`武器 ${huiji.weapons.pages}`)
        if (huiji.summons)
          parts.push(`召唤石 ${huiji.summons.pages}`)
        databaseUpdateMessage.value = `数据库已更新：huiji ${parts.join(' / ')} 条页面；gamewith 评分已同步${warnings.length ? ` · ${warnings.join('；')}` : ''}`
        databaseUpdateWarning.value = warnings.length > 0
      }
      else {
        databaseUpdateMessage.value = warnings.length ? `数据库部分更新：${warnings.join('；')}` : '数据库已更新：gamewith 评分已同步，huiji 未返回数据'
        databaseUpdateWarning.value = true
      }
    }
  }
  catch (error) {
    databaseUpdateMessage.value = `更新数据库失败：${error?.message || error}`
    databaseUpdateWarning.value = true
  }
  finally {
    ratingSyncing.value = false
  }
}

onMounted(async () => {
  try {
    const plans = await window.tarou?.getCharacterLbPlans?.()
    lbPlans.value = plans && typeof plans === 'object' && !Array.isArray(plans) ? plans : {}
  }
  catch {
    lbPlans.value = {}
  }
  await loadCharacterRatings()
  await loadDatabaseStatus()
  unsubscribeRatings = window.tarou?.onCharacterRatingsUpdated?.((payload) => {
    if (payload && typeof payload === 'object')
      syncedRatings.value = { fetchedAt: Number(payload.fetchedAt) || 0, ratings: payload.ratings || {}, byName: payload.byName || {}, syncing: Boolean(payload.syncing) }
  })
})

onBeforeUnmount(() => {
  unsubscribeRatings?.()
})
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">COLLECTION</div>
        <h1>养成档案</h1>
        <p>记录角色、武器与召唤石的养成数据：等级、上限解放、技能、Limit Bonus、觉醒、神器、攻击力与 HP 等。</p>
      </div>
      <div class="header-actions">
        <span class="heading-badge accent">{{ characters.length + weapons.length + summons.length }} 条记录</span>
        <button class="btn ghost" :disabled="ratingSyncing" :title="ratingSyncTitle" @click="syncCharacterRatingsFromWiki"><AppIcon name="download" :size="14" /> {{ ratingSyncing ? '更新中…' : '更新数据库' }}</button>
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <p v-if="databaseUpdateMessage" class="database-update-message" :class="{ warn: databaseUpdateWarning }">{{ databaseUpdateMessage }}</p>

    <div class="collection-tabs">
      <button class="collection-tab" :class="{ active: activeTab === 'characters' }" type="button" @click="activeTab = 'characters'">
        <AppIcon name="users" :size="15" /> 角色 <span>{{ characters.length }}</span>
      </button>
      <button class="collection-tab" :class="{ active: activeTab === 'weapons' }" type="button" @click="activeTab = 'weapons'">
        <AppIcon name="swords" :size="15" /> 武器 <span>{{ weapons.length }}</span>
      </button>
      <button class="collection-tab" :class="{ active: activeTab === 'summons' }" type="button" @click="activeTab = 'summons'">
        <AppIcon name="sparkles" :size="15" /> 召唤石 <span>{{ summons.length }}</span>
      </button>
    </div>

    <template v-if="activeTab === 'characters'">
    <div class="character-stats">
      <div class="character-stat">
        <span>角色总数</span>
        <strong>{{ stats.total }}</strong>
        <small>来自角色列表</small>
      </div>
      <div class="character-stat">
        <span>已读取基础数值</span>
        <strong>{{ stats.basic }}</strong>
        <small>HP / 攻击力 / LB / 觉醒</small>
      </div>
      <div class="character-stat">
        <span>已读取 Limit Bonus 详情</span>
        <strong>{{ stats.lbDetail }}</strong>
        <small>含节点、EX / Mastery Bonus</small>
      </div>
      <div class="character-stat">
        <span>已装备神器</span>
        <strong>{{ stats.artifact }}</strong>
        <small>已觉醒 {{ stats.awakened }} 名</small>
      </div>
    </div>

    <section class="card character-module">
      <div class="card-heading">
        <div>
          <h3>角色记录</h3>
          <p>浏览游戏内角色列表 / 角色详情 / Limit Bonus 页面时自动采集；每个角色独立保存，可展开查看完整信息</p>
        </div>
        <span class="heading-badge">{{ filteredCharacters.length }} 条结果</span>
      </div>

      <div class="character-toolbar">
        <label class="character-search">
          <AppIcon name="search" :size="14" />
          <input v-model="search" placeholder="搜索角色名称、编号或 Master ID" autocomplete="off">
        </label>
        <div class="character-filters">
          <select v-model="attributeFilter" class="filter-select" title="按属性筛选">
            <option value="">全部属性</option>
            <option value="1">火</option>
            <option value="2">水</option>
            <option value="3">土</option>
            <option value="4">风</option>
            <option value="5">光</option>
            <option value="6">暗</option>
            <option value="9">特殊</option>
          </select>
          <select v-model="rarityFilter" class="filter-select" title="按稀有度筛选">
            <option value="">全部稀有度</option>
            <option value="3">SSR</option>
            <option value="2">SR</option>
            <option value="1">R</option>
          </select>
          <select v-model="limitedFilter" class="filter-select" title="按限定类型筛选">
            <option value="">全部限定类型</option>
            <option v-for="item in limitedOptions" :key="item" :value="item">{{ item }}</option>
          </select>
          <select v-model="raceFilter" class="filter-select" title="按种族筛选">
            <option value="">全部种族</option>
            <option v-for="(label, id) in raceLabels" :key="id" :value="String(id)">{{ label }}</option>
          </select>
          <select v-model="weaponFilter" class="filter-select" title="按得意武器筛选">
            <option value="">全部得意武器</option>
            <option v-for="(label, id) in weaponTypeLabels" :key="id" :value="String(id)">{{ label }}</option>
          </select>
        </div>
        <div class="character-filters sort-filters">
          <select v-model="sortBy" class="filter-select" title="排序字段">
            <option value="id">按 ID / 属性排序（默认）</option>
            <option value="name">按名称排序</option>
            <option value="level">按角色等级排序</option>
            <option value="evolution">按上限解放排序</option>
            <option value="rarity">按稀有度排序</option>
            <option value="element">按属性排序</option>
            <option value="limited">按限定类型排序</option>
            <option value="race">按种族排序</option>
            <option value="awakened">按觉醒等级排序</option>
            <option value="lbClass">按 LB Class 排序</option>
            <option value="lbPoints">按持有 LB 排序</option>
            <option value="attack">按攻击力排序</option>
            <option value="hp">按 HP 排序</option>
            <option value="updated">按最近更新排序</option>
          </select>
          <button class="filter-btn sort-dir" type="button" @click="sortDir = sortDir === 'asc' ? 'desc' : 'asc'">{{ sortDir === 'asc' ? '升序 ↑' : '降序 ↓' }}</button>
        </div>
        <div class="character-filters status-filters">
          <label class="hide-unowned-toggle"><input v-model="hideUnowned" type="checkbox"><span>隐藏未获得</span></label>
          <button class="filter-btn" :class="{ active: filter === 'all' }" @click="filter = 'all'">全部状态</button>
          <button class="filter-btn" :class="{ active: filter === 'lb' }" @click="filter = 'lb'">已读 Limit Bonus</button>
          <button class="filter-btn" :class="{ active: filter === 'artifact' }" @click="filter = 'artifact'">已装备神器</button>
          <button class="filter-btn" :class="{ active: filter === 'awakened' }" @click="filter = 'awakened'">已觉醒</button>
        </div>
      </div>

      <details class="ee-overview-card" :open="limitedFilter === '十贤者' || limitedFilter === '十天众'">
        <summary>十贤者 / 十天众 等级与养成进度 <span>已识别 {{ eeOwnedCount }} / 20 名</span></summary>
        <div class="ee-overview-groups">
          <section v-for="group in eeOverview" :key="group.group" class="ee-overview-group">
            <h4>{{ group.group }}</h4>
            <div class="ee-overview-grid">
              <div v-for="member in group.members" :key="member.masterId" class="ee-overview-item" :class="{ unowned: !member.owned }">
                <div class="ee-overview-avatar img-shell">
                  <AppIcon name="user" :size="16" />
                  <img v-if="member.image" :src="member.image" alt="" draggable="false" @error="hideBroken">
                </div>
                <div class="ee-overview-info">
                  <strong>{{ member.name }}</strong>
                  <span v-if="member.owned">Lv.{{ member.level ?? '—' }}{{ member.maxLevel ? ` / ${member.maxLevel}` : '' }} · 上限解放 {{ member.evolution ?? '—' }}</span>
                  <span v-else>未读取到角色</span>
                  <small>{{ member.summary }}</small>
                </div>
              </div>
            </div>
          </section>
        </div>
      </details>

      <div v-if="pagedCharacters.length" class="character-grid">
        <article
          v-for="character in pagedCharacters"
          :key="characterKey(character)"
          class="character-card"
          :class="{ expanded: expandedId === characterKey(character), augmented: isFinalUncap(character), unowned: character.owned === false }"
        >
          <div class="character-summary">
            <div class="character-visual">
              <div class="character-portrait img-shell">
                <AppIcon name="user" :size="26" />
                <img v-if="charImage(character)" :src="charImage(character)" :alt="charName(character)" draggable="false" @error="hideBroken">
                <span v-if="isFinalUncap(character)" class="augment-tag">终突</span>
              </div>
              <div class="character-skill-icons">
                <template v-for="row in characterSkillRows(character)" :key="row.key">
                  <div v-if="row.items.length" class="skill-icon-row" :class="`row-${row.key}`">
                    <HoverTip
                      v-for="(skill, skillIndex) in row.items"
                      :key="`${row.key}-${skillIndex}`"
                      :title="`${row.label} · ${skill.name}`"
                      :content="skillTooltip(skill)"
                    >
                      <span class="skill-icon-btn" :class="[`skill-${row.key}`, { unlearned: skill.learned === false }]">
                        <img v-if="skill.iconUrl" :src="skill.iconUrl" alt="" draggable="false" @error="hideBroken">
                        <AppIcon v-else :name="row.key === 'ougi' ? 'sparkles' : row.key === 'skill' ? 'bolt' : 'shield'" :size="12" />
                      </span>
                    </HoverTip>
                  </div>
                </template>
              </div>
            </div>
            <div class="character-main">
              <div class="character-title">
                <div class="character-name-wrap">
                  <strong :title="charName(character)">{{ charName(character) }}</strong>
                  <span v-if="charSubName(character)" class="character-subname" :title="charSubName(character)">{{ charSubName(character) }}</span>
                </div>
                <button class="detail-toggle" type="button" @click="toggleExpand(character)">
                  {{ expandedId === characterKey(character) ? '收起' : '详情' }}
                </button>
              </div>
              <div class="character-ids">
                <span>Master {{ charMasterId(character) || '—' }}</span>
                <span>ID {{ character.paramId }}</span>
              </div>
              <div class="character-level-line">
                <span>角色等级 <strong>Lv.{{ character.level ?? '—' }}<template v-if="character.maxLevel"> / {{ character.maxLevel }}</template></strong></span>
                <span>上限解放 <strong>{{ character.evolution ?? '—' }} / {{ character.maxEvolutionLevel ?? '—' }}</strong></span>
                <span v-if="character.releaseMaxEvolutionLevel">开放上限 {{ character.releaseMaxEvolutionLevel }}</span>
              </div>
              <div class="character-tags">
                <span class="meta-tag rarity" :class="`rarity-${charRarity(character)}`">{{ rarityLabel(character) }}</span>
                <span v-if="character.owned === false" class="meta-tag unowned-tag">未拥有</span>
                <span class="meta-tag">{{ elementLabel(character) }}</span>
                <span class="meta-tag">{{ charLimited(character) }}</span>
                <span v-if="charRaceLabel(character) !== '—'" class="meta-tag">{{ charRaceLabel(character) }}</span>
              </div>
              <div class="character-ratings" title="评分数据来源：gamewith.jp 角色评价一览">
                <div class="rating-item score"><span class="rating-label">评分</span><strong class="rating-value">{{ ratingValue(character, 'score') }}</strong></div>
                <div class="rating-item"><span class="rating-label">周回</span><strong class="rating-value">{{ ratingValue(character, 'farming') }}</strong></div>
                <div class="rating-item"><span class="rating-label">全自动</span><strong class="rating-value">{{ ratingValue(character, 'auto') }}</strong></div>
                <div class="rating-item"><span class="rating-label">高难度</span><strong class="rating-value">{{ ratingValue(character, 'hard') }}</strong></div>
              </div>
              <div class="character-quick-stats">
                <div class="quick-stat">
                  <span>HP</span>
                  <strong>{{ formatNumber(hpTotal(character)) }}</strong>
                </div>
                <div class="quick-stat">
                  <span>攻击力</span>
                  <strong>{{ formatNumber(attackTotal(character)) }}</strong>
                </div>
                <div class="quick-stat">
                  <span>觉醒</span>
                  <strong>{{ character.arousalLevel ? `Lv.${character.arousalLevel}` : '—' }}</strong>
                </div>
                <div class="quick-stat">
                  <span>LB</span>
                  <strong>{{ character.lbClass ? `C.${character.lbClass}` : '—' }}</strong>
                </div>
              </div>
              <div v-if="hasArtifact(character)" class="character-artifact-line">
                <AppIcon name="sparkles" :size="13" />
                <span>{{ character.artifactName ? t(character.artifactName) || character.artifactName : `神器 #${character.artifactId || ''}` }}</span>
                <em>{{ artifactSkills(character).length }} 个技能</em>
              </div>
            </div>
          </div>

          <div v-if="expandedId === characterKey(character)" class="character-detail">
            <div class="detail-grid">
              <div class="detail-box">
                <div class="detail-box-title">基础数值</div>
                <div class="detail-kv"><span>HP</span><strong>{{ formatNumber(character.hp) }}</strong></div>
                <div class="detail-kv"><span>HP 加成</span><strong>+{{ formatNumber(character.bonusHp) }}</strong></div>
                <div class="detail-kv"><span>HP 合计</span><strong>{{ formatNumber(hpTotal(character)) }}</strong></div>
                <div class="detail-kv"><span>攻击力</span><strong>{{ formatNumber(character.attack) }}</strong></div>
                <div class="detail-kv"><span>攻击力加成</span><strong>+{{ formatNumber(character.bonusAttack) }}</strong></div>
                <div class="detail-kv"><span>攻击力合计</span><strong>{{ formatNumber(attackTotal(character)) }}</strong></div>
                <div class="detail-kv"><span>角色等级</span><strong>{{ character.level ? `Lv.${character.level}` : '—' }}</strong></div>
                <div class="detail-kv"><span>等级上限</span><strong>{{ character.maxLevel || '—' }}</strong></div>
                <div class="detail-kv"><span>上限解放</span><strong>{{ character.evolution ?? '—' }}{{ character.maxEvolutionLevel ? ` / ${character.maxEvolutionLevel}` : '' }}</strong></div>
                <div class="detail-kv"><span>开放上限解放</span><strong>{{ character.releaseMaxEvolutionLevel ?? '—' }}</strong></div>
                <div class="detail-kv"><span>得意武器</span><strong>{{ charWeaponLabel(character) }}</strong></div>
              </div>

              <div class="detail-box">
                <div class="detail-box-title">Limit Bonus</div>
                <div class="detail-kv"><span>LB Class</span><strong>{{ character.lbClass ?? '—' }}</strong></div>
                <div class="detail-kv"><span>持有 LB</span><strong>{{ formatNumber(character.lbPoints) }}</strong></div>
                <div class="detail-kv"><span>交换资源</span><strong>{{ formatNumber(character.lbGem) }}</strong></div>
                <div class="detail-kv"><span>下次强化所需 LB</span><strong>{{ character.lbNextCost ? formatNumber(character.lbNextCost) : '—' }}</strong></div>
                <div class="detail-kv"><span>交换效率</span><strong>{{ character.lbExchangeRate ? `${character.lbExchangeRate}%` : '—' }}</strong></div>
                <div class="detail-kv"><span>LB 详情更新时间</span><strong>{{ character.lbUpdatedAt ? new Date(character.lbUpdatedAt).toLocaleString('zh-CN') : '—' }}</strong></div>
              </div>

              <div class="detail-box">
                <div class="detail-box-title">觉醒</div>
                <div class="detail-kv"><span>觉醒等级</span><strong>{{ character.arousalLevel ? `Lv.${character.arousalLevel}` : '—' }}</strong></div>
                <div class="detail-kv"><span>觉醒形态</span><strong>{{ character.awakeningFormName || formLabels[character.awakeningForm] || character.arousalForm && formLabels[character.arousalForm] || '—' }}</strong></div>
                <div class="detail-kv"><span>觉醒更新时间</span><strong>{{ character.awakeningUpdatedAt ? new Date(character.awakeningUpdatedAt).toLocaleString('zh-CN') : '—' }}</strong></div>
              </div>
            </div>

            <div v-if="materialDef(character)" class="detail-section ee-material-section">
              <div class="ee-material-head">
                <div>
                  <div class="detail-section-title">养成素材 · {{ materialDef(character).group }}</div>
                  <p class="ee-material-current">
                    <template v-if="character.owned !== false">
                      当前用户：<strong>Lv.{{ character.level ?? '—' }}{{ character.maxLevel ? ` / ${character.maxLevel}` : '' }}</strong>
                      · 上限解放 <strong>{{ character.evolution ?? '—' }}{{ character.maxEvolutionLevel ? ` / ${character.maxEvolutionLevel}` : '' }}</strong>
                      <template v-if="character.phase"> · 阶段 {{ character.phase }}</template>
                    </template>
                    <template v-else>尚未读取到该角色等级，按全部阶段计算</template>
                  </p>
                </div>
                <div class="ee-material-actions">
                  <span class="ee-inventory-status">持有素材：{{ materialInventoryCount ? `${materialInventoryCount} 种` : '未读取' }}<template v-if="materialsUpdatedAt"> · {{ new Date(materialsUpdatedAt).toLocaleString('zh-CN') }}</template></span>
                  <button class="plan-btn" type="button" :disabled="materialRefreshing" @click="refreshMaterials">{{ materialRefreshing ? '读取中…' : '刷新持有素材' }}</button>
                </div>
              </div>
              <div v-if="materialMessage" class="ee-material-message">{{ materialMessage }}</div>
              <div v-if="!materialInventoryCount" class="ee-material-warning">尚未读取到游戏内素材库存。打开游戏内素材列表或点击「刷新持有素材」后会自动记录；当前缺口按持有 0 计算。</div>
              <div class="ee-material-sections">
                <div v-for="section in charMaterialPlan(character)" :key="section.key" class="ee-material-block">
                  <div class="ee-material-block-head">
                    <strong>{{ section.title }}</strong>
                    <span v-if="section.allDone" class="ee-done-tag">已完成</span>
                    <span v-else class="ee-next-tag">下一阶段：{{ section.next.label }}</span>
                    <small v-if="section.progressUnknown && section.remaining.length">该分支进度未在角色栏位中读取，按未完成计算</small>
                  </div>
                  <template v-if="section.next">
                    <div class="ee-material-grid">
                      <div v-for="mat in section.next.materials" :key="mat.key" class="ee-material-item" :class="mat.missing > 0 ? 'missing' : 'enough'">
                        <div class="ee-material-icon img-shell">
                          <AppIcon name="package" :size="12" />
                          <img v-if="materialImageUrl(mat)" :src="materialImageUrl(mat)" alt="" draggable="false" @error="hideBroken">
                        </div>
                        <div class="ee-material-info">
                          <strong :title="mat.name">{{ mat.name }}</strong>
                          <span v-if="mat.currency">游戏金币 · 需要 {{ formatNumber(mat.count) }}</span>
                          <span v-else>持有 {{ mat.owned }} / 需要 {{ mat.count }}</span>
                        </div>
                        <em v-if="mat.currency" class="ok">金币</em>
                        <em v-else-if="mat.missing > 0">缺 {{ mat.missing }}</em>
                        <em v-else class="ok">足够</em>
                      </div>
                    </div>
                    <details v-if="section.remaining.length > 1" class="ee-remaining-details">
                      <summary>后续阶段与素材汇总（剩余 {{ section.remaining.length }} 阶段）</summary>
                      <div class="ee-remaining-list">
                        <div v-for="stage in section.remaining.slice(1)" :key="stage.id" class="ee-remaining-stage">
                          <strong>{{ stage.label }}</strong>
                          <div class="ee-material-tags">
                            <span v-for="mat in stage.materials" :key="mat.key">{{ mat.name }} ×{{ mat.count }}</span>
                          </div>
                        </div>
                      </div>
                      <div class="ee-aggregate-title">全部剩余阶段素材缺口汇总</div>
                      <div class="ee-material-grid compact">
                        <div v-for="mat in section.aggregate" :key="mat.key" class="ee-material-item" :class="mat.missing > 0 ? 'missing' : 'enough'">
                          <div class="ee-material-icon img-shell">
                            <AppIcon name="package" :size="10" />
                            <img v-if="materialImageUrl(mat)" :src="materialImageUrl(mat)" alt="" draggable="false" @error="hideBroken">
                          </div>
                          <div class="ee-material-info">
                            <strong :title="mat.name">{{ mat.name }}</strong>
                            <span v-if="mat.currency">游戏金币 · 总需 {{ formatNumber(mat.count) }}</span>
                            <span v-else>总需 {{ mat.count }} · 持有 {{ mat.owned }}</span>
                          </div>
                          <em v-if="mat.currency" class="ok">金币</em>
                          <em v-else-if="mat.missing > 0">缺 {{ mat.missing }}</em>
                          <em v-else class="ok">足够</em>
                        </div>
                      </div>
                    </details>
                  </template>
                </div>
              </div>
            </div>

            <div class="detail-section">
              <div class="lb-section-head">
                <div class="detail-section-title">Limit Bonus 节点与加点方案</div>
                <template v-if="character.lbNodes?.length">
                  <div class="lb-plan-summary">
                    <span>当前已用 {{ formatNumber(currentCost(character)) }} LB</span>
                    <span>方案消耗 {{ formatNumber(planCost(character)) }} LB</span>
                    <span>持有 {{ formatNumber(character.lbPoints) }} LB</span>
                    <span :class="{ danger: planRemaining(character) < 0 }">剩余 {{ formatNumber(planRemaining(character)) }} LB</span>
                    <span v-if="planSaving" class="plan-saving">保存中…</span>
                  </div>
                  <div class="lb-plan-actions">
                    <button class="plan-btn" type="button" @click="applyCurrentPlan(character)">按当前加点</button>
                    <button class="plan-btn" type="button" @click="applyMaxPlan(character)">满配方案</button>
                    <button class="plan-btn" type="button" @click="clearPlan(character)">清空方案</button>
                  </div>
                </template>
              </div>
              <div v-if="character.lbNodes?.length" class="lb-node-grid">
                <div
                  v-for="node in character.lbNodes"
                  :key="nodeKey(node)"
                  class="lb-node"
                  :class="{ maxed: node.currentLevel >= node.maxLevel && node.maxLevel > 0, planned: planLevel(character, node) !== Number(node.currentLevel), infeasible: planRemaining(character) < 0 }"
                  :title="`${t(node.name) || node.name} Lv.${node.currentLevel}/${node.maxLevel}${nodeValue(node) ? ` · ${nodeValue(node)}` : ''}`"
                >
                  <img v-if="node.kind" :src="bonusIcon(node.kind)" alt="" draggable="false" @error="hideBroken">
                  <span class="lb-node-name">{{ t(node.name) || node.name }}</span>
                  <span class="lb-node-level">当前 Lv.{{ node.currentLevel }}/{{ node.maxLevel }}</span>
                  <span class="lb-node-pips">
                    <i v-for="index in Math.max(1, Number(node.maxLevel) || 1)" :key="index" :class="{ on: index <= node.currentLevel }" />
                  </span>
                  <span v-if="nodeValue(node)" class="lb-node-value">{{ nodeValue(node) }}</span>
                  <span v-else-if="nodeNextCost(node)" class="lb-node-cost">{{ nodeNextCost(node) }}</span>
                  <div class="lb-plan-control">
                    <button type="button" :disabled="planLevel(character, node) <= 0" @click="stepPlanLevel(character, node, -1)">−</button>
                    <span>方案 {{ planLevel(character, node) }}/{{ node.maxLevel }}</span>
                    <button type="button" :disabled="planLevel(character, node) >= (Number(node.maxLevel) || 0)" @click="stepPlanLevel(character, node, 1)">＋</button>
                  </div>
                  <span class="lb-plan-node-cost">方案消耗 {{ formatNumber(nodeCostToLevel(node, planLevel(character, node))) }} LB</span>
                </div>
              </div>
              <div v-else class="empty-inline">暂无 Limit Bonus 节点数据，打开游戏内该角色的 Limit Bonus 页面后自动记录。</div>
            </div>

            <div class="detail-section">
              <div class="detail-section-title">追加强化（EX Limit Bonus / Ethereal Plus / Mastery Bonus）</div>
              <div v-if="bonusGroups(character).length" class="bonus-group-list">
                <div v-for="group in bonusGroups(character)" :key="group.type" class="bonus-group">
                  <div class="bonus-group-title">{{ groupLabel(group.type) }}</div>
                  <div class="bonus-list">
                    <span v-for="(bonus, index) in group.bonus" :key="`${group.type}-${index}`" class="bonus-chip">
                      <img v-if="bonus.icon" :src="bonusIcon(bonus.icon)" alt="" draggable="false" @error="hideBroken">
                      <span>{{ t(bonus.name) || bonus.name }}</span>
                      <strong>{{ bonus.value }}</strong>
                    </span>
                  </div>
                </div>
              </div>
              <div v-else class="empty-inline">暂无追加强化数据，打开游戏内该角色的 Limit Bonus 页面后自动记录。</div>
            </div>

            <div class="detail-section">
              <div class="detail-section-title">角色技能</div>
              <div v-if="characterSpecialSkill(character) || characterAbilities(character).length" class="ability-skill-list">
                <div v-if="characterSpecialSkill(character)" class="ability-skill-row special-ability">
                  <span class="ability-skill-color" style="background: #f0c56b" />
                  <div class="ability-skill-icon">
                    <AppIcon name="sparkles" :size="17" />
                  </div>
                  <div class="ability-skill-main">
                    <div class="ability-skill-head">
                      <span class="ability-skill-kind">奥义</span>
                      <strong>{{ characterSpecialSkill(character).name }}</strong>
                      <em v-if="characterSpecialSkill(character).recast">充能 {{ characterSpecialSkill(character).recast }}%</em>
                    </div>
                    <p v-if="characterSpecialSkill(character).description">{{ characterSpecialSkill(character).description }}</p>
                  </div>
                </div>
                <div
                  v-for="(ability, index) in characterAbilities(character)"
                  :key="`${ability.actionId || index}-${index}`"
                  class="ability-skill-row"
                >
                  <span class="ability-skill-color" :style="{ background: getGbfSkillColor(ability) }" />
                  <div class="ability-skill-icon" :class="{ unlearned: !isAbilityLearned(ability) }">
                    <AppIcon name="bolt" :size="16" />
                    <img v-if="abilityIconUrl(ability)" :src="abilityIconUrl(ability)" alt="" draggable="false" @error="hideBroken">
                  </div>
                  <div class="ability-skill-main">
                    <div class="ability-skill-head">
                      <span class="ability-skill-kind">技能 {{ index + 1 }}</span>
                      <strong>{{ t(ability.name) || ability.name }}</strong>
                      <span v-if="ability.fa" class="fa-tag">FA</span>
                      <em v-if="abilityCooldown(ability)">{{ abilityCooldown(ability) }}</em>
                    </div>
                    <p v-if="abilityDescription(ability)">{{ abilityDescription(ability) }}</p>
                  </div>
                </div>
              </div>
              <div v-else class="empty-inline">暂无角色技能数据，打开游戏内该角色详情页面后自动记录。</div>
            </div>

            <div class="detail-section">
              <div class="detail-section-title">神器</div>
              <div v-if="hasArtifact(character)" class="artifact-box">
                <div class="artifact-head">
                  <div class="artifact-icon img-shell">
                    <AppIcon name="sparkles" :size="20" />
                    <img v-if="charArtifactImage(character)" :src="charArtifactImage(character)" alt="" draggable="false" @error="hideBroken">
                  </div>
                  <div class="artifact-title">
                    <strong>{{ character.artifactName ? t(character.artifactName) || character.artifactName : `神器 #${character.artifactId || ''}` }}</strong>
                    <span v-if="character.artifactId">ID {{ character.artifactId }}</span>
                    <span v-if="character.artifactMaxLevel">最大等级 {{ character.artifactMaxLevel }}</span>
                  </div>
                </div>
                <div v-if="artifactSkills(character).length" class="artifact-skill-list">
                  <div v-for="skill in artifactSkills(character)" :key="`${skill.id}-${skill.level}`" class="artifact-skill">
                    <span class="artifact-skill-level">Lv.{{ skill.level }}</span>
                    <img v-if="skill.icon" :src="bonusIcon(skill.icon)" alt="" draggable="false" @error="hideBroken">
                    <span class="artifact-skill-name">{{ t(skill.name) || skill.name }}</span>
                    <strong>{{ skill.value }}</strong>
                  </div>
                </div>
                <div v-else class="empty-inline">暂无神器技能数据</div>
              </div>
              <div v-else class="empty-inline">未装备神器，或尚未打开该角色详情页面。</div>
            </div>
          </div>
        </article>
      </div>

      <div v-else class="empty-mini character-empty">
        <AppIcon name="users" :size="28" />
        <span>{{ characters.length ? '没有符合筛选条件的角色' : '还没有读取到角色数据；在游戏内打开角色列表 / 角色详情后会自动记录' }}</span>
      </div>

      <div v-if="filteredCharacters.length" class="pagination-bar">
        <label class="page-size-field">每页显示
          <select v-model.number="pageSize" class="filter-select">
            <option :value="12">12 条</option>
            <option :value="24">24 条</option>
            <option :value="48">48 条</option>
            <option :value="96">96 条</option>
            <option :value="200">200 条</option>
          </select>
        </label>
        <div class="pagination-controls">
          <button class="page-btn" type="button" :disabled="page <= 1" @click="page = 1">首页</button>
          <button class="page-btn" type="button" :disabled="page <= 1" @click="page -= 1">上一页</button>
          <span class="page-info">第 {{ page }} / {{ totalPages }} 页 · 共 {{ filteredCharacters.length }} 名角色</span>
          <button class="page-btn" type="button" :disabled="page >= totalPages" @click="page += 1">下一页</button>
          <button class="page-btn" type="button" :disabled="page >= totalPages" @click="page = totalPages">末页</button>
        </div>
      </div>
    </section>
    </template>

    <WeaponCollection v-else-if="activeTab === 'weapons'" :state="state" />
    <SummonCollection v-else :state="state" />
  </div>
</template>

<style scoped>
.database-update-message { margin: -6px 0 12px; padding: 8px 11px; border-radius: 8px; border: 1px solid rgba(74,222,128,0.25); background: rgba(74,222,128,0.08); color: #9be7b5; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.5; }
.database-update-message.warn { border-color: rgba(240,197,107,0.25); background: rgba(240,197,107,0.08); color: #f2d695; }
.collection-tabs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.collection-tab { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 14px; border-radius: 9px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--muted); font-family: inherit; font-size: calc(11px * var(--ui-font-scale)); cursor: pointer; }
.collection-tab:hover { color: var(--text-2); background: rgba(255,255,255,0.055); }
.collection-tab.active { color: #d9ebff; border-color: rgba(90,162,255,0.42); background: rgba(90,162,255,0.12); }
.collection-tab span { padding: 1px 6px; border-radius: 999px; background: rgba(255,255,255,0.07); font-size: calc(9.5px * var(--ui-font-scale)); color: inherit; font-variant-numeric: tabular-nums; }
.character-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
.character-stat { display: flex; flex-direction: column; gap: 4px; padding: 12px 13px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.character-stat span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.character-stat strong { font-size: calc(22px * var(--ui-font-scale)); line-height: 1.15; font-weight: 660; font-variant-numeric: tabular-nums; }
.character-stat small { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }

.character-module { display: flex; flex-direction: column; gap: 12px; }
.character-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid var(--border); }
.character-search { display: flex; align-items: center; gap: 7px; flex: 1 1 260px; min-width: 240px; height: 32px; padding: 0 10px; border-radius: 9px; background: rgba(0,0,0,0.18); border: 1px solid var(--border); color: var(--faint); }
.character-search input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--text); font-family: inherit; font-size: calc(11px * var(--ui-font-scale)); outline: none; }
.character-search input::placeholder { color: var(--faint); }
.character-filters { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.hide-unowned-toggle { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--muted); font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; user-select: none; white-space: nowrap; }
.hide-unowned-toggle input { width: 14px; height: 14px; margin: 0; accent-color: var(--accent); }
.filter-btn { height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--border); background: rgba(255,255,255,0.035); color: var(--muted); font-family: inherit; font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; }
.filter-btn:hover { color: var(--text-2); background: rgba(255,255,255,0.06); }
.filter-btn.active { color: #cfe5ff; border-color: rgba(90,162,255,0.42); background: rgba(90,162,255,0.12); }

.character-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 12px; align-items: start; }
.character-card { border-radius: 12px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.055); padding: 11px; display: flex; flex-direction: column; gap: 10px; min-width: 0; overflow: hidden; }
.character-card.expanded { grid-column: 1 / -1; border-color: rgba(90,162,255,0.25); }
.character-card.unowned { opacity: 0.58; filter: grayscale(0.85); }
.character-card.unowned:hover, .character-card.unowned.expanded { opacity: 0.86; }
.meta-tag.unowned-tag { color: var(--muted); background: rgba(148,163,184,0.16); }
.character-summary { display: flex; gap: 11px; min-width: 0; }
.character-visual { width: 132px; flex: none; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.character-skill-icons { display: flex; flex-direction: column; gap: 4px; }
.skill-icon-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-height: 20px; }
.skill-icon-btn { width: 20px; height: 20px; flex: none; display: grid; place-items: center; border-radius: 4px; border: 1px solid rgba(255,255,255,0.09); background: rgba(255,255,255,0.04); overflow: hidden; color: var(--faint); }
.skill-icon-btn img { width: 100%; height: 100%; object-fit: contain; }
.skill-icon-btn.skill-ougi { color: var(--gold); border-color: rgba(240,197,107,0.25); background: rgba(240,197,107,0.08); }
.skill-icon-btn.skill-skill { color: var(--blue); border-color: rgba(90,162,255,0.22); background: rgba(90,162,255,0.08); }
.skill-icon-btn.skill-passive { color: var(--green); border-color: rgba(74,222,128,0.20); background: rgba(74,222,128,0.07); }
.skill-icon-btn.unlearned { border-color: rgba(148,163,184,0.16); background: rgba(148,163,184,0.05); color: var(--faint); }
.skill-icon-btn.unlearned img { filter: grayscale(1) saturate(0); opacity: 0.52; }
.skill-icon-btn.unlearned > svg { opacity: 0.45; }
.character-portrait { width: 100%; height: auto; aspect-ratio: 7 / 4; border-radius: 8px; flex: none; overflow: hidden; position: relative; display: grid; place-items: center; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.07); color: var(--faint); }
.character-portrait img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; }
.character-portrait > svg { position: absolute; z-index: 0; opacity: 0.45; }
.character-portrait .augment-tag { position: absolute; z-index: 3; left: 4px; top: 4px; padding: 1px 5px; border-radius: 4px; background: rgba(240,197,107,0.9); color: #1a1305; font-size: calc(8px * var(--ui-font-scale)); font-weight: 700; }
.character-portrait .attr-badge { position: absolute; z-index: 3; right: 4px; bottom: 4px; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: calc(9px * var(--ui-font-scale)); font-weight: 700; color: #fff; box-shadow: 0 2px 8px rgba(0,0,0,0.4); }
.attr-1 { background: #d94848; } .attr-2 { background: #367fd1; } .attr-3 { background: #b9852d; } .attr-4 { background: #2f9e62; } .attr-5 { background: #c7aa2f; } .attr-6 { background: #7c5bd6; }
.character-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.character-title { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.character-name-wrap { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.character-name-wrap strong { font-size: calc(13px * var(--ui-font-scale)); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.character-subname { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.detail-toggle { flex: none; height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid rgba(90,162,255,0.22); background: rgba(90,162,255,0.08); color: #9fcbff; font-family: inherit; font-size: calc(9.5px * var(--ui-font-scale)); cursor: pointer; }
.detail-toggle:hover { background: rgba(90,162,255,0.16); color: #d9ebff; }
.character-ids { display: flex; flex-wrap: wrap; gap: 4px 8px; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.character-level-line { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 9px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.character-level-line strong { color: var(--text-2); font-weight: 600; font-variant-numeric: tabular-nums; }
.character-ratings { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
.rating-item { display: flex; flex-direction: column; gap: 1px; padding: 4px 6px; border-radius: 7px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.055); min-width: 0; }
.rating-label { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rating-value { font-size: calc(11.5px * var(--ui-font-scale)); font-weight: 650; color: var(--text-2); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rating-item.score { border-color: rgba(240,197,107,0.22); background: rgba(240,197,107,0.055); }
.rating-item.score .rating-value { color: var(--gold); }
.character-quick-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
.quick-stat { display: flex; flex-direction: column; gap: 1px; padding: 5px 6px; border-radius: 7px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.04); min-width: 0; }
.quick-stat span { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); white-space: nowrap; }
.quick-stat strong { font-size: calc(11px * var(--ui-font-scale)); color: var(--text-2); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.character-artifact-line { display: flex; align-items: center; gap: 5px; min-width: 0; font-size: calc(9.5px * var(--ui-font-scale)); color: #f0d99a; }
.character-artifact-line span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.character-artifact-line em { flex: none; font-style: normal; color: var(--faint); }

.character-detail { display: flex; flex-direction: column; gap: 12px; padding-top: 11px; border-top: 1px solid var(--border); }
.detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(215px, 1fr)); gap: 10px; align-items: stretch; }
.detail-box { padding: 10px 11px; border-radius: 9px; background: rgba(255,255,255,0.022); border: 1px solid rgba(255,255,255,0.045); display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.detail-box-title { font-size: calc(11px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); margin-bottom: 3px; }
.detail-kv { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.detail-kv strong { color: var(--text-2); font-weight: 550; font-variant-numeric: tabular-nums; text-align: right; }
.detail-section { display: flex; flex-direction: column; gap: 7px; }
.detail-section-title { font-size: calc(11px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.lb-node-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(108px, 1fr)); gap: 7px; align-items: stretch; }
.lb-node { position: relative; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 5px 7px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.055); text-align: center; min-width: 0; }
.lb-node.maxed { border-color: rgba(240,197,107,0.28); background: rgba(240,197,107,0.055); }
.lb-node img { width: 30px; height: 30px; object-fit: contain; }
.lb-node-name { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--text-2); line-height: 1.3; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; min-height: calc(9.5px * var(--ui-font-scale) * 2.6); }
.lb-node-level { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.lb-node-pips { display: flex; align-items: center; gap: 3px; }
.lb-node-pips i { width: 7px; height: 7px; border-radius: 50%; background: rgba(255,255,255,0.13); display: block; }
.lb-node-pips i.on { background: #f0c56b; box-shadow: 0 0 6px rgba(240,197,107,0.35); }
.lb-node-value { font-size: calc(9px * var(--ui-font-scale)); color: #ffd88f; font-variant-numeric: tabular-nums; }
.lb-node-cost { font-size: calc(8.5px * var(--ui-font-scale)); color: #9fcbff; }

.bonus-group-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 8px; align-items: stretch; }
.bonus-group { padding: 9px 10px; border-radius: 9px; background: rgba(255,255,255,0.022); border: 1px solid rgba(255,255,255,0.045); display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.bonus-group-title { font-size: calc(10px * var(--ui-font-scale)); font-weight: 600; color: var(--muted); }
.bonus-list { display: flex; flex-wrap: wrap; gap: 5px; }
.bonus-chip { display: inline-flex; align-items: center; gap: 5px; padding: 4px 7px; border-radius: 6px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.045); font-size: calc(9.5px * var(--ui-font-scale)); color: var(--text-2); }
.bonus-chip img { width: 18px; height: 18px; object-fit: contain; flex: none; }
.bonus-chip strong { color: #ffd88f; font-variant-numeric: tabular-nums; }

.ability-skill-list { display: flex; flex-direction: column; gap: 6px; }
.ability-skill-row { display: flex; align-items: flex-start; gap: 8px; padding: 8px 9px; border-radius: 8px; background: rgba(255,255,255,0.022); border: 1px solid rgba(255,255,255,0.045); min-width: 0; }
.ability-skill-row.special-ability { border-color: rgba(240,197,107,0.2); background: rgba(240,197,107,0.04); }
.ability-skill-color { width: 3px; align-self: stretch; border-radius: 999px; flex: none; }
.ability-skill-icon { position: relative; display: grid; place-items: center; width: 32px; height: 32px; flex: none; border-radius: 6px; overflow: hidden; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.06); color: var(--faint); }
.ability-skill-icon img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; }
.ability-skill-icon > svg { position: absolute; z-index: 0; opacity: 0.4; }
.ability-skill-icon.unlearned { background: rgba(148,163,184,0.06); border-color: rgba(148,163,184,0.14); color: var(--faint); }
.ability-skill-icon.unlearned img { filter: grayscale(1) saturate(0); opacity: 0.52; }
.ability-skill-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.ability-skill-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.ability-skill-kind { flex: none; font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); }
.ability-skill-head strong { font-size: calc(11px * var(--ui-font-scale)); color: var(--text); }
.ability-skill-head em { margin-left: auto; flex: none; font-style: normal; color: #9fcbff; font-size: calc(9px * var(--ui-font-scale)); }
.fa-tag { flex: none; font-size: calc(8px * var(--ui-font-scale)); font-weight: 700; padding: 1px 4px; border-radius: 3px; background: rgba(240,197,107,0.12); color: var(--gold); }
.ability-skill-main p { margin: 0; font-size: calc(9.5px * var(--ui-font-scale)); line-height: 1.6; color: var(--muted); white-space: pre-wrap; }
.artifact-box { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 9px; background: rgba(255,255,255,0.022); border: 1px solid rgba(255,255,255,0.045); }
.artifact-head { display: flex; align-items: center; gap: 10px; }
.artifact-icon { position: relative; display: grid; place-items: center; width: 48px; height: 48px; border-radius: 9px; flex: none; overflow: hidden; background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.07); color: var(--faint); }
.artifact-icon img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; }
.artifact-icon > svg { position: absolute; z-index: 0; opacity: 0.4; }
.artifact-title { min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
.artifact-title strong { width: 100%; font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text); }
.artifact-title span { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.artifact-skill-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 5px; }
.artifact-skill { display: flex; align-items: center; gap: 5px; padding: 5px 7px; border-radius: 7px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.04); font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); min-width: 0; }
.artifact-skill-level { flex: none; color: var(--faint); font-family: var(--mono); }
.artifact-skill img { width: 18px; height: 18px; object-fit: contain; flex: none; }
.artifact-skill-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.artifact-skill strong { flex: none; color: #ffd88f; font-variant-numeric: tabular-nums; }
.empty-inline { padding: 10px; border-radius: 8px; border: 1px dashed rgba(255,255,255,0.08); color: var(--faint); font-size: calc(11px * var(--ui-font-scale)); text-align: center; }
.character-empty { min-height: 120px; flex-direction: column; gap: 8px; }
.pagination-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--border); }
.page-size-field { display: flex; align-items: center; gap: 6px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.pagination-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.page-btn { height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--border); background: rgba(255,255,255,0.035); color: var(--text-2); font-family: inherit; font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; }
.page-btn:hover:not(:disabled) { background: rgba(90,162,255,0.12); border-color: rgba(90,162,255,0.3); color: #d9ebff; }
.page-btn:disabled { opacity: 0.38; cursor: default; }
.page-info { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); font-variant-numeric: tabular-nums; }


.character-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.meta-tag { display: inline-flex; align-items: center; padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,0.055); color: var(--muted); font-size: calc(8.5px * var(--ui-font-scale)); white-space: nowrap; }
.meta-tag.rarity.rarity-3 { color: #ffe08a; background: rgba(240,197,107,0.14); }
.meta-tag.rarity.rarity-2 { color: #c9d6e8; background: rgba(148,163,184,0.16); }
.meta-tag.rarity.rarity-1 { color: #b7a08a; background: rgba(160,130,100,0.14); }
.filter-select { height: 29px; max-width: 170px; border-radius: 7px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text-2); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); padding: 0 7px; outline: none; }
.filter-select:focus { border-color: rgba(90,162,255,0.45); }
.sort-filters { margin-left: auto; }
.lb-section-head { display: flex; flex-direction: column; gap: 6px; }
.lb-plan-summary { display: flex; flex-wrap: wrap; gap: 5px 12px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.lb-plan-summary strong { color: var(--text-2); }
.lb-plan-summary .danger { color: #ff9c9c; }
.plan-saving { color: #9fcbff; }
.lb-plan-actions { display: flex; flex-wrap: wrap; gap: 5px; }
.plan-btn { height: 25px; padding: 0 8px; border-radius: 6px; border: 1px solid rgba(90,162,255,0.22); background: rgba(90,162,255,0.08); color: #9fcbff; font-family: inherit; font-size: calc(9.5px * var(--ui-font-scale)); cursor: pointer; }
.plan-btn:hover { background: rgba(90,162,255,0.16); color: #d9ebff; }
.lb-node.planned { border-color: rgba(95,214,200,0.38); background: rgba(95,214,200,0.055); }
.lb-node.infeasible { border-color: rgba(255,107,107,0.3); }
.lb-plan-control { display: flex; align-items: center; gap: 4px; width: 100%; justify-content: center; margin-top: 2px; }
.lb-plan-control button { width: 22px; height: 22px; border-radius: 5px; border: 1px solid var(--border); background: rgba(255,255,255,0.04); color: var(--text-2); cursor: pointer; font-family: inherit; font-size: calc(12px * var(--ui-font-scale)); line-height: 1; padding: 0; }
.lb-plan-control button:hover:not(:disabled) { background: rgba(90,162,255,0.14); color: #fff; }
.lb-plan-control button:disabled { opacity: 0.35; cursor: default; }
.lb-plan-control span { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--text-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
.lb-plan-node-cost { font-size: calc(8px * var(--ui-font-scale)); color: var(--faint); font-variant-numeric: tabular-nums; }

.ee-overview-card { margin-bottom: 14px; border-radius: 12px; border: 1px solid var(--border); background: rgba(255,255,255,0.02); padding: 12px 14px; }
.ee-overview-card summary { cursor: pointer; font-size: calc(13px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); display: flex; align-items: center; gap: 10px; }
.ee-overview-card summary span { font-weight: 400; color: var(--muted); font-size: calc(11px * var(--ui-font-scale)); }
.ee-overview-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 14px; margin-top: 12px; }
.ee-overview-group h4 { margin: 0 0 8px; font-size: calc(12.5px * var(--ui-font-scale)); color: var(--gold); }
.ee-overview-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 8px; }
.ee-overview-item { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 8px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.025); }
.ee-overview-item.unowned { opacity: 0.62; }
.ee-overview-avatar { position: relative; overflow: hidden; display: grid; place-items: center; width: 56px; height: 32px; border-radius: 6px; flex: none; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.08); color: var(--faint); }
.ee-overview-avatar img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; display: block; }
.ee-overview-avatar > svg { position: absolute; z-index: 0; opacity: 0.45; }
.ee-overview-info { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ee-overview-info strong { font-size: calc(12px * var(--ui-font-scale)); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ee-overview-info span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ee-overview-info small { font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ee-material-section { gap: 12px; padding: 14px; border-radius: 12px; border: 1px solid rgba(240,197,107,0.2); background: rgba(240,197,107,0.04); }
.ee-material-section .detail-section-title { font-size: calc(13.5px * var(--ui-font-scale)); }
.ee-material-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ee-material-current { margin: 5px 0 0; font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text-2); line-height: 1.55; }
.ee-material-current strong { color: var(--text); font-size: calc(12px * var(--ui-font-scale)); }
.ee-material-actions { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.ee-material-actions .plan-btn { height: 30px; padding: 0 11px; font-size: calc(11px * var(--ui-font-scale)); }
.ee-inventory-status { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.ee-material-message { padding: 7px 10px; border-radius: 7px; background: rgba(90,162,255,0.09); color: var(--text-2); font-size: calc(11px * var(--ui-font-scale)); }
.ee-material-warning { padding: 8px 10px; border-radius: 8px; background: rgba(240,197,107,0.09); border: 1px solid rgba(240,197,107,0.2); color: #f2d695; font-size: calc(11px * var(--ui-font-scale)); line-height: 1.55; }
.ee-material-sections { display: flex; flex-direction: column; gap: 10px; }
.ee-material-block { display: flex; flex-direction: column; gap: 8px; padding: 11px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.06); }
.ee-material-block-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: calc(12px * var(--ui-font-scale)); color: var(--text); }
.ee-material-block-head strong { font-size: calc(12px * var(--ui-font-scale)); }
.ee-material-block-head small { flex-basis: 100%; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.ee-next-tag, .ee-done-tag { padding: 2px 8px; border-radius: 5px; font-size: calc(10px * var(--ui-font-scale)); font-weight: 600; }
.ee-next-tag { background: rgba(90,162,255,0.15); color: #b9d8ff; }
.ee-done-tag { background: rgba(74,222,128,0.14); color: #9be7b5; }
.ee-material-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 7px; }
.ee-material-grid.compact { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); }
.ee-material-item { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.03); }
.ee-material-item.missing { border-color: rgba(255,107,107,0.28); background: rgba(255,107,107,0.055); }
.ee-material-item.enough { border-color: rgba(74,222,128,0.22); }
.ee-material-icon { position: relative; overflow: hidden; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 7px; flex: none; background: rgba(255,255,255,0.045); border: 1px solid rgba(255,255,255,0.08); color: var(--faint); }
.ee-material-icon img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; padding: 2px; display: block; }
.ee-material-icon > svg { position: absolute; z-index: 0; opacity: 0.35; }
.ee-material-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ee-material-info strong { font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ee-material-info span { font-size: calc(10px * var(--ui-font-scale)); color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ee-material-item em { flex: none; font-style: normal; font-size: calc(10.5px * var(--ui-font-scale)); color: #ff9c9c; font-weight: 600; white-space: nowrap; }
.ee-material-item em.ok { color: #9be7b5; }
.ee-remaining-details { margin-top: 4px; border-top: 1px dashed rgba(255,255,255,0.09); padding-top: 8px; }
.ee-remaining-details summary { cursor: pointer; font-size: calc(11px * var(--ui-font-scale)); color: #9fcbff; padding: 2px 0; }
.ee-remaining-list { display: flex; flex-direction: column; gap: 6px; margin: 8px 0 10px; }
.ee-remaining-stage { display: flex; flex-direction: column; gap: 4px; padding: 7px 8px; border-radius: 7px; background: rgba(255,255,255,0.03); }
.ee-remaining-stage strong { font-size: calc(11px * var(--ui-font-scale)); color: var(--text); }
.ee-material-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.ee-material-tags span { padding: 2px 6px; border-radius: 4px; background: rgba(255,255,255,0.055); color: var(--text-2); font-size: calc(10px * var(--ui-font-scale)); }
.ee-aggregate-title { margin: 8px 0 6px; font-size: calc(11px * var(--ui-font-scale)); color: var(--text-2); font-weight: 600; }
@media (max-width: 1100px) {
  .character-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
