<script setup>
import { onMounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps({
  appVersion: { type: String, default: '0.2.1' },
})

const checking = ref(false)
const result = ref(null)
const error = ref('')
const preferences = ref({ updateMirror: false, skippedVersion: '', updateRepository: '' })
const repositoryInput = ref('')
const savingRepository = ref(false)

async function loadPreferences() {
  try {
    const prefs = await window.tarou?.getUpdatePreferences()
    if (prefs)
      preferences.value = { updateMirror: Boolean(prefs.updateMirror), skippedVersion: prefs.skippedVersion || '', updateRepository: prefs.updateRepository || '' }
      repositoryInput.value = preferences.value.updateRepository
  }
  catch {}
}

async function savePreferences(patch) {
  try {
    const prefs = await window.tarou?.setUpdatePreferences(patch)
    if (prefs)
      preferences.value = { updateMirror: Boolean(prefs.updateMirror), skippedVersion: prefs.skippedVersion || '', updateRepository: prefs.updateRepository || '' }
  }
  catch {}
}

async function toggleMirror() {
  await savePreferences({ updateMirror: !preferences.value.updateMirror })
  await check()
}

async function skipVersion() {
  if (!result.value?.latestVersion)
    return
  await savePreferences({ skippedVersion: result.value.latestVersion })
  await check()
}

async function unskipVersion() {
  await savePreferences({ skippedVersion: '' })
  await check()
}

async function saveRepository() {
  const value = repositoryInput.value.trim()
  if (!value) {
    error.value = '请输入 GitHub 发布仓库，例如 owner/repo'
    result.value = null
    return
  }
  if (savingRepository.value)
    return
  savingRepository.value = true
  error.value = ''
  try {
    const response = await window.tarou?.setUpdatePreferences({ updateRepository: value })
    if (!response?.ok)
      throw new Error(response?.error || '保存更新仓库失败')
    preferences.value = { updateMirror: Boolean(response.updateMirror), skippedVersion: response.skippedVersion || '', updateRepository: response.updateRepository || '' }
    repositoryInput.value = preferences.value.updateRepository
    await check()
  }
  catch (err) {
    error.value = String(err?.message || err)
    result.value = null
  }
  finally {
    savingRepository.value = false
  }
}

async function check() {
  if (checking.value)
    return
  if (!preferences.value.updateRepository) {
    result.value = null
    error.value = ''
    return
  }
  checking.value = true
  error.value = ''
  try {
    const response = await window.tarou?.checkForUpdates()
    if (!response?.ok)
      throw new Error(response?.error || '检查更新失败')
    result.value = response
    if (response.preferences)
      preferences.value = { updateMirror: Boolean(response.preferences.updateMirror), skippedVersion: response.preferences.skippedVersion || '', updateRepository: response.preferences.updateRepository || '' }
  }
  catch (err) {
    error.value = String(err?.message || err)
    result.value = null
  }
  finally {
    checking.value = false
  }
}

function openDownload() {
  if (result.value?.downloadUrl)
    window.tarou?.openExternal(result.value.downloadUrl)
}

function openRelease() {
  if (result.value?.releaseUrl)
    window.tarou?.openExternal(result.value.releaseUrl)
}

onMounted(async () => {
  await loadPreferences()
  if (preferences.value.updateRepository)
    await check()
})
</script>

<template>
  <section class="card settings-card update-card">
    <div class="card-heading">
      <div>
        <h3>关于与更新</h3>
        <p>维萨西娅当前版本、GitHub 发布仓库与更新检测；下载后手动运行安装包完成更新。</p>
      </div>
      <span class="heading-badge">维萨西娅 v{{ props.appVersion }}</span>
    </div>

    <div class="update-meta">
      <div class="update-line"><span>当前程序</span><strong>维萨西娅 · Versusia</strong></div>
      <div class="update-line"><span>当前版本</span><strong>v{{ props.appVersion }}</strong></div>
      <div class="update-line"><span>发布渠道</span><strong>GitHub Releases</strong></div>
      <div class="update-line"><span>更新仓库</span><strong>{{ preferences.updateRepository || '尚未配置' }}</strong></div>
      <div class="update-line">
        <span>更新状态</span>
        <strong :class="{ accent: result?.hasUpdate, ok: result && !result.hasUpdate, fail: Boolean(error) }">
          {{ checking ? '检查中…' : !preferences.updateRepository ? '请先配置更新仓库' : result ? (result.hasUpdate ? `发现新版本 ${result.latestVersion}` : (result.skipped ? `已跳过 ${result.latestVersion}` : '已是最新版本')) : (error ? '检查失败' : '尚未检查') }}
        </strong>
      </div>
    </div>

    <div class="update-repo-row">
      <input
        v-model="repositoryInput"
        class="update-repo-input"
        type="text"
        placeholder="GitHub 发布仓库，例如 your-name/versusia"
        autocomplete="off"
        :disabled="checking || savingRepository"
        @keydown.enter.prevent="saveRepository"
      >
      <button class="btn" :disabled="checking || savingRepository" @click="saveRepository">
        <AppIcon name="download" :size="14" /> {{ savingRepository || checking ? '检查中…' : '保存仓库并检查' }}
      </button>
    </div>

    <div v-if="error" class="update-error"><AppIcon name="info" :size="14" /> {{ error }}</div>

    <template v-if="result">
      <div v-if="result.hasUpdate" class="update-inner">
        <div class="update-head">
          <strong>新版本 {{ result.latest.version }}</strong>
          <span class="update-chip">发布日期 {{ result.latest.date }}</span>
        </div>
        <div class="update-changelog">
          <div v-for="section in result.latest.content" :key="section.title" class="update-section">
            <div class="update-section-title">{{ section.title }}</div>
            <ul>
              <li v-for="(item, idx) in section.content" :key="idx">{{ item }}</li>
            </ul>
          </div>
        </div>
        <div class="update-actions">
          <button class="btn primary" @click="openDownload"><AppIcon name="download" :size="14" /> 前往下载安装包</button>
          <button class="btn" @click="openRelease"><AppIcon name="external" :size="14" /> 打开发布页面</button>
          <button class="btn" @click="skipVersion">跳过此版本</button>
          <span class="update-file" :title="result.downloadUrl">{{ result.downloadUrl?.split('/').at(-1) }}</span>
        </div>
      </div>
      <div v-else-if="result.skipped" class="update-skipped">
        <AppIcon name="info" :size="14" />
        <span>已跳过版本 {{ result.latestVersion }}，不再提示该版本更新。</span>
        <button class="btn compact" @click="unskipVersion">取消跳过</button>
      </div>
      <div v-else class="update-ok">
        <AppIcon name="check" :size="14" />
        当前版本已是最新（最新版本 {{ result.latestVersion }}）
      </div>
    </template>

    <label class="update-option">
      <input type="checkbox" :checked="preferences.updateMirror" :disabled="checking" @change="toggleMirror">
      <span>国内更新加速：下载链接优先使用 GH-Proxy 镜像；镜像不可用时仍可点击「打开发布页面」手动下载。</span>
    </label>
    <div class="update-footer">
      <p class="note">填写 GitHub 发布仓库后，程序会读取仓库根目录的 changelog.json 检查新版本；只提供下载入口，不执行静默安装或自动覆盖。</p>
      <button class="btn" :disabled="checking || !preferences.updateRepository" @click="check"><AppIcon name="reload" :size="14" /> {{ checking ? '检查中…' : '重新检查' }}</button>
    </div>
  </section>
</template>

<style scoped>
.update-card { grid-column: span 2; }
.update-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; }
.update-repo-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.update-repo-input { flex: 1 1 260px; min-width: 200px; height: 33px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text); font-family: inherit; font-size: calc(10.5px * var(--ui-font-scale)); outline: none; }
.update-repo-input:focus { border-color: rgba(90,162,255,0.45); }
.update-line { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border-radius: 9px; background: rgba(255,255,255,0.028); border: 1px solid rgba(255,255,255,0.045); min-width: 0; }
.update-line span { font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.update-line strong { font-size: calc(12px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.update-line strong.accent { color: #f2cf88; }
.update-line strong.ok { color: #96e6b8; }
.update-line strong.fail { color: #ff9c9c; }
.update-error { display: flex; align-items: flex-start; gap: 7px; padding: 9px 11px; border-radius: 9px; background: rgba(255,107,107,0.08); border: 1px solid rgba(255,107,107,0.16); color: #ff9c9c; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.6; }
.update-error svg { flex: none; margin-top: 2px; }
.update-inner { display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 10px; background: rgba(240,197,107,0.045); border: 1px solid rgba(240,197,107,0.14); }
.update-head { display: flex; align-items: center; gap: 8px; }
.update-head strong { font-size: calc(13px * var(--ui-font-scale)); color: #f2cf88; }
.update-chip { font-size: calc(9px * var(--ui-font-scale)); padding: 2px 6px; border-radius: 5px; background: rgba(255,255,255,0.055); color: var(--muted); }
.update-changelog { display: flex; flex-direction: column; gap: 9px; max-height: 220px; overflow-y: auto; padding-right: 3px; }
.update-section-title { font-size: calc(10.5px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); margin-bottom: 3px; }
.update-section ul { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 3px; }
.update-section li { font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.55; color: var(--muted); }
.update-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
.update-file { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 320px; }
.update-ok { display: flex; align-items: center; gap: 7px; padding: 10px 12px; border-radius: 9px; background: rgba(74,222,128,0.07); border: 1px solid rgba(74,222,128,0.14); color: #96e6b8; font-size: calc(11px * var(--ui-font-scale)); }
.update-skipped { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 9px; background: rgba(240,197,107,0.07); border: 1px solid rgba(240,197,107,0.16); color: #f2cf88; font-size: calc(11px * var(--ui-font-scale)); flex-wrap: wrap; }
.update-option { display: flex; align-items: flex-start; gap: 8px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); line-height: 1.5; cursor: pointer; }
.update-option input { margin-top: 2px; accent-color: var(--blue); }
.update-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--border); }
.note { margin: 0; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--faint); line-height: 1.6; max-width: 560px; }

@media (max-width: 1000px) {
  .update-card { grid-column: auto; }
  .update-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
