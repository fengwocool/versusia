// 主进程、核心解析器与渲染层共用的纯函数（无 Node / Electron / Vue 依赖）。

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function hasOwn(object, key) {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, key)
}

export function parseFiniteNumber(value) {
  if (value === null || value === undefined || typeof value === 'boolean')
    return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed)
      return null
    const number = Number(trimmed)
    return Number.isFinite(number) ? number : null
  }
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** 将进度等级归一为可校验数值；null / undefined / '' / 非数值均视为未知。 */
export function toKnownProgressLevel(value) {
  const number = parseFiniteNumber(value)
  if (number === null || number < 0)
    return null
  return number
}

function normalizeRawLearnedFlag(value) {
  if (typeof value === 'boolean')
    return value
  if (typeof value === 'number') {
    if (value === 1)
      return true
    if (value === 0)
      return false
    return null
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true' || normalized === '1')
      return true
    if (normalized === 'false' || normalized === '0')
      return false
    return null
  }
  return null
}

/** 归一化单个 learned 标记；未知值返回 null。 */
export function parseLearnedFlag(value) {
  return normalizeRawLearnedFlag(value)
}

/**
 * 解析技能是否已学习。
 * 缺省（旧数据没有该字段）按已学习兼容；显式未知值返回 null 并保留原始值。
 */
export function resolveAbilityLearned(ability) {
  if (!ability || typeof ability !== 'object')
    return { learned: true, raw: undefined }

  if (typeof ability.learned === 'boolean')
    return { learned: ability.learned, raw: ability.learned }

  // 运行时快照中的未知 learned 以 null + 可选 learnedRaw 保留原始字段。
  if (ability.learned === null) {
    const raw = hasOwn(ability, 'learnedRaw') ? ability.learnedRaw : null
    return { learned: raw === null ? null : normalizeRawLearnedFlag(raw), raw }
  }

  const rawFields = isPlainObject(ability.rawFields) ? ability.rawFields : {}
  const candidates = [
    [ability, 'learned'],
    [ability, 'isLearned'],
    [ability, 'is_learned'],
    [rawFields, 'is_available'],
    [rawFields, 'is_learned'],
    [rawFields, 'learned'],
  ]
  for (const [source, key] of candidates) {
    if (!hasOwn(source, key))
      continue
    const value = source[key]
    if (value === undefined || value === null || value === '')
      continue
    return { learned: normalizeRawLearnedFlag(value), raw: value }
  }
  return { learned: true, raw: undefined }
}

export function normalizeAbilityLearned(ability) {
  return resolveAbilityLearned(ability).learned
}

function abilitySlotNumber(ability) {
  if (!ability || typeof ability !== 'object')
    return null
  const raw = ability.slot ?? ability.abilitySlot ?? ability.ability_slot
  const number = parseFiniteNumber(raw)
  return number !== null && Number.isInteger(number) && number > 0 ? number : null
}

/** 定位第 4 技能；优先使用解析器保存的 slot，旧数据回退为 4 项中的第 4 项。 */
export function findFourthAbility(character) {
  const abilities = Array.isArray(character?.ability)
    ? character.ability.filter(item => item && typeof item === 'object')
    : []
  if (!abilities.length)
    return null
  const explicit = abilities.find(ability => abilitySlotNumber(ability) === 4)
  if (explicit)
    return explicit
  if (abilities.some(ability => abilitySlotNumber(ability) !== null))
    return null
  return abilities.length >= 4 ? abilities[3] : null
}

/** 养成素材阶段完成判定：领域 / 极星进度未知或第 4 技能未学习时均按未完成计算。 */
export function isMaterialStageDone(character, stage) {
  if (!character || character.owned === false || !stage)
    return false
  const target = parseFiniteNumber(stage.target)
  if (stage.kind === 'star') {
    const evolution = parseFiniteNumber(character.evolution)
    return evolution !== null && target !== null && evolution >= target
  }
  if (stage.kind === 'skill4') {
    const level = parseFiniteNumber(character.level)
    const targetLevel = parseFiniteNumber(stage.targetLevel) ?? 100
    if (level === null || level < targetLevel)
      return false
    const fourth = findFourthAbility(character)
    if (!fourth)
      return false
    return normalizeAbilityLearned(fourth) === true
  }
  if (stage.kind === 'transcendence') {
    const level = parseFiniteNumber(character.level)
    const targetLevel = parseFiniteNumber(stage.targetLevel) ?? target ?? 9999
    return level !== null && level >= targetLevel
  }
  if (stage.kind === 'domain') {
    const level = toKnownProgressLevel(character.domainLevel)
    return level !== null && target !== null && level >= target
  }
  if (stage.kind === 'polaris') {
    const level = toKnownProgressLevel(character.polarisLevel)
    return level !== null && target !== null && level >= target
  }
  return false
}

/** 领域 / 极星进度尚未读取时，素材分组需要恢复“进度未知”提示。 */
export function isMaterialSectionProgressUnknown(character, section) {
  const stages = Array.isArray(section?.stages) ? section.stages : []
  if (stages.some(stage => stage?.kind === 'domain') && toKnownProgressLevel(character?.domainLevel) === null)
    return true
  if (stages.some(stage => stage?.kind === 'polaris') && toKnownProgressLevel(character?.polarisLevel) === null)
    return true
  return false
}

/** 解析素材库存响应为 `10_{id} -> count` 映射。 */
export function parseMaterialInventoryPayload(raw) {
  const items = new Map()
  const visited = new Set()
  const add = (idRaw, countRaw) => {
    const id = Number(idRaw)
    const digits = typeof countRaw === 'number' ? String(countRaw) : String(countRaw ?? '').replace(/,/g, '').trim()
    const count = digits === '' ? Number.NaN : Number(digits)
    if (Number.isSafeInteger(id) && id > 0 && Number.isFinite(count) && count >= 0)
      items.set(`10_${id}`, Math.floor(count))
  }
  const visit = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 8 || visited.has(value))
      return
    visited.add(value)
    if (Array.isArray(value)) {
      for (const entry of value)
        visit(entry, depth + 1)
      return
    }
    const entries = Object.entries(value)
    const numericMap = entries.length > 0 && entries.every(([key]) => /^\d+$/.test(key))
    if (numericMap) {
      for (const [key, entry] of entries) {
        if (typeof entry === 'number' || typeof entry === 'string') {
          add(key, entry)
        }
        else if (entry && typeof entry === 'object') {
          const count = entry.number ?? entry.num ?? entry.count ?? entry.quantity ?? entry.item_num ?? entry.amount
          if (count !== undefined)
            add(key, count)
          else
            visit(entry, depth + 1)
        }
      }
      return
    }
    const itemObj = value.item && typeof value.item === 'object'
      ? value.item
      : value.param && typeof value.param === 'object'
        ? value.param
        : value
    const idRaw = itemObj.item_id ?? itemObj.article_id ?? itemObj.itemId ?? itemObj.articleId ?? itemObj.id ?? itemObj.param_id
    const countRaw = itemObj.number ?? itemObj.num ?? itemObj.count ?? itemObj.quantity ?? itemObj.item_num ?? itemObj.amount ?? itemObj.total
    if (idRaw !== undefined && countRaw !== undefined) {
      add(idRaw, countRaw)
      return
    }
    for (const [key, entry] of entries) {
      if (key === 'item' || key === 'param' || (entry && typeof entry === 'object'))
        visit(entry, depth + 1)
    }
  }
  visit(raw)
  return items
}

/** 从库存接口 URL 解析页码；筛选接口返回 null 表示仅合并。 */
export function getMaterialInventoryPage(url) {
  const raw = String(url || '')
  let pathname = raw
  try {
    pathname = new URL(raw, 'https://game.granbluefantasy.jp').pathname
  }
  catch {}
  if (pathname.includes('/item/article_list_by_filter_mode'))
    return null
  const match = pathname.match(/\/item\/article_list(?:\/(\d+))?(?:\/|$)/)
  if (!match)
    return null
  if (!match[1])
    return 1
  const page = Number(match[1])
  return Number.isInteger(page) && page > 0 ? page : null
}

/**
 * 合并某一页库存：
 * - page=1 且非筛选接口时重置后写入；
 * - 后续页与筛选接口在已有库存上合并，避免后页覆盖前页。
 */
export function mergeMaterialInventoryPage(previous, items, options = {}) {
  const next = options.reset ? {} : { ...(isPlainObject(previous) ? previous : {}) }
  const entries = items instanceof Map
    ? items.entries()
    : items && typeof items === 'object'
      ? Object.entries(items)
      : []
  for (const [key, countRaw] of entries) {
    if (typeof key !== 'string' || !key)
      continue
    const count = parseFiniteNumber(countRaw)
    if (count !== null && count >= 0)
      next[key] = Math.floor(count)
  }
  return next
}

const MATERIAL_TOTAL_PAGE_KEYS = [
  'total_page',
  'totalPage',
  'total_pages',
  'totalPages',
  'page_count',
  'pageCount',
  'max_page',
  'maxPage',
  'last_page',
  'lastPage',
]

/** 尝试从库存响应中读取总页数；无法确认时返回 0（只处理第 1 页，后续由解析合并兜底）。 */
export function getMaterialInventoryTotalPages(data) {
  const candidates = []
  const push = (value) => {
    if (isPlainObject(value) && !candidates.includes(value))
      candidates.push(value)
  }
  push(data)
  if (isPlainObject(data)) {
    push(data.page)
    push(data.pager)
    push(data.option)
    push(data.data)
    push(data.result)
    if (isPlainObject(data.option)) {
      push(data.option.page)
      push(data.option.pager)
      if (isPlainObject(data.option.pager)) {
        push(data.option.pager.page)
        push(data.option.pager.pager)
      }
    }
    if (isPlainObject(data.data)) {
      push(data.data.page)
      push(data.data.pager)
      if (isPlainObject(data.data.pager)) {
        push(data.data.pager.page)
        push(data.data.pager.pager)
      }
    }
  }
  for (const candidate of candidates) {
    for (const key of MATERIAL_TOTAL_PAGE_KEYS) {
      if (!hasOwn(candidate, key))
        continue
      const number = parseFiniteNumber(candidate[key])
      if (number !== null && Number.isInteger(number) && number >= 1)
        return Math.min(number, 100)
      if (number !== null && number > 1)
        return Math.min(Math.floor(number), 100)
    }
  }
  return 0
}

const EVOKER_STAGE_CONTAINER_KEYS = [
  'stages',
  'stage_list',
  'stageList',
  'evoker_stages',
  'evokerStages',
  'domain_stages',
  'domainStages',
  'domain',
  'domains',
]

function hasStageOpenFlag(entry) {
  return isPlainObject(entry) && hasOwn(entry, 'is_open')
}

function collectOpenFlagEntries(value, allowSelf = false) {
  if (Array.isArray(value))
    return value.filter(hasStageOpenFlag)
  if (!isPlainObject(value))
    return []
  const numericKeys = Object.keys(value)
    .filter(key => /^\d+$/.test(key))
    .sort((a, b) => Number(a) - Number(b))
  const numericEntries = numericKeys
    .map(key => value[key])
    .filter(hasStageOpenFlag)
  if (numericEntries.length)
    return numericEntries
  if (allowSelf && hasStageOpenFlag(value))
    return [value]
  return []
}

function isOpenStageFlag(value) {
  return value === true || value === 1 || value === '1' || (typeof value === 'string' && value.trim().toLowerCase() === 'true')
}

function looksLikeEvokerPayload(value) {
  if (!isPlainObject(value))
    return false
  if (isPlainObject(value.param))
    return true
  if (hasOwn(value, 'requirement_title_level'))
    return true
  if (Object.keys(value).some(key => /^\d+$/.test(key) && hasStageOpenFlag(value[key])))
    return true
  return EVOKER_STAGE_CONTAINER_KEYS.some(key => collectOpenFlagEntries(value[key], true).length > 0)
}

/** 与解析器及主进程抓取共用的至贤领域响应根节点提取门禁。 */
export function extractEvokerRoot(responseData) {
  if (!isPlainObject(responseData))
    return null
  const candidates = [
    responseData.evoker,
    responseData.option?.evoker,
    responseData.data?.evoker,
  ]
  for (const candidate of candidates) {
    if (isPlainObject(candidate) || Array.isArray(candidate))
      return candidate
  }
  if (looksLikeEvokerPayload(responseData))
    return responseData
  return null
}

/** 仅扫描已知阶段容器（1..4 编号或 stages 等字段），避免把 param / support_ability 中的 is_open 混入。 */
export function collectEvokerStageEntries(root) {
  if (Array.isArray(root))
    return collectOpenFlagEntries(root, true).slice(0, 4)
  if (!isPlainObject(root))
    return []
  const direct = collectOpenFlagEntries(root, false)
  if (direct.length)
    return direct.slice(0, 4)
  for (const key of EVOKER_STAGE_CONTAINER_KEYS) {
    const entries = collectOpenFlagEntries(root[key], true)
    if (entries.length)
      return entries.slice(0, 4)
  }
  return []
}

/**
 * 解析至贤领域响应：
 * - domainLevel 只由 is_open 阶段节点计算；
 * - requirement_title_level 仅写入 domainRequirementLevel；
 * - 缺少目标字段时 domainLevel / requirementTitleLevel 为 null，保留旧值。
 */
export function parseEvokerDomainPayload(responseData) {
  const root = extractEvokerRoot(responseData)
  const requirementSources = [responseData, responseData?.option, responseData?.data, root].filter(isPlainObject)
  let requirementTitleLevel = null
  for (const source of requirementSources) {
    if (!hasOwn(source, 'requirement_title_level'))
      continue
    const number = parseFiniteNumber(source.requirement_title_level)
    if (number !== null && number >= 0) {
      requirementTitleLevel = number
      break
    }
  }
  if (!root) {
    return {
      rootFound: false,
      stageCount: 0,
      domainLevel: null,
      requirementTitleLevel,
      warnings: ['未识别至贤领域响应结构，保留既有进度'],
    }
  }
  const stageEntries = collectEvokerStageEntries(root)
  const stageCount = stageEntries.length
  const domainLevel = stageCount > 0
    ? Math.min(4, stageEntries.filter(entry => isOpenStageFlag(entry.is_open)).length)
    : null
  const warnings = []
  if (domainLevel === null)
    warnings.push('至贤领域响应缺少阶段 is_open 节点，保留既有领域等级')
  if (domainLevel === null && requirementTitleLevel === null)
    warnings.push('至贤领域响应缺少可解析字段，保留既有进度')
  return {
    rootFound: true,
    stageCount,
    domainLevel,
    requirementTitleLevel,
    warnings,
  }
}

const POLARIS_LEVEL_KEYS = [
  'requirement_title_level',
  'level',
  'polaris_level',
  'polarisLevel',
  'title_level',
]

/**
 * 解析极星等级响应，并校验响应结构。
 * 只接受识别到的数值字段；字段缺失 / null / 非数值时返回 recognized=false，避免写 0 覆盖。
 */
export function parsePolarisLevelPayload(responseData) {
  if (!isPlainObject(responseData)) {
    return { recognized: false, hasLevelField: false, level: null, raw: null, field: '' }
  }
  const candidates = [
    responseData,
    responseData.option,
    responseData.data,
    responseData.result,
  ].filter(isPlainObject)
  let hasLevelField = false
  for (const source of candidates) {
    for (const key of POLARIS_LEVEL_KEYS) {
      if (!hasOwn(source, key))
        continue
      hasLevelField = true
      const raw = source[key]
      const number = parseFiniteNumber(raw)
      if (number === null || number < 0)
        continue
      return {
        recognized: true,
        hasLevelField: true,
        level: Math.max(0, Math.min(5, number)),
        raw: number,
        field: key,
      }
    }
  }
  return { recognized: false, hasLevelField, level: null, raw: null, field: '' }
}
