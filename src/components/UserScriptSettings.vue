<script setup>
import { onMounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'

const scripts = ref([])
const loading = ref(true)
const errorMessage = ref('')
const message = ref('')
const messageFailed = ref(false)
const busyId = ref('')

const editorOpen = ref(false)
const editor = ref({ id: null, name: '', source: 'code', sourceUrl: '', code: '' })
const editorError = ref('')
const editorBusy = ref('')
const editorMetadata = ref(null)
const downloadedUrl = ref('')

const sourceOptions = [
  { value: 'code', label: '粘贴代码' },
  { value: 'url', label: '脚本地址' },
]

function setMessage(text, failed = false) {
  message.value = text
  messageFailed.value = failed
}

async function load() {
  loading.value = true
  errorMessage.value = ''
  try {
    const result = await window.tarou?.listUserScripts()
    if (!result?.ok)
      throw new Error(result?.error || '读取脚本列表失败')
    scripts.value = result.scripts || []
  }
  catch (error) {
    errorMessage.value = String(error?.message || error)
  }
  finally {
    loading.value = false
  }
}

function openCreate() {
  editor.value = { id: null, name: '', source: 'code', sourceUrl: '', code: '' }
  editorMetadata.value = null
  downloadedUrl.value = ''
  editorError.value = ''
  editorOpen.value = true
}

function openEdit(script) {
  editor.value = {
    id: script.id,
    name: script.name || '',
    source: script.source || 'code',
    sourceUrl: script.sourceUrl || '',
    code: script.code || '',
  }
  editorMetadata.value = script.metadata || null
  downloadedUrl.value = script.source === 'url' ? script.sourceUrl || '' : ''
  editorError.value = ''
  editorOpen.value = true
}

function closeEditor() {
  if (editorBusy.value)
    return
  editorOpen.value = false
  editorError.value = ''
}

async function downloadScript() {
  if (editorBusy.value)
    return
  editorError.value = ''
  editorBusy.value = 'download'
  try {
    const result = await window.tarou?.downloadUserScript(editor.value.sourceUrl.trim())
    if (!result?.ok) {
      editorError.value = result?.error || '下载脚本失败'
      return
    }
    editor.value.code = result.code
    if (!editor.value.name.trim())
      editor.value.name = result.name || result.metadata?.name || ''
    editor.value.sourceUrl = result.sourceUrl || editor.value.sourceUrl
    editorMetadata.value = result.metadata
    downloadedUrl.value = result.sourceUrl || editor.value.sourceUrl.trim()
    setMessage('脚本已下载，请检查后保存')
  }
  catch (error) {
    editorError.value = String(error?.message || error)
  }
  finally {
    editorBusy.value = ''
  }
}

async function saveScript() {
  if (editorBusy.value)
    return
  editorError.value = ''
  try {
    if (editor.value.source === 'url' && editor.value.sourceUrl.trim() !== downloadedUrl.value)
      throw new Error('请先下载并查看当前地址的脚本')
    editorBusy.value = 'save'
    const result = await window.tarou?.saveUserScript({
      id: editor.value.id || undefined,
      name: editor.value.name,
      source: editor.value.source,
      sourceUrl: editor.value.source === 'url' ? editor.value.sourceUrl.trim() : '',
      code: editor.value.code,
    })
    if (!result?.ok) {
      editorError.value = result?.error || '保存脚本失败'
      return
    }
    scripts.value = result.scripts || []
    editorOpen.value = false
    setMessage(editor.value.id ? '脚本已保存，游戏页面已刷新' : '脚本已添加并启用，游戏页面已刷新')
  }
  catch (error) {
    editorError.value = String(error?.message || error)
  }
  finally {
    editorBusy.value = ''
  }
}

async function toggleScript(script) {
  if (busyId.value)
    return
  busyId.value = script.id
  errorMessage.value = ''
  try {
    const result = await window.tarou?.setUserScriptEnabled(script.id, !script.enabled)
    if (!result?.ok)
      throw new Error(result?.error || '切换脚本状态失败')
    scripts.value = result.scripts || []
    setMessage(script.enabled ? `已停用「${script.name}」，游戏页面已刷新` : `已启用「${script.name}」，游戏页面已刷新`)
  }
  catch (error) {
    setMessage(String(error?.message || error), true)
  }
  finally {
    busyId.value = ''
  }
}

async function updateScript(script) {
  if (busyId.value)
    return
  busyId.value = script.id
  errorMessage.value = ''
  try {
    const result = await window.tarou?.updateUserScript(script.id)
    if (!result?.ok)
      throw new Error(result?.error || '更新脚本失败')
    scripts.value = result.scripts || []
    setMessage(`已更新「${script.name}」，游戏页面已刷新`)
  }
  catch (error) {
    setMessage(String(error?.message || error), true)
  }
  finally {
    busyId.value = ''
  }
}

async function removeScript(script) {
  if (busyId.value)
    return
  if (!window.confirm(`确定删除脚本「${script.name}」？`))
    return
  busyId.value = script.id
  errorMessage.value = ''
  try {
    const result = await window.tarou?.removeUserScript(script.id)
    if (!result?.ok)
      throw new Error(result?.error || '删除脚本失败')
    scripts.value = result.scripts || []
    setMessage(`已删除「${script.name}」，游戏页面已刷新`)
  }
  catch (error) {
    setMessage(String(error?.message || error), true)
  }
  finally {
    busyId.value = ''
  }
}

onMounted(load)
</script>

<template>
  <section class="card settings-card userscript-card">
    <div class="card-heading">
      <div>
        <h3>用户脚本</h3>
        <p>按 @match / @run-at 注入游戏页面，支持 unsafeWindow、GM_addStyle、GM_xmlhttpRequest、GM_getValue / GM_setValue / GM_deleteValue / GM_listValues、GM_registerMenuCommand / GM_unregisterMenuCommand 与 GM_notification；修改后自动刷新游戏页面。</p>
      </div>
      <span class="heading-badge">{{ scripts.length }} 个脚本</span>
    </div>

    <div class="us-toolbar">
      <span class="us-note">脚本保存在本地 SQLite <code>userScripts</code>，脚本存储值保存在 <code>userscriptValues</code>；GM 菜单命令可在游戏页面右键菜单的「用户脚本菜单」中触发。</span>
      <button class="btn primary" :disabled="Boolean(busyId)" @click="openCreate"><AppIcon name="plus" :size="14" /> 添加脚本</button>
    </div>

    <div v-if="errorMessage" class="us-error">{{ errorMessage }}</div>
    <div v-if="message" class="us-message" :class="{ failed: messageFailed }"><AppIcon :name="messageFailed ? 'info' : 'check'" :size="13" /> {{ message }}</div>

    <div v-if="editorOpen" class="us-editor">
      <div class="us-editor-head">
        <strong>{{ editor.id ? '编辑脚本' : '添加脚本' }}</strong>
        <button class="us-close" title="关闭" @click="closeEditor">×</button>
      </div>
      <div class="us-source-tabs">
        <button
          v-for="option in sourceOptions" :key="option.value"
          class="us-source-btn" :class="{ active: editor.source === option.value }"
          :disabled="Boolean(editorBusy)" @click="editor.source = option.value"
        >{{ option.label }}</button>
      </div>
      <div v-if="editor.source === 'url'" class="us-url-row">
        <input v-model="editor.sourceUrl" class="us-input" placeholder="https://example.com/script.user.js" :disabled="Boolean(editorBusy)">
        <button class="btn" :disabled="Boolean(editorBusy)" @click="downloadScript">{{ editorBusy === 'download' ? '下载中…' : '下载查看' }}</button>
      </div>
      <label class="us-field">
        <span>脚本名称</span>
        <input v-model="editor.name" class="us-input" maxlength="160" placeholder="可留空，自动读取 @name" :disabled="Boolean(editorBusy)">
      </label>
      <div v-if="editorMetadata" class="us-meta-preview">
        <span class="us-meta-name">{{ editorMetadata.name || editor.name || '自定义脚本' }}</span>
        <span v-if="editorMetadata.version" class="us-chip">v{{ editorMetadata.version }}</span>
        <span class="us-chip">@{{ editorMetadata.runAt }}</span>
        <span class="us-chip">{{ editorMetadata.matches?.length || 0 }} 条匹配</span>
        <span v-if="editorMetadata.grants?.length" class="us-chip">GM: {{ editorMetadata.grants.join(' / ') }}</span>
      </div>
      <label class="us-field">
        <span>脚本代码</span>
        <textarea v-model="editor.code" class="us-textarea" rows="10" placeholder="粘贴完整的用户脚本或 JavaScript 代码" :disabled="Boolean(editorBusy)" />
      </label>
      <div v-if="editorError" class="us-error">{{ editorError }}</div>
      <div class="us-editor-actions">
        <button class="btn" :disabled="Boolean(editorBusy)" @click="closeEditor">取消</button>
        <button class="btn primary" :disabled="Boolean(editorBusy)" @click="saveScript">{{ editor.id ? '保存修改' : '添加并启用' }}</button>
      </div>
    </div>

    <div v-if="loading" class="empty-mini small">正在读取用户脚本…</div>
    <div v-else-if="!scripts.length" class="empty-mini small">还没有添加用户脚本，点击「添加脚本」使用脚本地址或粘贴代码。</div>
    <div v-else class="us-list">
      <div v-for="script in scripts" :key="script.id" class="us-item" :class="{ disabled: !script.enabled }">
        <div class="us-item-head">
          <div class="us-item-title">
            <strong>{{ script.name }}</strong>
            <span v-if="script.metadata?.version" class="us-version">v{{ script.metadata.version }}</span>
          </div>
          <button class="us-switch" :class="{ active: script.enabled }" :disabled="busyId === script.id" :title="script.enabled ? '点击停用' : '点击启用'" @click="toggleScript(script)"><span /></button>
        </div>
        <p v-if="script.metadata?.description" class="us-desc">{{ script.metadata.description }}</p>
        <div class="us-chips">
          <span class="us-chip">{{ script.metadata?.runAt || 'document-idle' }}</span>
          <span class="us-chip">{{ script.metadata?.matches?.length || 0 }} 条匹配</span>
          <span v-if="script.metadata?.grants?.length" class="us-chip">GM: {{ script.metadata.grants.join(' / ') }}</span>
          <span v-if="script.source === 'url'" class="us-chip url" :title="script.sourceUrl">{{ script.sourceUrl }}</span>
          <span v-else class="us-chip">本地代码</span>
        </div>
        <div class="us-item-actions">
          <button class="btn compact" :disabled="Boolean(busyId)" @click="openEdit(script)"><AppIcon name="edit" :size="12" /> 编辑</button>
          <button v-if="script.source === 'url'" class="btn compact" :disabled="Boolean(busyId)" @click="updateScript(script)"><AppIcon name="reload" :size="12" /> {{ busyId === script.id ? '更新中…' : '更新' }}</button>
          <button class="btn compact danger-ghost" :disabled="Boolean(busyId)" @click="removeScript(script)"><AppIcon name="trash" :size="12" /> 删除</button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.userscript-card { grid-column: span 2; }
.us-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.us-note { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--faint); }
.us-error { padding: 8px 10px; border-radius: 8px; background: rgba(255,107,107,0.09); border: 1px solid rgba(255,107,107,0.16); color: #ff9c9c; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.55; word-break: break-word; }
.us-message { display: flex; align-items: center; gap: 6px; font-size: calc(10.5px * var(--ui-font-scale)); color: #96e6b8; }
.us-message.failed { color: #ff9c9c; }
.us-editor { display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 10px; background: rgba(90,162,255,0.045); border: 1px solid rgba(90,162,255,0.16); }
.us-editor-head { display: flex; align-items: center; justify-content: space-between; font-size: calc(12px * var(--ui-font-scale)); color: var(--text); }
.us-close { width: 24px; height: 24px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.07); background: transparent; color: var(--muted); cursor: pointer; font-size: calc(15px * var(--ui-font-scale)); line-height: 1; }
.us-close:hover { background: rgba(255,255,255,0.06); color: var(--text); }
.us-source-tabs { display: flex; gap: 5px; }
.us-source-btn { height: 27px; padding: 0 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.07); background: transparent; color: var(--muted); font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.us-source-btn.active { color: #cfe5ff; border-color: rgba(90,162,255,0.4); background: rgba(90,162,255,0.12); }
.us-url-row { display: flex; gap: 7px; align-items: center; }
.us-field { display: flex; flex-direction: column; gap: 5px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.us-input, .us-textarea { width: 100%; box-sizing: border-box; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); background: rgba(0,0,0,0.18); color: var(--text); font-family: inherit; font-size: calc(11px * var(--ui-font-scale)); padding: 7px 9px; outline: none; }
.us-input { height: 31px; }
.us-textarea { resize: vertical; font-family: var(--mono); font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.55; min-height: 160px; }
.us-input:focus, .us-textarea:focus { border-color: rgba(90,162,255,0.45); }
.us-input:disabled, .us-textarea:disabled { opacity: 0.55; }
.us-url-row .us-input { flex: 1; }
.us-meta-preview { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: calc(10.5px * var(--ui-font-scale)); }
.us-meta-name { color: var(--text-2); font-weight: 600; margin-right: 2px; }
.us-chip { font-size: calc(9px * var(--ui-font-scale)); padding: 2px 6px; border-radius: 5px; background: rgba(255,255,255,0.06); color: var(--muted); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.us-chip.url { font-family: var(--mono); max-width: 300px; }
.us-editor-actions { display: flex; justify-content: flex-end; gap: 7px; }
.us-list { display: flex; flex-direction: column; gap: 8px; }
.us-item { display: flex; flex-direction: column; gap: 7px; padding: 10px 11px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.05); }
.us-item.disabled { opacity: 0.62; }
.us-item-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.us-item-title { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.us-item-title strong { font-size: calc(12px * var(--ui-font-scale)); font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.us-version { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); flex: none; }
.us-switch { width: 34px; height: 19px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.06); padding: 2px; cursor: pointer; display: flex; align-items: center; transition: background 0.15s; flex: none; }
.us-switch span { width: 13px; height: 13px; border-radius: 50%; background: #8b98ac; display: block; transition: transform 0.15s, background 0.15s; }
.us-switch.active { background: rgba(90,162,255,0.35); border-color: rgba(90,162,255,0.5); justify-content: flex-end; }
.us-switch.active span { background: #dbeaff; }
.us-desc { margin: 0; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.55; color: var(--muted); }
.us-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.us-item-actions { display: flex; justify-content: flex-end; gap: 6px; }
.btn.compact { height: 25px; font-size: calc(10px * var(--ui-font-scale)); padding: 0 8px; gap: 4px; }
.btn.danger-ghost { color: #ff9c9c; border-color: rgba(255,107,107,0.22); background: rgba(255,107,107,0.06); }
.btn.danger-ghost:hover:not(:disabled) { background: rgba(255,107,107,0.12); color: #ffb3b3; }
code { font-family: var(--mono); font-size: calc(10px * var(--ui-font-scale)); background: rgba(255,255,255,0.07); padding: 1px 4px; border-radius: 4px; color: #d7e4f5; }

@media (max-width: 1000px) {
  .userscript-card { grid-column: auto; }
}
</style>
