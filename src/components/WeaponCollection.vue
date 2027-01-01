<script setup>
import { computed, inject, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { assetImg, hideBroken } from '../gameAssets'
import { getGbfWeaponInfo, translateGbfText } from '../i18n/gbfZh'
import { WEAPON_META } from '../i18n/wiki/weapons-meta'
import { formatNumber } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})
const language = computed(() => ['zh', 'en'].includes(props.state.dataLanguage) ? props.state.dataLanguage : 'zh')
const t = value => translateGbfText(value, language.value)
const ownedWeapons = computed(() => Array.isArray(coreView.value?.weapons) ? coreView.value.weapons : [])
const rawWeapons = computed(() => {
  const list = []
  const seen = new Set()
  for (const weapon of ownedWeapons.value) {
    const masterId = String(weapon?.masterId || '')
    if (masterId)
      seen.add(masterId)
    list.push({ ...weapon, owned: true })
  }
  for (const [masterId, meta] of Object.entries(WEAPON_META)) {
    if (seen.has(String(masterId)))
      continue
    list.push({
      masterId: Number(masterId),
      paramId: `master-${masterId}`,
      owned: false,
      imageId: String(masterId),
      level: null,
      skillLevel: null,
      attack: null,
      hp: null,
      bonusAttack: null,
      bonusHp: null,
      evolution: null,
      phase: null,
      quality: null,
      rarity: meta?.rarity || null,
      maxEvolutionLevel: null,
      releaseMaxEvolutionLevel: null,
      awakening: null,
      extraSkills: [],
      isUsed: false,
      isLocked: false,
      updatedAt: 0,
    })
  }
  return list
})
const weapons = computed(() => mergeWeapons(rawWeapons.value))

const search = ref('')
const attributeFilter = ref('')
const rarityFilter = ref('4')
const typeFilter = ref('')
const hideUnowned = ref(true)
const statusFilter = ref('all')
const sortBy = ref('id')
const sortDir = ref('asc')
const page = ref(1)
const pageSize = ref(24)
const expandedId = ref(null)

const attributeLabels = { 1: '火', 2: '水', 3: '土', 4: '风', 5: '光', 6: '暗' }
const rarityLabels = { 4: 'SSR', 3: 'SR', 2: 'R', 1: 'N' }
const typeLabels = { 1: '剑', 2: '短剑', 3: '枪', 4: '斧', 5: '杖', 6: '铳', 7: '拳', 8: '弓', 9: '琴', 10: '刀', 99: '其他' }
const allSeriesOptions = [
  { id: 5, label: '天司武器' }, { id: 11, label: '限定系列' }, { id: 42, label: '终末神器' }, { id: 45, label: '破坏之标' },
  { id: 2, label: '六龙武器' }, { id: 40, label: '六龙武器·起源' }, { id: 20, label: '新世界基石' }, { id: 19, label: '星幽武器' },
  { id: 12, label: '欧米茄武器' }, { id: 9, label: '巴哈姆特武器' }, { id: 33, label: '玛格纳系列' }, { id: 6, label: '王权系列' },
  { id: 23, label: '玛格纳重生系列' }, { id: 14, label: '禁祸武器' }, { id: 39, label: '玛丽斯系列' }, { id: 17, label: '危恐系列' },
  { id: 34, label: '九柱神系列' }, { id: 36, label: '先祖系列' }, { id: 46, label: '复兴武器' },
  { id: 30, label: '天星器' }, { id: 16, label: '极星器' }, { id: 8, label: '六道武器' }, { id: 44, label: '六道神器' },
  { id: 18, label: '四象武器' }, { id: 35, label: '勇气武器' }, { id: 32, label: '超凡系列' }, { id: 37, label: '辉耀系列' },
  { id: 66, label: '复古系列（经典）' }, { id: 7, label: '英雄武器' }, { id: 43, label: '蔷薇系列' }, { id: 21, label: '宇宙系列' },
  { id: 10, label: '虚无神器' }, { id: 15, label: '星晶兽系列' }, { id: 29, label: '远古·星晶兽系列' }, { id: 13, label: '史诗武器' },
  { id: 3, label: '星士系列' }, { id: 31, label: '远古·塞菲拉武器' }, { id: 4, label: '世界系列' },
  { id: 26, label: '强化素材' }, { id: 41, label: '复制品' }, { id: 28, label: '腐朽武器' }, { id: 22, label: '依代' },
  { id: 1, label: '十天光辉' }, { id: 27, label: '碧武（奥义）' }, { id: 24, label: '联动' },
]
const categoryFilter = ref(0)

const extraSkillIconLabels = {
  ex_skill_atk: '攻击力',
  ex_skill_def: '防御力',
  ex_skill_hp: 'HP',
  ex_skill_sp_atk: '奥义伤害',
  ex_skill_ta: '连续攻击',
  ex_skill_exp: '经验值',
  ex_skill_lupi: '获得卢比',
  ex_skill_atk_down: '攻击力下降',
  ex_skill_def_down: '防御力下降',
  ex_skill_hp_down: 'HP下降',
  ex_skill_ta_down: '连续攻击下降',
  ex_skill_sp_atk_down: '奥义伤害下降',
  ex_skill_ab_limit: '技能伤害上限',
  ex_skill_whole: '全伤害上限',
  ex_skill_ab_atk_down: '技能伤害下降',
  ex_skill_ailment_enhance_down: '弱体成功率下降',
  ex_skill_turn_damage: '每回合伤害',
}
const extraSkillIdLabels = {
  1589: '攻击力',
  1591: '奥义伤害',
  1598: '技能伤害上限',
  1600: '全伤害上限',
}

function extraSkillName(skill) {
  if (!skill)
    return '追加技能'
  if (skill.icon && extraSkillIconLabels[skill.icon])
    return extraSkillIconLabels[skill.icon]
  return extraSkillIdLabels[skill.skillId] || '追加技能'
}

function extraSkillSignature(weapon) {
  const list = Array.isArray(weapon?.extraSkills) ? weapon.extraSkills : []
  if (!list.length)
    return ''
  return list.map(skill => [skill.skillId || '', skill.effectValue || '', skill.showValue || '', skill.icon || ''].join(':')).sort().join('|')
}

function mergeWeapons(list) {
  const groups = new Map()
  for (const weapon of list) {
    const key = `${weapon.masterId || weaponName(weapon)}|${weapon.evolution ?? ''}|${extraSkillSignature(weapon)}`
    if (!groups.has(key))
      groups.set(key, [])
    groups.get(key).push(weapon)
  }
  return [...groups.values()].map((items) => {
    const sorted = [...items].sort((a, b) => (Number(b.level) || 0) - (Number(a.level) || 0)
      || (Number(b.skillLevel) || 0) - (Number(a.skillLevel) || 0)
      || (Number(b.awakening?.level) || 0) - (Number(a.awakening?.level) || 0)
      || (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
    const ownedItems = items.filter(item => item.owned !== false)
    const source = ownedItems.length ? ownedItems : items
    const sortedSource = [...source].sort((a, b) => (Number(b.level) || 0) - (Number(a.level) || 0)
      || (Number(b.skillLevel) || 0) - (Number(a.skillLevel) || 0)
      || (Number(b.awakening?.level) || 0) - (Number(a.awakening?.level) || 0)
      || (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
    const base = { ...sortedSource[0] }
    base.owned = ownedItems.length > 0
    base.ownedCount = ownedItems.length
    base.paramIds = ownedItems.map(item => item.paramId)
    base.isUsed = ownedItems.some(item => item.isUsed)
    base.isLocked = ownedItems.some(item => item.isLocked)
    return base
  })
}

function weaponMeta(weapon) {
  return WEAPON_META[String(weapon?.masterId || '')] || null
}

function weaponName(weapon) {
  const info = getGbfWeaponInfo(weapon?.masterId, language.value)
  return info?.name || weaponMeta(weapon)?.name || `武器 ${weapon?.masterId || ''}`
}

function weaponElement(weapon) {
  return Number(weaponMeta(weapon)?.element) || 0
}

function weaponRarity(weapon) {
  return Number(weaponMeta(weapon)?.rarity) || 0
}

function weaponType(weapon) {
  return Number(weaponMeta(weapon)?.type) || 0
}

function weaponCategories(weapon) {
  const list = weaponMeta(weapon)?.categories
  return Array.isArray(list) ? list.map(Number) : []
}

function weaponImage(weapon) {
  return assetImg('weapon', weapon?.imageId || weapon?.masterId, 'm')
}

function isAwakened(weapon) {
  return Boolean(weapon?.awakening?.enabled)
}

function attackTotal(weapon) {
  if (weapon?.attack == null && weapon?.bonusAttack == null)
    return null
  return (Number(weapon?.attack) || 0) + (Number(weapon?.bonusAttack) || 0)
}

function hpTotal(weapon) {
  if (weapon?.hp == null && weapon?.bonusHp == null)
    return null
  return (Number(weapon?.hp) || 0) + (Number(weapon?.bonusHp) || 0)
}

function weaponSkillRows(weapon) {
  const info = getGbfWeaponInfo(weapon?.masterId, language.value)
  if (info?.skills?.length) {
    return info.skills.map(skill => ({
      type: skill.type || '',
      name: skill.name || '',
      description: skill.description || '',
      value: '',
    }))
  }
  const meta = weaponMeta(weapon)
  return (meta?.skills || []).map(skill => ({
    type: '',
    name: t(skill.n) || skill.n || '',
    description: '',
    value: '',
  }))
}

function sortValue(weapon) {
  switch (sortBy.value) {
    case 'rarity': return weaponRarity(weapon)
    case 'element': return weaponElement(weapon)
    case 'type': return weaponType(weapon)
    case 'level': return Number(weapon.level) || 0
    case 'skillLevel': return Number(weapon.skillLevel) || 0
    case 'attack': return attackTotal(weapon) || 0
    case 'hp': return hpTotal(weapon) || 0
    case 'evolution': return Number(weapon.evolution) || 0
    case 'awakening': return Number(weapon.awakening?.level) || 0
    case 'updated': return Number(weapon.updatedAt) || 0
    case 'name':
    default: return weaponName(weapon)
  }
}

const filteredWeapons = computed(() => {
  const query = search.value.trim().toLowerCase()
  const list = weapons.value.filter((weapon) => {
    if (hideUnowned.value && weapon.owned === false)
      return false
    if (attributeFilter.value && weaponElement(weapon) !== Number(attributeFilter.value))
      return false
    if (rarityFilter.value && weaponRarity(weapon) !== Number(rarityFilter.value))
      return false
    if (typeFilter.value && weaponType(weapon) !== Number(typeFilter.value))
      return false
    if (statusFilter.value === 'awakened' && !isAwakened(weapon))
      return false
    if (categoryFilter.value && !weaponCategories(weapon).includes(categoryFilter.value))
      return false
    if (statusFilter.value === 'locked' && !weapon.isLocked)
      return false
    if (statusFilter.value === 'used' && !weapon.isUsed)
      return false
    if (!query)
      return true
    const name = weaponName(weapon).toLowerCase()
    return name.includes(query) || String(weapon.masterId || '').includes(query) || String(weapon.paramId || '').includes(query)
  })
  const direction = sortDir.value === 'desc' ? -1 : 1
  return list.sort((a, b) => {
    if (sortBy.value === 'id') {
      let result = weaponElement(a) - weaponElement(b)
      if (result === 0)
        result = Number(a.masterId || 0) - Number(b.masterId || 0)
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
      result = Number(a.paramId || 0) - Number(b.paramId || 0)
    return result * direction
  })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredWeapons.value.length / Math.max(1, Number(pageSize.value) || 24))))
const pagedWeapons = computed(() => {
  const size = Math.max(1, Number(pageSize.value) || 24)
  const start = (Math.max(1, Math.min(totalPages.value, page.value)) - 1) * size
  return filteredWeapons.value.slice(start, start + size)
})
const stats = computed(() => ({
  total: weapons.value.length,
  copies: ownedWeapons.value.length,
  ssr: weapons.value.filter(item => weaponRarity(item) === 4).length,
  awakened: weapons.value.filter(isAwakened).length,
  maxed: weapons.value.filter(item => Number(item.evolution) >= Number(item.maxEvolutionLevel || 0) && Number(item.maxEvolutionLevel) > 0).length,
}))

watch([hideUnowned, categoryFilter, search, attributeFilter, rarityFilter, typeFilter, statusFilter, sortBy, sortDir, pageSize], () => {
  page.value = 1
  expandedId.value = null
})
watch(totalPages, (total) => {
  if (page.value > total)
    page.value = total
})
watch(page, () => { expandedId.value = null })

function toggleExpand(weapon) {
  expandedId.value = expandedId.value === weapon.paramId ? null : weapon.paramId
}
</script>

<template>
  <div class="collection-panel">
    <div class="mini-stats">
      <div class="mini-stat"><span>武器记录</span><strong>{{ stats.total }}</strong><small>共 {{ stats.copies }} 把持有</small></div>
      <div class="mini-stat"><span>SSR 武器</span><strong>{{ stats.ssr }}</strong><small>按 Wiki 稀有度</small></div>
      <div class="mini-stat"><span>已觉醒</span><strong>{{ stats.awakened }}</strong><small>觉醒武器数量</small></div>
      <div class="mini-stat"><span>已达当前上限解放</span><strong>{{ stats.maxed }}</strong><small>上限解放状态</small></div>
    </div>

    <section class="card collection-card">
      <div class="card-heading">
        <div>
          <h3>武器记录</h3>
          <p>读取 Wiki 全部武器数据；持有武器记录等级、技能等级、上限解放、觉醒、攻击力 / HP 与技能信息，打开游戏内武器列表时自动采集</p>
        </div>
        <span class="heading-badge">{{ filteredWeapons.length }} 把</span>
      </div>

      <div class="collection-toolbar">
        <label class="collection-search">
          <AppIcon name="search" :size="14" />
          <input v-model="search" placeholder="搜索武器名称、Master ID 或持有 ID" autocomplete="off">
        </label>
        <div class="collection-filters">
          <select v-model="attributeFilter" class="collection-select" title="按属性筛选">
            <option value="">全部属性</option>
            <option v-for="(label, id) in attributeLabels" :key="id" :value="String(id)">{{ label }}</option>
          </select>
          <select v-model="rarityFilter" class="collection-select" title="按稀有度筛选">
            <option value="">全部稀有度</option>
            <option value="4">SSR</option>
            <option value="3">SR</option>
            <option value="2">R</option>
            <option value="1">N</option>
          </select>
          <select v-model.number="categoryFilter" class="collection-select" title="按系列筛选">
            <option :value="0">全部系列</option>
            <option v-for="item in allSeriesOptions" :key="item.id" :value="item.id">{{ item.label }}</option>
          </select>
          <select v-model="typeFilter" class="collection-select" title="按武器种类筛选">
            <option value="">全部武器种类</option>
            <option v-for="(label, id) in typeLabels" :key="id" :value="String(id)">{{ label }}</option>
          </select>
        </div>
        <div class="collection-filters">
          <select v-model="sortBy" class="collection-select" title="排序字段">
            <option value="id">按 ID / 属性排序（默认）</option>
            <option value="name">按名称排序</option>
            <option value="rarity">按稀有度排序</option>
            <option value="element">按属性排序</option>
            <option value="type">按武器种类排序</option>
            <option value="level">按等级排序</option>
            <option value="skillLevel">按技能等级排序</option>
            <option value="attack">按攻击力排序</option>
            <option value="hp">按 HP 排序</option>
            <option value="evolution">按上限解放排序</option>
            <option value="awakening">按觉醒等级排序</option>
            <option value="updated">按最近更新排序</option>
          </select>
          <button class="collection-filter-btn" type="button" @click="sortDir = sortDir === 'asc' ? 'desc' : 'asc'">{{ sortDir === 'asc' ? '升序 ↑' : '降序 ↓' }}</button>
        </div>
        <div class="collection-filters">
          <label class="hide-unowned-toggle"><input v-model="hideUnowned" type="checkbox"><span>隐藏未获得</span></label>
          <button class="collection-filter-btn" :class="{ active: statusFilter === 'all' }" @click="statusFilter = 'all'">全部</button>
          <button class="collection-filter-btn" :class="{ active: statusFilter === 'awakened' }" @click="statusFilter = 'awakened'">已觉醒</button>
          <button class="collection-filter-btn" :class="{ active: statusFilter === 'locked' }" @click="statusFilter = 'locked'">已锁定</button>
          <button class="collection-filter-btn" :class="{ active: statusFilter === 'used' }" @click="statusFilter = 'used'">使用中</button>
        </div>
      </div>

      <div v-if="pagedWeapons.length" class="collection-grid">
        <article v-for="weapon in pagedWeapons" :key="weapon.paramId" class="item-card" :class="{ expanded: expandedId === weapon.paramId, unowned: weapon.owned === false }">
          <div class="item-summary">
            <div class="item-image weapon-image">
              <AppIcon name="swords" :size="24" />
              <img v-if="weaponImage(weapon)" :src="weaponImage(weapon)" :alt="weaponName(weapon)" draggable="false" @error="hideBroken">
            </div>
            <div class="item-main">
              <div class="item-title">
                <strong :title="weaponName(weapon)">{{ weaponName(weapon) }}</strong>
                <button class="detail-toggle" type="button" @click="toggleExpand(weapon)">{{ expandedId === weapon.paramId ? '收起' : '详情' }}</button>
              </div>
              <div class="item-tags">
                <span class="meta-tag rarity" :class="`rarity-${weaponRarity(weapon)}`">{{ rarityLabels[weaponRarity(weapon)] || '—' }}</span>
                <span class="meta-tag">{{ attributeLabels[weaponElement(weapon)] || '—' }}</span>
                <span class="meta-tag">{{ typeLabels[weaponType(weapon)] || '武器' }}</span>
                <span v-if="isAwakened(weapon)" class="meta-tag awaken">已觉醒</span>
                <span v-if="weapon.owned === false" class="meta-tag unowned-tag">未拥有</span>
                <span v-if="weapon.ownedCount > 0" class="owned-count-badge" title="持有数量">×{{ weapon.ownedCount }}</span>
              </div>
              <div class="item-ids">
                <span>Master {{ weapon.masterId || '—' }}</span>
                <span>ID {{ weapon.paramId }}</span>
              </div>
              <div class="item-quick-stats">
                <div class="quick-stat"><span>等级</span><strong>{{ weapon.level ?? '—' }}</strong></div>
                <div class="quick-stat"><span>技能等级</span><strong>{{ weapon.skillLevel ?? '—' }}</strong></div>
                <div class="quick-stat"><span>攻击力</span><strong>{{ formatNumber(attackTotal(weapon)) }}</strong></div>
                <div class="quick-stat"><span>上限解放</span><strong>{{ weapon.evolution ?? '—' }}/{{ weapon.maxEvolutionLevel ?? '—' }}</strong></div>
              </div>
            </div>
          </div>

          <div v-if="expandedId === weapon.paramId" class="item-detail">
            <div class="detail-grid">
              <div class="detail-box">
                <div class="detail-box-title">基础数值</div>
                <div class="detail-kv"><span>持有数量</span><strong>{{ weapon.ownedCount }} 把</strong></div>
                <div class="detail-kv"><span>等级</span><strong>{{ weapon.level ?? '—' }}</strong></div>
                <div class="detail-kv"><span>技能等级</span><strong>{{ weapon.skillLevel ?? '—' }}</strong></div>
                <div class="detail-kv"><span>攻击力</span><strong>{{ formatNumber(attackTotal(weapon)) }}</strong></div>
                <div class="detail-kv"><span>攻击力基础 / 加成</span><strong>{{ formatNumber(weapon.attack) }} / +{{ formatNumber(weapon.bonusAttack) }}</strong></div>
                <div class="detail-kv"><span>HP</span><strong>{{ formatNumber(hpTotal(weapon)) }}</strong></div>
                <div class="detail-kv"><span>HP 基础 / 加成</span><strong>{{ formatNumber(weapon.hp) }} / +{{ formatNumber(weapon.bonusHp) }}</strong></div>
              </div>
              <div class="detail-box">
                <div class="detail-box-title">上限解放与状态</div>
                <div class="detail-kv"><span>上限解放</span><strong>{{ weapon.evolution ?? '—' }} / {{ weapon.maxEvolutionLevel ?? '—' }}</strong></div>
                <div class="detail-kv"><span>开放上限解放</span><strong>{{ weapon.releaseMaxEvolutionLevel ?? '—' }}</strong></div>
                <div class="detail-kv"><span>锁定状态</span><strong>{{ weapon.isLocked ? '已锁定' : '未锁定' }}</strong></div>
                <div class="detail-kv"><span>使用状态</span><strong>{{ weapon.isUsed ? '编成中使用' : '未使用' }}</strong></div>
                <div class="detail-kv"><span>最近更新</span><strong>{{ weapon.updatedAt ? new Date(weapon.updatedAt).toLocaleString('zh-CN') : '—' }}</strong></div>
              </div>
              <div class="detail-box">
                <div class="detail-box-title">觉醒</div>
                <div class="detail-kv"><span>觉醒状态</span><strong>{{ isAwakened(weapon) ? '已觉醒' : '未觉醒' }}</strong></div>
                <div class="detail-kv"><span>觉醒等级</span><strong>{{ weapon.awakening?.level != null ? `Lv.${weapon.awakening.level}${weapon.awakening.maxLevel ? ` / ${weapon.awakening.maxLevel}` : ''}` : '—' }}</strong></div>
                <div class="detail-kv"><span>觉醒形态</span><strong>{{ weapon.awakening?.formName || (weapon.awakening?.form != null ? `形态 ${weapon.awakening.form}` : '—') }}</strong></div>
                <div class="detail-kv"><span>觉醒加成</span><strong>{{ formatNumber(weapon.awakening?.totalBonus) }}</strong></div>
              </div>
            </div>

            <div class="detail-section">
              <div class="detail-section-title">武器技能</div>
              <div v-if="weaponSkillRows(weapon).length" class="skill-list">
                <div v-for="(skill, index) in weaponSkillRows(weapon)" :key="index" class="skill-row">
                  <span v-if="skill.type" class="skill-type">{{ skill.type }}</span>
                  <div class="skill-main">
                    <strong>{{ skill.name }}</strong>
                    <p v-if="skill.description">{{ skill.description }}</p>
                  </div>
                </div>
              </div>
              <div v-else class="empty-inline">暂无武器技能数据</div>
              <div v-if="weapon.extraSkills?.length" class="extra-skill-list">
                <span class="extra-skill-title">追加技能</span>
                <div v-for="(skill, index) in weapon.extraSkills" :key="index" class="extra-skill-row">
                  <span>{{ extraSkillName(skill) }}</span>
                  <strong>{{ skill.showValue || skill.effectValue || '—' }}</strong>
                </div>
              </div>
            </div>
          </div>
        </article>
      </div>

      <div v-else class="empty-mini collection-empty">
        <AppIcon name="swords" :size="28" />
        <span>{{ weapons.length ? '没有符合筛选条件的武器' : '还没有读取到武器数据；在游戏内打开武器列表后会自动记录' }}</span>
      </div>

      <div v-if="filteredWeapons.length" class="pagination-bar">
        <label class="page-size-field">每页显示
          <select v-model.number="pageSize" class="collection-select">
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
          <span class="page-info">第 {{ page }} / {{ totalPages }} 页 · 共 {{ filteredWeapons.length }} 把武器</span>
          <button class="page-btn" type="button" :disabled="page >= totalPages" @click="page += 1">下一页</button>
          <button class="page-btn" type="button" :disabled="page >= totalPages" @click="page = totalPages">末页</button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.collection-panel { display: flex; flex-direction: column; gap: 14px; }
.mini-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.mini-stat { display: flex; flex-direction: column; gap: 4px; padding: 12px 13px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.mini-stat span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.mini-stat strong { font-size: calc(22px * var(--ui-font-scale)); line-height: 1.15; font-weight: 660; font-variant-numeric: tabular-nums; }
.mini-stat small { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.collection-card { display: flex; flex-direction: column; gap: 12px; }
.weapon-category-panel { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 10px; background: rgba(255,255,255,0.02); border: 1px solid var(--border); }
.weapon-category-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.weapon-category-title { font-size: calc(10.5px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.weapon-category-title span { margin-left: 5px; font-weight: 400; color: var(--faint); }
.category-tabs { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.category-tab { height: 27px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--border); background: rgba(255,255,255,0.035); color: var(--muted); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; }
.category-tab:hover { color: var(--text-2); background: rgba(255,255,255,0.06); }
.category-tab.active { color: #cfe5ff; border-color: rgba(90,162,255,0.42); background: rgba(90,162,255,0.12); }
.selected-category { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--gold); }
.selected-category button { border: none; background: transparent; color: #9fcbff; cursor: pointer; font-family: inherit; font-size: inherit; padding: 0; text-decoration: underline; }
.weapon-category-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; max-height: 260px; overflow-y: auto; padding-right: 2px; }
.weapon-category-btn { display: flex; align-items: center; gap: 7px; min-width: 0; height: 31px; padding: 0 9px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.065); background: linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.02)); color: var(--text-2); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; text-align: left; }
.weapon-category-btn:hover { border-color: rgba(90,162,255,0.3); background: rgba(90,162,255,0.09); color: var(--text); }
.weapon-category-btn.active { border-color: rgba(240,197,107,0.42); background: rgba(240,197,107,0.1); color: #ffe2ae; }
.weapon-category-btn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.collection-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid var(--border); }
.collection-search { display: flex; align-items: center; gap: 7px; flex: 1 1 260px; min-width: 240px; height: 32px; padding: 0 10px; border-radius: 9px; background: rgba(0,0,0,0.18); border: 1px solid var(--border); color: var(--faint); }
.collection-search input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--text); font-family: inherit; font-size: calc(11px * var(--ui-font-scale)); outline: none; }
.collection-filters { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.collection-select { height: 29px; max-width: 180px; border-radius: 7px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text-2); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); padding: 0 7px; outline: none; }
.hide-unowned-toggle { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--muted); font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; user-select: none; white-space: nowrap; }
.hide-unowned-toggle input { width: 14px; height: 14px; margin: 0; accent-color: var(--accent); }
.meta-tag.unowned-tag { color: #c9d6e8; background: rgba(148,163,184,0.16); }
.item-card.unowned { opacity: 0.58; filter: grayscale(0.85); }
.collection-filter-btn { height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--border); background: rgba(255,255,255,0.035); color: var(--muted); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; }
.collection-filter-btn:hover { color: var(--text-2); background: rgba(255,255,255,0.06); }
.collection-filter-btn.active { color: #cfe5ff; border-color: rgba(90,162,255,0.42); background: rgba(90,162,255,0.12); }
.collection-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; align-items: start; }
.item-card { border-radius: 12px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.055); padding: 11px; display: flex; flex-direction: column; gap: 10px; min-width: 0; overflow: hidden; }
.item-card.expanded { grid-column: 1 / -1; border-color: rgba(90,162,255,0.25); }
.item-summary { display: flex; gap: 11px; min-width: 0; }
.item-image { position: relative; display: grid; place-items: center; flex: none; border-radius: 10px; overflow: hidden; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.07); color: var(--faint); }
.item-image img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; }
.item-image > svg { position: absolute; z-index: 0; opacity: 0.4; }
.weapon-image { width: 112px; height: 64px; border-radius: 8px; }
.weapon-image img { width: 100%; height: 100%; max-width: none; transform: none; object-fit: cover; }
.item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.item-title { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.item-title strong { min-width: 0; font-size: calc(12.5px * var(--ui-font-scale)); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.meta-tag { display: inline-flex; align-items: center; padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,0.055); color: var(--muted); font-size: calc(8.5px * var(--ui-font-scale)); white-space: nowrap; }
.meta-tag.rarity.rarity-4 { color: #ffe08a; background: rgba(240,197,107,0.14); }
.meta-tag.rarity.rarity-3 { color: #c9d6e8; background: rgba(148,163,184,0.16); }
.meta-tag.rarity.rarity-2 { color: #b7a08a; background: rgba(160,130,100,0.14); }
.meta-tag.awaken { color: #9be7b5; background: rgba(74,222,128,0.12); }
.owned-count-badge { display: inline-flex; align-items: center; justify-content: center; padding: 2px 9px; border-radius: 7px; border: 1px solid rgba(240,197,107,0.34); background: rgba(240,197,107,0.14); color: var(--gold); font-size: calc(15px * var(--ui-font-scale)); font-weight: 750; line-height: 1.2; letter-spacing: 0.01em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.item-ids { display: flex; flex-wrap: wrap; gap: 4px 8px; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.item-quick-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
.quick-stat { display: flex; flex-direction: column; gap: 1px; padding: 5px 6px; border-radius: 7px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.04); min-width: 0; }
.quick-stat span { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); white-space: nowrap; }
.quick-stat strong { font-size: calc(11px * var(--ui-font-scale)); color: var(--text-2); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.detail-toggle { flex: none; height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid rgba(90,162,255,0.22); background: rgba(90,162,255,0.08); color: #9fcbff; font-family: inherit; font-size: calc(9.5px * var(--ui-font-scale)); cursor: pointer; }
.detail-toggle:hover { background: rgba(90,162,255,0.16); color: #d9ebff; }
.item-detail { display: flex; flex-direction: column; gap: 12px; padding-top: 11px; border-top: 1px solid var(--border); }
.detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(215px, 1fr)); gap: 10px; align-items: stretch; }
.detail-box { padding: 10px 11px; border-radius: 9px; background: rgba(255,255,255,0.022); border: 1px solid rgba(255,255,255,0.045); display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.detail-box-title { font-size: calc(11px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); margin-bottom: 3px; }
.detail-kv { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.detail-kv strong { color: var(--text-2); font-weight: 550; font-variant-numeric: tabular-nums; text-align: right; }
.detail-section { display: flex; flex-direction: column; gap: 7px; }
.detail-section-title { font-size: calc(11px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.skill-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 7px; }
.skill-row { display: flex; gap: 7px; padding: 8px 9px; border-radius: 8px; background: rgba(255,255,255,0.022); border: 1px solid rgba(255,255,255,0.045); min-width: 0; }
.skill-type { flex: none; height: fit-content; padding: 1px 5px; border-radius: 4px; background: rgba(90,162,255,0.11); color: #9fcbff; font-size: calc(8.5px * var(--ui-font-scale)); }
.skill-main { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.skill-main strong { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--text-2); }
.skill-main p { margin: 0; font-size: calc(9.5px * var(--ui-font-scale)); line-height: 1.55; color: var(--muted); }
.extra-skill-list { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; padding-top: 4px; }
.extra-skill-title { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); }
.extra-skill-row { display: inline-flex; align-items: center; gap: 5px; padding: 3px 7px; border-radius: 6px; background: rgba(240,197,107,0.08); border: 1px solid rgba(240,197,107,0.16); font-size: calc(9px * var(--ui-font-scale)); color: var(--muted); }
.extra-skill-row strong { color: #ffe08a; }
.empty-inline { padding: 10px; border-radius: 8px; border: 1px dashed rgba(255,255,255,0.08); color: var(--faint); font-size: calc(11px * var(--ui-font-scale)); text-align: center; }
.collection-empty { min-height: 120px; flex-direction: column; gap: 8px; }
.pagination-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--border); }
.page-size-field { display: flex; align-items: center; gap: 6px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.pagination-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.page-btn { height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--border); background: rgba(255,255,255,0.035); color: var(--text-2); font-family: inherit; font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; }
.page-btn:hover:not(:disabled) { background: rgba(90,162,255,0.12); border-color: rgba(90,162,255,0.3); color: #d9ebff; }
.page-btn:disabled { opacity: 0.38; cursor: default; }
.page-info { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); font-variant-numeric: tabular-nums; }
@media (max-width: 1100px) { .mini-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
