<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { assetImg, hideBroken } from '../gameAssets'
import { getGbfSummonInfo } from '../i18n/gbfZh'
import { SUMMON_RATINGS, SUMMON_RATINGS_BY_NAME } from '../i18n/wiki/summon-ratings'
import { SUMMON_SERIES } from '../i18n/wiki/summon-series'
import { SUMMON_ALIASES, SUMMON_META } from '../i18n/wiki/summons-meta'
import { formatNumber } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})
const language = computed(() => ['zh', 'en'].includes(props.state.dataLanguage) ? props.state.dataLanguage : 'zh')
const ownedSummons = computed(() => Array.isArray(coreView.value?.summons) ? coreView.value.summons : [])
const rawSummons = computed(() => {
  const list = []
  const seen = new Set()
  for (const summon of ownedSummons.value) {
    const masterId = canonicalSummonId(summon)
    if (masterId)
      seen.add(masterId)
    list.push({ ...summon, owned: true })
  }
  for (const [masterId, meta] of Object.entries(SUMMON_META)) {
    if (seen.has(masterId))
      continue
    list.push({
      masterId: Number(masterId),
      paramId: `master-${masterId}`,
      owned: false,
      level: null,
      evolution: null,
      attack: null,
      hp: null,
      bonusAttack: null,
      bonusHp: null,
      rarity: meta.rarity || null,
      isUsed: false,
      isLocked: false,
      updatedAt: 0,
    })
  }
  return list
})
const summonSyncRatings = ref({ summonRatings: {}, summonByName: {} })
let unsubscribeRatings = null

function canonicalSummonId(summonOrId) {
  const id = typeof summonOrId === 'object' ? String(summonOrId?.masterId || '') : String(summonOrId || '')
  return SUMMON_ALIASES[id] || id
}

function mergeSummons(list) {
  const groups = new Map()
  for (const summon of list) {
    const key = summonName(summon)
    if (!groups.has(key))
      groups.set(key, [])
    groups.get(key).push(summon)
  }
  return [...groups.values()].map((items) => {
    const ownedItems = items.filter(item => item.owned !== false)
    const source = ownedItems.length ? ownedItems : items
    const sorted = [...source].sort((a, b) =>
      (Number(b.evolution) || 0) - (Number(a.evolution) || 0)
      || (Number(b.level) || 0) - (Number(a.level) || 0)
      || (Number(b.skillLevel) || 0) - (Number(a.skillLevel) || 0)
      || (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
    const base = { ...sorted[0] }
    base.ownedCount = ownedItems.length
    base.paramIds = ownedItems.map(item => item.paramId)
    base.isUsed = ownedItems.some(item => item.isUsed)
    base.isLocked = ownedItems.some(item => item.isLocked)
    const evolutionCounts = new Map()
    for (const item of ownedItems) {
      const key = String(item.evolution ?? 0)
      evolutionCounts.set(key, (evolutionCounts.get(key) || 0) + 1)
    }
    base.evolutionCounts = [...evolutionCounts.entries()]
      .map(([evolution, count]) => ({ evolution: Number(evolution), count }))
      .sort((a, b) => a.evolution - b.evolution)
    return base
  })
}

const summons = computed(() => mergeSummons(rawSummons.value))

const search = ref('')
const attributeFilter = ref('')
const rarityFilter = ref('4')
const sourceFilter = ref('')
const seriesFilter = ref('')
const hideUnowned = ref(true)
const statusFilter = ref('all')
const sortBy = ref('id')
const sortDir = ref('asc')
const page = ref(1)
const pageSize = ref(24)
const expandedId = ref(null)

const attributeLabels = { 1: '火', 2: '水', 3: '土', 4: '风', 5: '光', 6: '暗' }
const rarityLabels = { 4: 'SSR', 3: 'SR', 2: 'R', 1: 'N' }
const sourceLabels = { 1: '副本 / 活动', 2: '扭蛋 / 特殊' }
const seriesLabels = {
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
const seriesOptions = Object.entries(seriesLabels).map(([id, label]) => ({ id, label }))

function summonSeries(summon) {
  return SUMMON_SERIES[canonicalSummonId(summon)] || ''
}

function summonSeriesLabel(summon) {
  return seriesLabels[summonSeries(summon)] || ''
}

function summonMeta(summon) {
  return SUMMON_META[canonicalSummonId(summon)] || null
}

function ratingKey(value) {
  return String(value || '').normalize('NFKC').replace(/[＆&]/g, '&').replace(/[･・·.\s]/g, '').trim()
}

function summonRating(summon) {
  const masterId = canonicalSummonId(summon)
  const dynamic = summonSyncRatings.value || {}
  const byId = dynamic.summonRatings?.[masterId] || SUMMON_RATINGS[masterId]
  if (byId)
    return byId
  const meta = summonMeta(summon)
  const name = meta?.jp || meta?.name || ''
  if (!name)
    return null
  const key = ratingKey(name)
  if (key && (dynamic.summonByName?.[key] || SUMMON_RATINGS_BY_NAME[key]))
    return dynamic.summonByName?.[key] || SUMMON_RATINGS_BY_NAME[key]
  return null
}

function summonScore(summon) {
  return summonRating(summon)?.score || '—'
}

function summonName(summon) {
  return summonMeta(summon)?.name || `召唤石 ${summon?.masterId || ''}`
}

function summonElement(summon) {
  return Number(summonMeta(summon)?.element) || 0
}

function summonRarity(summon) {
  return Number(summonMeta(summon)?.rarity) || 0
}

function summonSource(summon) {
  return Number(summonMeta(summon)?.source) || 0
}

function summonImage(summon) {
  return assetImg('summon', summon?.imageId || summon?.masterId, 'm')
}

function summonInfo(summon) {
  return getGbfSummonInfo(summon?.masterId, language.value) || null
}

function attackTotal(summon) {
  if (summon?.attack == null && summon?.bonusAttack == null)
    return null
  return (Number(summon?.attack) || 0) + (Number(summon?.bonusAttack) || 0)
}

function hpTotal(summon) {
  if (summon?.hp == null && summon?.bonusHp == null)
    return null
  return (Number(summon?.hp) || 0) + (Number(summon?.bonusHp) || 0)
}

function sortValue(summon) {
  switch (sortBy.value) {
    case 'rarity': return summonRarity(summon)
    case 'element': return summonElement(summon)
    case 'source': return summonSource(summon)
    case 'level': return Number(summon.level) || 0
    case 'attack': return attackTotal(summon) || 0
    case 'hp': return hpTotal(summon) || 0
    case 'evolution': return Number(summon.evolution) || 0
    case 'updated': return Number(summon.updatedAt) || 0
    case 'name':
    default: return summonName(summon)
  }
}

const filteredSummons = computed(() => {
  const query = search.value.trim().toLowerCase()
  const list = summons.value.filter((summon) => {
    if (attributeFilter.value && summonElement(summon) !== Number(attributeFilter.value))
      return false
    if (rarityFilter.value && summonRarity(summon) !== Number(rarityFilter.value))
      return false
    if (sourceFilter.value && summonSource(summon) !== Number(sourceFilter.value))
      return false
    if (seriesFilter.value && summonSeries(summon) !== seriesFilter.value)
      return false
    if (hideUnowned.value && summon.owned === false)
      return false
    if (statusFilter.value === 'locked' && !summon.isLocked)
      return false
    if (statusFilter.value === 'used' && !summon.isUsed)
      return false
    if (!query)
      return true
    const name = summonName(summon).toLowerCase()
    return name.includes(query) || String(summon.masterId || '').includes(query) || String(summon.paramId || '').includes(query)
  })
  const direction = sortDir.value === 'desc' ? -1 : 1
  return list.sort((a, b) => {
    if (sortBy.value === 'id') {
      let result = summonElement(a) - summonElement(b)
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

const totalPages = computed(() => Math.max(1, Math.ceil(filteredSummons.value.length / Math.max(1, Number(pageSize.value) || 24))))
const pagedSummons = computed(() => {
  const size = Math.max(1, Number(pageSize.value) || 24)
  const start = (Math.max(1, Math.min(totalPages.value, page.value)) - 1) * size
  return filteredSummons.value.slice(start, start + size)
})
const stats = computed(() => ({
  total: summons.value.length,
  copies: ownedSummons.value.length,
  ssr: summons.value.filter(item => summonRarity(item) === 4).length,
  used: summons.value.filter(item => item.isUsed).length,
  maxed: summons.value.filter(item => Number(item.evolution) >= Number(item.maxEvolutionLevel || 0) && Number(item.maxEvolutionLevel) > 0).length,
}))

watch([hideUnowned, seriesFilter, search, attributeFilter, rarityFilter, sourceFilter, statusFilter, sortBy, sortDir, pageSize], () => {
  page.value = 1
  expandedId.value = null
})
watch(totalPages, (total) => {
  if (page.value > total)
    page.value = total
})
watch(page, () => { expandedId.value = null })

function toggleExpand(summon) {
  expandedId.value = expandedId.value === summon.paramId ? null : summon.paramId
}

async function loadSummonRatings() {
  try {
    const payload = await window.tarou?.getCharacterRatings?.()
    if (payload && typeof payload === 'object') {
      summonSyncRatings.value = {
        summonRatings: payload.summonRatings || {},
        summonByName: payload.summonByName || {},
      }
    }
  }
  catch {}
}

onMounted(async () => {
  await loadSummonRatings()
  unsubscribeRatings = window.tarou?.onCharacterRatingsUpdated?.((payload) => {
    if (payload && typeof payload === 'object') {
      summonSyncRatings.value = {
        summonRatings: payload.summonRatings || {},
        summonByName: payload.summonByName || {},
      }
    }
  })
})

onBeforeUnmount(() => {
  unsubscribeRatings?.()
})
</script>

<template>
  <div class="collection-panel">
    <div class="mini-stats">
      <div class="mini-stat"><span>召唤石记录</span><strong>{{ stats.total }}</strong><small>共 {{ stats.copies }} 个持有</small></div>
      <div class="mini-stat"><span>SSR 召唤石</span><strong>{{ stats.ssr }}</strong><small>按 Wiki 稀有度</small></div>
      <div class="mini-stat"><span>编成中使用</span><strong>{{ stats.used }}</strong><small>已在队伍中装备</small></div>
      <div class="mini-stat"><span>已达当前上限解放</span><strong>{{ stats.maxed }}</strong><small>上限解放状态</small></div>
    </div>

    <section class="card collection-card">
      <div class="card-heading">
        <div>
          <h3>召唤石记录</h3>
          <p>记录全部召唤石的等级、技能等级、上限解放、攻击力 / HP、加护与召唤技能；打开游戏内召唤石列表时自动采集</p>
        </div>
        <span class="heading-badge">{{ filteredSummons.length }} 只</span>
      </div>

      <div class="collection-toolbar">
        <label class="collection-search">
          <AppIcon name="search" :size="14" />
          <input v-model="search" placeholder="搜索召唤石名称、Master ID 或持有 ID" autocomplete="off">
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
          <select v-model="seriesFilter" class="collection-select" title="按系列筛选">
            <option value="">全部系列</option>
            <option v-for="(label, id) in seriesLabels" :key="id" :value="id">{{ label }}</option>
          </select>
          <select v-model="sourceFilter" class="collection-select" title="按获取来源筛选">
            <option value="">全部来源</option>
            <option v-for="(label, id) in sourceLabels" :key="id" :value="String(id)">{{ label }}</option>
          </select>
        </div>
        <div class="collection-filters">
          <select v-model="sortBy" class="collection-select" title="排序字段">
            <option value="id">按 ID / 属性排序（默认）</option>
            <option value="name">按名称排序</option>
            <option value="rarity">按稀有度排序</option>
            <option value="element">按属性排序</option>
            <option value="source">按来源排序</option>
            <option value="level">按等级排序</option>
            <option value="attack">按攻击力排序</option>
            <option value="hp">按 HP 排序</option>
            <option value="evolution">按上限解放排序</option>
            <option value="updated">按最近更新排序</option>
          </select>
          <button class="collection-filter-btn" type="button" @click="sortDir = sortDir === 'asc' ? 'desc' : 'asc'">{{ sortDir === 'asc' ? '升序 ↑' : '降序 ↓' }}</button>
        </div>
        <div class="collection-filters">
          <label class="hide-unowned-toggle"><input v-model="hideUnowned" type="checkbox"><span>隐藏未获得</span></label>
          <button class="collection-filter-btn" :class="{ active: statusFilter === 'all' }" @click="statusFilter = 'all'">全部</button>
          <button class="collection-filter-btn" :class="{ active: statusFilter === 'locked' }" @click="statusFilter = 'locked'">已锁定</button>
          <button class="collection-filter-btn" :class="{ active: statusFilter === 'used' }" @click="statusFilter = 'used'">使用中</button>
        </div>
      </div>

      <div v-if="pagedSummons.length" class="collection-grid">
        <article v-for="summon in pagedSummons" :key="summon.paramId" class="item-card" :class="{ expanded: expandedId === summon.paramId, unowned: summon.owned === false }">
          <div class="item-summary">
            <div class="item-image summon-image">
              <AppIcon name="sparkles" :size="24" />
              <img v-if="summonImage(summon)" :src="summonImage(summon)" :alt="summonName(summon)" draggable="false" @error="hideBroken">
            </div>
            <div class="item-main">
              <div class="item-title">
                <strong :title="summonName(summon)">{{ summonName(summon) }}</strong>
                <button class="detail-toggle" type="button" @click="toggleExpand(summon)">{{ expandedId === summon.paramId ? '收起' : '详情' }}</button>
              </div>
              <div class="item-tags">
                <span class="meta-tag rarity" :class="`rarity-${summonRarity(summon)}`">{{ rarityLabels[summonRarity(summon)] || '—' }}</span>
                <span v-if="summon.owned === false" class="meta-tag unowned-tag">未拥有</span>
                <span class="meta-tag">{{ attributeLabels[summonElement(summon)] || '—' }}</span>
                <span class="meta-tag">{{ sourceLabels[summonSource(summon)] || '召唤石' }}</span>
                <span class="meta-tag rating" title="评分来源：gamewith.jp 召唤石评价一览">评分 {{ summonScore(summon) }}</span>
                <span v-if="summonSeriesLabel(summon)" class="meta-tag">{{ summonSeriesLabel(summon) }}</span>
                <span v-if="summon.ownedCount > 0" class="owned-count-badge" title="持有数量">×{{ summon.ownedCount }}</span>
                <span v-for="entry in summon.evolutionCounts" :key="entry.evolution" class="meta-tag evolution-count">上限解放 {{ entry.evolution }}★ ×{{ entry.count }}</span>
              </div>
              <div class="item-ids">
                <span>Master {{ summon.masterId || '—' }}</span>
                <span>ID {{ summon.paramId }}</span>
              </div>
              <div class="item-quick-stats">
                <div class="quick-stat"><span>等级</span><strong>{{ summon.level ?? '—' }}</strong></div>
                <div class="quick-stat"><span>上限解放</span><strong>{{ summon.evolution ?? '—' }}/{{ summon.maxEvolutionLevel ?? '—' }}</strong></div>
                <div class="quick-stat"><span>攻击 / HP</span><strong>{{ formatNumber(attackTotal(summon)) }} / {{ formatNumber(hpTotal(summon)) }}</strong></div>
              </div>
            </div>
          </div>

          <div v-if="expandedId === summon.paramId" class="item-detail">
            <div class="detail-grid">
              <div class="detail-box">
                <div class="detail-box-title">基础数值</div>
                <div class="detail-kv"><span>持有数量</span><strong>{{ summon.ownedCount }} 个</strong></div>
                <div v-for="entry in summon.evolutionCounts" :key="entry.evolution" class="detail-kv"><span>上限解放 {{ entry.evolution }}★</span><strong>×{{ entry.count }}</strong></div>
                <div class="detail-kv"><span>等级</span><strong>{{ summon.level ?? '—' }}</strong></div>
                <div class="detail-kv"><span>攻击力</span><strong>{{ formatNumber(attackTotal(summon)) }}</strong></div>
                <div class="detail-kv"><span>攻击力基础 / 加成</span><strong>{{ formatNumber(summon.attack) }} / +{{ formatNumber(summon.bonusAttack) }}</strong></div>
                <div class="detail-kv"><span>HP</span><strong>{{ formatNumber(hpTotal(summon)) }}</strong></div>
                <div class="detail-kv"><span>HP 基础 / 加成</span><strong>{{ formatNumber(summon.hp) }} / +{{ formatNumber(summon.bonusHp) }}</strong></div>
              </div>
              <div class="detail-box">
                <div class="detail-box-title">上限解放与状态</div>
                <div class="detail-kv"><span>上限解放</span><strong>{{ summon.evolution ?? '—' }} / {{ summon.maxEvolutionLevel ?? '—' }}</strong></div>
                <div class="detail-kv"><span>开放上限解放</span><strong>{{ summon.releaseMaxEvolutionLevel ?? '—' }}</strong></div>
                <div class="detail-kv"><span>锁定状态</span><strong>{{ summon.isLocked ? '已锁定' : '未锁定' }}</strong></div>
                <div class="detail-kv"><span>使用状态</span><strong>{{ summon.isUsed ? '编成中使用' : '未使用' }}</strong></div>
                <div class="detail-kv"><span>最近更新</span><strong>{{ summon.updatedAt ? new Date(summon.updatedAt).toLocaleString('zh-CN') : '—' }}</strong></div>
              </div>
              <div class="detail-box">
                <div class="detail-box-title">Wiki 信息</div>
                <div class="detail-kv"><span>系列</span><strong>{{ summonSeriesLabel(summon) || '—' }}</strong></div>
                <div class="detail-kv"><span>获取来源</span><strong>{{ sourceLabels[summonSource(summon)] || '—' }}</strong></div>
                <div class="detail-kv"><span>实装年份</span><strong>{{ summonMeta(summon)?.year || '—' }}</strong></div>
                <div class="detail-kv"><span>属性</span><strong>{{ attributeLabels[summonElement(summon)] || '—' }}</strong></div>
                <div class="detail-kv"><span>稀有度</span><strong>{{ rarityLabels[summonRarity(summon)] || '—' }}</strong></div>
              </div>
            </div>

            <div class="detail-section">
              <div class="detail-section-title">召唤技能与加护</div>
              <div v-if="summonInfo(summon)?.activeName || summonInfo(summon)?.protectionDescription" class="summon-skill-list">
                <div v-if="summonInfo(summon)?.activeName" class="summon-skill-row">
                  <div class="summon-skill-head">
                    <span class="summon-skill-type">召唤技能</span>
                    <strong>{{ summonInfo(summon).activeName }}</strong>
                    <em v-if="summonInfo(summon).activeCooldown">{{ summonInfo(summon).activeCooldown }}</em>
                  </div>
                  <p v-if="summonInfo(summon).activeDescription">{{ summonInfo(summon).activeDescription }}</p>
                </div>
                <div v-if="summonInfo(summon)?.protectionDescription || summonInfo(summon)?.mainProtectionDescription || summonInfo(summon)?.subProtectionDescription" class="summon-skill-row">
                  <div class="summon-skill-head">
                    <span class="summon-skill-type">加护</span>
                    <strong>{{ summonInfo(summon).protectionName || '召唤石加护' }}</strong>
                  </div>
                  <p v-if="summonInfo(summon).mainProtectionDescription">主召：{{ summonInfo(summon).mainProtectionDescription }}</p>
                  <p v-if="summonInfo(summon).subProtectionDescription">副召：{{ summonInfo(summon).subProtectionDescription }}</p>
                  <p v-if="!summonInfo(summon).mainProtectionDescription && !summonInfo(summon).subProtectionDescription && summonInfo(summon).protectionDescription">{{ summonInfo(summon).protectionDescription }}</p>
                </div>
              </div>
              <div v-else class="empty-inline">暂无该召唤石的 Wiki 技能说明</div>
            </div>
          </div>
        </article>
      </div>

      <div v-else class="empty-mini collection-empty">
        <AppIcon name="sparkles" :size="28" />
        <span>{{ summons.length ? '没有符合筛选条件的召唤石' : '还没有读取到召唤石数据；在游戏内打开召唤石列表后会自动记录' }}</span>
      </div>

      <div v-if="filteredSummons.length" class="pagination-bar">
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
          <span class="page-info">第 {{ page }} / {{ totalPages }} 页 · 共 {{ filteredSummons.length }} 只召唤石</span>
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
.summon-series-panel { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 10px; background: rgba(255,255,255,0.02); border: 1px solid var(--border); }
.summon-series-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.summon-series-title { font-size: calc(10.5px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.summon-series-title span { margin-left: 5px; font-weight: 400; color: var(--faint); }
.selected-series { display: inline-flex; align-items: center; gap: 5px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--gold); }
.selected-series button { border: none; background: transparent; color: #9fcbff; cursor: pointer; font-family: inherit; font-size: inherit; padding: 0; text-decoration: underline; }
.summon-series-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; max-height: 250px; overflow-y: auto; padding-right: 2px; }
.summon-series-btn { display: flex; align-items: center; gap: 7px; min-width: 0; height: 31px; padding: 0 9px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.065); background: linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.02)); color: var(--text-2); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; text-align: left; }
.summon-series-btn:hover { border-color: rgba(90,162,255,0.3); background: rgba(90,162,255,0.09); color: var(--text); }
.summon-series-btn.active { border-color: rgba(240,197,107,0.42); background: rgba(240,197,107,0.1); color: #ffe2ae; }
.summon-series-btn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.collection-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid var(--border); }
.collection-search { display: flex; align-items: center; gap: 7px; flex: 1 1 260px; min-width: 240px; height: 32px; padding: 0 10px; border-radius: 9px; background: rgba(0,0,0,0.18); border: 1px solid var(--border); color: var(--faint); }
.collection-search input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--text); font-family: inherit; font-size: calc(11px * var(--ui-font-scale)); outline: none; }
.collection-filters { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.collection-select { height: 29px; max-width: 180px; border-radius: 7px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text-2); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); padding: 0 7px; outline: none; }
.hide-unowned-toggle { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--muted); font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; user-select: none; white-space: nowrap; }
.hide-unowned-toggle input { width: 14px; height: 14px; margin: 0; accent-color: var(--accent); }
.collection-filter-btn { height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--border); background: rgba(255,255,255,0.035); color: var(--muted); font-family: inherit; font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; }
.collection-filter-btn:hover { color: var(--text-2); background: rgba(255,255,255,0.06); }
.collection-filter-btn.active { color: #cfe5ff; border-color: rgba(90,162,255,0.42); background: rgba(90,162,255,0.12); }
.collection-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; align-items: start; }
.item-card { border-radius: 12px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.055); padding: 11px; display: flex; flex-direction: column; gap: 10px; min-width: 0; overflow: hidden; }
.item-card.expanded { grid-column: 1 / -1; border-color: rgba(90,162,255,0.25); }
.item-card.unowned { opacity: 0.58; filter: grayscale(0.85); }
.item-card.unowned:hover, .item-card.unowned.expanded { opacity: 0.86; }
.meta-tag.unowned-tag { color: var(--muted); background: rgba(148,163,184,0.16); }
.item-summary { display: flex; gap: 11px; min-width: 0; }
.item-image { position: relative; display: grid; place-items: center; flex: none; border-radius: 10px; overflow: hidden; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.07); color: var(--faint); }
.item-image img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; }
.item-image > svg { position: absolute; z-index: 0; opacity: 0.4; }
.summon-image { width: 112px; height: 64px; border-radius: 8px; }
.item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.item-title { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.item-title strong { min-width: 0; font-size: calc(12.5px * var(--ui-font-scale)); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.meta-tag { display: inline-flex; align-items: center; padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,0.055); color: var(--muted); font-size: calc(8.5px * var(--ui-font-scale)); white-space: nowrap; }
.meta-tag.rarity.rarity-4 { color: #ffe08a; background: rgba(240,197,107,0.14); }
.meta-tag.rarity.rarity-3 { color: #c9d6e8; background: rgba(148,163,184,0.16); }
.meta-tag.rarity.rarity-2 { color: #b7a08a; background: rgba(160,130,100,0.14); }
.meta-tag.rating { color: var(--gold); background: rgba(240,197,107,0.13); font-weight: 600; }
.meta-tag.evolution-count { color: var(--text-2); background: rgba(95,214,200,0.13); border: 1px solid rgba(95,214,200,0.2); }
.owned-count-badge { display: inline-flex; align-items: center; justify-content: center; padding: 2px 9px; border-radius: 7px; border: 1px solid rgba(240,197,107,0.34); background: rgba(240,197,107,0.14); color: var(--gold); font-size: calc(15px * var(--ui-font-scale)); font-weight: 750; line-height: 1.2; letter-spacing: 0.01em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.item-ids { display: flex; flex-wrap: wrap; gap: 4px 8px; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.item-quick-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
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
.summon-skill-list { display: flex; flex-direction: column; gap: 7px; }
.summon-skill-row { padding: 9px 10px; border-radius: 9px; background: rgba(255,255,255,0.022); border: 1px solid rgba(255,255,255,0.045); display: flex; flex-direction: column; gap: 5px; }
.summon-skill-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.summon-skill-type { padding: 1px 5px; border-radius: 4px; background: rgba(90,162,255,0.11); color: #9fcbff; font-size: calc(8.5px * var(--ui-font-scale)); }
.summon-skill-head strong { font-size: calc(11px * var(--ui-font-scale)); color: var(--text); }
.summon-skill-head em { font-style: normal; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }
.summon-skill-row p { margin: 0; font-size: calc(10px * var(--ui-font-scale)); line-height: 1.6; color: var(--muted); }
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
