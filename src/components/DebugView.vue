<script setup>
import { computed, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { formatDuration, formatTime, metaFor, prettyPreview, shortPath } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const filterText = ref('')
const selectedId = ref(null)
const showRaw = ref(false)

const events = computed(() => props.state.events || [])
const filtered = computed(() => {
  const keyword = filterText.value.trim().toLowerCase()
  if (!keyword) return events.value
  return events.value.filter(event =>
    [event.url, event.summary, event.label, event.kind, event.method, String(event.status)]
      .some(value => (value || '').toLowerCase().includes(keyword)),
  )
})

const selected = computed(() => filtered.value.find(event => event.id === selectedId.value) || filtered.value[0] || null)
const selectedDetail = ref(null)
const displayed = computed(() => {
  const base = selected.value
  if (!base)
    return null
  const detail = selectedDetail.value
  return detail && detail.id === base.id ? { ...base, ...detail } : base
})

watch(() => selected.value?.id, async (id) => {
  selectedDetail.value = null
  if (!id || !window.tarou?.getEventDetail)
    return
  try {
    const detail = await window.tarou.getEventDetail(id)
    if (selected.value?.id === id)
      selectedDetail.value = detail
  }
  catch {}
}, { immediate: true })

watch(filtered, (list) => {
  if (list.length && !list.some(event => event.id === selectedId.value))
    selectedId.value = list[0].id
}, { immediate: true })

async function clearEvents() {
  await window.tarou?.clearEvents()
  selectedId.value = null
}

function selectEvent(event) {
  selectedId.value = event.id
  showRaw.value = false
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">INSPECTOR</div>
        <h1>采集调试</h1>
        <p>查看 CDP 捕获到的游戏接口、请求体与响应体预览，用来验证解析链路。</p>
      </div>
      <div class="header-actions">
        <button class="btn ghost" :disabled="!events.length" @click="clearEvents">
          <AppIcon name="trash" :size="14" />
          清空记录
        </button>
      </div>
    </header>

    <div class="debug-toolbar">
      <div class="search-box">
        <AppIcon name="search" :size="15" />
        <input v-model="filterText" placeholder="筛选 URL、类型、状态码或摘要…" />
        <button v-if="filterText" class="clear-search" @click="filterText = ''">×</button>
      </div>
      <div class="toolbar-count">
        <span class="count-strong">{{ filtered.length }}</span> / {{ events.length }} 条事件
      </div>
    </div>

    <div v-if="!events.length" class="empty-state card">
      <div class="empty-icon"><AppIcon name="terminal" :size="28" /></div>
      <h2>还没有采集到接口</h2>
      <p>在左侧打开游戏页面，或运行 <code>npm run demo</code>，捕获到的接口会实时出现在这里。</p>
    </div>

    <div v-else class="debug-layout">
      <section class="card event-list-card">
        <div class="list-head">
          <span>事件列表</span>
          <span>最新在前</span>
        </div>
        <div class="event-list">
          <button
            v-for="event in filtered"
            :key="event.id"
            class="event-row"
            :class="{ active: selected?.id === event.id }"
            @click="selectEvent(event)"
          >
            <div class="event-row-top">
              <span class="method-tag" :class="event.method === 'POST' ? 'post' : 'get'">{{ event.method || 'GET' }}</span>
              <span class="status-code" :class="{ ok: event.status >= 200 && event.status < 300, warn: event.status >= 300 && event.status < 400, err: event.status >= 400 }">{{ event.status || '—' }}</span>
              <span class="kind-badge" :class="`badge-${metaFor(event.kind).color}`">{{ event.label || metaFor(event.kind).label }}</span>
              <span class="event-time">{{ formatTime(event.at) }}</span>
            </div>
            <div class="event-path">{{ shortPath(event.url) }}</div>
            <div class="event-summary">{{ event.summary || '未生成摘要' }}</div>
          </button>
          <div v-if="!filtered.length" class="empty-mini">没有匹配的事件</div>
        </div>
      </section>

      <section v-if="selected" class="card event-detail-card">
        <div class="detail-head">
          <div class="detail-title-row">
            <span class="kind-badge" :class="`badge-${metaFor(selected.kind).color}`">{{ selected.label || metaFor(selected.kind).label }}</span>
            <span class="detail-id">#{{ selected.id }}</span>
          </div>
          <div class="detail-url">{{ selected.url }}</div>
          <div class="detail-meta">
            <span class="meta-chip">{{ selected.method }}</span>
            <span class="meta-chip">HTTP {{ selected.status }}</span>
            <span class="meta-chip">{{ formatTime(selected.at, true) }}</span>
            <span class="meta-chip">{{ formatDuration(selected.duration) }}</span>
            <span v-if="selected.size" class="meta-chip">{{ (selected.size / 1024).toFixed(1) }} KB</span>
          </div>
        </div>

        <div class="detail-summary">
          <AppIcon name="sparkles" :size="14" />
          <span>{{ selected.summary || '未生成摘要' }}</span>
        </div>

        <div class="code-section">
          <div class="code-head">
            <span>请求体</span>
            <span class="code-lang">request</span>
          </div>
          <pre class="code-block">{{ prettyPreview(displayed?.requestPreview || displayed?.requestData) }}</pre>
        </div>

        <div class="code-section">
          <div class="code-head">
            <span>响应体预览</span>
            <div class="code-tools">
              <span class="code-lang">{{ selected.mimeType || 'response' }}</span>
              <button class="tiny-btn" @click="showRaw = !showRaw">{{ showRaw ? '格式化' : '原始' }}</button>
            </div>
          </div>
          <pre class="code-block tall">{{ showRaw ? (displayed?.responsePreview || '（无响应体）') : prettyPreview(displayed?.responsePreview) }}</pre>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.debug-toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.search-box { flex: 1; display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 11px; background: var(--surface); border: 1px solid var(--border); border-radius: 9px; color: var(--muted); transition: border-color 0.15s; }
.search-box:focus-within { border-color: rgba(90, 162, 255, 0.45); }
.search-box input { flex: 1; background: transparent; border: none; outline: none; color: var(--text); font-size: calc(12px * var(--ui-font-scale)); font-family: inherit; }
.search-box input::placeholder { color: var(--faint); }
.clear-search { background: transparent; border: none; color: var(--muted); cursor: pointer; font-size: calc(16px * var(--ui-font-scale)); line-height: 1; padding: 0 2px; }
.toolbar-count { font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); white-space: nowrap; }
.count-strong { color: var(--text-2); font-weight: 650; }

.debug-layout { display: grid; grid-template-columns: minmax(320px, 0.95fr) minmax(0, 1.25fr); gap: 14px; align-items: stretch; }
.event-list-card { padding: 0; overflow: hidden; }
.list-head { display: flex; justify-content: space-between; padding: 11px 14px; font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); border-bottom: 1px solid var(--border); background: rgba(255,255,255,0.015); }
.event-list { max-height: calc(100vh - 250px); overflow-y: auto; padding: 5px; }
.event-row { display: block; width: 100%; text-align: left; background: transparent; border: 1px solid transparent; border-radius: 9px; padding: 9px 10px; cursor: pointer; color: inherit; font-family: inherit; transition: background 0.12s, border-color 0.12s; }
.event-row:hover { background: rgba(255,255,255,0.035); }
.event-row.active { background: rgba(90, 162, 255, 0.085); border-color: rgba(90, 162, 255, 0.22); }
.event-row-top { display: flex; align-items: center; gap: 6px; }
.method-tag { font-size: calc(9px * var(--ui-font-scale)); font-weight: 700; padding: 2px 5px; border-radius: 4px; letter-spacing: 0.03em; }
.method-tag.get { color: #8fc5ff; background: rgba(90, 162, 255, 0.12); }
.method-tag.post { color: #f5c97a; background: rgba(240, 197, 107, 0.12); }
.status-code { font-size: calc(10px * var(--ui-font-scale)); font-weight: 600; color: var(--muted); font-family: var(--mono); }
.status-code.ok { color: var(--green); }
.status-code.warn { color: var(--gold); }
.status-code.err { color: #ff8c8c; }
.event-time { margin-left: auto; font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); font-variant-numeric: tabular-nums; }
.event-path { margin-top: 6px; font-size: calc(11.5px * var(--ui-font-scale)); color: var(--text-2); font-family: var(--mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.event-summary { margin-top: 3px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.event-detail-card { padding: 0; overflow: hidden; }
.detail-head { padding: 15px 16px 12px; border-bottom: 1px solid var(--border); }
.detail-title-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 9px; }
.detail-id { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.detail-url { font-size: calc(12px * var(--ui-font-scale)); line-height: 1.65; color: var(--text-2); word-break: break-all; font-family: var(--mono); }
.detail-meta { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 10px; }
.meta-chip { font-size: calc(10px * var(--ui-font-scale)); padding: 2px 7px; border-radius: 5px; background: rgba(255,255,255,0.05); color: var(--muted); }
.detail-summary { display: flex; align-items: flex-start; gap: 8px; padding: 11px 16px; font-size: calc(12px * var(--ui-font-scale)); line-height: 1.6; color: #cfe2fb; background: rgba(90, 162, 255, 0.06); border-bottom: 1px solid var(--border); }
.detail-summary svg { flex: none; margin-top: 2px; color: #7db8ff; }
.code-section { border-bottom: 1px solid var(--border); }
.code-section:last-child { border-bottom: none; }
.code-head { display: flex; align-items: center; justify-content: space-between; padding: 9px 16px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); background: rgba(255,255,255,0.018); }
.code-tools { display: flex; align-items: center; gap: 8px; }
.code-lang { font-family: var(--mono); color: var(--faint); font-size: calc(10px * var(--ui-font-scale)); }
.tiny-btn { background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.07); color: var(--text-2); font-size: calc(10px * var(--ui-font-scale)); border-radius: 5px; padding: 2px 7px; cursor: pointer; font-family: inherit; }
.tiny-btn:hover { background: rgba(255,255,255,0.1); }
.code-block { margin: 0; padding: 12px 16px; font-family: var(--mono); font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.7; color: #b9c7da; white-space: pre-wrap; word-break: break-word; max-height: 180px; overflow: auto; }
.code-block.tall { max-height: calc(100vh - 520px); min-height: 140px; }

@media (max-width: 1080px) {
  .debug-layout { grid-template-columns: 1fr; }
  .event-list { max-height: 280px; }
  .code-block.tall { max-height: 260px; }
}
</style>
