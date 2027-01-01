<script setup>
import { computed, inject, nextTick, onMounted, onUnmounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { assetImg, bossImg, hideBroken, officialUrl } from '../gameAssets'
import { translateGbfText } from '../i18n/gbfZh'
import { formatNumber } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})

const now = ref(Date.now())
let clock
onMounted(() => {
  clock = setInterval(() => { now.value = Date.now() }, 1000)
})
onUnmounted(() => clearInterval(clock))

const language = computed(() => ['zh', 'en'].includes(props.state.dataLanguage) ? props.state.dataLanguage : 'zh')
const t = value => translateGbfText(value, language.value)
const dungeon = computed(() => coreView.value?.dungeon || {
  active: false,
  nodes: [],
  party: [],
  bossInfo: [],
  statuses: [],
  statusSummary: [],
  nodeSummary: [],
  routePlan: null,
})
const nodes = computed(() => dungeon.value.nodes || [])
const party = computed(() => dungeon.value.party || [])
const bossInfo = computed(() => dungeon.value.bossInfo || [])
const statuses = computed(() => dungeon.value.statuses || [])
const statusSummary = computed(() => (dungeon.value.statusSummary || []).filter(item => item.value > 0))
const nodeSummary = computed(() => dungeon.value.nodeSummary || [])
const routePlan = computed(() => dungeon.value.routePlan || null)
const mapWrapRef = ref(null)
const mapZoom = ref(1)
const mapDragging = ref(false)
let mapDragState = null
const visitedCount = computed(() => nodes.value.filter(node => node.isVisited).length)

const elapsedText = computed(() => {
  const start = Number(dungeon.value.startTimestamp) || 0
  if (!start)
    return '—'
  const end = Number(dungeon.value.endTimestamp) || now.value
  return formatDuration(Math.max(0, end - start))
})

function formatDuration(ms) {
  const total = Math.floor(ms / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  return [hours, minutes, seconds].map(value => String(value).padStart(2, '0')).join(':')
}

const mapView = computed(() => {
  const list = nodes.value
  if (!list.length)
    return null
  const xs = list.map(node => Number(node.positionX) || 0)
  const ys = list.map(node => Number(node.positionY) || 0)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const pad = 170
  const left = minX - pad
  const top = minY - pad
  const width = Math.max(700, maxX - minX + pad * 2)
  const height = Math.max(460, maxY - minY + pad * 2)
  const byId = new Map(list.map(node => [Number(node.nodeId), node]))
  const edgeSeen = new Set()
  const edges = []
  for (const node of list) {
    for (const adjacentId of node.adjacentNodeIds || []) {
      const other = byId.get(Number(adjacentId))
      if (!other)
        continue
      const key = [Number(node.nodeId), Number(other.nodeId)].sort((a, b) => a - b).join(':')
      if (edgeSeen.has(key))
        continue
      edgeSeen.add(key)
      edges.push({ key, from: node, to: other })
    }
  }
  const path = routePlan.value
    ? [Number(routePlan.value.startNodeId), ...(routePlan.value.stepNodeIds || []).map(Number)]
    : []
  const routeEdges = []
  for (let index = 0; index < path.length - 1; index += 1) {
    const from = byId.get(path[index])
    const to = byId.get(path[index + 1])
    if (from && to)
      routeEdges.push({ index, from, to })
  }
  const stepsByNode = new Map()
  for (const [index, nodeId] of (routePlan.value?.stepNodeIds || []).entries()) {
    const id = Number(nodeId)
    const steps = stepsByNode.get(id) || []
    steps.push(index + 1)
    stepsByNode.set(id, steps)
  }
  let minDistance = Infinity
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const dx = (Number(list[i].positionX) || 0) - (Number(list[j].positionX) || 0)
      const dy = (Number(list[i].positionY) || 0) - (Number(list[j].positionY) || 0)
      const distance = Math.hypot(dx, dy)
      if (distance > 0 && distance < minDistance)
        minDistance = distance
    }
  }
  const baseScale = Number.isFinite(minDistance) && minDistance > 0
    ? Math.max(0.45, Math.min(1.15, 46 / minDistance))
    : 0.8
  const scale = baseScale * mapZoom.value
  return { left, top, width, height, scale, canvasWidth: Math.round(width * scale), canvasHeight: Math.round(height * scale), edges, routeEdges, byId, stepsByNode, path }
})

function zoomMapBy(delta) {
  mapZoom.value = Math.max(0.55, Math.min(2.6, Math.round((mapZoom.value + delta) * 100) / 100))
}

function onMapWheel(event) {
  const wrap = mapWrapRef.value
  if (!wrap || !mapView.value)
    return
  const oldWidth = mapView.value.canvasWidth || 1
  const oldHeight = mapView.value.canvasHeight || 1
  const rect = wrap.getBoundingClientRect()
  const cursorX = (event.clientX - rect.left) + wrap.scrollLeft
  const cursorY = (event.clientY - rect.top) + wrap.scrollTop
  const ratioX = cursorX / oldWidth
  const ratioY = cursorY / oldHeight
  const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15
  const next = Math.max(0.55, Math.min(2.6, Math.round(mapZoom.value * factor * 100) / 100))
  if (next === mapZoom.value)
    return
  mapZoom.value = next
  nextTick(() => {
    const current = mapWrapRef.value
    const view = mapView.value
    if (!current || !view)
      return
    const nextRect = current.getBoundingClientRect()
    current.scrollLeft = ratioX * view.canvasWidth - (event.clientX - nextRect.left)
    current.scrollTop = ratioY * view.canvasHeight - (event.clientY - nextRect.top)
  })
}

function startMapDrag(event) {
  if (event.button !== 0 || !mapWrapRef.value)
    return
  const wrap = mapWrapRef.value
  mapDragState = { x: event.clientX, y: event.clientY, left: wrap.scrollLeft, top: wrap.scrollTop }
  mapDragging.value = true
  try { wrap.setPointerCapture?.(event.pointerId) } catch {}
  event.preventDefault()
}

function onMapDrag(event) {
  if (!mapDragState || !mapWrapRef.value)
    return
  const wrap = mapWrapRef.value
  wrap.scrollLeft = mapDragState.left - (event.clientX - mapDragState.x)
  wrap.scrollTop = mapDragState.top - (event.clientY - mapDragState.y)
}

function stopMapDrag(event) {
  if (!mapDragState)
    return
  mapDragState = null
  mapDragging.value = false
  try { mapWrapRef.value?.releasePointerCapture?.(event?.pointerId) } catch {}
}

function resetMapView() {
  mapZoom.value = 1
  nextTick(() => {
    const wrap = mapWrapRef.value
    if (!wrap)
      return
    wrap.scrollLeft = Math.max(0, (wrap.scrollWidth - wrap.clientWidth) / 2)
    wrap.scrollTop = Math.max(0, (wrap.scrollHeight - wrap.clientHeight) / 2)
  })
}

function nodePosition(node) {
  const view = mapView.value
  if (!view || !node)
    return {}
  return {
    left: `${((Number(node.positionX) - view.left) / view.width) * 100}%`,
    top: `${((Number(node.positionY) - view.top) / view.height) * 100}%`,
  }
}

function nodeClasses(node) {
  const type = Number(node.nodeType)
  const routeNodes = (routePlan.value?.stepNodeIds || []).map(Number)
  return {
    visited: node.isVisited,
    current: Number(node.nodeId) === Number(dungeon.value.currentNodeId),
    route: routeNodes.includes(Number(node.nodeId)),
    boss: type === 1,
    battle: [2, 3, 4, 11].includes(type),
    event: type === 5,
    treasure: type === 6,
    recovery: type === 7,
    shop: type === 8,
    special: type === 10,
    empty: type === 0,
    miasma: node.isMiasma,
  }
}

function nodeFallbackIcon(node) {
  const type = Number(node?.nodeType)
  if (type === 1 || type === 4)
    return 'skull'
  if ([2, 3, 11].includes(type))
    return 'swords'
  if (type === 5 || type === 10)
    return 'sparkles'
  if (type === 6)
    return 'package'
  if (type === 7)
    return 'shield'
  if (type === 8)
    return 'database'
  return 'layers'
}

function partyImage(member, index) {
  if (!member?.imageId)
    return ''
  return assetImg(index === 0 ? 'leader' : 'npc', member.imageId, 'raid_normal')
}

function hpPercent(value, max) {
  const maxHp = Number(max) || 0
  if (!maxHp)
    return 0
  return Math.max(0, Math.min(100, (Number(value) / maxHp) * 100))
}

function hpTone(percent) {
  if (percent < 25)
    return 'danger'
  if (percent < 60)
    return 'warn'
  return 'good'
}

function statusClass(status) {
  if (Number(status.rarity) === 99)
    return 'cursed'
  if (Number(status.rarity) === 3)
    return 'unique'
  if (Number(status.rarity) === 2)
    return 'rare'
  return 'normal'
}

function refresh() {
  refreshCoreView?.()
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">DUNGEON</div>
        <h1>肉鸽情报</h1>
        <p>读取核心状态中的探索进度、路线节点、队伍血量、Boss 与导本状态。</p>
      </div>
      <div class="header-actions">
        <span v-if="dungeon.turn !== undefined" class="heading-badge">TURN {{ dungeon.turn }}</span>
        <span v-if="dungeon.difficulty" class="heading-badge accent">难度 {{ dungeon.difficulty }}</span>
        <span class="heading-badge">{{ elapsedText }}</span>
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <div v-if="!dungeon.active" class="card empty-state">
      <div class="empty-icon"><AppIcon name="layers" :size="28" /></div>
      <h2>当前没有进行中的肉鸽探索</h2>
      <p>进入探索副本后，核心解析器会读取地图节点、队伍血量、导本状态和路线规划。</p>
      <div class="empty-actions">
        <button class="btn primary" @click="refresh"><AppIcon name="reload" :size="14" /> 重新读取核心状态</button>
      </div>
    </div>

    <template v-else>
      <div class="dungeon-stats">
        <div class="dungeon-stat">
          <span>当前回合</span>
          <strong>{{ dungeon.turn }}</strong>
          <small>{{ routePlan ? `剩余 ${routePlan.remainingTurns} 回合` : '路线规划已完成' }}</small>
        </div>
        <div class="dungeon-stat">
          <span>地图节点</span>
          <strong>{{ nodes.length }}</strong>
          <small>已访问 {{ visitedCount }} 个</small>
        </div>
        <div class="dungeon-stat">
          <span>当前节点</span>
          <strong>#{{ dungeon.currentNodeId ?? '—' }}</strong>
          <small>地图 #{{ dungeon.mapId ?? '—' }}</small>
        </div>
        <div class="dungeon-stat">
          <span>导本状态</span>
          <strong>{{ statuses.length }}</strong>
          <small>已汇总 {{ statusSummary.length }} 项</small>
        </div>
      </div>

      <div class="dungeon-layout">
        <section class="card map-card">
          <div class="card-heading">
            <div>
              <h3>探索路线</h3>
              <p>{{ routePlan ? `从节点 #${routePlan.startNodeId} 出发的最优路线` : '节点地图与已访问进度' }} · 按住左键拖动地图，滚轮缩放</p>
            </div>
            <div class="map-head-actions">
              <div class="map-controls">
                <button class="map-zoom-btn" title="缩小地图" @click="zoomMapBy(-0.15)">−</button>
                <span class="map-zoom-label">{{ Math.round(mapZoom * 100) }}%</span>
                <button class="map-zoom-btn" title="放大地图" @click="zoomMapBy(0.15)">＋</button>
                <button class="map-zoom-btn reset" title="重置地图视图" @click="resetMapView">重置</button>
              </div>
              <span class="heading-badge" :class="{ accent: routePlan }">
                {{ routePlan ? `${routePlan.stepNodeIds.length} 步路线` : '无可用路线' }}
              </span>
            </div>
          </div>

          <div
            v-if="mapView"
            ref="mapWrapRef"
            class="map-wrap" :class="{ dragging: mapDragging }"
            @wheel.prevent="onMapWheel"
            @pointerdown="startMapDrag"
            @pointermove="onMapDrag"
            @pointerup="stopMapDrag"
            @pointercancel="stopMapDrag"
            @pointerleave="stopMapDrag"
          >
            <div class="map-canvas" :style="{ width: `${mapView.canvasWidth}px`, height: `${mapView.canvasHeight}px` }">
            <svg class="map-svg" :viewBox="`${mapView.left} ${mapView.top} ${mapView.width} ${mapView.height}`" preserveAspectRatio="none">
              <line
                v-for="edge in mapView.edges" :key="edge.key"
                :x1="edge.from.positionX" :y1="edge.from.positionY"
                :x2="edge.to.positionX" :y2="edge.to.positionY"
                class="map-edge"
              />
              <line
                v-for="edge in mapView.routeEdges" :key="`route-${edge.index}`"
                :x1="edge.from.positionX" :y1="edge.from.positionY"
                :x2="edge.to.positionX" :y2="edge.to.positionY"
                class="map-route"
              />
            </svg>
            <div
              v-for="node in nodes" :key="node.nodeId"
              class="map-node" :class="nodeClasses(node)"
              :style="nodePosition(node)"
              :title="`#${node.nodeId} ${node.label}${node.isVisited ? ' · 已访问' : ''}${node.isMiasma ? ' · 瘴气' : ''}`"
            >
              <div class="node-circle">
                <AppIcon :name="nodeFallbackIcon(node)" :size="16" />
                <img v-if="node.iconPath" :src="officialUrl(node.iconPath)" alt="" draggable="false" @error="hideBroken">
              </div>
              <span class="node-label">{{ node.label }}</span>
              <div v-if="mapView.stepsByNode.get(Number(node.nodeId))?.length" class="node-steps">
                <span v-for="step in mapView.stepsByNode.get(Number(node.nodeId))" :key="step">{{ step }}</span>
              </div>
              <span v-if="Number(node.nodeId) === Number(dungeon.currentNodeId)" class="node-current-tag">当前</span>
            </div>
            </div>
          </div>
          <div v-else class="empty-mini">尚未读取节点地图</div>

          <div v-if="nodeSummary.length" class="node-legend">
            <span v-for="item in nodeSummary" :key="`${item.nodeType}-${item.icon}`" class="node-legend-item">
              {{ item.comment }} <strong>×{{ item.count }}</strong>
            </span>
          </div>
        </section>

        <section class="card party-card">
          <div class="card-heading">
            <div>
              <h3>队伍状态</h3>
              <p>当前探索队伍血量</p>
            </div>
            <span class="heading-badge">{{ party.length }} 人</span>
          </div>
          <div v-if="party.length" class="party-grid">
            <div v-for="(member, index) in party" :key="`${member.paramId}-${index}`" class="party-member">
              <div class="member-img img-shell">
                <AppIcon name="user" :size="22" />
                <img v-if="partyImage(member, index)" :src="partyImage(member, index)" alt="" draggable="false" @error="hideBroken">
              </div>
              <div class="member-info">
                <div class="member-head">
                  <span class="member-name">{{ index === 0 ? '主角' : `角色 ${index}` }}</span>
                  <span class="member-percent" :class="hpTone(hpPercent(member.hp, member.maxHp))">{{ Math.ceil(hpPercent(member.hp, member.maxHp)) }}%</span>
                </div>
                <div class="hp-track">
                  <span class="hp-fill" :class="hpTone(hpPercent(member.hp, member.maxHp))" :style="{ width: `${hpPercent(member.hp, member.maxHp)}%` }" />
                </div>
                <div class="member-hp">{{ formatNumber(member.hp) }} / {{ formatNumber(member.maxHp) }}</div>
              </div>
            </div>
          </div>
          <div v-else class="empty-mini small">尚未读取队伍血量</div>

          <template v-if="bossInfo.length">
            <div class="boss-divider">Boss 血量</div>
            <div class="boss-list">
              <div v-for="(boss, index) in bossInfo" :key="index" class="boss-row">
                <div class="boss-img img-shell">
                  <AppIcon name="skull" :size="16" />
                  <img v-if="boss.imageId" :src="bossImg('enemy', boss.imageId, 's')" alt="" @error="hideBroken">
                </div>
                <div class="boss-main">
                  <div class="boss-head"><span>Boss {{ index + 1 }}</span><span>{{ formatNumber(boss.hp) }} / {{ formatNumber(boss.maxHp) }}</span></div>
                  <div class="hp-track"><span class="hp-fill danger" :style="{ width: `${hpPercent(boss.hp, boss.maxHp)}%` }" /></div>
                </div>
              </div>
            </div>
          </template>
        </section>

        <section class="card status-card">
          <div class="card-heading">
            <div>
              <h3>导本状态</h3>
              <p>当前生效的探索导本与汇总效果</p>
            </div>
            <span class="heading-badge">{{ statuses.length }} 个状态</span>
          </div>
          <div v-if="statusSummary.length" class="summary-grid">
            <div v-for="item in statusSummary" :key="item.label" class="summary-item">
              <span>{{ item.label }}</span>
              <strong>{{ item.value }}{{ item.value > 1 ? ' 层' : '' }}</strong>
            </div>
          </div>
          <div v-if="statuses.length" class="status-grid">
            <div
              v-for="status in statuses" :key="status.statusId"
              class="status-item" :class="[statusClass(status), { favorited: status.isFavorited }]"
              :title="`状态 #${status.statusId}`"
            >
              <span class="status-dot" />
              <span class="status-name">{{ t(status.name) }}</span>
              <span v-if="status.num > 1" class="status-num">×{{ status.num }}</span>
              <span v-if="status.isFavorited" class="status-fav">★</span>
            </div>
          </div>
          <div v-else class="empty-mini small">尚未读取导本状态</div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dungeon-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
.dungeon-stat { display: flex; flex-direction: column; gap: 4px; padding: 12px 13px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.dungeon-stat span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.dungeon-stat strong { font-size: calc(22px * var(--ui-font-scale)); line-height: 1.15; font-weight: 660; font-variant-numeric: tabular-nums; }
.dungeon-stat small { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }

.dungeon-layout { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 14px; align-items: stretch; }
.map-card { grid-column: span 7; }
.party-card { grid-column: span 5; }
.status-card { grid-column: span 12; }
.map-card, .party-card, .status-card { display: flex; flex-direction: column; gap: 10px; }

.img-shell { position: relative; overflow: hidden; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.06); display: grid; place-items: center; color: var(--faint); flex: none; }
.img-shell img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; }
.img-shell > svg { position: absolute; z-index: 0; opacity: 0.5; }

.map-wrap { position: relative; width: 100%; max-height: 560px; overflow: auto; border-radius: 11px; background: radial-gradient(circle at 50% 35%, #15243a 0%, #0c1421 60%, #090f19 100%); border: 1px solid rgba(255,255,255,0.055); cursor: grab; user-select: none; touch-action: none; }
.map-wrap.dragging { cursor: grabbing; }
.map-head-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.map-controls { display: inline-flex; align-items: center; gap: 4px; padding: 2px; border-radius: 8px; background: rgba(255,255,255,0.035); border: 1px solid var(--border); }
.map-zoom-btn { height: 24px; min-width: 24px; padding: 0 6px; border: none; border-radius: 6px; background: transparent; color: var(--muted); font-size: calc(12px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.map-zoom-btn:hover { background: rgba(255,255,255,0.08); color: var(--text); }
.map-zoom-btn.reset { font-size: calc(10px * var(--ui-font-scale)); }
.map-zoom-label { min-width: 38px; text-align: center; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); font-variant-numeric: tabular-nums; }
.map-canvas { position: relative; }
.map-svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.map-edge { stroke: rgba(148, 163, 184, 0.22); stroke-width: 2; vector-effect: non-scaling-stroke; }
.map-route { stroke: #5aa2ff; stroke-width: 4; stroke-opacity: 0.75; vector-effect: non-scaling-stroke; filter: drop-shadow(0 0 4px rgba(90,162,255,0.5)); }
.map-node { position: absolute; display: flex; flex-direction: column; align-items: center; gap: 3px; transform: translate(-50%, -50%); z-index: 2; }
.node-circle { position: relative; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; background: #182336; border: 1.5px solid rgba(148,163,184,0.35); color: var(--muted); overflow: hidden; box-shadow: 0 3px 10px rgba(0,0,0,0.35); }
.node-circle img { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; object-fit: contain; }
.map-node.visited .node-circle { border-color: rgba(95, 214, 200, 0.45); background: #14303b; color: #8fe6da; }
.map-node.route .node-circle { border-color: rgba(90, 162, 255, 0.7); box-shadow: 0 0 12px rgba(90,162,255,0.35); }
.map-node.current .node-circle { border-color: #f0c56b; box-shadow: 0 0 16px rgba(240,197,107,0.55); transform: scale(1.12); }
.map-node.boss .node-circle { border-color: rgba(255,107,107,0.65); color: #ff9c9c; }
.map-node.treasure .node-circle { border-color: rgba(240,197,107,0.55); color: #f2cf88; }
.map-node.shop .node-circle { border-color: rgba(95,214,200,0.5); color: #8fe6da; }
.map-node.event .node-circle { border-color: rgba(155,124,255,0.55); color: #c3adff; }
.map-node.recovery .node-circle { border-color: rgba(74,222,128,0.5); color: #8fe3b5; }
.map-node.empty .node-circle { border-style: dashed; opacity: 0.55; }
.map-node.miasma .node-circle { box-shadow: 0 0 16px rgba(180,90,255,0.6); }
.node-label { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--muted); white-space: nowrap; background: rgba(7,11,17,0.72); padding: 1px 4px; border-radius: 3px; }
.node-steps { position: absolute; top: 100%; display: flex; gap: 2px; margin-top: 1px; }
.node-steps span { width: 14px; height: 14px; border-radius: 50%; display: grid; place-items: center; font-size: calc(8px * var(--ui-font-scale)); background: #1f3350; border: 1px solid rgba(90,162,255,0.6); color: #cfe5ff; }
.node-current-tag { position: absolute; top: -17px; font-size: calc(8px * var(--ui-font-scale)); font-weight: 700; padding: 1px 5px; border-radius: 4px; background: rgba(240,197,107,0.9); color: #1a1305; white-space: nowrap; }
.node-legend { display: flex; flex-wrap: wrap; gap: 5px; padding-top: 9px; border-top: 1px solid var(--border); }
.node-legend-item { font-size: calc(9.5px * var(--ui-font-scale)); padding: 2px 6px; border-radius: 5px; background: rgba(255,255,255,0.045); color: var(--muted); }
.node-legend-item strong { color: var(--text-2); margin-left: 2px; }

.party-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.party-member { display: flex; gap: 7px; align-items: center; padding: 7px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); min-width: 0; }
.member-img { width: 46px; height: 52px; border-radius: 8px; }
.member-img img { object-fit: cover; }
.member-info { flex: 1; min-width: 0; }
.member-head { display: flex; justify-content: space-between; align-items: baseline; gap: 4px; }
.member-name { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.member-percent { font-size: calc(9.5px * var(--ui-font-scale)); font-weight: 600; font-variant-numeric: tabular-nums; }
.member-percent.good { color: #8fe3b5; } .member-percent.warn { color: #ffd166; } .member-percent.danger { color: #ff8c8c; }
.hp-track { height: 5px; border-radius: 999px; background: rgba(255,255,255,0.07); overflow: hidden; margin: 4px 0 3px; }
.hp-fill { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #34d399, #5fd6c8); transition: width 0.3s; }
.hp-fill.warn { background: linear-gradient(90deg, #f0c56b, #ffad73); }
.hp-fill.danger { background: linear-gradient(90deg, #ff6b6b, #d64545); }
.member-hp { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); font-variant-numeric: tabular-nums; }
.boss-divider { padding-top: 9px; margin-top: 2px; border-top: 1px solid var(--border); font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.boss-list { display: flex; flex-direction: column; gap: 6px; }
.boss-row { display: flex; gap: 8px; align-items: center; }
.boss-img { width: 32px; height: 32px; border-radius: 8px; }
.boss-img img { object-fit: cover; }
.boss-main { flex: 1; min-width: 0; }
.boss-head { display: flex; justify-content: space-between; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); margin-bottom: 3px; font-variant-numeric: tabular-nums; }

.summary-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 6px; }
.summary-item { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 7px 6px; border-radius: 8px; background: rgba(74,222,128,0.06); border: 1px solid rgba(74,222,128,0.14); }
.summary-item span { font-size: calc(9.5px * var(--ui-font-scale)); color: #a6e7c3; }
.summary-item strong { font-size: calc(11px * var(--ui-font-scale)); color: #d5f5e3; font-variant-numeric: tabular-nums; }
.status-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 6px; }
.status-item { display: flex; align-items: center; gap: 6px; padding: 8px 9px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.055); font-size: calc(10.5px * var(--ui-font-scale)); color: var(--text-2); }
.status-item.rare { border-color: rgba(90,162,255,0.28); background: rgba(90,162,255,0.06); }
.status-item.unique { border-color: rgba(240,197,107,0.32); background: rgba(240,197,107,0.07); }
.status-item.cursed { border-color: rgba(255,107,107,0.36); background: rgba(255,107,107,0.08); color: #ffb3b3; }
.status-item.favorited { box-shadow: inset 0 0 0 1px rgba(240,197,107,0.25); }
.status-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--faint); flex: none; }
.status-item.rare .status-dot { background: #6ea8ff; }
.status-item.unique .status-dot { background: #f0c56b; }
.status-item.cursed .status-dot { background: #ff6b6b; }
.status-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-num { font-size: calc(9px * var(--ui-font-scale)); color: var(--gold); font-variant-numeric: tabular-nums; }
.status-fav { color: var(--gold); font-size: calc(10px * var(--ui-font-scale)); }
.empty-mini.small { min-height: 62px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 8px; }
.empty-actions { margin-top: 8px; }

@media (max-width: 1150px) {
  .dungeon-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .map-card, .party-card { grid-column: span 12; }
}
</style>
