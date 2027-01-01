// 0.2.0 审查修复独立回归测试（QA 补充矩阵）。
// 覆盖：skill4 等级/slot 边界与旧数据回退、素材库存分页与筛选合并、
// 至贤领域响应门禁与 requirement_title_level 分离、极星等级异常不覆盖、
// 视口导航白名单（GAME_HOSTS / 协议 / 外链 / 凭据边界，按 main.mjs 源码提取验证）。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
  parseMaterialInventoryPayload,
  parsePolarisLevelPayload,
  resolveAbilityLearned,
  toKnownProgressLevel,
} from '../shared/game-progress.mjs'

// ---------------------------------------------------------------------------
// 导航白名单：从 electron/main.mjs 源码提取真实函数文本后隔离求值，
// 不复制逻辑，保证测试对象是当前工作树实际代码；提取失败会直接令用例失败。
// ---------------------------------------------------------------------------
const MAIN_SOURCE = readFileSync(new URL('../electron/main.mjs', import.meta.url), 'utf8')

function sliceFunction(name) {
  const start = MAIN_SOURCE.indexOf(`function ${name}(`)
  assert.ok(start >= 0, `electron/main.mjs 缺少函数 ${name}，导航白名单回归需同步更新测试`)
  let cursor = MAIN_SOURCE.indexOf('{', start)
  let depth = 0
  let end = -1
  for (; cursor < MAIN_SOURCE.length; cursor++) {
    if (MAIN_SOURCE[cursor] === '{')
      depth++
    else if (MAIN_SOURCE[cursor] === '}') {
      depth--
      if (depth === 0) {
        end = cursor + 1
        break
      }
    }
  }
  assert.ok(end > start, `electron/main.mjs 中 ${name} 花括号配对失败`)
  return MAIN_SOURCE.slice(start, end)
}

function loadNavigationFns(isDemo) {
  const chunk = ['isAllowedHost', 'normalizeQuickUrl', 'classifyNavigationUrl']
    .map(sliceFunction)
    .join('\n')
  const factory = new Function('GAME_HOSTS', 'isDemo', `${chunk}\nreturn { isAllowedHost, normalizeQuickUrl, classifyNavigationUrl }`)
  return factory(['game.granbluefantasy.jp', 'gbf.game.mbga.jp', 'steam.granbluefantasy.com'], isDemo)
}

test('导航白名单：GAME_HOSTS 精确匹配，子域伪装与任意主机拒绝内置加载', () => {
  const { isAllowedHost, classifyNavigationUrl } = loadNavigationFns(false)
  assert.equal(isAllowedHost('game.granbluefantasy.jp'), true)
  assert.equal(isAllowedHost('gbf.game.mbga.jp'), true)
  assert.equal(isAllowedHost('steam.granbluefantasy.com'), true)
  // 子域 / 后缀伪装不算内部主机。
  assert.equal(isAllowedHost('evil.game.granbluefantasy.jp'), false)
  assert.equal(isAllowedHost('game.granbluefantasy.jp.attacker.com'), false)
  assert.equal(isAllowedHost('granbluefantasy.jp'), false)
  assert.equal(isAllowedHost('127.0.0.1'), false)

  assert.equal(classifyNavigationUrl('https://game.granbluefantasy.jp/#mypage').kind, 'internal')
  assert.equal(classifyNavigationUrl('http://gbf.game.mbga.jp/').kind, 'internal')
  assert.equal(classifyNavigationUrl('https://example.com/page').kind, 'external')
  assert.equal(classifyNavigationUrl('game.granbluefantasy.jp').kind, 'internal')
})

test('导航白名单：非 http(s) 协议与携带凭据的地址一律拒绝', () => {
  const { classifyNavigationUrl, normalizeQuickUrl } = loadNavigationFns(false)
  const invalidTargets = [
    'javascript:alert(1)',
    'file:///C:/Windows/system32/config/sam',
    'ftp://game.granbluefantasy.jp/x',
    'data:text/html,<script>1</script>',
    'chrome://settings',
    'https://user:pass@game.granbluefantasy.jp/',
    'https://game.granbluefantasy.jp@evil.example/',
    '',
    '   ',
    'not a valid url??',
  ]
  for (const target of invalidTargets) {
    assert.equal(normalizeQuickUrl(target), '', `normalizeQuickUrl 应拒绝：${JSON.stringify(target)}`)
    assert.equal(classifyNavigationUrl(target).kind, 'invalid', `classifyNavigationUrl 应拒绝：${JSON.stringify(target)}`)
    assert.equal(classifyNavigationUrl(target).url, '')
  }
})

test('导航白名单：demo 模式放行本地回环，普通模式不放行', () => {
  const demo = loadNavigationFns(true)
  assert.equal(demo.isAllowedHost('127.0.0.1'), true)
  assert.equal(demo.isAllowedHost('localhost'), true)
  assert.equal(demo.classifyNavigationUrl('http://127.0.0.1:5173/').kind, 'internal')
  const normal = loadNavigationFns(false)
  assert.equal(normal.classifyNavigationUrl('http://127.0.0.1:5173/').kind, 'external')
})

// ---------------------------------------------------------------------------
// skill4 判定：slot 归一、等级边界、旧数据回退。
// ---------------------------------------------------------------------------
const SKILL4_STAGE = { id: 'uncap-4技能解放', kind: 'skill4', target: null, targetLevel: 100 }

test('skill4：slot 以字符串/别名提供时仍可定位第 4 技能', () => {
  assert.equal(findFourthAbility({ ability: [{ slot: '4', learned: true }] })?.learned, true)
  assert.equal(findFourthAbility({ ability: [{ abilitySlot: 4, learned: false }] })?.learned, false)
  assert.equal(findFourthAbility({ ability: [{ ability_slot: 4, learned: true }] })?.learned, true)
  assert.equal(isMaterialStageDone({ level: 100, ability: [{ slot: '4', learned: false }] }, SKILL4_STAGE), false)
  assert.equal(isMaterialStageDone({ level: 100, ability: [{ ability_slot: 4, learned: true }] }, SKILL4_STAGE), true)
})

test('skill4：slot 编号存在但没有第 4 项时不得回退为第 4 个元素', () => {
  // 有 slot 字段但缺 slot=4（解析不完整）：判定为未知，不算完成。
  const partial = [{ slot: 1, learned: true }, { slot: 2, learned: true }, { slot: 3, learned: true }]
  assert.equal(findFourthAbility({ ability: partial }), null)
  assert.equal(isMaterialStageDone({ level: 100, ability: partial }, SKILL4_STAGE), false)

  // slot 0 / 负数 / 非整数 / 非数值视为无效编号（等价于旧数据无 slot 字段）。
  assert.equal(findFourthAbility({ ability: [{ slot: 1, learned: true }, { slot: 2 }, { slot: 3 }] }), null)
  // 全部无效编号时回退旧数据：恰好 4 项取第 4 项。
  const fallback = findFourthAbility({ ability: [{ slot: 0 }, { slot: -1 }, { slot: 1.5 }, { slot: 'x', learned: false }] })
  assert.equal(fallback?.slot, 'x')
  assert.equal(findFourthAbility({ ability: [{}, {}, {}, { learned: false }] })?.learned, false)
  // slot=4 但列表不足 4 项：仍以 slot 优先。
  assert.equal(findFourthAbility({ ability: [{ slot: 4, learned: true }] })?.learned, true)
})

test('skill4：等级缺失 / 非数值 / 负数不判定完成，缺省目标等级为 100', () => {
  const learned4 = [{ slot: 4, learned: true }]
  assert.equal(isMaterialStageDone({ ability: learned4 }, SKILL4_STAGE), false)
  assert.equal(isMaterialStageDone({ level: 'abc', ability: learned4 }, SKILL4_STAGE), false)
  assert.equal(isMaterialStageDone({ level: -1, ability: learned4 }, SKILL4_STAGE), false)
  assert.equal(isMaterialStageDone({ level: '100', ability: learned4 }, SKILL4_STAGE), true)

  const noTargetLevel = { kind: 'skill4', target: null }
  assert.equal(isMaterialStageDone({ level: 99, ability: learned4 }, noTargetLevel), false)
  assert.equal(isMaterialStageDone({ level: 100, ability: learned4 }, noTargetLevel), true)
})

test('skill4：learned 只看第 4 技能本身，未知值按未完成', () => {
  const stage = SKILL4_STAGE
  assert.equal(isMaterialStageDone({
    level: 100,
    ability: [{ slot: 1, learned: false }, { slot: 2, learned: 'x' }, { slot: 4, learned: true }],
  }, stage), true)
  assert.equal(isMaterialStageDone({
    level: 100,
    ability: [{ slot: 1, learned: true }, { slot: 2, learned: true }, { slot: 4, learned: null }],
  }, stage), false)
  assert.equal(isMaterialStageDone({ level: 100, ability: [{ slot: 4, learned: 'False' }] }, stage), false)
  assert.equal(isMaterialStageDone({ level: 100, ability: [] }, stage), false)
  assert.equal(isMaterialStageDone({ level: 100 }, stage), false)
})

// ---------------------------------------------------------------------------
// 素材库存分页：页码解析、重置 / 合并、总数解析。
// ---------------------------------------------------------------------------
test('库存分页：页码解析覆盖相对路径、无页码、非法页码与筛选接口', () => {
  assert.equal(getMaterialInventoryPage('/item/article_list/2'), 2)
  assert.equal(getMaterialInventoryPage('https://game.granbluefantasy.jp/item/article_list'), 1)
  assert.equal(getMaterialInventoryPage('/item/article_list/0'), null)
  // 已知边缘：非数字页码段会被正则吞掉页码捕获，回退为第 1 页（低风险，见回归报告 P3-1）。
  assert.equal(getMaterialInventoryPage('/item/article_list/-1'), 1)
  assert.equal(getMaterialInventoryPage('/item/article_list/abc'), 1)
  assert.equal(getMaterialInventoryPage('https://game.granbluefantasy.jp/item/article_list_by_filter_mode/1'), null)
  assert.equal(getMaterialInventoryPage('https://other.example/item/article_list/2'), 2)
  assert.equal(getMaterialInventoryPage(null), null)
})

test('库存分页：page=1 重置、后续页与筛选结果合并且不丢旧值', () => {
  const existing = { '10_1': 5, '10_2': 6 }
  const p1 = mergeMaterialInventoryPage(existing, { '10_1': 0 }, { reset: true })
  assert.deepEqual(p1, { '10_1': 0 })
  const p2 = mergeMaterialInventoryPage(p1, new Map([['10_2', 7]]), { reset: false })
  assert.deepEqual(p2, { '10_1': 0, '10_2': 7 })
  const p3 = mergeMaterialInventoryPage(p2, { '10_3': 2 }, { reset: false })
  assert.deepEqual(p3, { '10_1': 0, '10_2': 7, '10_3': 2 })
  // 非法数量不写入；小数取整。
  const p4 = mergeMaterialInventoryPage(p3, { '10_4': -3, '10_5': 2.9, '10_6': 'x' }, { reset: false })
  assert.deepEqual(p4, { '10_1': 0, '10_2': 7, '10_3': 2, '10_5': 2 })
  // previous 为 null / 非对象时安全起步。
  assert.deepEqual(mergeMaterialInventoryPage(null, { '10_9': 1 }, { reset: false }), { '10_9': 1 })
  assert.deepEqual(mergeMaterialInventoryPage(undefined, new Map(), { reset: true }), {})
  assert.deepEqual(mergeMaterialInventoryPage(existing, 'garbage', { reset: false }), existing)
})

test('库存解析：逗号千分位、字符串数量、嵌套 item/param 与循环引用安全', () => {
  const circular = { a: {} }
  circular.a.self = circular
  assert.equal(parseMaterialInventoryPayload(circular).size, 0)
  const parsed = parseMaterialInventoryPayload([
    { item_id: 1, number: '0' },
    { param: { item_id: '2', amount: 15 } },
    { id: 3, total: '1,000' },
  ])
  assert.equal(parsed.get('10_1'), 0)
  assert.equal(parsed.get('10_2'), 15)
  assert.equal(parsed.get('10_3'), 1000)
  // id 非正整数被丢弃。
  assert.equal(parseMaterialInventoryPayload({ 0: 5, '-3': 5, '12.5': 5 }).size, 0)
})

test('库存总页数：嵌套 option/data/pager、字符串页数与 100 页上限', () => {
  assert.equal(getMaterialInventoryTotalPages({ option: { page: { total_page: '5' } } }), 5)
  assert.equal(getMaterialInventoryTotalPages({ data: { pager: { pageCount: 4 } } }), 4)
  assert.equal(getMaterialInventoryTotalPages({ option: { pager: { page: { max_page: 2 } } } }), 2)
  assert.equal(getMaterialInventoryTotalPages({ total_page: 999 }), 100)
  assert.equal(getMaterialInventoryTotalPages({ total_page: 0 }), 0)
  assert.equal(getMaterialInventoryTotalPages({ total_page: null }), 0)
  assert.equal(getMaterialInventoryTotalPages({ total_page: 'x' }), 0)
  assert.equal(getMaterialInventoryTotalPages([]), 0)
})

// ---------------------------------------------------------------------------
// 至贤领域：嵌套 / 数组 / 数值键 / 空响应门禁，requirement_title_level 分离。
// ---------------------------------------------------------------------------
test('领域等级：仅统计阶段 is_open，param / support_ability 等字段不混入', () => {
  const parsed = parseEvokerDomainPayload({
    evoker: {
      param: { npc_id: 1, is_open: 1 },
      support_ability: { is_open: 1 },
      1: { is_open: 1 },
      2: { is_open: '0' },
      3: { is_open: 'false' },
      4: { is_open: 0 },
    },
  })
  assert.equal(parsed.stageCount, 4)
  assert.equal(parsed.domainLevel, 1)
})

test('领域等级：超过 4 个阶段封顶 4，全关为 0 而非 null', () => {
  const five = parseEvokerDomainPayload({
    evoker: { stages: [{ is_open: 1 }, { is_open: 1 }, { is_open: 1 }, { is_open: 1 }, { is_open: 1 }] },
  })
  assert.equal(five.stageCount, 4)
  assert.equal(five.domainLevel, 4)
  assert.equal(parseEvokerDomainPayload({ evoker: { stages: [{ is_open: 0 }, { is_open: 0 }] } }).domainLevel, 0)
})

test('领域响应门禁：空对象 / 缺失阶段返回 rootFound=false 且不产出等级', () => {
  assert.equal(extractEvokerRoot({}), null)
  const empty = parseEvokerDomainPayload({})
  assert.equal(empty.rootFound, false)
  assert.equal(empty.domainLevel, null)
  assert.equal(empty.requirementTitleLevel, null)
  assert.ok(empty.warnings.length > 0)
  // 数值键容器直接位于根节点时也可识别。
  const flatRoot = parseEvokerDomainPayload({
    1: { is_open: 1 },
    2: { is_open: 0 },
    3: { is_open: 0 },
    4: { is_open: 0 },
    requirement_title_level: 3,
  })
  assert.equal(flatRoot.rootFound, true)
  assert.equal(flatRoot.domainLevel, 1)
  assert.equal(flatRoot.requirementTitleLevel, 3)
})

test('领域 requirement_title_level：独立保存，非法值忽略且不影响 domainLevel', () => {
  const negative = parseEvokerDomainPayload({
    evoker: { stages: [{ is_open: 1 }] },
    requirement_title_level: -2,
  })
  assert.equal(negative.requirementTitleLevel, null)
  const optionLevel = parseEvokerDomainPayload({
    option: { requirement_title_level: '2' },
    evoker: { stages: [{ is_open: 0 }] },
  })
  assert.equal(optionLevel.requirementTitleLevel, 2)
  assert.equal(optionLevel.domainLevel, 0)
  // rootFound=false 时仍可读取 requirement_title_level。
  const rootMissing = parseEvokerDomainPayload({ error: 'require_auth', option: { requirement_title_level: 1 } })
  assert.equal(rootMissing.rootFound, false)
  assert.equal(rootMissing.requirementTitleLevel, 1)
})

test('collectEvokerStageEntries：数组根最多取 4 项，非阶段结构返回空', () => {
  assert.equal(collectEvokerStageEntries([{ is_open: 1 }, { is_open: 1 }, { is_open: 1 }, { is_open: 1 }, { is_open: 0 }]).length, 4)
  assert.equal(collectEvokerStageEntries({ param: { is_open: 1 } }).length, 0)
  assert.equal(collectEvokerStageEntries(null).length, 0)
  assert.equal(collectEvokerStageEntries({ stages: 'not-an-array' }).length, 0)
})

// ---------------------------------------------------------------------------
// 极星等级：异常 / 缺字段不覆盖旧值。
// ---------------------------------------------------------------------------
test('极星：字符串等级、result 嵌套与越界封顶', () => {
  assert.equal(parsePolarisLevelPayload({ result: { polaris_level: '3' } }).level, 3)
  assert.equal(parsePolarisLevelPayload({ option: { title_level: 9 } }).level, 5)
  assert.equal(parsePolarisLevelPayload({ option: { level: true } }).recognized, false)
  assert.equal(parsePolarisLevelPayload({ option: { level: '' } }).recognized, false)
  assert.equal(parsePolarisLevelPayload([]).recognized, false)
  assert.equal(parsePolarisLevelPayload('text').recognized, false)
  // 0 是合法等级。
  assert.equal(parsePolarisLevelPayload({ option: { level: 0 } }).level, 0)
})

// ---------------------------------------------------------------------------
// 进度未知判定与运行时归一化补充。
// ---------------------------------------------------------------------------
test('进度数值归一：负数 / 非数值 / 布尔均视为未知', () => {
  assert.equal(toKnownProgressLevel(0), 0)
  assert.equal(toKnownProgressLevel('3'), 3)
  assert.equal(toKnownProgressLevel(-1), null)
  assert.equal(toKnownProgressLevel(true), null)
  assert.equal(toKnownProgressLevel('abc'), null)
  assert.equal(isMaterialSectionProgressUnknown({ domainLevel: -1 }, { stages: [{ kind: 'domain' }] }), true)
  assert.equal(isMaterialSectionProgressUnknown(null, { stages: [{ kind: 'domain' }] }), true)
  assert.equal(isMaterialSectionProgressUnknown({ domainLevel: 1, polarisLevel: null }, {
    stages: [{ kind: 'domain' }, { kind: 'polaris' }],
  }), true)
})

test('learned 归一化：快照 learnedRaw 恢复与 isLearned/is_learned 候选字段', () => {
  assert.equal(resolveAbilityLearned({ isLearned: 1 }).learned, true)
  assert.equal(resolveAbilityLearned({ is_learned: '0' }).learned, false)
  assert.equal(resolveAbilityLearned({ rawFields: { is_available: 'TRUE' } }).learned, true)
  assert.equal(resolveAbilityLearned({ learned: null }).learned, null)
  assert.equal(resolveAbilityLearned({ learned: null, learnedRaw: 'true' }).learned, true)
  assert.equal(resolveAbilityLearned({ learned: null, learnedRaw: 'UNKNOWN' }).learned, null)
  assert.equal(resolveAbilityLearned({ learned: null, learnedRaw: 1 }).learned, true)
  // 无任何字段（旧数据）兼容为已学习。
  assert.equal(normalizeAbilityLearned({ name: 'x' }), true)
  assert.equal(normalizeAbilityLearned(null), true)
  // 空字符串候选跳过后回退到下一个字段。
  assert.equal(resolveAbilityLearned({ learned: '', rawFields: { is_available: '0' } }).learned, false)
})

test('素材阶段：star / transcendence / domain / polaris 边界与未拥有角色', () => {
  assert.equal(isMaterialStageDone({ owned: false, evolution: 5 }, { kind: 'star', target: 5 }), false)
  assert.equal(isMaterialStageDone({ evolution: 5 }, { kind: 'star', target: 5 }), true)
  assert.equal(isMaterialStageDone({ evolution: 4 }, { kind: 'star', target: 5 }), false)
  assert.equal(isMaterialStageDone({ evolution: null }, { kind: 'star', target: 5 }), false)
  assert.equal(isMaterialStageDone({ level: 150 }, { kind: 'transcendence', targetLevel: 150 }), true)
  assert.equal(isMaterialStageDone({ level: 149 }, { kind: 'transcendence', targetLevel: 150 }), false)
  assert.equal(isMaterialStageDone({ domainLevel: 2 }, { kind: 'domain', target: 3 }), false)
  assert.equal(isMaterialStageDone({ polarisLevel: 5 }, { kind: 'polaris', target: 5 }), true)
  assert.equal(isMaterialStageDone(null, { kind: 'star', target: 1 }), false)
  assert.equal(isMaterialStageDone({}, null), false)
})
