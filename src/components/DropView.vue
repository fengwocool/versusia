<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { hideBroken, officialUrl } from '../gameAssets'
import { translateGbfBossName, translateGbfReward, translateGbfText } from '../i18n/gbfZh'
import { WIKI_MATERIALS } from '../i18n/wiki/materials-catalog'
import { formatNumber, formatTime } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})
const sortByCount = ref(false)
const rangePreset = ref('today')
function dateInputValue(date) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
const rangeStart = ref(dateInputValue(new Date()))
const rangeEnd = ref(dateInputValue(new Date()))
function setRangePreset(preset) {
  rangePreset.value = preset
  const now = new Date()
  const end = dateInputValue(now)
  if (preset === 'today') {
    rangeStart.value = end
    rangeEnd.value = end
  }
  else if (preset === '7d' || preset === '30d') {
    const days = preset === '7d' ? 6 : 29
    const startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)
    rangeStart.value = dateInputValue(startDate)
    rangeEnd.value = end
  }
  else if (preset === 'all') {
    rangeStart.value = ''
    rangeEnd.value = ''
  }
}
function markCustomRange() {
  rangePreset.value = 'custom'
}

const materialCatalog = WIKI_MATERIALS.map(([key, name, imgId, category]) => ({ key, name, imgId, category: category || '其他' }))
const materialCatalogById = new Map()
const materialCatalogByKey = new Map()
for (const item of materialCatalog) {
  materialCatalogByKey.set(item.key, item)
  const suffix = item.key.split('_').slice(1).join('_')
  if (suffix)
    materialCatalogById.set(suffix, item)
}

const language = computed(() => ['zh', 'en'].includes(props.state.dataLanguage) ? props.state.dataLanguage : 'zh')
const t = value => translateGbfText(value, language.value)
const tBoss = value => translateGbfBossName(value, language.value)
const drop = computed(() => coreView.value?.drop || {})
const dailyCost = computed(() => drop.value.dailyCost || null)
const rewards = computed(() => {
  const list = dailyCost.value?.rewardList || []
  return sortByCount.value ? [...list].sort((a, b) => Number(b.count) - Number(a.count)) : list
})
const totalRewardCount = computed(() => rewards.value.reduce((sum, reward) => sum + (Number(reward.count) || 0), 0))
const battleMemo = computed(() => drop.value.battleMemo || [])
const notificationItems = computed(() => drop.value.notificationItems || [])
const pendingDrops = computed(() => drop.value.pendingDrops || [])
const questConfig = computed(() => drop.value.questConfig || [])
const dropHistory = computed(() => Array.isArray(drop.value.dropHistory) ? drop.value.dropHistory : [])
const filteredDropHistory = computed(() => {
  const start = rangePreset.value === 'all' ? '' : rangeStart.value
  const end = rangePreset.value === 'all' ? '' : rangeEnd.value
  return dropHistory.value.filter((entry) => {
    const timestamp = Number(entry?.timestamp) || 0
    if (!timestamp)
      return false
    const day = dateInputValue(new Date(timestamp))
    if (start && day < start)
      return false
    if (end && day > end)
      return false
    return true
  })
})
const periodSummary = computed(() => {
  const items = new Map()
  const bosses = new Map()
  let totalCount = 0
  let totalBattles = 0
  for (const entry of filteredDropHistory.value) {
    totalBattles += 1
    const bossKey = String(entry.bossKey || entry.bossName || entry.questId || entry.battleId || 'unknown')
    const boss = bosses.get(bossKey) || { key: bossKey, name: entry.bossName || '', questId: entry.questId || '', battles: 0, count: 0 }
    boss.battles += 1
    for (const item of entry.items || []) {
      const count = Number(item?.count) || 0
      if (!item?.key || count <= 0)
        continue
      totalCount += count
      boss.count += count
      const old = items.get(item.key) || { key: item.key, imgId: item.imgId || '', name: item.name || '', count: 0 }
      old.count += count
      if (item.imgId && !old.imgId) old.imgId = item.imgId
      if (item.name && !old.name) old.name = item.name
      items.set(item.key, old)
    }
    bosses.set(bossKey, boss)
  }
  return {
    totalBattles,
    totalCount,
    items: [...items.values()].sort((a, b) => b.count - a.count),
    bosses: [...bosses.values()].sort((a, b) => b.count - a.count || b.battles - a.battles),
  }
})
const bossDropList = computed(() => Object.values(drop.value.bossDropStats || {})
  .map((boss) => ({
    ...boss,
    items: Object.values(boss?.items || {}).sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0)),
  }))
  .filter(boss => boss && (boss.items.length || boss.name || boss.questId))
  .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)))

const dateLabel = computed(() => {
  if (!dailyCost.value?.dateTime)
    return '今日'
  return formatTime(dailyCost.value.dateTime, true).slice(5, 10)
})

function wikiMaterialForKey(key) {
  const match = String(key || '').match(/^\d+_(\d+)$/)
  if (!match)
    return null
  return materialCatalogById.get(match[1]) || null
}

function rewardImage(reward) {
  const key = typeof reward === 'string' ? reward : reward?.key
  const imgId = reward?.imgId || wikiMaterialForKey(key)?.imgId || ''
  if (!imgId)
    return ''
  return officialUrl(`/sp/assets/${imgId}.jpg`)
}

function storedItemName(key) {
  const map = coreView.value?.itemNames || {}
  return map[key] || ''
}

function rewardLabel(reward) {
  const key = typeof reward === 'string' ? reward : reward?.key || ''
  if (!key)
    return '素材'
  const storedName = (typeof reward === 'object' && reward?.name) || storedItemName(key)
  if (language.value !== 'original') {
    const wikiName = wikiMaterialForKey(key)?.name
    if (wikiName)
      return wikiName
    const translated = translateGbfReward(key, reward?.imgId || '')
    if (translated)
      return translated
    if (storedName)
      return t(storedName) || storedName
  }
  if (storedName)
    return storedName
  if (key.includes('20004'))
    return '金'
  if (key.includes('215'))
    return '沙漏'
  if (key === 'artifact')
    return '神器'
  const idMatch = key.match(/^\d+_(\d+)$/)
  if (idMatch)
    return `素材 #${idMatch[1]}`
  return key.replace(/^item_/, '').replace(/_/g, ' ')
}
function monitorLabel(key) {
  const match = String(key || '').match(/^\/item\/([^/]+)\/([^/]+)\/(\d+)\.jpg/i)
  if (match) {
    const kind = match[1] === 'normal' ? 4 : match[1] === 'article' ? 10 : 0
    const stored = kind ? storedItemName(`${kind}_${match[3]}`) : ''
    if (stored)
      return language.value === 'original' ? stored : (t(stored) || stored)
  }
  if (key.includes('20004'))
    return '金'
  if (key.includes('215'))
    return '沙漏'
  const part = key.split('/').filter(Boolean).at(-1) || key
  return part
}
function refresh() {
  refreshCoreView?.()
}

const dropGoals = ref([])
const goalsReady = ref(false)
const materialFilter = ref('')
const materialCategory = ref('全部')
const showAllMaterials = ref(false)
const materialCategoryOrder = ['基础素材', '讨伐素材', '宝珠与书卷', '强化与突破', '职业与兑换', '天星器素材', '塔罗素材', '高难素材', '活动素材', '特殊道具', '消耗品', '戒指与耳饰', '扭蛋券', '加号', '武器', '召唤石', '神器', '其他']

function fallbackMaterialCategory(key, item) {
  if (item?.category)
    return String(item.category)
  const value = String(key || '')
  if (value.startsWith('1_'))
    return '武器'
  if (value.startsWith('2_'))
    return '召唤石'
  if (value === 'artifact')
    return '神器'
  if (value.startsWith('88_'))
    return '加号'
  return '其他'
}
const goalAlert = ref('')
const goalAlertTone = ref('info')
const goalKeySet = computed(() => new Set(dropGoals.value.map(goal => goal.key)))

const materialOptions = computed(() => {
  const map = new Map()
  const add = (item) => {
    const key = String(item?.key || '')
    if (!key)
      return
    const old = map.get(key) || { key, imgId: '', name: '', category: '' }
    const catalog = materialCatalogByKey.get(key) || wikiMaterialForKey(key)
    if (item?.imgId && !old.imgId)
      old.imgId = String(item.imgId)
    if (!old.imgId && catalog?.imgId)
      old.imgId = catalog.imgId
    if (item?.name && !old.name)
      old.name = String(item.name)
    if (catalog?.name)
      old.name = catalog.name
    if (!old.category)
      old.category = catalog?.category || fallbackMaterialCategory(key, item)
    map.set(key, old)
  }
  for (const item of dailyCost.value?.rewardList || [])
    add(item)
  for (const entry of dropHistory.value) {
    for (const item of entry?.items || [])
      add(item)
  }
  for (const boss of Object.values(drop.value.bossDropStats || {})) {
    for (const item of Object.values(boss?.items || {}))
      add(item)
  }
  for (const [key, name] of Object.entries(coreView.value?.itemNames || {}))
    add({ key, name })
  const observedIds = new Map()
  for (const key of map.keys()) {
    const match = String(key).match(/^\d+_(\d+)$/)
    if (match && !observedIds.has(match[1]))
      observedIds.set(match[1], key)
  }
  for (const item of materialCatalog) {
    const match = item.key.match(/^\d+_(\d+)$/)
    const id = match?.[1] || ''
    if (id && observedIds.has(id))
      continue
    if (!map.has(item.key))
      add(item)
  }
  return [...map.values()]
    .map(item => ({ ...item, label: rewardLabel(item) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'zh-Hans-CN'))
})

const materialSearchMatched = computed(() => {
  const query = materialFilter.value.trim().toLowerCase()
  if (!query)
    return materialOptions.value
  return materialOptions.value.filter(item => item.label.toLowerCase().includes(query) || item.key.toLowerCase().includes(query) || item.category.toLowerCase().includes(query))
})

const materialCategoryTabs = computed(() => {
  const counts = new Map()
  for (const item of materialSearchMatched.value) {
    const category = item.category || '其他'
    counts.set(category, (counts.get(category) || 0) + 1)
  }
  const ordered = materialCategoryOrder.filter(category => counts.has(category))
  for (const category of counts.keys()) {
    if (!ordered.includes(category))
      ordered.push(category)
  }
  return [
    { name: '全部', count: materialSearchMatched.value.length },
    ...ordered.map(name => ({ name, count: counts.get(name) || 0 })),
  ]
})

const materialMatched = computed(() => {
  if (materialCategory.value === '全部')
    return materialSearchMatched.value
  return materialSearchMatched.value.filter(item => (item.category || '其他') === materialCategory.value)
})

watch(materialCategory, () => {
  showAllMaterials.value = false
})
watch(materialFilter, () => {
  showAllMaterials.value = false
})

const materialSelectOptions = computed(() => {
  const list = materialMatched.value
  if (!materialFilter.value.trim() && !showAllMaterials.value)
    return list.slice(0, 160)
  return list
})

function todayKey() {
  return dateInputValue(new Date())
}

function todayCountFromHistory(key) {
  const today = todayKey()
  let count = 0
  for (const entry of dropHistory.value) {
    if (dateInputValue(new Date(Number(entry?.timestamp) || 0)) !== today)
      continue
    for (const item of entry?.items || []) {
      if (item?.key === key)
        count += Number(item?.count) || 0
    }
  }
  return count
}

function todayCountFor(key) {
  const dailyDate = dailyCost.value?.dateTime ? dateInputValue(new Date(dailyCost.value.dateTime)) : ''
  const dailyCount = dailyDate === todayKey()
    ? Number(dailyCost.value?.rewardList?.find(item => item?.key === key)?.count) || 0
    : 0
  return Math.max(dailyCount, todayCountFromHistory(key))
}

const goalRows = computed(() => {
  return dropGoals.value.map((goal) => {
    const target = Math.max(1, Number(goal.target) || 1)
    const current = todayCountFor(goal.key)
    return {
      goal,
      current,
      today: current,
      target,
      remaining: Math.max(0, target - current),
      percent: Math.max(0, Math.min(100, Math.round(current / target * 100))),
      reached: current >= target,
    }
  })
})

const reachedGoalCount = computed(() => goalRows.value.filter(row => row.reached).length)

async function persistGoals() {
  try {
    await window.tarou?.saveDropGoals?.(JSON.parse(JSON.stringify(dropGoals.value)))
  }
  catch {}
}

function setGoalAlert(message, tone = 'info') {
  goalAlert.value = message
  goalAlertTone.value = tone
}

async function addGoalItem(item) {
  const key = String(item?.key || '')
  if (!key)
    return
  if (dropGoals.value.some(goal => goal.key === key)) {
    setGoalAlert('该素材已在目标列表中，可在右侧直接修改目标数量', 'info')
    return
  }
  const option = materialOptions.value.find(entry => entry.key === key) || item
  const target = 10
  const now = Date.now()
  const current = todayCountFor(key)
  dropGoals.value.push({
    key,
    imgId: option.imgId || '',
    name: option.name || '',
    target,
    startedAt: now,
    notified: false,
    notifiedDate: current >= target ? todayKey() : '',
    createdAt: now,
  })
  await persistGoals()
  setGoalAlert(`已添加素材：${rewardLabel(option)}，可在右侧输入框设置目标数量`, 'success')
}

async function updateGoalTarget(goal, rawValue) {
  const target = Math.max(1, Math.min(999999, Math.floor(Number(rawValue) || 1)))
  if (target === Number(goal.target))
    return
  goal.target = target
  goal.notifiedDate = ''
  await persistGoals()
}

async function removeGoal(goal) {
  dropGoals.value = dropGoals.value.filter(item => item.key !== goal.key)
  await persistGoals()
  setGoalAlert(`已移除目标：${rewardLabel(goal)}`, 'info')
}

onMounted(async () => {
  try {
    const list = await window.tarou?.getDropGoals?.()
    dropGoals.value = Array.isArray(list) ? list.map(item => ({ ...item, notifiedDate: item.notifiedDate || '' })) : []
    let changed = false
    const today = todayKey()
    for (const row of goalRows.value) {
      if (row.reached && row.goal.notifiedDate !== today) {
        row.goal.notifiedDate = today
        changed = true
      }
    }
    if (changed)
      await persistGoals()
  }
  catch {
    dropGoals.value = []
  }
  finally {
    goalsReady.value = true
  }
})

watch(goalRows, (rows) => {
  if (!goalsReady.value)
    return
  const today = todayKey()
  const reached = rows.filter(row => row.reached && row.goal.notifiedDate !== today)
  if (!reached.length)
    return
  for (const row of reached)
    row.goal.notifiedDate = today
  void persistGoals()
  const summary = reached.map(row => `${rewardLabel(row.goal)} ×${row.target}`).join('、')
  const message = `素材目标达成：${summary}`
  setGoalAlert(message, 'success')
  window.tarou?.sendNotification?.({ message, sound: 'warning' })
}, { flush: 'post' })
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">DROP</div>
        <h1>掉落统计</h1>
        <p>基于本地核心状态展示今日副本消耗、素材获取、战斗备忘与掉落监控。当前版本不连接云端统计。</p>
      </div>
      <div class="header-actions">
        <span class="heading-badge accent">{{ dateLabel }}</span>
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <div class="drop-stats">
      <div class="drop-stat">
        <span class="drop-stat-label">今日 AP 消耗</span>
        <strong>{{ formatNumber(dailyCost?.ap ?? 0) }}</strong>
        <span class="drop-stat-sub">{{ dailyCost?.ap ? `约 ${Math.ceil(dailyCost.ap / 75)} 小红` : '尚无记录' }}</span>
      </div>
      <div class="drop-stat">
        <span class="drop-stat-label">今日 AAP 消耗</span>
        <strong>{{ formatNumber(dailyCost?.aap ?? 0) }}</strong>
        <span class="drop-stat-sub">沙盒副本</span>
      </div>
      <div class="drop-stat">
        <span class="drop-stat-label">今日 BP 消耗</span>
        <strong>{{ formatNumber(dailyCost?.bp ?? 0) }}</strong>
        <span class="drop-stat-sub">多人战</span>
      </div>
      <div class="drop-stat">
        <span class="drop-stat-label">今日素材种类</span>
        <strong>{{ rewards.length }}</strong>
        <span class="drop-stat-sub">来自战斗结算</span>
      </div>
      <div class="drop-stat">
        <span class="drop-stat-label">最近战斗备忘</span>
        <strong>{{ battleMemo.length }}</strong>
        <span class="drop-stat-sub">最多保留 50 条</span>
      </div>
      <div class="drop-stat">
        <span class="drop-stat-label">待上传掉落</span>
        <strong>{{ pendingDrops.length }}</strong>
        <span class="drop-stat-sub">本地模式不上传</span>
      </div>
    </div>

    <div class="drop-layout">
      <section class="card rewards-card">
        <div class="card-heading">
          <div>
            <h3>今日素材</h3>
            <p>战斗结算时累积到每日统计的掉落物</p>
          </div>
          <div class="rewards-heading-actions">
            <span class="heading-badge">{{ rewards.length }} 种 · 共 {{ totalRewardCount }} 个</span>
            <button class="tiny-toggle" :class="{ active: sortByCount }" @click="sortByCount = !sortByCount">
              {{ sortByCount ? '按数量排序' : '按获取顺序' }}
            </button>
          </div>
        </div>
        <div v-if="rewards.length" class="reward-grid">
          <div v-for="reward in rewards" :key="reward.key" class="reward-item" :class="{ 'goal-mark': dropGoals.some(goal => goal.key === reward.key) }" :title="`${rewardLabel(reward)} ×${reward.count}${dropGoals.some(goal => goal.key === reward.key) ? ' · 素材目标' : ''}`">
            <div class="reward-img">
              <AppIcon name="package" :size="18" />
              <img v-if="rewardImage(reward)" :src="rewardImage(reward)" :alt="rewardLabel(reward)" draggable="false" @error="hideBroken">
            </div>
            <strong class="reward-count">×{{ reward.count }}</strong>
            <span class="reward-name">{{ rewardLabel(reward) }}</span>
          </div>
        </div>
        <div v-else class="empty-mini">
          <AppIcon name="package" :size="22" />
          <span>完成一次副本结算后，这里会记录获得的素材</span>
        </div>
      </section>

      <section class="card drop-goals-card">
        <div class="card-heading">
          <div>
            <h3>素材目标</h3>
            <p>选择想要的素材和每日数量，设置一次长期有效；每天按今日掉落自动统计，无需重复设置</p>
          </div>
          <span class="heading-badge" :class="{ accent: reachedGoalCount > 0 }">{{ reachedGoalCount }} / {{ dropGoals.length }} 已达成</span>
        </div>

        <div class="goal-add">
          <div class="goal-picker-head">
            <div class="goal-picker-title">选择素材 <span>共 {{ materialOptions.length }} 种 · 已分类 · 点击直接添加</span></div>
            <input v-model="materialFilter" class="goal-filter" placeholder="搜索素材名称、编号或 Wiki 名称" autocomplete="off">
          </div>
          <div v-if="materialCategoryTabs.length > 1" class="material-category-tabs">
            <button
              v-for="category in materialCategoryTabs" :key="category.name"
              type="button"
              class="material-category-btn"
              :class="{ active: materialCategory === category.name }"
              @click="materialCategory = category.name"
            >
              <span>{{ category.name }}</span>
              <small>{{ category.count }}</small>
            </button>
          </div>
          <div v-if="materialSelectOptions.length" class="material-option-list">
            <button
              v-for="item in materialSelectOptions"
              :key="item.key"
              type="button"
              class="material-option"
              :class="{ selected: goalKeySet.has(item.key) }"
              :title="`${item.label} · ${item.key}`"
              @click="addGoalItem(item)"
            >
              <span class="material-option-icon">
                <AppIcon name="package" :size="13" />
                <img v-if="rewardImage(item)" :src="rewardImage(item)" alt="" draggable="false" @error="hideBroken">
              </span>
              <span class="material-option-name">{{ item.label }}</span>
              <span class="material-option-category">{{ item.category }}</span>
              <span class="material-option-key">{{ item.key }}</span>
              <AppIcon v-if="goalKeySet.has(item.key)" name="check" :size="13" />
            </button>
          </div>
          <div v-else class="goal-empty-tip">没有匹配的素材，请尝试更换关键词。</div>
          <div v-if="!materialFilter.trim() && !showAllMaterials && materialMatched.length > materialSelectOptions.length" class="material-more-row">
            <span>已显示前 {{ materialSelectOptions.length }} / {{ materialMatched.length }} 种，可搜索或</span>
            <button type="button" class="link-btn" @click="showAllMaterials = true">显示全部素材</button>
          </div>
        </div>

        <div v-if="goalAlert" class="goal-alert" :class="goalAlertTone">
          <span>{{ goalAlert }}</span>
          <button type="button" title="关闭提示" @click="goalAlert = ''">×</button>
        </div>

        <div v-if="goalRows.length" class="goal-list">
          <article v-for="row in goalRows" :key="row.goal.key" class="goal-item" :class="{ done: row.reached }">
            <div class="goal-icon">
              <AppIcon name="package" :size="18" />
              <img v-if="rewardImage(row.goal)" :src="rewardImage(row.goal)" :alt="rewardLabel(row.goal)" draggable="false" @error="hideBroken">
            </div>
            <div class="goal-main">
              <div class="goal-head">
                <strong :title="rewardLabel(row.goal)">{{ rewardLabel(row.goal) }}</strong>
                <span class="goal-state">{{ row.reached ? '今日已达成' : `今日 ${row.current} / ${row.target}` }}</span>
              </div>
              <div class="goal-bar"><span :style="{ width: `${row.percent}%` }" /></div>
              <div class="goal-meta">
                <span>今日获得 {{ row.current }} / {{ row.target }}</span>
                <span>{{ row.remaining > 0 ? `还差 ${row.remaining} 个` : '已达到今日目标' }}</span>
              </div>
            </div>
            <label class="goal-target-field" title="设置每日目标数量">
              <span>目标</span>
              <input type="number" min="1" max="999999" inputmode="numeric" :value="row.goal.target" @change="updateGoalTarget(row.goal, $event.target.value)">
            </label>
            <div class="goal-actions">
              <button class="goal-mini-btn danger" type="button" title="删除目标" @click="removeGoal(row.goal)">删除</button>
            </div>
          </article>
        </div>
        <div v-else class="empty-mini">
          <AppIcon name="package" :size="22" />
          <span>从上方完整素材目录选择素材后，在右侧输入目标数量；设置一次后每天自动按今日掉落统计</span>
        </div>
      </section>

      <section class="card period-drop-card">
        <div class="card-heading">
          <div>
            <h3>区间掉落统计</h3>
            <p>自由选择起止日期，统计该时间段内战斗结算获得的素材与 Boss</p>
          </div>
          <span class="heading-badge">{{ filteredDropHistory.length }} 场战斗</span>
        </div>
        <div class="range-bar">
          <div class="range-presets">
            <button class="range-btn" :class="{ active: rangePreset === 'today' }" @click="setRangePreset('today')">今日</button>
            <button class="range-btn" :class="{ active: rangePreset === '7d' }" @click="setRangePreset('7d')">近 7 天</button>
            <button class="range-btn" :class="{ active: rangePreset === '30d' }" @click="setRangePreset('30d')">近 30 天</button>
            <button class="range-btn" :class="{ active: rangePreset === 'all' }" @click="setRangePreset('all')">全部</button>
          </div>
          <div class="range-dates">
            <label><span>开始</span><input v-model="rangeStart" type="date" :disabled="rangePreset === 'all'" @change="markCustomRange"></label>
            <span class="range-sep">至</span>
            <label><span>结束</span><input v-model="rangeEnd" type="date" :disabled="rangePreset === 'all'" @change="markCustomRange"></label>
          </div>
          <div class="range-totals">
            <span>战斗 <strong>{{ periodSummary.totalBattles }}</strong> 次</span>
            <span>素材 <strong>{{ periodSummary.items.length }}</strong> 种</span>
            <span>合计 <strong>{{ periodSummary.totalCount }}</strong> 个</span>
          </div>
        </div>
        <div v-if="periodSummary.items.length" class="reward-grid period-reward-grid">
          <div v-for="item in periodSummary.items" :key="item.key" class="reward-item" :title="`${rewardLabel(item)} ×${item.count}`">
            <div class="reward-img">
              <AppIcon name="package" :size="18" />
              <img v-if="rewardImage(item)" :src="rewardImage(item)" :alt="rewardLabel(item)" draggable="false" @error="hideBroken">
            </div>
            <strong class="reward-count">×{{ item.count }}</strong>
            <span class="reward-name">{{ rewardLabel(item) }}</span>
          </div>
        </div>
        <div v-else class="empty-mini">
          <AppIcon name="package" :size="22" />
          <span>{{ dropHistory.length ? '所选时间段内没有掉落入账记录' : '开始战斗结算后，这里会按日期累计掉落记录' }}</span>
        </div>
        <div v-if="periodSummary.bosses.length" class="period-boss-list">
          <div v-for="boss in periodSummary.bosses" :key="boss.key" class="period-boss-row">
            <span class="period-boss-name">{{ boss.name ? tBoss(boss.name) : `副本 ${boss.questId || boss.key}` }}</span>
            <span class="period-boss-meta">{{ boss.battles }} 场 · 掉落合计 {{ boss.count }} 个</span>
          </div>
        </div>
      </section>

      <section v-if="bossDropList.length" class="card boss-drops-card">
        <div class="card-heading">
          <div>
            <h3>Boss 素材掉落统计</h3>
            <p>按副本 / Boss 汇总战斗结算获得的素材，数据保存在本地 SQLite</p>
          </div>
          <span class="heading-badge">{{ bossDropList.length }} 个 Boss</span>
        </div>
        <div class="boss-drop-list">
          <article v-for="boss in bossDropList" :key="boss.key" class="boss-drop-item">
            <div class="boss-drop-head">
              <div class="boss-drop-title">
                <strong>{{ boss.name ? tBoss(boss.name) : `副本 ${boss.questId || boss.key}` }}</strong>
                <span>战斗 {{ boss.battles || 0 }} 次 · {{ boss.items.length }} 种素材</span>
              </div>
              <span v-if="boss.questId" class="boss-drop-quest">Quest {{ boss.questId }}</span>
            </div>
            <div v-if="boss.items.length" class="boss-drop-materials">
              <div v-for="item in boss.items" :key="item.key" class="boss-drop-material" :title="`${rewardLabel(item)} 共 ${item.count} 个 · 平均 ${((Number(item.count) || 0) / Math.max(1, Number(boss.battles) || 1)).toFixed(2)} / 次`">
                <div class="reward-img">
                  <AppIcon name="package" :size="16" />
                  <img v-if="rewardImage(item)" :src="rewardImage(item)" :alt="rewardLabel(item)" draggable="false" @error="hideBroken">
                </div>
                <div class="boss-drop-material-info">
                  <span>{{ rewardLabel(item) }}</span>
                  <strong>×{{ item.count }}</strong>
                  <small>平均 {{ ((Number(item.count) || 0) / Math.max(1, Number(boss.battles) || 1)).toFixed(1) }} / 次</small>
                </div>
              </div>
            </div>
            <div v-else class="empty-inline">本次结算没有记录到素材</div>
          </article>
        </div>
      </section>

      <section class="card monitor-card">
        <div class="card-heading">
          <div>
            <h3>掉落监控与本地说明</h3>
            <p>通知素材列表来自核心状态</p>
          </div>
          <span class="heading-badge">{{ notificationItems.length }} 项</span>
        </div>
        <div v-if="notificationItems.length" class="monitor-list">
          <span v-for="item in notificationItems" :key="item" class="monitor-chip" :title="item">{{ monitorLabel(item) }}</span>
        </div>
        <div v-else class="empty-inline">通知素材列表为空</div>
        <div class="local-notes">
          <div class="local-note"><AppIcon name="database" :size="13" /><span>每日统计、战斗备忘和掉落监控保存在本地 SQLite，重启后恢复。</span></div>
          <div class="local-note"><AppIcon name="info" :size="13" /><span>云端掉率统计与待上传队列需要云账号；当前版本为空实现，不会发起网络请求。</span></div>
          <div v-if="questConfig.length" class="local-note"><AppIcon name="layers" :size="13" /><span>已缓存收藏副本配置 {{ questConfig.length }} 项。</span></div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.drop-stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
.drop-stat { display: flex; flex-direction: column; gap: 4px; padding: 12px 13px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.drop-stat-label { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.drop-stat strong { font-size: calc(22px * var(--ui-font-scale)); line-height: 1.15; font-weight: 660; font-variant-numeric: tabular-nums; }
.drop-stat-sub { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }

.drop-layout { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 14px; align-items: stretch; }
.rewards-card { grid-column: span 7; }
.drop-goals-card { grid-column: span 5; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.monitor-card { grid-column: span 12; }
.period-drop-card { grid-column: span 12; display: flex; flex-direction: column; gap: 10px; }
.range-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 9px 10px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid var(--border); }
.range-presets { display: flex; gap: 5px; flex-wrap: wrap; }
.range-btn { height: 27px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--border); background: rgba(255,255,255,0.035); color: var(--muted); font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.range-btn:hover { color: var(--text-2); background: rgba(255,255,255,0.06); }
.range-btn.active { color: #cfe5ff; border-color: rgba(90,162,255,0.42); background: rgba(90,162,255,0.12); }
.range-dates { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.range-dates label { display: inline-flex; align-items: center; gap: 5px; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.range-dates input { height: 27px; border-radius: 7px; border: 1px solid var(--border); background: rgba(0,0,0,0.16); color: var(--text); font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 7px; font-family: inherit; }
.range-sep { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); }
.range-totals { margin-left: auto; display: flex; gap: 10px; flex-wrap: wrap; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.range-totals strong { color: var(--text-2); font-variant-numeric: tabular-nums; }
.period-boss-list { display: flex; flex-direction: column; gap: 4px; max-height: 170px; overflow-y: auto; padding-top: 8px; border-top: 1px solid var(--border); }
.period-boss-row { display: flex; justify-content: space-between; gap: 10px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 4px 6px; border-radius: 6px; background: rgba(255,255,255,0.02); }
.period-boss-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.period-boss-meta { flex: none; color: var(--faint); font-variant-numeric: tabular-nums; }
.boss-drops-card { grid-column: span 12; display: flex; flex-direction: column; gap: 10px; }
.boss-drop-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 10px; align-items: stretch; }
.boss-drop-item { min-width: 0; padding: 10px 11px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.05); display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.boss-drop-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.boss-drop-title { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.boss-drop-title strong { font-size: calc(12px * var(--ui-font-scale)); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.boss-drop-title span { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.boss-drop-quest { flex: none; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.boss-drop-materials { display: grid; grid-template-columns: repeat(auto-fill, minmax(195px, 1fr)); gap: 7px; align-items: stretch; }
.boss-drop-material { min-width: 0; display: flex; align-items: center; gap: 9px; padding: 7px 8px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.04); min-width: 0; }
.boss-drop-material .reward-img { width: 54px; height: 54px; flex: none; border-radius: 9px; }
.boss-drop-material-info { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.boss-drop-material-info span { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.boss-drop-material-info strong { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--text-2); font-variant-numeric: tabular-nums; }
.boss-drop-material-info small { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); }

.goal-add { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid var(--border); }
.goal-picker-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.goal-picker-title { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--text-2); font-weight: 600; }
.goal-picker-title span { color: var(--faint); font-weight: 400; margin-left: 5px; }
.goal-add .goal-filter { flex: 1 1 220px; min-width: 180px; height: 30px; margin: 0; border-radius: 7px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text); font-family: inherit; font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 9px; outline: none; }
.goal-add .goal-filter:focus { border-color: rgba(90,162,255,0.45); }
.material-category-tabs { display: flex; flex-wrap: wrap; gap: 4px; max-height: 92px; overflow-y: auto; padding-right: 2px; }
.material-category-btn { display: inline-flex; align-items: center; gap: 4px; height: 25px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--muted); font-family: inherit; font-size: calc(9.5px * var(--ui-font-scale)); cursor: pointer; white-space: nowrap; }
.material-category-btn:hover { color: var(--text-2); border-color: rgba(90,162,255,0.32); }
.material-category-btn.active { color: var(--text); border-color: rgba(90,162,255,0.5); background: rgba(90,162,255,0.16); font-weight: 600; }
.material-category-btn small { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); font-variant-numeric: tabular-nums; }
.material-category-btn.active small { color: var(--text-2); }
.material-option-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(235px, 1fr)); gap: 5px; max-height: 240px; overflow-y: auto; padding-right: 2px; }
.material-option { display: flex; align-items: center; gap: 6px; min-width: 0; height: 36px; padding: 0 7px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.055); background: rgba(255,255,255,0.025); color: var(--text-2); cursor: pointer; font-family: inherit; text-align: left; }
.material-option:hover { border-color: rgba(90,162,255,0.32); background: rgba(90,162,255,0.09); color: #e2efff; }
.material-option.selected { border-color: rgba(240,197,107,0.35); background: rgba(240,197,107,0.07); color: #ffe2ae; }
.material-option-icon { position: relative; display: grid; place-items: center; width: 26px; height: 26px; flex: none; border-radius: 5px; overflow: hidden; background: rgba(255,255,255,0.04); color: var(--faint); }
.material-option-icon img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; padding: 1px; }
.material-option-icon svg { position: absolute; z-index: 0; opacity: 0.4; }
.material-option-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(10px * var(--ui-font-scale)); }
.material-option-category { flex: none; padding: 1px 4px; border-radius: 3px; background: rgba(90,162,255,0.12); color: var(--text-2); font-size: calc(8px * var(--ui-font-scale)); white-space: nowrap; }
.material-option-key { flex: none; font-size: calc(8px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.material-more-row { display: flex; align-items: center; justify-content: center; gap: 5px; flex-wrap: wrap; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.link-btn { border: none; background: transparent; color: #9fcbff; cursor: pointer; font-family: inherit; font-size: inherit; text-decoration: underline; padding: 0; }
.goal-empty-tip { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); }
.goal-alert { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding: 8px 10px; border-radius: 8px; background: rgba(240,197,107,0.09); border: 1px solid rgba(240,197,107,0.22); color: #f2d695; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.5; }
.goal-alert.success { background: rgba(74,222,128,0.08); border-color: rgba(74,222,128,0.22); color: #9be7b5; }
.goal-alert.error { background: rgba(255,107,107,0.08); border-color: rgba(255,107,107,0.22); color: #ffadad; }
.goal-alert button { border: none; background: transparent; color: inherit; cursor: pointer; font-size: calc(15px * var(--ui-font-scale)); line-height: 1; padding: 0 2px; flex: none; }
.goal-list { display: flex; flex-direction: column; gap: 8px; max-height: 360px; overflow-y: auto; padding-right: 2px; }
.goal-item { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid var(--border); min-width: 0; }
.goal-item.done { border-color: rgba(74,222,128,0.28); background: rgba(74,222,128,0.055); }
.goal-icon { position: relative; display: grid; place-items: center; width: 46px; height: 46px; flex: none; border-radius: 9px; background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.07); overflow: hidden; color: var(--faint); }
.goal-icon img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; padding: 3px; }
.goal-icon svg { position: absolute; z-index: 0; opacity: 0.45; }
.goal-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.goal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.goal-head strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text); }
.goal-state { flex: none; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); font-variant-numeric: tabular-nums; }
.goal-item.done .goal-state { color: var(--green); font-weight: 600; }
.goal-bar { height: 6px; border-radius: 999px; background: rgba(255,255,255,0.065); overflow: hidden; }
.goal-bar span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #5aa2ff, #5fd6c8); transition: width 0.3s; }
.goal-item.done .goal-bar span { background: linear-gradient(90deg, #34d399, #4ade80); }
.goal-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 3px 8px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.goal-target-field { display: flex; align-items: center; gap: 5px; flex: none; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.goal-target-field input { width: 82px; height: 28px; border-radius: 7px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text); font-family: inherit; font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 7px; outline: none; }
.goal-target-field input:focus { border-color: rgba(90,162,255,0.45); }
.goal-actions { display: flex; flex-direction: column; gap: 4px; flex: none; }
.goal-mini-btn { height: 24px; padding: 0 7px; border-radius: 6px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--muted); font-size: calc(9.5px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.goal-mini-btn:hover { color: var(--text); background: rgba(255,255,255,0.07); }
.goal-mini-btn.danger:hover { color: #ff9c9c; border-color: rgba(255,107,107,0.3); background: rgba(255,107,107,0.08); }

.tiny-toggle { flex: none; height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--border); background: rgba(255,255,255,0.035); color: var(--muted); font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.tiny-toggle.active { color: #a9d0ff; border-color: rgba(90,162,255,0.32); background: rgba(90,162,255,0.09); }

.rewards-heading-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; justify-content: flex-end; }
.reward-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 9px; align-items: stretch; }
.reward-item.goal-mark { border-color: rgba(240,197,107,0.32); background: rgba(240,197,107,0.055); }
.reward-item { display: flex; flex-direction: column; align-items: center; gap: 3px; min-width: 0; padding: 8px 6px 7px; border-radius: 9px; background: rgba(255,255,255,0.024); border: 1px solid rgba(255,255,255,0.045); overflow: hidden; }
.reward-img { position: relative; display: grid; place-items: center; width: 76px; height: 76px; flex: none; border-radius: 11px; background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.07); overflow: hidden; color: var(--faint); }
.reward-img img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; padding: 4px; }
.reward-img > svg { position: absolute; z-index: 0; opacity: 0.45; }
.reward-count { color: #ffe2ae; font-size: calc(12px * var(--ui-font-scale)); font-weight: 650; line-height: 1.2; font-variant-numeric: tabular-nums; }
.reward-name { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); width: 100%; text-align: center; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.memo-list { display: flex; flex-direction: column; max-height: 320px; overflow-y: auto; padding-right: 3px; }
.memo-item { display: grid; grid-template-columns: 24px minmax(0, 1fr) auto; gap: 9px; align-items: start; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,0.045); }
.memo-item:last-child { border-bottom: none; }
.memo-index { width: 24px; height: 24px; border-radius: 7px; display: grid; place-items: center; background: rgba(90,162,255,0.1); color: #9ac8ff; font-family: var(--mono); font-size: calc(9px * var(--ui-font-scale)); }
.memo-main { min-width: 0; }
.memo-title { font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.memo-meta { display: flex; flex-wrap: wrap; gap: 4px 8px; margin-top: 3px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.memo-time { font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); white-space: nowrap; padding-top: 2px; font-variant-numeric: tabular-nums; }

.record-list { display: flex; flex-direction: column; gap: 4px; }
.record-item { display: flex; align-items: center; gap: 10px; padding: 8px 9px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.04); }
.record-icon { width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; background: rgba(255,146,86,0.1); color: #ffad73; flex: none; }
.record-main { flex: 1; min-width: 0; }
.record-title { font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.record-meta { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); margin-top: 2px; font-family: var(--mono); }
.record-side { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; flex: none; }
.record-badge { font-size: calc(9px * var(--ui-font-scale)); padding: 2px 6px; border-radius: 5px; background: rgba(255,255,255,0.06); color: var(--muted); }
.record-badge.win { color: #96e6b8; background: rgba(74,222,128,0.1); }
.record-turn { font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }

.monitor-list { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.monitor-chip { font-size: calc(10px * var(--ui-font-scale)); padding: 3px 8px; border-radius: 999px; background: rgba(240,197,107,0.09); border: 1px solid rgba(240,197,107,0.16); color: #f2cf88; }
.monitor-chip + .monitor-chip { margin-left: 0; }
.local-notes { display: flex; flex-direction: column; gap: 7px; padding-top: 10px; border-top: 1px solid var(--border); }
.local-note { display: flex; align-items: flex-start; gap: 7px; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.6; color: var(--muted); }
.local-note svg { flex: none; margin-top: 2px; color: #8fb8e8; }
.empty-inline { padding: 10px; border-radius: 8px; border: 1px dashed rgba(255,255,255,0.08); color: var(--faint); font-size: calc(11px * var(--ui-font-scale)); text-align: center; margin-bottom: 10px; }

@media (max-width: 1500px) {
  .drop-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .rewards-card, .drop-goals-card, .monitor-card { grid-column: span 12; }
}
</style>
