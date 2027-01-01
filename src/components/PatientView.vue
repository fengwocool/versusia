<script setup>
import { computed, inject, ref } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})

const patient = computed(() => coreView.value?.patient || { markedUsers: [], stats: {} })
const stats = computed(() => patient.value.stats || {})
const users = computed(() => patient.value.markedUsers || [])

const keyword = ref('')
const onlyCommented = ref(false)

const filteredUsers = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  return users.value.filter((user) => {
    if (onlyCommented.value && !user.comment.trim())
      return false
    if (!query)
      return true
    return [user.id, user.name, user.rank, user.comment]
      .some(value => String(value || '').toLowerCase().includes(query))
  })
})

const formOpen = ref(false)
const editingId = ref(null)
const form = ref({ id: '', name: '', rank: '', comment: '', rate: 0 })
const formError = ref('')
const saving = ref(false)

const fileInput = ref(null)
const message = ref('')
const messageFailed = ref(false)
const confirmingClear = ref(false)

function openCreate() {
  editingId.value = null
  form.value = { id: '', name: '', rank: '', comment: '', rate: 0 }
  formError.value = ''
  formOpen.value = true
}

function openEdit(user) {
  editingId.value = user.id
  form.value = {
    id: user.id,
    name: user.name || '',
    rank: user.rank || '',
    comment: user.comment || '',
    rate: Number(user.rate) || 0,
  }
  formError.value = ''
  formOpen.value = true
}

function closeForm() {
  formOpen.value = false
  formError.value = ''
}

function setRate(value) {
  form.value.rate = form.value.rate === value ? 0 : value
}

async function saveUser() {
  if (saving.value)
    return
  formError.value = ''
  if (!form.value.id.trim()) {
    formError.value = '请填写玩家 ID'
    return
  }
  saving.value = true
  try {
    const result = await window.tarou?.patientUpsert({
      id: form.value.id.trim(),
      name: form.value.name.trim(),
      rank: String(form.value.rank || '').trim(),
      comment: form.value.comment,
      rate: Number(form.value.rate) || 0,
    })
    if (!result?.ok) {
      formError.value = result?.error || '保存失败'
      return
    }
    formOpen.value = false
    messageFailed.value = false
    message.value = editingId.value ? '已更新标记玩家' : '已添加标记玩家'
    await refreshCoreView?.()
  }
  catch (error) {
    formError.value = String(error?.message || error)
  }
  finally {
    saving.value = false
  }
}

async function removeUser(user) {
  const result = await window.tarou?.patientRemove(user.id)
  if (!result?.ok) {
    messageFailed.value = true
    message.value = result?.error || '删除失败'
    return
  }
  messageFailed.value = false
  message.value = `已删除 ${user.name || user.id}`
  await refreshCoreView?.()
}

async function clearUsers() {
  const result = await window.tarou?.patientClear()
  confirmingClear.value = false
  if (!result?.ok) {
    messageFailed.value = true
    message.value = result?.error || '清空失败'
    return
  }
  messageFailed.value = false
  message.value = '已清空标记玩家'
  await refreshCoreView?.()
}

function triggerImport() {
  fileInput.value?.click()
}

async function onFileChange(event) {
  const files = Array.from(event.target.files || [])
  event.target.value = ''
  if (!files.length)
    return
  message.value = ''
  try {
    let all = []
    for (const file of files) {
      if (file.type !== 'application/json' && !file.name.toLowerCase().endsWith('.json'))
        continue
      const data = JSON.parse(await file.text())
      if (!Array.isArray(data))
        throw new Error('标记玩家数据必须是数组')
      all = all.concat(data)
    }
    if (!all.length)
      throw new Error('没有可导入的 JSON 数据')
    const result = await window.tarou?.patientImport(all)
    if (!result?.ok)
      throw new Error(result?.error || '导入失败')
    messageFailed.value = false
    message.value = `已导入 ${all.length} 条记录（按 ID 合并）`
    await refreshCoreView?.()
  }
  catch (error) {
    messageFailed.value = true
    message.value = String(error?.message || error)
  }
}

function exportUsers() {
  if (!users.value.length) {
    messageFailed.value = true
    message.value = '没有数据可以导出'
    return
  }
  const blob = new Blob([JSON.stringify(users.value, null, 2)], { type: 'application/json' })
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = 'marked-users.json'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(href)
  messageFailed.value = false
  message.value = `已导出 ${users.value.length} 条记录`
}

function refresh() {
  refreshCoreView?.()
}

function initialOf(user) {
  return (user.name || user.id || '?').trim().slice(0, 1).toUpperCase()
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">PATIENT</div>
        <h1>标记玩家</h1>
        <p>记录需要关注的玩家，支持昵称、等级、评分与备注，可导入导出 JSON 并在本地 SQLite 持久化。</p>
      </div>
      <div class="header-actions">
        <span class="heading-badge">{{ stats.total || 0 }} 名玩家</span>
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <div class="patient-stats">
      <div class="patient-stat">
        <span>标记玩家总数</span>
        <strong>{{ stats.total || 0 }}</strong>
        <small>本地标记列表</small>
      </div>
      <div class="patient-stat">
        <span>已填写备注</span>
        <strong>{{ stats.commented || 0 }}</strong>
        <small>含文字备注的玩家</small>
      </div>
      <div class="patient-stat">
        <span>已评分</span>
        <strong>{{ stats.rated || 0 }}</strong>
        <small>评分 &gt; 0 的玩家</small>
      </div>
      <div class="patient-stat">
        <span>平均评分</span>
        <strong>{{ stats.averageRate || 0 }}</strong>
        <small>满分 5 星</small>
      </div>
    </div>

    <section class="card toolbar-card">
      <div class="toolbar-row">
        <div class="toolbar-actions">
          <button class="btn primary" @click="openCreate"><AppIcon name="plus" :size="14" /> 添加玩家</button>
          <button class="btn" @click="triggerImport"><AppIcon name="upload" :size="14" /> 导入 JSON</button>
          <button class="btn" @click="exportUsers"><AppIcon name="download" :size="14" /> 导出 JSON</button>
          <input ref="fileInput" type="file" accept="application/json,.json" multiple class="file-input" @change="onFileChange">
          <template v-if="!confirmingClear">
            <button class="btn danger-ghost" :disabled="!users.length" @click="confirmingClear = true"><AppIcon name="trash" :size="14" /> 清空</button>
          </template>
          <template v-else>
            <span class="confirm-text">确定清空全部标记玩家？</span>
            <button class="btn" @click="confirmingClear = false">取消</button>
            <button class="btn danger" @click="clearUsers">确认清空</button>
          </template>
        </div>
        <div class="toolbar-filters">
          <div class="search-box">
            <AppIcon name="search" :size="14" />
            <input v-model="keyword" placeholder="筛选 ID、昵称、等级或备注…">
            <button v-if="keyword" class="clear-search" @click="keyword = ''">×</button>
          </div>
          <button class="filter-chip" :class="{ active: onlyCommented }" @click="onlyCommented = !onlyCommented">仅有备注</button>
        </div>
      </div>
      <div v-if="message" class="message-line" :class="{ failed: messageFailed }">
        <AppIcon :name="messageFailed ? 'info' : 'check'" :size="13" />
        {{ message }}
      </div>
    </section>

    <section v-if="formOpen" class="card form-card">
      <div class="card-heading">
        <div>
          <h3>{{ editingId ? '编辑标记玩家' : '新增标记玩家' }}</h3>
          <p>{{ editingId ? `正在编辑 ID ${editingId}` : '填写玩家 ID 与备注；相同 ID 会更新已有记录' }}</p>
        </div>
        <button class="icon-close" title="关闭" @click="closeForm"><AppIcon name="close" :size="16" /></button>
      </div>
      <div class="form-grid">
        <label class="form-field">
          <span>玩家 ID <em>*</em></span>
          <input v-model="form.id" :disabled="Boolean(editingId)" placeholder="例如 123456789">
        </label>
        <label class="form-field">
          <span>昵称</span>
          <input v-model="form.name" placeholder="玩家昵称">
        </label>
        <label class="form-field">
          <span>等级</span>
          <input v-model="form.rank" placeholder="例如 350">
        </label>
        <div class="form-field">
          <span>评分</span>
          <div class="rate-row">
            <button
              v-for="star in 5" :key="star"
              class="rate-star" :class="{ active: star <= form.rate }"
              :title="`${star} 星`" @click="setRate(star)"
            >★</button>
            <span class="rate-text">{{ form.rate ? `${form.rate} 星` : '未评分' }}</span>
          </div>
        </div>
        <label class="form-field wide">
          <span>备注</span>
          <textarea v-model="form.comment" rows="3" placeholder="记录队友、习惯、注意事项等" />
        </label>
      </div>
      <div v-if="formError" class="form-error">{{ formError }}</div>
      <div class="form-actions">
        <button class="btn" :disabled="saving" @click="closeForm">取消</button>
        <button class="btn primary" :disabled="saving" @click="saveUser">{{ saving ? '保存中…' : '保存' }}</button>
      </div>
    </section>

    <div v-if="!users.length" class="card empty-state">
      <div class="empty-icon"><AppIcon name="users" :size="28" /></div>
      <h2>还没有标记玩家</h2>
      <p>点击「添加玩家」记录需要关注的玩家，或者导入已有的标记玩家 JSON 文件。</p>
      <div class="empty-actions">
        <button class="btn primary" @click="openCreate"><AppIcon name="plus" :size="14" /> 添加玩家</button>
      </div>
    </div>

    <div v-else-if="!filteredUsers.length" class="card empty-state compact-empty">
      <h2>没有匹配的玩家</h2>
      <p>调整关键词或关闭「仅有备注」筛选后重试。</p>
      <div class="empty-actions">
        <button class="btn" @click="keyword = ''; onlyCommented = false">重置筛选</button>
      </div>
    </div>

    <div v-else class="patient-grid">
      <article v-for="user in filteredUsers" :key="user.id" class="card patient-card">
        <div class="patient-main">
          <div class="avatar" :class="{ empty: !user.name && !user.id }">{{ initialOf(user) }}</div>
          <div class="patient-info">
            <div class="patient-name">
              {{ user.name || '未命名玩家' }}
              <span v-if="user.rank" class="rank-tag">Lv.{{ user.rank }}</span>
            </div>
            <div class="patient-id">ID {{ user.id }}</div>
            <div class="stars">
              <span v-for="star in 5" :key="star" class="star" :class="{ on: star <= user.rate }">★</span>
              <span class="star-text">{{ user.rate ? `${user.rate} 星` : '未评分' }}</span>
            </div>
          </div>
          <div class="patient-actions">
            <button class="icon-btn" title="编辑" @click="openEdit(user)"><AppIcon name="edit" :size="15" /></button>
            <button class="icon-btn danger" title="删除" @click="removeUser(user)"><AppIcon name="trash" :size="15" /></button>
          </div>
        </div>
        <div class="comment-block" :class="{ empty: !user.comment.trim() }">
          {{ user.comment.trim() || '暂无备注' }}
        </div>
      </article>
    </div>
  </div>
</template>

<style scoped>
.patient-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
.patient-stat { display: flex; flex-direction: column; gap: 4px; padding: 12px 13px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.patient-stat span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.patient-stat strong { font-size: calc(22px * var(--ui-font-scale)); line-height: 1.15; font-weight: 660; font-variant-numeric: tabular-nums; }
.patient-stat small { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }

.toolbar-card { display: flex; flex-direction: column; gap: 9px; margin-bottom: 14px; padding: 12px 14px; }
.toolbar-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.toolbar-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.file-input { display: none; }
.btn.compact { height: 26px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 9px; }
.btn.danger-ghost { color: #ff9c9c; border-color: rgba(255,107,107,0.22); background: rgba(255,107,107,0.06); }
.btn.danger-ghost:hover:not(:disabled) { background: rgba(255,107,107,0.12); color: #ffb3b3; }
.btn.danger { color: #fff; background: linear-gradient(180deg, #e25555, #c94141); border-color: rgba(255,140,140,0.3); }
.btn.danger:hover:not(:disabled) { background: linear-gradient(180deg, #ef6464, #d64b4b); color: #fff; }
.confirm-text { font-size: calc(10.5px * var(--ui-font-scale)); color: #ffb585; }
.toolbar-filters { display: flex; align-items: center; gap: 8px; flex: 1; justify-content: flex-end; min-width: 220px; }
.search-box { display: flex; align-items: center; gap: 6px; flex: 1; max-width: 280px; height: 30px; padding: 0 9px; border-radius: 8px; background: rgba(0,0,0,0.18); border: 1px solid rgba(255,255,255,0.055); color: var(--faint); }
.search-box input { flex: 1; min-width: 0; background: transparent; border: none; outline: none; color: var(--text); font-size: calc(10.5px * var(--ui-font-scale)); font-family: inherit; }
.search-box input::placeholder { color: var(--faint); }
.clear-search { background: transparent; border: none; color: var(--muted); cursor: pointer; font-size: calc(14px * var(--ui-font-scale)); line-height: 1; padding: 0 2px; }
.filter-chip { height: 26px; padding: 0 9px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.03); color: var(--muted); font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; white-space: nowrap; }
.filter-chip.active { color: #96e6b8; border-color: rgba(74,222,128,0.3); background: rgba(74,222,128,0.09); }
.message-line { display: flex; align-items: center; gap: 6px; font-size: calc(10.5px * var(--ui-font-scale)); color: #96e6b8; }
.message-line.failed { color: #ff9c9c; }

.form-card { display: flex; flex-direction: column; gap: 12px; margin-bottom: 14px; border-color: rgba(90,162,255,0.22); }
.icon-close { width: 28px; height: 28px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.07); background: transparent; color: var(--muted); display: grid; place-items: center; cursor: pointer; }
.icon-close:hover { background: rgba(255,255,255,0.06); color: var(--text); }
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.form-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.form-field.wide { grid-column: span 2; }
.form-field > span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.form-field em { color: #ff9c9c; font-style: normal; }
.form-field input, .form-field textarea { width: 100%; box-sizing: border-box; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); background: rgba(0,0,0,0.18); color: var(--text); font-family: inherit; font-size: calc(11.5px * var(--ui-font-scale)); padding: 7px 9px; outline: none; resize: vertical; }
.form-field input:focus, .form-field textarea:focus { border-color: rgba(90,162,255,0.45); }
.form-field input:disabled { opacity: 0.55; cursor: not-allowed; }
.rate-row { display: flex; align-items: center; gap: 2px; min-height: 30px; }
.rate-star { border: none; background: transparent; color: #3a4558; font-size: calc(19px * var(--ui-font-scale)); line-height: 1; cursor: pointer; padding: 0 1px; }
.rate-star.active { color: #f0c56b; text-shadow: 0 0 8px rgba(240,197,107,0.35); }
.rate-text { margin-left: 6px; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.form-error { padding: 7px 9px; border-radius: 7px; background: rgba(255,107,107,0.09); border: 1px solid rgba(255,107,107,0.16); color: #ff9c9c; font-size: calc(10.5px * var(--ui-font-scale)); }
.form-actions { display: flex; justify-content: flex-end; gap: 7px; }

.patient-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 12px; align-items: stretch; }
.patient-card { min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.patient-main { display: flex; align-items: flex-start; gap: 10px; }
.avatar { width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; font-size: calc(16px * var(--ui-font-scale)); font-weight: 700; color: #1a1305; background: linear-gradient(145deg, #f4d58d, #c48c3b); flex: none; }
.avatar.empty { background: #27384f; color: #dbe7f7; }
.patient-info { flex: 1; min-width: 0; }
.patient-name { display: flex; align-items: center; gap: 6px; font-size: calc(13px * var(--ui-font-scale)); font-weight: 620; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rank-tag { font-size: calc(9px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; background: rgba(90,162,255,0.12); color: #a9d0ff; font-weight: 500; flex: none; }
.patient-id { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); margin-top: 3px; }
.stars { display: flex; align-items: center; gap: 1px; margin-top: 4px; }
.star { font-size: calc(11px * var(--ui-font-scale)); color: #3a4558; line-height: 1; }
.star.on { color: #f0c56b; }
.star-text { margin-left: 5px; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }
.patient-actions { display: flex; gap: 4px; flex: none; }
.icon-btn { width: 26px; height: 26px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.07); background: transparent; color: var(--muted); display: grid; place-items: center; cursor: pointer; }
.icon-btn:hover { background: rgba(255,255,255,0.07); color: var(--text); }
.icon-btn.danger:hover { color: #ff9c9c; border-color: rgba(255,107,107,0.26); background: rgba(255,107,107,0.08); }
.comment-block { padding: 8px 10px; border-radius: 8px; background: rgba(255,255,255,0.028); border: 1px solid rgba(255,255,255,0.045); font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.65; color: var(--text-2); white-space: pre-wrap; word-break: break-word; min-height: 36px; }
.comment-block.empty { color: var(--faint); font-style: italic; }
.compact-empty { padding: 28px 20px; }
.empty-actions { display: flex; justify-content: center; gap: 8px; margin-top: 8px; }

@media (max-width: 1100px) {
  .patient-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .patient-grid { grid-template-columns: 1fr; }
}
</style>
