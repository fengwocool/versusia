<script setup>
import { computed, onMounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps({
  state: { type: Object, required: true },
})

const data = ref({ activeId: 'default', defaultId: 'default', profiles: [] })
const loading = ref(true)
const busy = ref('')
const message = ref('')
const messageFailed = ref(false)
const newName = ref('')
const renamingId = ref('')
const renameDraft = ref('')
const confirmDeleteId = ref('')

const currentProfile = computed(() => props.state.profile || { id: 'default', name: '默认配置', partition: 'persist:versusia-game' })
const profiles = computed(() => data.value.profiles || [])

function setMessage(text, failed = false) {
  message.value = text
  messageFailed.value = failed
}

async function loadProfiles() {
  loading.value = true
  try {
    const result = await window.tarou?.listProfiles()
    if (result?.ok)
      data.value = { activeId: result.activeId, defaultId: result.defaultId, profiles: result.profiles || [] }
    else
      setMessage(result?.error || '读取账户配置失败', true)
  }
  catch (error) {
    setMessage(`读取账户配置失败：${error?.message || error}`, true)
  }
  finally {
    loading.value = false
  }
}

function applyResult(result, successText) {
  if (!result?.ok) {
    setMessage(result?.error || '操作失败', true)
    return false
  }
  if (result.profiles)
    data.value = { activeId: result.activeId, defaultId: result.defaultId, profiles: result.profiles }
  setMessage(successText)
  return true
}

async function createProfile() {
  const name = newName.value.trim()
  if (!name) {
    setMessage('请输入配置名称', true)
    return
  }
  busy.value = 'create'
  try {
    const result = await window.tarou?.createProfile(name)
    if (applyResult(result, `已创建配置：${name}，点击「启动」即可登录该账号`))
      newName.value = ''
  }
  catch (error) {
    setMessage(`创建配置失败：${error?.message || error}`, true)
  }
  finally {
    busy.value = ''
  }
}

async function switchProfile(profile) {
  if (profile.isActive) return
  busy.value = `switch:${profile.id}`
  setMessage(`正在切换到「${profile.name}」，程序将自动重启…`)
  try {
    const result = await window.tarou?.switchProfile(profile.id)
    if (!result?.ok) {
      setMessage(result?.error || '切换配置失败', true)
      return
    }
    if (!result.restarting) {
      setMessage('已经是当前配置')
      await loadProfiles()
    }
  }
  catch (error) {
    setMessage(`切换配置失败：${error?.message || error}`, true)
  }
  finally {
    busy.value = ''
  }
}

async function setDefault(profile) {
  busy.value = `default:${profile.id}`
  try {
    const result = await window.tarou?.setDefaultProfile(profile.id)
    applyResult(result, `已设置「${profile.name}」为默认启动配置`)
  }
  catch (error) {
    setMessage(`设置默认配置失败：${error?.message || error}`, true)
  }
  finally {
    busy.value = ''
  }
}

function startRename(profile) {
  renamingId.value = profile.id
  renameDraft.value = profile.name
}

async function saveRename(profile) {
  const name = renameDraft.value.trim()
  if (!name) {
    setMessage('配置名称不能为空', true)
    return
  }
  busy.value = `rename:${profile.id}`
  try {
    const result = await window.tarou?.renameProfile({ id: profile.id, name })
    if (applyResult(result, `已重命名为「${name}」`)) {
      renamingId.value = ''
      renameDraft.value = ''
    }
  }
  catch (error) {
    setMessage(`重命名失败：${error?.message || error}`, true)
  }
  finally {
    busy.value = ''
  }
}

async function removeProfile(profile) {
  busy.value = `delete:${profile.id}`
  try {
    const result = await window.tarou?.deleteProfile(profile.id)
    confirmDeleteId.value = ''
    applyResult(result, `已删除配置：${profile.name}`)
  }
  catch (error) {
    setMessage(`删除配置失败：${error?.message || error}`, true)
  }
  finally {
    busy.value = ''
  }
}

async function moveProfile(profile, direction) {
  busy.value = `move:${profile.id}`
  try {
    const result = await window.tarou?.moveProfile({ id: profile.id, direction })
    applyResult(result, '已调整配置顺序')
  }
  catch (error) {
    setMessage(`调整顺序失败：${error?.message || error}`, true)
  }
  finally {
    busy.value = ''
  }
}

async function openFolder(profile) {
  busy.value = `folder:${profile.id}`
  try {
    const result = await window.tarou?.openProfileFolder(profile.id)
    if (!result?.ok) {
      setMessage(result?.error || '打开数据目录失败', true)
      return
    }
    setMessage(`已打开数据目录：${result.path}`)
  }
  catch (error) {
    setMessage(`打开数据目录失败：${error?.message || error}`, true)
  }
  finally {
    busy.value = ''
  }
}

async function createShortcut(profile) {
  busy.value = `shortcut:${profile.id}`
  try {
    const result = await window.tarou?.createProfileShortcut(profile.id)
    if (!result?.ok) {
      setMessage(result?.error || '创建桌面快捷方式失败', true)
      return
    }
    setMessage(`已创建桌面快捷方式：${result.path}`)
  }
  catch (error) {
    setMessage(`创建桌面快捷方式失败：${error?.message || error}`, true)
  }
  finally {
    busy.value = ''
  }
}

onMounted(loadProfiles)
</script>

<template>
  <div class="view profiles-view">
    <header class="view-header">
      <div>
        <div class="eyebrow">ACCOUNTS</div>
        <h1>账户配置</h1>
        <p>为不同游戏账号创建独立配置：登录 Cookies、设置、书签与本地数据互相隔离，游戏静态资源缓存共享。</p>
      </div>
      <div class="header-actions">
        <span class="heading-badge">当前：{{ currentProfile.name }}</span>
        <button class="btn ghost" @click="loadProfiles"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <div class="profile-current card">
      <div class="profile-current-icon"><AppIcon name="user" :size="20" /></div>
      <div class="profile-current-text">
        <strong>当前配置：{{ currentProfile.name }}</strong>
        <span>分区 <code>{{ currentProfile.partition }}</code> · 切换配置会自动重启程序并保留共享资源缓存</span>
      </div>
      <div class="profile-current-note">共享缓存：<code>{{ props.state.gameCache?.path || '用户数据目录/game-cache' }}</code></div>
    </div>

    <div class="profile-create card">
      <div class="profile-create-text">
        <strong>新建账户配置</strong>
        <span>新配置使用独立 Cookies 与数据库，不会复制当前登录状态；创建后点击「启动」并登录该账号。</span>
      </div>
      <div class="profile-create-form">
        <input v-model="newName" placeholder="输入配置名称，例如：小号 / 日服账号" @keyup.enter="createProfile">
        <button class="btn primary" :disabled="busy === 'create'" @click="createProfile"><AppIcon name="plus" :size="14" /> {{ busy === 'create' ? '创建中…' : '新建配置' }}</button>
      </div>
    </div>

    <div v-if="message" class="profile-message" :class="{ failed: messageFailed }">
      <AppIcon :name="messageFailed ? 'info' : 'check'" :size="14" /> {{ message }}
    </div>

    <div v-if="loading" class="empty-mini">正在读取账户配置…</div>
    <div v-else class="profile-list">
      <article v-for="(profile, index) in profiles" :key="profile.id" class="card profile-card" :class="{ active: profile.isActive }">
        <div class="profile-card-head">
          <div class="profile-avatar" :class="{ active: profile.isActive }">
            {{ (profile.name || '?').trim().slice(0, 1).toUpperCase() }}
          </div>
          <div class="profile-card-title">
            <template v-if="renamingId === profile.id">
              <input v-model="renameDraft" class="profile-rename-input" @keyup.enter="saveRename(profile)" @keyup.esc="renamingId = ''">
              <button class="btn compact primary" @click="saveRename(profile)"><AppIcon name="check" :size="12" /> 保存</button>
              <button class="btn compact" @click="renamingId = ''">取消</button>
            </template>
            <template v-else>
              <strong>{{ profile.name }}</strong>
              <span v-if="profile.isActive" class="profile-badge current">当前使用</span>
              <span v-if="profile.isDefault" class="profile-badge default">默认启动</span>
              <span v-if="profile.id === 'default'" class="profile-badge">初始配置</span>
            </template>
            <div class="profile-meta">
              <span>分区 <code>{{ profile.partitionName }}</code></span>
              <span>数据库 <code>{{ profile.dbPath }}</code></span>
              <span>{{ profile.dbExists ? '已有本地数据' : '尚未登录' }}</span>
            </div>
          </div>
        </div>

        <div class="profile-actions">
          <button
            class="btn compact primary"
            :disabled="profile.isActive || Boolean(busy)"
            @click="switchProfile(profile)"
          >{{ profile.isActive ? '当前运行中' : (busy === `switch:${profile.id}` ? '正在切换…' : '启动 / 切换') }}</button>
          <button class="btn compact" :disabled="profile.isDefault || Boolean(busy)" @click="setDefault(profile)">{{ profile.isDefault ? '已是默认启动' : '设为默认启动' }}</button>
          <button class="btn compact" :disabled="Boolean(busy)" @click="startRename(profile)"><AppIcon name="edit" :size="12" /> 重命名</button>
          <button class="btn compact" :disabled="index === 0 || Boolean(busy)" title="上移" @click="moveProfile(profile, 'up')"><AppIcon name="back" :size="12" /></button>
          <button class="btn compact" :disabled="index === profiles.length - 1 || Boolean(busy)" title="下移" @click="moveProfile(profile, 'down')"><AppIcon name="forward" :size="12" /></button>
          <button class="btn compact" :disabled="Boolean(busy)" @click="openFolder(profile)"><AppIcon name="external" :size="12" /> 打开数据目录</button>
          <button class="btn compact" :disabled="Boolean(busy)" @click="createShortcut(profile)"><AppIcon name="download" :size="12" /> 桌面快捷方式</button>
          <template v-if="confirmDeleteId === profile.id">
            <button class="btn compact danger" :disabled="Boolean(busy)" @click="removeProfile(profile)">确认删除</button>
            <button class="btn compact" @click="confirmDeleteId = ''">取消</button>
          </template>
          <button
            v-else
            class="btn compact danger-ghost"
            :disabled="profile.isActive || profile.isDefault || profile.id === 'default' || Boolean(busy)"
            :title="profile.isActive ? '当前配置不能删除' : (profile.isDefault ? '默认启动配置不能删除' : (profile.id === 'default' ? '初始配置不能删除' : '删除配置及其登录数据'))"
            @click="confirmDeleteId = profile.id"
          ><AppIcon name="trash" :size="12" /> 删除</button>
        </div>
      </article>
    </div>

    <div class="profile-notes card">
      <h3>说明</h3>
      <ul>
        <li>每个配置使用独立分区保存 Cookies / localStorage，并使用独立 SQLite 数据库保存玩家资料、设置、书签与战斗记录。</li>
        <li>所有配置共享同一份游戏静态资源缓存，无需为每个账号重复下载资源。</li>
        <li>同一配置内的两个游戏窗格仍共用该账号登录状态，与之前行为一致。</li>
        <li>切换配置会保存当前数据并自动重启程序；默认启动配置用于不带参数启动时选择配置。</li>
        <li>删除配置会永久删除该配置的 Cookies、浏览器存储和数据库，无法恢复；共享缓存会保留。</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.profile-current { display: flex; align-items: center; gap: 12px; padding: 13px 15px; margin-bottom: 12px; flex-wrap: wrap; }
.profile-current-icon { width: 38px; height: 38px; border-radius: 11px; display: grid; place-items: center; background: rgba(90,162,255,0.12); border: 1px solid rgba(90,162,255,0.22); color: #9ac8ff; flex: none; }
.profile-current-text { display: flex; flex-direction: column; gap: 3px; min-width: 200px; flex: 1; }
.profile-current-text strong { font-size: calc(12.5px * var(--ui-font-scale)); color: var(--text); }
.profile-current-text span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); line-height: 1.5; }
.profile-current-note { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); }
.profile-create { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 13px 15px; margin-bottom: 12px; flex-wrap: wrap; }
.profile-create-text { display: flex; flex-direction: column; gap: 3px; min-width: 220px; flex: 1; }
.profile-create-text strong { font-size: calc(12.5px * var(--ui-font-scale)); color: var(--text); }
.profile-create-text span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); line-height: 1.5; }
.profile-create-form { display: flex; gap: 8px; align-items: center; }
.profile-create-form input { width: 220px; height: 32px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.09); background: rgba(0,0,0,0.2); color: var(--text); font-size: calc(11.5px * var(--ui-font-scale)); padding: 0 10px; outline: none; }
.profile-create-form input:focus { border-color: rgba(90,162,255,0.45); }
.profile-message { display: flex; align-items: center; gap: 6px; font-size: calc(11.5px * var(--ui-font-scale)); color: #96e6b8; margin-bottom: 10px; }
.profile-message.failed { color: #ff9c9c; }
.profile-list { display: flex; flex-direction: column; gap: 10px; }
.profile-card { padding: 14px 15px; display: flex; flex-direction: column; gap: 12px; }
.profile-card.active { border-color: rgba(90,162,255,0.32); background: linear-gradient(180deg, rgba(90,162,255,0.06), var(--surface)); }
.profile-card-head { display: flex; align-items: flex-start; gap: 12px; }
.profile-avatar { width: 40px; height: 40px; flex: none; border-radius: 12px; display: grid; place-items: center; font-size: calc(16px * var(--ui-font-scale)); font-weight: 650; color: var(--muted); background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); }
.profile-avatar.active { color: #dbeaff; background: rgba(90,162,255,0.14); border-color: rgba(90,162,255,0.3); }
.profile-card-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; flex: 1; }
.profile-card-title strong { font-size: calc(13px * var(--ui-font-scale)); color: var(--text); }
.profile-badge { font-size: calc(9px * var(--ui-font-scale)); padding: 2px 6px; border-radius: 5px; color: var(--muted); background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.07); }
.profile-badge.current { color: #9be7b5; background: rgba(74,222,128,0.09); border-color: rgba(74,222,128,0.18); }
.profile-badge.default { color: #f2cf88; background: rgba(240,197,107,0.09); border-color: rgba(240,197,107,0.18); }
.profile-meta { display: flex; gap: 10px; flex-wrap: wrap; width: 100%; font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); margin-top: 2px; }
.profile-meta code { font-family: var(--mono); font-size: calc(9.5px * var(--ui-font-scale)); }
.profile-rename-input { height: 28px; border-radius: 7px; border: 1px solid rgba(90,162,255,0.45); background: rgba(0,0,0,0.2); color: var(--text); font-size: calc(11.5px * var(--ui-font-scale)); padding: 0 8px; outline: none; min-width: 160px; }
.profile-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--border); }
.btn.compact { height: 27px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 9px; }
.btn.danger-ghost { color: #ff9c9c; border-color: rgba(255,107,107,0.22); background: rgba(255,107,107,0.06); }
.btn.danger { color: #fff; background: linear-gradient(180deg, #e25555, #c94141); border-color: rgba(255,140,140,0.3); }
.profile-notes { padding: 14px 16px; margin-top: 14px; }
.profile-notes h3 { margin: 0 0 8px; font-size: calc(12.5px * var(--ui-font-scale)); color: var(--text); }
.profile-notes ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); line-height: 1.6; }
@media (max-width: 720px) {
  .profile-create-form { width: 100%; }
  .profile-create-form input { flex: 1; width: auto; }
}
</style>
