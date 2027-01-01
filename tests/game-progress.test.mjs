import assert from 'node:assert/strict'
import test from 'node:test'
import {
  collectEvokerStageEntries,
  extractEvokerRoot,
  findFourthAbility,
  getMaterialInventoryPage,
  getMaterialInventoryTotalPages,
  isMaterialSectionProgressUnknown,
  isMaterialStageDone,
  mergeMaterialInventoryPage,
  normalizeAbilityLearned,
  parseEvokerDomainPayload,
  parseFiniteNumber,
  parseLearnedFlag,
  parseMaterialInventoryPayload,
  parsePolarisLevelPayload,
  resolveAbilityLearned,
  toKnownProgressLevel,
} from '../shared/game-progress.mjs'

test('数值解析：空白字符串视为未知，两侧空白正常 trim', () => {
  assert.equal(parseFiniteNumber(' '), null)
  assert.equal(parseFiniteNumber('\t\n'), null)
  assert.equal(parseFiniteNumber(''), null)
  assert.equal(parseFiniteNumber(' 42 '), 42)
  assert.equal(parseFiniteNumber('  -3 '), -3)
  assert.equal(toKnownProgressLevel(' '), null)
  assert.equal(parsePolarisLevelPayload({ level: ' ' }).recognized, false)
  assert.equal(parsePolarisLevelPayload({ level: ' 2 ' }).level, 2)
})

test('技能 learned 标记归一化：大小写与未知值', () => {
  assert.equal(parseLearnedFlag(true), true)
  assert.equal(parseLearnedFlag(false), false)
  assert.equal(parseLearnedFlag(1), true)
  assert.equal(parseLearnedFlag(0), false)
  assert.equal(parseLearnedFlag('1'), true)
  assert.equal(parseLearnedFlag('0'), false)
  assert.equal(parseLearnedFlag(' TRUE '), true)
  assert.equal(parseLearnedFlag('False'), false)
  assert.equal(parseLearnedFlag('unknown'), null)
  assert.equal(parseLearnedFlag(null), null)
  assert.equal(parseLearnedFlag({}), null)

  assert.equal(normalizeAbilityLearned({}), true)
  assert.equal(normalizeAbilityLearned({ rawFields: { is_available: 'False' } }), false)
  assert.equal(normalizeAbilityLearned({ learned: null, learnedRaw: 'maybe' }), null)
  assert.equal(resolveAbilityLearned({ learned: null, learnedRaw: 'maybe' }).raw, 'maybe')
  assert.equal(normalizeAbilityLearned({ learned: false }), false)
})

test('第 4 技能定位与 skill4 阶段完成条件', () => {
  const slots = [
    { slot: 1, learned: true },
    { slot: 2, learned: true },
    { slot: 3, learned: true },
    { slot: 4, learned: false },
  ]
  assert.equal(findFourthAbility({ ability: slots })?.slot, 4)

  const stage = { id: 'uncap-4技能解放', kind: 'skill4', target: null, targetLevel: 100 }
  // 4 个技能都在列表中但第 4 技能未学习，80 级也不能算完成。
  assert.equal(isMaterialStageDone({ level: 80, ability: slots }, stage), false)
  assert.equal(isMaterialStageDone({ level: 100, ability: slots }, stage), false)

  const learnedSlots = slots.map(item => ({ ...item, learned: true }))
  assert.equal(isMaterialStageDone({ level: 99, ability: learnedSlots }, stage), false)
  assert.equal(isMaterialStageDone({ level: 100, ability: learnedSlots }, stage), true)

  // 旧快照没有 slot 字段时，4 项列表的第 4 项作为回退。
  const legacy = [
    { learned: true },
    { learned: true },
    { learned: true },
    { learned: true },
  ]
  assert.equal(isMaterialStageDone({ level: 100, ability: legacy }, stage), true)
  const legacyUnlearned = legacy.map((item, index) => ({ ...item, learned: index !== 3 }))
  assert.equal(isMaterialStageDone({ level: 100, ability: legacyUnlearned }, stage), false)
  assert.equal(isMaterialStageDone({ level: 100, ability: legacy.slice(0, 3) }, stage), false)

  // 未知 learned 值按未知处理，不判定完成。
  assert.equal(isMaterialStageDone({
    level: 100,
    ability: [
      { slot: 1, learned: true },
      { slot: 4, learned: null },
    ],
  }, stage), false)
  assert.equal(isMaterialStageDone({ level: 100, owned: false, ability: learnedSlots }, stage), false)
})

test('领域 / 极星缺失进度时按未知处理并恢复提示', () => {
  const domainSection = {
    stages: [{ kind: 'domain', target: 1, materials: [] }],
  }
  const polarisSection = {
    stages: [{ kind: 'polaris', target: 1, materials: [] }],
  }
  assert.equal(isMaterialSectionProgressUnknown({ domainLevel: null }, domainSection), true)
  assert.equal(isMaterialSectionProgressUnknown({ domainLevel: undefined }, domainSection), true)
  assert.equal(isMaterialSectionProgressUnknown({ domainLevel: 0 }, domainSection), false)
  assert.equal(isMaterialSectionProgressUnknown({ polarisLevel: null }, polarisSection), true)
  assert.equal(isMaterialSectionProgressUnknown({ polarisLevel: 0 }, polarisSection), false)

  assert.equal(isMaterialStageDone({ domainLevel: null }, { kind: 'domain', target: 1 }), false)
  assert.equal(isMaterialStageDone({ domainLevel: 0 }, { kind: 'domain', target: 1 }), false)
  assert.equal(isMaterialStageDone({ domainLevel: 1 }, { kind: 'domain', target: 1 }), true)
  assert.equal(isMaterialStageDone({ polarisLevel: null }, { kind: 'polaris', target: 1 }), false)
  assert.equal(isMaterialStageDone({ polarisLevel: 2 }, { kind: 'polaris', target: 2 }), true)
})

test('素材库存解析与分页合并：page=1 重置、后页合并', () => {
  const payload = {
    article_list: {
      101: { item_id: 101, number: '1,200' },
      202: { article_id: 202, count: 3 },
    },
    extra: [{ item: { item_id: 303, num: 7 } }],
  }
  const parsed = parseMaterialInventoryPayload(payload)
  assert.equal(parsed.get('10_101'), 1200)
  assert.equal(parsed.get('10_202'), 3)
  assert.equal(parsed.get('10_303'), 7)
  assert.equal(parseMaterialInventoryPayload({ 404: 5 }).get('10_404'), 5)
  assert.equal(parseMaterialInventoryPayload(null).size, 0)

  const page1 = mergeMaterialInventoryPage({ '10_1': 99 }, parsed, { reset: true })
  assert.equal(Object.hasOwn(page1, '10_1'), false)
  assert.equal(page1['10_101'], 1200)

  const page2 = mergeMaterialInventoryPage(page1, new Map([['10_404', 8]]), { reset: false })
  assert.equal(page2['10_101'], 1200)
  assert.equal(page2['10_404'], 8)

  const filterMerged = mergeMaterialInventoryPage(page2, { '10_505': 2 }, { reset: false })
  assert.equal(filterMerged['10_101'], 1200)
  assert.equal(filterMerged['10_505'], 2)

  assert.equal(getMaterialInventoryPage('https://game.granbluefantasy.jp/item/article_list/1'), 1)
  assert.equal(getMaterialInventoryPage('https://game.granbluefantasy.jp/item/article_list/3?uid=1'), 3)
  assert.equal(getMaterialInventoryPage('https://game.granbluefantasy.jp/item/article_list_by_filter_mode'), null)
  assert.equal(getMaterialInventoryPage('https://game.granbluefantasy.jp/item/other'), null)

  assert.equal(getMaterialInventoryTotalPages({ option: { pager: { total_page: 3 } } }), 3)
  assert.equal(getMaterialInventoryTotalPages({ pager: { totalPages: 2 } }), 2)
  assert.equal(getMaterialInventoryTotalPages({ foo: 'bar' }), 0)
})

test('至贤领域：兼容嵌套结构、按 is_open 阶段计算并独立保存 requirement_title_level', () => {
  const wrapped = {
    option: {
      evoker: {
        param: { npc_id: 123 },
        1: { is_open: 1 },
        2: { is_open: true },
        3: { is_open: 0 },
        4: { is_open: '1' },
      },
    },
    requirement_title_level: 4,
  }
  assert.ok(extractEvokerRoot(wrapped))
  const parsed = parseEvokerDomainPayload(wrapped)
  assert.equal(parsed.rootFound, true)
  assert.equal(parsed.stageCount, 4)
  assert.equal(parsed.domainLevel, 3)
  assert.equal(parsed.requirementTitleLevel, 4)

  const dataWrapped = {
    data: {
      evoker: {
        stages: [
          { id: 1, is_open: true },
          { id: 2, is_open: false },
          { id: 3, is_open: 0 },
          { id: 4, is_open: 0 },
        ],
        support_ability: { is_open: 1 },
        other: { is_open: 1 },
      },
    },
  }
  const filtered = parseEvokerDomainPayload(dataWrapped)
  assert.equal(filtered.stageCount, 4)
  assert.equal(filtered.domainLevel, 1)

  // 兼容 evoker 直接为阶段数组的嵌套结构。
  const arrayWrapped = {
    option: { evoker: [{ is_open: 1 }, { is_open: 0 }, { is_open: 'true' }] },
  }
  const arrayParsed = parseEvokerDomainPayload(arrayWrapped)
  assert.equal(arrayParsed.rootFound, true)
  assert.equal(arrayParsed.stageCount, 3)
  assert.equal(arrayParsed.domainLevel, 2)

  // requirement_title_level 不参与 domainLevel 计算。
  const requirementOnlyDoesNotOverride = parseEvokerDomainPayload({
    evoker: { stages: [{ is_open: false }, { is_open: false }, { is_open: false }, { is_open: false }] },
    requirement_title_level: 4,
  })
  assert.equal(requirementOnlyDoesNotOverride.domainLevel, 0)
  assert.equal(requirementOnlyDoesNotOverride.requirementTitleLevel, 4)

  assert.equal(collectEvokerStageEntries({ other: { is_open: 1 } }).length, 0)
  assert.equal(extractEvokerRoot({ foo: 'bar' }), null)
})

test('至贤领域：异常或缺少字段时返回 null 并记录告警，不返回 0 覆盖', () => {
  const noStages = parseEvokerDomainPayload({
    evoker: { param: { npc_id: 1 } },
    requirement_title_level: 2,
  })
  assert.equal(noStages.domainLevel, null)
  assert.equal(noStages.requirementTitleLevel, 2)
  assert.ok(noStages.warnings.length > 0)

  const placeholder = parseEvokerDomainPayload({ error: 'require_auth' })
  assert.equal(placeholder.rootFound, false)
  assert.equal(placeholder.domainLevel, null)
  assert.equal(placeholder.requirementTitleLevel, null)
  assert.ok(placeholder.warnings.length > 0)
})

test('极星等级：支持 option / data、结构校验并避免 null 写成 0', () => {
  assert.deepEqual(parsePolarisLevelPayload({ option: { requirement_title_level: 4 } }), {
    recognized: true,
    hasLevelField: true,
    level: 4,
    raw: 4,
    field: 'requirement_title_level',
  })
  const nested = parsePolarisLevelPayload({ data: { level: '2' } })
  assert.equal(nested.recognized, true)
  assert.equal(nested.level, 2)

  const explicitZero = parsePolarisLevelPayload({ level: 0 })
  assert.equal(explicitZero.recognized, true)
  assert.equal(explicitZero.level, 0)

  const clamped = parsePolarisLevelPayload({ option: { level: 9 } })
  assert.equal(clamped.level, 5)

  const nullField = parsePolarisLevelPayload({ option: { level: null } })
  assert.equal(nullField.recognized, false)
  assert.equal(nullField.hasLevelField, true)
  assert.equal(nullField.level, null)

  const negative = parsePolarisLevelPayload({ level: -1 })
  assert.equal(negative.recognized, false)
  assert.equal(negative.level, null)

  const placeholder = parsePolarisLevelPayload({ status: 200, foo: 'bar' })
  assert.equal(placeholder.recognized, false)
  assert.equal(placeholder.hasLevelField, false)
  assert.equal(placeholder.level, null)
})
