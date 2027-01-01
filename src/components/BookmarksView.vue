<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps({
  state: { type: Object, required: true },
})

const doc = ref({ folders: [], bookmarks: [] })
const loading = ref(true)
const message = ref('')
const messageFailed = ref(false)
const keyword = ref('')
const activeFolder = ref('all')
const formOpen = ref(false)
const editingId = ref(null)
const form = ref({ title: '', url: '', folderId: '', iconType: 'text', icon: '🔖', color: '#5aa2ff' })
const formError = ref('')
const saving = ref(false)
const newFolderName = ref('')
const editingFolderId = ref('')
const folderDraft = ref('')
const confirmDeleteId = ref('')
const dragId = ref('')

const connection = computed(() => props.state.connection || {})
const folders = computed(() => doc.value.folders || [])
const allBookmarks = computed(() => doc.value.bookmarks || [])
const folderMap = computed(() => Object.fromEntries(folders.value.map(folder => [folder.id, folder.name])))
const activeFolderName = computed(() => {
  if (activeFolder.value === 'all') return '全部书签'
  if (activeFolder.value === 'none') return '未分类'
  return folderMap.value[activeFolder.value] || '全部书签'
})

const filteredBookmarks = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  return allBookmarks.value.filter((bookmark) => {
    if (activeFolder.value === 'none' && bookmark.folderId) return false
    if (activeFolder.value !== 'all' && activeFolder.value !== 'none' && bookmark.folderId !== activeFolder.value) return false
    if (!query) return true
    return [bookmark.title, bookmark.url, folderMap.value[bookmark.folderId] || '']
      .some(value => String(value || '').toLowerCase().includes(query))
  })
})

function normalizeUrlInput(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.href
  }
  catch {
    try {
      const url = new URL(`https://${raw}`)
      return url.href
    }
    catch {
      return ''
    }
  }
}

function setMessage(text, failed = false) {
  message.value = text
  messageFailed.value = failed
}

async function loadBookmarks() {
  loading.value = true
  try {
    const data = await window.tarou?.getBookmarks()
    if (data && typeof data === 'object') {
      doc.value = {
        folders: Array.isArray(data.folders) ? data.folders : [],
        bookmarks: Array.isArray(data.bookmarks) ? data.bookmarks : [],
      }
    }
  }
  catch (error) {
    setMessage(`读取书签失败：${error?.message || error}`, true)
  }
  finally {
    loading.value = false
  }
}

watch(() => props.state.bookmarks, (value) => {
  if (!value || typeof value !== 'object') return
  doc.value = {
    folders: Array.isArray(value.folders) ? value.folders : [],
    bookmarks: Array.isArray(value.bookmarks) ? value.bookmarks : [],
  }
}, { deep: true })

async function persist(next, successText = '书签已保存') {
  try {
    const result = await window.tarou?.saveBookmarks(next)
    if (!result?.ok) {
      setMessage(result?.error || '保存书签失败', true)
      return false
    }
    doc.value = result.bookmarks
    setMessage(successText)
    return true
  }
  catch (error) {
    setMessage(`保存书签失败：${error?.message || error}`, true)
    return false
  }
}

function openCreate() {
  editingId.value = null
  form.value = {
    title: '',
    url: '',
    folderId: activeFolder.value !== 'all' && activeFolder.value !== 'none' ? activeFolder.value : (folders.value[0]?.id || ''),
    iconType: 'text',
    icon: '🔖',
    color: '#5aa2ff',
  }
  formError.value = ''
  formOpen.value = true
}

function openCreateFromCurrent() {
  if (!connection.value.url) {
    setMessage('当前还没有加载游戏页面', true)
    return
  }
  editingId.value = null
  form.value = {
    title: connection.value.title || '游戏页面',
    url: connection.value.url,
    folderId: activeFolder.value !== 'all' && activeFolder.value !== 'none' ? activeFolder.value : (folders.value[0]?.id || ''),
    iconType: 'text',
    icon: '🔖',
    color: '#5aa2ff',
  }
  formError.value = ''
  formOpen.value = true
}

function openEdit(bookmark) {
  editingId.value = bookmark.id
  form.value = {
    title: bookmark.title || '',
    url: bookmark.url || '',
    folderId: bookmark.folderId || '',
    iconType: bookmark.iconType || 'text',
    icon: bookmark.icon || '',
    color: bookmark.color || '#5aa2ff',
  }
  formError.value = ''
  formOpen.value = true
}

function closeForm() {
  formOpen.value = false
  formError.value = ''
  editingId.value = null
}

async function saveForm() {
  if (saving.value) return
  formError.value = ''
  const url = normalizeUrlInput(form.value.url)
  if (!url) {
    formError.value = '请输入有效的 http / https 网址'
    return
  }
  const title = form.value.title.trim() || (() => {
    try { return new URL(url).hostname } catch { return url }
  })()
  const folderId = folders.value.some(folder => folder.id === form.value.folderId) ? form.value.folderId : ''
  const payload = {
    title,
    url,
    folderId,
    iconType: ['text', 'image', 'default'].includes(form.value.iconType) ? form.value.iconType : 'default',
    icon: form.value.icon.trim(),
    color: /^#[0-9a-f]{3,8}$/i.test(form.value.color) ? form.value.color : '#5aa2ff',
  }
  const bookmarks = [...allBookmarks.value]
  if (editingId.value) {
    const index = bookmarks.findIndex(item => item.id === editingId.value)
    if (index >= 0)
      bookmarks[index] = { ...bookmarks[index], ...payload }
  }
  else {
    bookmarks.push({
      id: `bm-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      ...payload,
      createdAt: Date.now(),
    })
  }
  saving.value = true
  const ok = await persist({ ...doc.value, bookmarks }, editingId.value ? '已更新书签' : '已添加书签')
  saving.value = false
  if (ok) closeForm()
}

async function removeBookmark(id) {
  const next = { ...doc.value, bookmarks: allBookmarks.value.filter(item => item.id !== id) }
  confirmDeleteId.value = ''
  await persist(next, '已删除书签')
}

async function moveBookmark(id, direction) {
  const list = [...allBookmarks.value]
  const visible = filteredBookmarks.value.map(item => item.id)
  const visibleIndex = visible.indexOf(id)
  const neighborId = visible[visibleIndex + direction]
  if (!neighborId) return
  const from = list.findIndex(item => item.id === id)
  const to = list.findIndex(item => item.id === neighborId)
  if (from < 0 || to < 0) return
  const [item] = list.splice(from, 1)
  list.splice(to, 0, item)
  await persist({ ...doc.value, bookmarks: list }, '已调整书签顺序')
}

function onDragStart(bookmark, event) {
  dragId.value = bookmark.id
  try { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', bookmark.id) } catch {}
}

async function onDrop(targetBookmark, event) {
  event.preventDefault()
  const sourceId = dragId.value
  dragId.value = ''
  if (!sourceId || sourceId === targetBookmark.id) return
  const list = [...allBookmarks.value]
  const from = list.findIndex(item => item.id === sourceId)
  const to = list.findIndex(item => item.id === targetBookmark.id)
  if (from < 0 || to < 0) return
  const [item] = list.splice(from, 1)
  list.splice(to, 0, item)
  await persist({ ...doc.value, bookmarks: list }, '已调整书签顺序')
}

async function openBookmark(bookmark, mode = 'active') {
  const result = await window.tarou?.openBookmark({
    url: bookmark.url,
    title: bookmark.title,
    mode,
    slot: Number(connection.value.activeSlot) === 1 ? 1 : 0,
  })
  if (!result?.ok) {
    setMessage(result?.error || '打开书签失败', true)
    return
  }
  if (result.mode === 'external')
    setMessage(`已在系统浏览器打开：${bookmark.title}`)
  else
    setMessage(mode === 'window' ? `已在新窗口打开：${bookmark.title}` : `已在当前窗格打开：${bookmark.title}`)
}

async function addFolder() {
  const name = newFolderName.value.trim()
  if (!name) {
    setMessage('请输入文件夹名称', true)
    return
  }
  if (folders.value.some(folder => folder.name === name)) {
    setMessage('已存在同名文件夹', true)
    return
  }
  const next = {
    ...doc.value,
    folders: [...folders.value, { id: `folder-${Date.now().toString(36)}`, name: name.slice(0, 40), createdAt: Date.now() }],
  }
  if (await persist(next, `已创建文件夹：${name}`))
    newFolderName.value = ''
}

function startRenameFolder(folder) {
  editingFolderId.value = folder.id
  folderDraft.value = folder.name
}

async function saveRenameFolder(folder) {
  const name = folderDraft.value.trim()
  if (!name) {
    setMessage('文件夹名称不能为空', true)
    return
  }
  const next = {
    ...doc.value,
    folders: folders.value.map(item => item.id === folder.id ? { ...item, name: name.slice(0, 40) } : item),
  }
  if (await persist(next, '已重命名文件夹')) {
    editingFolderId.value = ''
    folderDraft.value = ''
  }
}

async function removeFolder(folder) {
  const affected = allBookmarks.value.filter(item => item.folderId === folder.id)
  const next = {
    folders: folders.value.filter(item => item.id !== folder.id),
    bookmarks: allBookmarks.value.filter(item => item.folderId !== folder.id),
  }
  if (await persist(next, `已删除文件夹及其中的 ${affected.length} 个书签`)) {
    if (activeFolder.value === folder.id)
      activeFolder.value = 'all'
  }
}

function folderCount(folderId) {
  if (folderId === 'all') return allBookmarks.value.length
  if (folderId === 'none') return allBookmarks.value.filter(item => !item.folderId).length
  return allBookmarks.value.filter(item => item.folderId === folderId).length
}

function iconColor(bookmark) {
  return bookmark.color || '#5aa2ff'
}

onMounted(loadBookmarks)
</script>

<template>
  <div class="view bookmarks-view">
    <header class="view-header">
      <div>
        <div class="eyebrow">BOOKMARKS</div>
        <h1>书签管理</h1>
        <p>收藏常用游戏页面与链接，支持文件夹、自定义图标、排序、在当前游戏窗格或独立窗口打开。</p>
      </div>
      <div class="header-actions">
        <span class="heading-badge">{{ allBookmarks.length }} 个书签 · {{ folders.length }} 个文件夹</span>
        <button class="btn ghost" @click="loadBookmarks"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <div class="bm-toolbar card">
      <div class="bm-toolbar-actions">
        <button class="btn primary" :disabled="!connection.url" @click="openCreateFromCurrent"><AppIcon name="bookmark" :size="14" /> 收藏当前页</button>
        <button class="btn" @click="openCreate"><AppIcon name="plus" :size="14" /> 新建书签</button>
      </div>
      <div class="bm-search">
        <AppIcon name="search" :size="14" />
        <input v-model="keyword" placeholder="搜索标题、网址或文件夹">
      </div>
    </div>

    <div v-if="message" class="bm-message" :class="{ failed: messageFailed }">
      <AppIcon :name="messageFailed ? 'info' : 'check'" :size="14" /> {{ message }}
    </div>

    <div v-if="formOpen" class="card bm-form">
      <div class="card-heading">
        <div>
          <h3>{{ editingId ? '编辑书签' : '新建书签' }}</h3>
          <p>图标可使用文字 / Emoji，或填写远程图片地址；网址支持 http / https。</p>
        </div>
        <button class="btn compact" @click="closeForm"><AppIcon name="close" :size="13" /> 关闭</button>
      </div>
      <div class="bm-form-grid">
        <label class="bm-field">
          <span>标题</span>
          <input v-model="form.title" placeholder="例如：我的主页">
        </label>
        <label class="bm-field bm-field-wide">
          <span>网址</span>
          <input v-model="form.url" placeholder="https://game.granbluefantasy.jp/#mypage">
        </label>
        <label class="bm-field">
          <span>所属文件夹</span>
          <select v-model="form.folderId">
            <option value="">未分类</option>
            <option v-for="folder in folders" :key="folder.id" :value="folder.id">{{ folder.name }}</option>
          </select>
        </label>
        <label class="bm-field">
          <span>图标类型</span>
          <select v-model="form.iconType">
            <option value="text">文字 / Emoji</option>
            <option value="image">图片地址</option>
            <option value="default">默认图标</option>
          </select>
        </label>
        <label v-if="form.iconType !== 'default'" class="bm-field">
          <span>{{ form.iconType === 'image' ? '图片地址' : '文字 / Emoji' }}</span>
          <input v-model="form.icon" :placeholder="form.iconType === 'image' ? 'https://...' : '🔖'">
        </label>
        <label v-if="form.iconType === 'text'" class="bm-field">
          <span>图标颜色</span>
          <input v-model="form.color" type="color">
        </label>
      </div>
      <div v-if="formError" class="storage-error">{{ formError }}</div>
      <div class="button-row">
        <button class="btn primary" :disabled="saving" @click="saveForm"><AppIcon name="check" :size="14" /> {{ saving ? '保存中…' : '保存书签' }}</button>
        <button class="btn" @click="closeForm">取消</button>
      </div>
    </div>

    <div class="bm-layout">
      <aside class="card bm-folders">
        <div class="bm-folder-heading">
          <h3>文件夹</h3>
        </div>
        <button class="bm-folder-item" :class="{ active: activeFolder === 'all' }" @click="activeFolder = 'all'">
          <span><AppIcon name="bookmark" :size="14" /> 全部书签</span>
          <em>{{ folderCount('all') }}</em>
        </button>
        <button class="bm-folder-item" :class="{ active: activeFolder === 'none' }" @click="activeFolder = 'none'">
          <span><AppIcon name="package" :size="14" /> 未分类</span>
          <em>{{ folderCount('none') }}</em>
        </button>
        <div v-for="folder in folders" :key="folder.id" class="bm-folder-row">
          <template v-if="editingFolderId === folder.id">
            <input v-model="folderDraft" class="bm-folder-input" @keyup.enter="saveRenameFolder(folder)" @keyup.esc="editingFolderId = ''">
            <button class="bm-folder-mini" title="保存" @click="saveRenameFolder(folder)"><AppIcon name="check" :size="12" /></button>
            <button class="bm-folder-mini" title="取消" @click="editingFolderId = ''"><AppIcon name="close" :size="12" /></button>
          </template>
          <template v-else>
            <button class="bm-folder-item" :class="{ active: activeFolder === folder.id }" @click="activeFolder = folder.id">
              <span>{{ folder.name }}</span>
              <em>{{ folderCount(folder.id) }}</em>
            </button>
            <button class="bm-folder-mini" title="重命名" @click="startRenameFolder(folder)"><AppIcon name="edit" :size="12" /></button>
            <button class="bm-folder-mini danger" title="删除文件夹及其书签" @click="removeFolder(folder)"><AppIcon name="trash" :size="12" /></button>
          </template>
        </div>
        <div class="bm-folder-add">
          <input v-model="newFolderName" placeholder="新文件夹名称" @keyup.enter="addFolder">
          <button class="btn compact" @click="addFolder"><AppIcon name="plus" :size="12" /> 添加</button>
        </div>
      </aside>

      <section class="bm-list">
        <div class="bm-list-head">
          <div>
            <h3>{{ activeFolderName }}</h3>
            <p>{{ filteredBookmarks.length }} 个书签，拖动卡片可调整顺序</p>
          </div>
        </div>
        <div v-if="loading" class="empty-mini">正在读取书签…</div>
        <div v-else-if="!filteredBookmarks.length" class="empty-mini">
          <AppIcon name="bookmark" :size="24" />
          <span>当前文件夹还没有书签，点击「收藏当前页」或「新建书签」添加</span>
        </div>
        <div v-else class="bm-grid">
          <article
            v-for="(bookmark, index) in filteredBookmarks"
            :key="bookmark.id"
            class="card bm-card"
            draggable="true"
            @dragstart="onDragStart(bookmark, $event)"
            @dragover.prevent
            @drop="onDrop(bookmark, $event)"
          >
            <div class="bm-card-main">
              <span class="bm-icon" :style="{ color: iconColor(bookmark), borderColor: `${iconColor(bookmark)}55` }">
                <img v-if="bookmark.iconType === 'image' && bookmark.icon" :src="bookmark.icon" alt="" @error="$event.target.style.display = 'none'">
                <template v-else-if="bookmark.iconType === 'text' && bookmark.icon">{{ bookmark.icon }}</template>
                <AppIcon v-else name="bookmark" :size="18" />
              </span>
              <div class="bm-card-text">
                <strong :title="bookmark.title">{{ bookmark.title }}</strong>
                <span class="bm-url" :title="bookmark.url">{{ bookmark.url }}</span>
                <span class="bm-folder-tag">{{ folderMap[bookmark.folderId] || '未分类' }}</span>
              </div>
            </div>
            <div class="bm-card-actions">
              <button class="btn compact primary" @click="openBookmark(bookmark, 'active')"><AppIcon name="external" :size="12" /> 当前窗格</button>
              <button class="btn compact" @click="openBookmark(bookmark, 'window')"><AppIcon name="layers" :size="12" /> 新窗口</button>
              <button class="btn compact" title="编辑" @click="openEdit(bookmark)"><AppIcon name="edit" :size="12" /></button>
              <button class="btn compact" title="上移" :disabled="index === 0" @click="moveBookmark(bookmark.id, -1)"><AppIcon name="back" :size="12" /></button>
              <button class="btn compact" title="下移" :disabled="index === filteredBookmarks.length - 1" @click="moveBookmark(bookmark.id, 1)"><AppIcon name="forward" :size="12" /></button>
              <template v-if="confirmDeleteId === bookmark.id">
                <button class="btn compact danger" @click="removeBookmark(bookmark.id)">确认删除</button>
                <button class="btn compact" @click="confirmDeleteId = ''">取消</button>
              </template>
              <button v-else class="btn compact danger-ghost" title="删除" @click="confirmDeleteId = bookmark.id"><AppIcon name="trash" :size="12" /></button>
            </div>
          </article>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.bookmarks-view { container-type: inline-size; }
.bm-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 14px; margin-bottom: 12px; }
.bm-toolbar-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.bm-search { display: flex; align-items: center; gap: 7px; min-width: 220px; flex: 1; max-width: 340px; height: 32px; padding: 0 10px; border-radius: 9px; background: rgba(0,0,0,0.2); border: 1px solid rgba(255,255,255,0.07); color: var(--faint); }
.bm-search input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--text); font-size: calc(11.5px * var(--ui-font-scale)); }
.bm-message { display: flex; align-items: center; gap: 6px; font-size: calc(11.5px * var(--ui-font-scale)); color: #96e6b8; margin-bottom: 10px; }
.bm-message.failed { color: #ff9c9c; }
.bm-form { margin-bottom: 12px; }
.bm-form-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 10px; }
.bm-field { display: flex; flex-direction: column; gap: 5px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); min-width: 0; }
.bm-field-wide { grid-column: span 2; }
.bm-field input, .bm-field select { width: 100%; height: 32px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); background: rgba(0,0,0,0.18); color: var(--text); font-size: calc(11px * var(--ui-font-scale)); padding: 0 9px; outline: none; }
.bm-field input[type="color"] { padding: 3px; }
.bm-field input:focus, .bm-field select:focus { border-color: rgba(90,162,255,0.45); }
.bm-layout { display: grid; grid-template-columns: minmax(160px, 210px) minmax(0, 1fr); gap: 12px; align-items: stretch; }
.bm-folders { padding: 12px; display: flex; flex-direction: column; gap: 5px; position: sticky; top: 0; }
.bm-folder-heading h3 { margin: 0 0 4px; font-size: calc(12px * var(--ui-font-scale)); color: var(--text); }
.bm-folder-row { display: flex; align-items: center; gap: 3px; }
.bm-folder-item { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 6px; height: 30px; padding: 0 8px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--muted); font-size: calc(11px * var(--ui-font-scale)); cursor: pointer; text-align: left; }
.bm-folder-item span { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bm-folder-item em { font-style: normal; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.bm-folder-item:hover { background: rgba(255,255,255,0.04); color: var(--text-2); }
.bm-folder-item.active { background: rgba(90,162,255,0.12); border-color: rgba(90,162,255,0.25); color: #cfe5ff; }
.bm-folder-mini { width: 24px; height: 24px; flex: none; border: none; border-radius: 6px; background: transparent; color: var(--faint); cursor: pointer; display: grid; place-items: center; padding: 0; }
.bm-folder-mini:hover { background: rgba(255,255,255,0.07); color: var(--text); }
.bm-folder-mini.danger:hover { color: #ff9c9c; }
.bm-folder-input { flex: 1; min-width: 0; height: 26px; border-radius: 6px; border: 1px solid rgba(90,162,255,0.4); background: rgba(0,0,0,0.2); color: var(--text); font-size: calc(11px * var(--ui-font-scale)); padding: 0 7px; outline: none; }
.bm-folder-add { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; margin-top: 4px; border-top: 1px solid var(--border); }
.bm-folder-add input { height: 29px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.08); background: rgba(0,0,0,0.18); color: var(--text); font-size: calc(11px * var(--ui-font-scale)); padding: 0 8px; outline: none; }
.bm-list-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.bm-list-head h3 { margin: 0; font-size: calc(13px * var(--ui-font-scale)); color: var(--text); }
.bm-list-head p { margin: 3px 0 0; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--faint); }
.bm-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 10px; align-items: stretch; }
.bm-card { min-width: 0; padding: 12px; display: flex; flex-direction: column; gap: 10px; cursor: grab; }
.bm-card:active { cursor: grabbing; }
.bm-card-main { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.bm-icon { width: 38px; height: 38px; flex: none; border-radius: 10px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.04); display: grid; place-items: center; font-size: calc(18px * var(--ui-font-scale)); overflow: hidden; }
.bm-icon img { width: 100%; height: 100%; object-fit: cover; }
.bm-card-text { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.bm-card-text strong { font-size: calc(12.5px * var(--ui-font-scale)); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bm-url { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bm-folder-tag { align-self: flex-start; font-size: calc(9.5px * var(--ui-font-scale)); padding: 1px 6px; border-radius: 4px; background: rgba(255,255,255,0.05); color: var(--muted); }
.bm-card-actions { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.btn.compact { height: 26px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 8px; }
.btn.danger-ghost { color: #ff9c9c; border-color: rgba(255,107,107,0.22); background: rgba(255,107,107,0.06); }
.btn.danger { color: #fff; background: linear-gradient(180deg, #e25555, #c94141); border-color: rgba(255,140,140,0.3); }
.storage-error { margin: 0 0 8px; font-size: calc(11px * var(--ui-font-scale)); color: #ff9c9c; }
@container (max-width: 760px) {
  .bm-layout { grid-template-columns: 1fr; }
  .bm-folders { position: static; }
  .bm-grid { grid-template-columns: 1fr; }
  .bm-form-grid { grid-template-columns: 1fr; }
  .bm-field-wide { grid-column: auto; }
  .bm-search { max-width: none; }
}
</style>
