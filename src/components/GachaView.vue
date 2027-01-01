<script setup>
import { computed, inject, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { assetImg, gachaBanner, hideBroken } from '../gameAssets'
import { formatNumber } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})

const gacha = computed(() => coreView.value?.gacha || { info: {}, ratio1: null, ratio2: null, records: [], resources: {} })
const info = computed(() => gacha.value.info || {})
const ratio1 = computed(() => gacha.value.ratio1 || null)
const ratio2 = computed(() => gacha.value.ratio2 || null)
const records = computed(() => gacha.value.records || [])
const resources = computed(() => gacha.value.resources || {})
const canDraw = computed(() => Boolean(ratio1.value?.appear?.length && ratio2.value?.appear?.length))

const simCount = ref(0)
const lastDraws = ref([])
const ssrHistory = ref([])
const rarityCount = ref({ ssr: 0, sr: 0, r: 0 })
const simMessage = ref('')
let drawSeq = 0

const rarityLabels = { ssr: 'SSR', sr: 'SR', r: 'R' }

function summarizeRatio(ratio) {
  const summary = { ssr: 0, sr: 0, r: 0, other: 0, up: 0, totalItems: 0 }
  for (const item of ratio?.appear || []) {
    const rate = Number(item.rate) || 0
    if (ItemIsRarity(item.type))
      summary[item.type] += rate
    else
      summary.other += rate
    if (item.incidence)
      summary.up += rate
    summary.totalItems += 1
  }
  return summary
}

function ItemIsRarity(type) {
  return type === 'ssr' || type === 'sr' || type === 'r'
}

const ratio1Summary = computed(() => summarizeRatio(ratio1.value))
const ratio2Summary = computed(() => summarizeRatio(ratio2.value))

function percent(rate, digits = 2) {
  return `${((Number(rate) || 0) * 100).toFixed(digits)}%`
}

function widthFor(rate, total) {
  if (!total)
    return '0%'
  return `${Math.min(100, (Number(rate) / total) * 100)}%`
}

function pickWeighted(items) {
  const list = items || []
  if (!list.length)
    return null
  const total = list.reduce((sum, item) => sum + Math.max(0, Number(item.rate) || 0), 0)
  if (total <= 0)
    return list[Math.floor(Math.random() * list.length)]
  let roll = Math.random() * total
  for (const item of list) {
    roll -= Math.max(0, Number(item.rate) || 0)
    if (roll <= 0)
      return item
  }
  return list[list.length - 1]
}

function performDraw(kind) {
  if (!canDraw.value) {
    simMessage.value = '尚未读取卡池概率。请进入游戏抽卡页，或在演示模式下运行。'
    return
  }
  simMessage.value = ''
  const drawn = []
  if (kind === 'single') {
    drawn.push(pickWeighted(ratio1.value.appear))
  }
  else {
    const groups = kind === 'bulk' ? 30 : 1
    for (let group = 0; group < groups; group += 1) {
      for (let index = 0; index < 10; index += 1)
        drawn.push(pickWeighted(index === 9 ? ratio2.value.appear : ratio1.value.appear))
    }
  }
  const items = drawn.filter(Boolean).map(item => ({ ...item, uid: ++drawSeq }))
  simCount.value += items.length
  for (const item of items) {
    const type = ItemIsRarity(item.type) ? item.type : 'r'
    rarityCount.value = { ...rarityCount.value, [type]: (rarityCount.value[type] || 0) + 1 }
    if (type === 'ssr')
      ssrHistory.value = [item, ...ssrHistory.value].slice(0, 200)
  }
  lastDraws.value = kind === 'single' ? items : items.slice(-10)
}

function resetSimulation() {
  simCount.value = 0
  lastDraws.value = []
  ssrHistory.value = []
  rarityCount.value = { ssr: 0, sr: 0, r: 0 }
  simMessage.value = ''
  drawSeq = 0
}

const ssrRate = computed(() => simCount.value ? (rarityCount.value.ssr / simCount.value) * 100 : 0)
const simulatedCost = computed(() => simCount.value * 300)
const totalItemCount = computed(() => (ratio1.value?.appear?.length || 0))

function refresh() {
  refreshCoreView?.()
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">GACHA</div>
        <h1>抽卡模拟</h1>
        <p>读取核心状态中的当前卡池与概率数据，在本地模拟单抽、十连和整井抽卡；不消耗真实资源，也不连接服务器。</p>
      </div>
      <div class="header-actions">
        <span class="heading-badge">{{ info.id ? `卡池 #${info.id}` : '未读取卡池' }}</span>
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <div class="gacha-stats">
      <div class="gacha-stat">
        <span>已模拟抽数</span>
        <strong>{{ simCount }}</strong>
        <small>本次模拟累计</small>
      </div>
      <div class="gacha-stat">
        <span>SSR 出货</span>
        <strong>{{ rarityCount.ssr }}</strong>
        <small>{{ ssrRate.toFixed(2) }}% 出率</small>
      </div>
      <div class="gacha-stat">
        <span>SR / R</span>
        <strong>{{ rarityCount.sr }} / {{ rarityCount.r }}</strong>
        <small>本次模拟分布</small>
      </div>
      <div class="gacha-stat">
        <span>模拟消耗宝晶石</span>
        <strong>{{ formatNumber(simulatedCost) }}</strong>
        <small>不影响真实资源</small>
      </div>
    </div>

    <div class="gacha-layout">
      <section class="card pool-card">
        <div class="card-heading">
          <div>
            <h3>当前卡池与概率</h3>
            <p>{{ info.id ? `卡池编号 ${info.id}` : '打开游戏抽卡页面后读取卡池信息' }}</p>
          </div>
          <span class="heading-badge" :class="{ accent: canDraw }">{{ canDraw ? `${totalItemCount} 个候选物品` : '等待概率数据' }}</span>
        </div>
        <div class="pool-body">
          <div class="pool-banner img-shell">
            <AppIcon name="crystal" :size="26" />
            <img v-if="info.randomKey" :src="gachaBanner(info.randomKey)" alt="" draggable="false" @error="hideBroken">
          </div>
          <div class="pool-meta">
            <div class="pool-line"><span>卡池编号</span><strong>{{ info.id || '—' }}</strong></div>
            <div class="pool-line"><span>开始时间</span><strong>{{ info.serviceStart || '—' }}</strong></div>
            <div class="pool-line"><span>结束时间</span><strong>{{ info.serviceEnd || '—' }}</strong></div>
            <div class="pool-line"><span>概率数据</span><strong>{{ canDraw ? 'ratio1 + ratio2 已就绪' : '未获取' }}</strong></div>
          </div>
        </div>

        <div class="ratio-list">
          <div class="ratio-block">
            <div class="ratio-head">
              <span>普通抽卡概率（ratio1）</span>
              <span class="ratio-up" v-if="ratio1Summary.up">UP {{ percent(ratio1Summary.up) }}</span>
            </div>
            <div class="ratio-bar">
              <span class="seg ssr" :style="{ width: widthFor(ratio1Summary.ssr, ratio1Summary.ssr + ratio1Summary.sr + ratio1Summary.r + ratio1Summary.other) }" />
              <span class="seg sr" :style="{ width: widthFor(ratio1Summary.sr, ratio1Summary.ssr + ratio1Summary.sr + ratio1Summary.r + ratio1Summary.other) }" />
              <span class="seg r" :style="{ width: widthFor(ratio1Summary.r, ratio1Summary.ssr + ratio1Summary.sr + ratio1Summary.r + ratio1Summary.other) }" />
            </div>
            <div class="ratio-values">
              <span class="ssr-text">SSR {{ percent(ratio1Summary.ssr) }}</span>
              <span class="sr-text">SR {{ percent(ratio1Summary.sr) }}</span>
              <span class="r-text">R {{ percent(ratio1Summary.r) }}</span>
            </div>
          </div>
          <div class="ratio-block">
            <div class="ratio-head">
              <span>十连第 10 抽概率（ratio2）</span>
              <span class="ratio-up" v-if="ratio2Summary.up">UP {{ percent(ratio2Summary.up) }}</span>
            </div>
            <div class="ratio-bar">
              <span class="seg ssr" :style="{ width: widthFor(ratio2Summary.ssr, ratio2Summary.ssr + ratio2Summary.sr + ratio2Summary.r + ratio2Summary.other) }" />
              <span class="seg sr" :style="{ width: widthFor(ratio2Summary.sr, ratio2Summary.ssr + ratio2Summary.sr + ratio2Summary.r + ratio2Summary.other) }" />
              <span class="seg r" :style="{ width: widthFor(ratio2Summary.r, ratio2Summary.ssr + ratio2Summary.sr + ratio2Summary.r + ratio2Summary.other) }" />
            </div>
            <div class="ratio-values">
              <span class="ssr-text">SSR {{ percent(ratio2Summary.ssr) }}</span>
              <span class="sr-text">SR {{ percent(ratio2Summary.sr) }}</span>
              <span class="r-text">R {{ percent(ratio2Summary.r) }}</span>
            </div>
          </div>
        </div>
      </section>

      <section class="card resources-card">
        <div class="card-heading">
          <div>
            <h3>持有资源</h3>
            <p>来自玩家资料核心状态</p>
          </div>
          <AppIcon name="database" :size="16" class="muted-icon" />
        </div>
        <div class="resource-grid">
          <div class="resource-box"><span>宝晶石</span><strong>{{ formatNumber(resources.stone ?? props.state.player.stone) }}</strong></div>
          <div class="resource-box"><span>单抽券</span><strong>{{ formatNumber(resources.single ?? props.state.player.tickets?.single) }}</strong></div>
          <div class="resource-box"><span>十连券</span><strong>{{ formatNumber(resources.ten ?? props.state.player.tickets?.ten) }}</strong></div>
        </div>
        <div class="resource-note">
          <AppIcon name="info" :size="14" />
          <span>模拟抽卡不会改变持有资源；真实抽卡记录来自游戏内的 <code>gacha/result//legend</code> 响应。</span>
        </div>
        <div class="pool-mini">
          <div><span>已保存卡池记录</span><strong>{{ records.length }}</strong></div>
          <div><span>已记录抽卡总数</span><strong>{{ records.reduce((sum, record) => sum + (record.count || 0), 0) }}</strong></div>
          <div><span>已记录 SSR</span><strong>{{ records.reduce((sum, record) => sum + (record.ssrList?.length || 0), 0) }}</strong></div>
        </div>
      </section>

      <section class="card sim-card">
        <div class="card-heading">
          <div>
            <h3>模拟抽卡</h3>
            <p>十连第 10 抽使用 ratio2，其余使用 ratio1</p>
          </div>
          <span class="heading-badge">{{ canDraw ? '可模拟' : '需概率数据' }}</span>
        </div>
        <div class="draw-actions">
          <button class="btn primary" :disabled="!canDraw" @click="performDraw('single')"><AppIcon name="crystal" :size="14" /> 单抽</button>
          <button class="btn" :disabled="!canDraw" @click="performDraw('ten')"><AppIcon name="crystal" :size="14" /> 十连抽</button>
          <button class="btn" :disabled="!canDraw" @click="performDraw('bulk')"><AppIcon name="crystal" :size="14" /> 300 抽（30 次十连）</button>
          <button class="btn ghost" :disabled="!simCount" @click="resetSimulation"><AppIcon name="reload" :size="14" /> 重置</button>
        </div>
        <div v-if="simMessage" class="sim-message">{{ simMessage }}</div>
        <div class="draw-section-title">最近一次结果</div>
        <div v-if="lastDraws.length" class="draw-grid">
          <div v-for="item in lastDraws" :key="item.uid" class="draw-tile" :class="[item.type, { up: item.incidence }]">
            <div class="draw-img img-shell">
              <AppIcon :name="item.cat === 'summon' ? 'sparkles' : 'swords'" :size="16" />
              <img v-if="item.id" :src="assetImg(item.cat, item.id, 's')" alt="" draggable="false" @error="hideBroken">
            </div>
            <span class="draw-rarity">{{ rarityLabels[item.type] || item.type }}</span>
            <span class="draw-id">{{ item.id }}</span>
            <span v-if="item.incidence" class="draw-up">UP</span>
          </div>
        </div>
        <div v-else class="empty-mini small">点击上方按钮开始模拟抽卡</div>

        <div class="draw-section-title">
          <span>SSR 出货记录</span>
          <span class="section-count">{{ ssrHistory.length }}</span>
        </div>
        <div v-if="ssrHistory.length" class="ssr-grid">
          <div v-for="item in ssrHistory.slice(0, 30)" :key="item.uid" class="ssr-item" :class="{ up: item.incidence }" :title="`${item.id} · ${item.cat}`">
            <div class="ssr-img img-shell">
              <AppIcon :name="item.cat === 'summon' ? 'sparkles' : 'swords'" :size="16" />
              <img v-if="item.id" :src="assetImg(item.cat, item.id, 's')" alt="" draggable="false" @error="hideBroken">
            </div>
            <span class="ssr-id">{{ item.id }}</span>
            <span v-if="item.incidence" class="ssr-up">UP</span>
          </div>
        </div>
        <div v-else class="empty-mini small">还没有模拟出 SSR</div>
      </section>

      <section class="card records-card">
        <div class="card-heading">
          <div>
            <h3>抽卡记录</h3>
            <p>来自游戏内真实抽卡结果</p>
          </div>
          <span class="heading-badge">{{ records.length }} 个卡池</span>
        </div>
        <div v-if="records.length" class="record-list">
          <div v-for="record in records" :key="record.randomKey" class="record-item">
            <div class="record-head">
              <span class="record-pool">{{ record.randomKey || '未知卡池' }}</span>
              <span class="record-count">{{ record.count }} 抽 · 使用 {{ record.useCount }} 次</span>
            </div>
            <div class="record-period">{{ record.serviceStart }} ~ {{ record.serviceEnd }}</div>
            <div class="record-summary">
              <span>SSR {{ record.ssrList.length }} 个</span>
              <span>{{ record.count ? ((record.ssrList.length / record.count) * 100).toFixed(2) : '0.00' }}% 出率</span>
            </div>
            <div v-if="record.ssrList.length" class="record-ssr-grid">
              <div v-for="(item, index) in record.ssrList.slice(0, 10)" :key="index" class="record-ssr" :class="{ up: item.isNew }" :title="item.isNew ? 'NEW' : item.id">
                <AppIcon :name="item.type === 'summon' ? 'sparkles' : 'swords'" :size="13" />
                <span>{{ item.id }}</span>
              </div>
            </div>
          </div>
        </div>
        <div v-else class="empty-mini small">打开游戏抽卡结果页面后显示真实记录</div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.gacha-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
.gacha-stat { display: flex; flex-direction: column; gap: 4px; padding: 12px 13px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.gacha-stat span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.gacha-stat strong { font-size: calc(22px * var(--ui-font-scale)); line-height: 1.15; font-weight: 660; font-variant-numeric: tabular-nums; }
.gacha-stat small { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }

.gacha-layout { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 14px; align-items: stretch; }
.pool-card { grid-column: span 7; }
.resources-card { grid-column: span 5; }
.sim-card { grid-column: span 7; }
.records-card { grid-column: span 5; }
.pool-card, .resources-card, .sim-card, .records-card { display: flex; flex-direction: column; gap: 10px; }

.img-shell { position: relative; overflow: hidden; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.06); display: grid; place-items: center; color: var(--faint); flex: none; }
.img-shell img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; }
.img-shell > svg { position: absolute; z-index: 0; opacity: 0.5; }

.pool-body { display: flex; gap: 12px; align-items: stretch; }
.pool-banner { flex: 0 0 clamp(170px, 34%, 280px); width: auto; height: auto; aspect-ratio: 170 / 88; border-radius: 10px; }
.pool-banner img { object-fit: cover; }
.pool-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.pool-line { display: flex; justify-content: space-between; gap: 10px; font-size: calc(10.5px * var(--ui-font-scale)); padding-bottom: 5px; border-bottom: 1px solid rgba(255,255,255,0.04); }
.pool-line span { color: var(--muted); flex: none; }
.pool-line strong { color: var(--text-2); font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }

.ratio-list { display: flex; flex-direction: column; gap: 9px; padding-top: 10px; border-top: 1px solid var(--border); }
.ratio-block { display: flex; flex-direction: column; gap: 5px; }
.ratio-head { display: flex; justify-content: space-between; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.ratio-up { color: #f2cf88; }
.ratio-bar { height: 6px; display: flex; border-radius: 999px; overflow: hidden; background: rgba(255,255,255,0.05); }
.seg { height: 100%; display: block; }
.seg.ssr { background: linear-gradient(90deg, #ffd166, #ff9c4d); }
.seg.sr { background: #8e9bb5; }
.seg.r { background: #4b5a70; }
.ratio-values { display: flex; gap: 12px; font-size: calc(10px * var(--ui-font-scale)); font-variant-numeric: tabular-nums; }
.ssr-text { color: #ffd166; }
.sr-text { color: #c6d2e8; }
.r-text { color: #8ea0b9; }

.resource-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; }
.resource-box { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 10px 6px; border-radius: 9px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.045); }
.resource-box span { font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.resource-box strong { font-size: calc(16px * var(--ui-font-scale)); font-weight: 650; font-variant-numeric: tabular-nums; }
.resource-note { display: flex; align-items: flex-start; gap: 7px; padding: 9px 10px; border-radius: 9px; background: rgba(90,162,255,0.055); border: 1px solid rgba(90,162,255,0.1); font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.6; color: var(--muted); margin-top: auto; }
.resource-note svg { flex: none; margin-top: 2px; color: #8fb8e8; }
.resource-note code { font-family: var(--mono); font-size: calc(9.5px * var(--ui-font-scale)); color: #c8dcf5; }
.pool-mini { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; padding-top: 9px; border-top: 1px solid var(--border); }
.pool-mini div { display: flex; flex-direction: column; gap: 2px; }
.pool-mini span { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.pool-mini strong { font-size: calc(13px * var(--ui-font-scale)); font-variant-numeric: tabular-nums; }

.draw-actions { display: flex; flex-wrap: wrap; gap: 7px; }
.sim-message { padding: 8px 10px; border-radius: 8px; background: rgba(255,146,86,0.09); border: 1px solid rgba(255,146,86,0.16); color: #ffb585; font-size: calc(10.5px * var(--ui-font-scale)); }
.draw-section-title { display: flex; justify-content: space-between; align-items: center; margin-top: 3px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.section-count { color: #f2cf88; font-weight: 600; }
.draw-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 7px; }
.draw-tile { position: relative; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 6px 4px 5px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.06); background: rgba(255,255,255,0.025); min-width: 0; }
.draw-tile.ssr { border-color: rgba(255,196,90,0.5); background: linear-gradient(180deg, rgba(255,196,90,0.12), rgba(255,255,255,0.02)); box-shadow: 0 0 12px rgba(255,180,70,0.08); }
.draw-tile.sr { border-color: rgba(166,180,205,0.25); }
.draw-tile.up { border-color: rgba(240,197,107,0.75); box-shadow: 0 0 14px rgba(240,197,107,0.16); }
.draw-img { width: 100%; aspect-ratio: 1; border-radius: 6px; }
.draw-img img { object-fit: cover; }
.draw-rarity { font-size: calc(9px * var(--ui-font-scale)); font-weight: 700; letter-spacing: 0.04em; }
.draw-tile.ssr .draw-rarity { color: #ffd166; }
.draw-tile.sr .draw-rarity { color: #c6d2e8; }
.draw-tile.r .draw-rarity { color: #8ea0b9; }
.draw-id { font-size: calc(8px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.draw-up { position: absolute; top: 2px; right: 2px; font-size: calc(7px * var(--ui-font-scale)); font-weight: 700; padding: 1px 3px; border-radius: 3px; color: #1a1305; background: #f0c56b; }

.ssr-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; max-height: 210px; overflow-y: auto; padding-right: 2px; }
.ssr-item { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 4px 2px; border-radius: 7px; border: 1px solid rgba(255,196,90,0.25); background: rgba(255,196,90,0.05); min-width: 0; }
.ssr-item.up { border-color: rgba(240,197,107,0.65); background: rgba(240,197,107,0.11); }
.ssr-img { width: 100%; aspect-ratio: 1; border-radius: 5px; }
.ssr-img img { object-fit: cover; }
.ssr-id { font-size: calc(7.5px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ssr-up { position: absolute; top: 2px; right: 2px; font-size: calc(6.5px * var(--ui-font-scale)); font-weight: 700; padding: 1px 3px; border-radius: 3px; color: #1a1305; background: #f0c56b; }
.empty-mini.small { min-height: 62px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 8px; }

.record-list { display: flex; flex-direction: column; gap: 8px; max-height: 480px; overflow-y: auto; padding-right: 3px; }
.record-item { padding: 10px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); }
.record-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.record-pool { font-size: calc(12px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.record-count { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); white-space: nowrap; }
.record-period { font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); margin-top: 4px; font-family: var(--mono); }
.record-summary { display: flex; gap: 10px; margin-top: 6px; font-size: calc(10px * var(--ui-font-scale)); color: #ffd166; }
.record-ssr-grid { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.record-ssr { display: inline-flex; align-items: center; gap: 4px; padding: 3px 6px; border-radius: 5px; background: rgba(255,196,90,0.08); border: 1px solid rgba(255,196,90,0.16); color: #ffe2ae; font-size: calc(9px * var(--ui-font-scale)); font-family: var(--mono); }
.record-ssr.up { border-color: rgba(74,222,128,0.4); background: rgba(74,222,128,0.09); color: #96e6b8; }

@media (max-width: 1150px) {
  .gacha-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pool-card, .resources-card, .sim-card, .records-card { grid-column: span 12; }
}
</style>
