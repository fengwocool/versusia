<script setup>
import { computed, inject, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { assetImg, hideBroken } from '../gameAssets'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})

const artifact = computed(() => coreView.value?.artifact || {
  list: [],
  stats: {},
  rule: {},
  usage: { image: '', filterList: [] },
  recommendedSkillIds: [],
  skillGroups: [],
})

const artifacts = computed(() => artifact.value.list || [])
const stats = computed(() => artifact.value.stats || {})
const rule = computed(() => artifact.value.rule || {})
const usage = computed(() => artifact.value.usage || { image: '', filterList: [] })
const skillGroups = computed(() => artifact.value.skillGroups || [])
const recommendedSkills = computed(() => artifact.value.recommendedSkillIds || [])

const selectedSkills = ref([])
const selectedAttribute = ref(null)
const strictMode = ref(false)
const onlyUnnecessary = ref(false)
const showSkillPanel = ref(false)
const activeGroup = ref('skill1')

const attributeLabels = { 1: '火', 2: '水', 3: '土', 4: '风', 5: '光', 6: '暗' }
const attributeCounts = computed(() => {
  const counts = {}
  for (const item of artifacts.value) {
    const attr = Number(item.attribute)
    if (attr)
      counts[attr] = (counts[attr] || 0) + 1
  }
  return counts
})

const allSkills = computed(() => skillGroups.value.flatMap(group => group.items || []))
const selectedSkillNames = computed(() => selectedSkills.value.map(id => allSkills.value.find(skill => skill.skillId === id)?.nameZh || `技能 ${id}`))
const activeGroupItems = computed(() => skillGroups.value.find(group => group.group === activeGroup.value)?.items || [])

const filteredArtifacts = computed(() => artifacts.value.filter((item) => {
  if (selectedAttribute.value && Number(item.attribute) !== selectedAttribute.value)
    return false
  if (onlyUnnecessary.value && !item.isUnnecessary && !item.unnecessaryByRule)
    return false
  if (selectedSkills.value.length) {
    const ids = (item.skills || []).map(skill => skill.baseSkillId)
    const matched = strictMode.value
      ? selectedSkills.value.every(id => ids.includes(id))
      : selectedSkills.value.some(id => ids.includes(id))
    if (!matched)
      return false
  }
  return true
}))

function toggleSkill(skillId) {
  if (selectedSkills.value.includes(skillId))
    selectedSkills.value = selectedSkills.value.filter(id => id !== skillId)
  else
    selectedSkills.value = [...selectedSkills.value, skillId]
}

function isUsageSelected(skillId) {
  return selectedSkills.value.includes(skillId)
}

function resetFilters() {
  selectedSkills.value = []
  selectedAttribute.value = null
  strictMode.value = false
  onlyUnnecessary.value = false
}

function refresh() {
  refreshCoreView?.()
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">ARTIFACT</div>
        <h1>神器甄选</h1>
        <p>读取核心状态中的神器列表、锁定/无用标记、规则阈值与推荐技能，支持按技能和属性筛选。</p>
      </div>
      <div class="header-actions">
        <span class="heading-badge">{{ stats.total || 0 }} 件神器</span>
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <div class="artifact-stats">
      <div class="artifact-stat">
        <span>持有神器</span>
        <strong>{{ stats.total || 0 }}</strong>
        <small>来自 /rest/artifact/list</small>
      </div>
      <div class="artifact-stat">
        <span>已锁定</span>
        <strong>{{ stats.locked || 0 }}</strong>
        <small>服务器锁定标记</small>
      </div>
      <div class="artifact-stat">
        <span>无用标记 / 规则判定</span>
        <strong>{{ stats.unnecessary || 0 }}</strong>
        <small>无用技能多于 {{ rule.limit ?? 3 }} 个</small>
      </div>
      <div class="artifact-stat">
        <span>已装备角色</span>
        <strong>{{ stats.equipped || 0 }}</strong>
        <small>{{ stats.quirk || 0 }} 件特殊神器</small>
      </div>
    </div>

    <div class="filter-layout">
      <section class="card filter-card">
        <div class="card-heading">
          <div>
            <h3>筛选条件</h3>
            <p>规则状态：有用 {{ rule.useful ?? 0 }} · 无用 {{ rule.unnecessary ?? 0 }} · 锁定 {{ rule.locked ?? 0 }}</p>
          </div>
          <button class="btn ghost compact" @click="resetFilters">重置筛选</button>
        </div>
        <div class="filter-line">
          <span class="filter-label">属性</span>
          <div class="chip-row">
            <button class="filter-chip" :class="{ active: selectedAttribute === null }" @click="selectedAttribute = null">全部</button>
            <button
              v-for="attr in [1, 2, 3, 4, 5, 6]" :key="attr"
              class="filter-chip" :class="{ active: selectedAttribute === attr }"
              @click="selectedAttribute = selectedAttribute === attr ? null : attr"
            >
              {{ attributeLabels[attr] }} {{ attributeCounts[attr] || 0 }}
            </button>
          </div>
        </div>
        <div class="filter-line">
          <span class="filter-label">模式</span>
          <div class="chip-row">
            <button class="filter-chip" :class="{ active: onlyUnnecessary }" @click="onlyUnnecessary = !onlyUnnecessary">
              清理模式（仅无用）
            </button>
            <button class="filter-chip" :class="{ active: strictMode }" @click="strictMode = !strictMode">
              严格模式（同时包含所选技能）
            </button>
            <button class="filter-chip" :class="{ active: showSkillPanel }" @click="showSkillPanel = !showSkillPanel">
              选择技能 {{ selectedSkills.length ? `(${selectedSkills.length})` : '' }}
            </button>
          </div>
        </div>
        <div v-if="selectedSkills.length" class="selected-skills">
          <span v-for="skillId in selectedSkills" :key="skillId" class="selected-skill">
            {{ allSkills.find(skill => skill.skillId === skillId)?.nameZh || `技能 ${skillId}` }}
            <button class="remove-skill" @click="toggleSkill(skillId)">×</button>
          </span>
        </div>
        <div v-if="showSkillPanel" class="skill-panel">
          <div class="skill-tabs">
            <button
              v-for="group in skillGroups" :key="group.group"
              class="skill-tab" :class="{ active: activeGroup === group.group }"
              @click="activeGroup = group.group"
            >
              {{ group.label }}
            </button>
          </div>
          <div class="skill-chip-grid">
            <button
              v-for="skill in activeGroupItems" :key="skill.skillId"
              class="skill-filter-chip" :class="{ active: selectedSkills.includes(skill.skillId) }"
              @click="toggleSkill(skill.skillId)"
            >
              {{ skill.nameZh }}
            </button>
          </div>
        </div>
      </section>

      <section class="card usage-card">
        <div class="card-heading">
          <div>
            <h3>推荐技能</h3>
            <p>来自角色神器技能使用统计</p>
          </div>
          <span class="heading-badge">{{ usage.filterList?.length || 0 }} 个</span>
        </div>
        <div v-if="usage.image || usage.filterList?.length" class="usage-body">
          <div class="usage-avatar img-shell">
            <AppIcon name="user" :size="18" />
            <img v-if="usage.image" :src="assetImg('npc', usage.image, 's')" alt="" @error="hideBroken">
          </div>
          <div class="usage-skills">
            <button
              v-for="skill in usage.filterList" :key="skill.filterId"
              class="usage-skill" :class="{ active: isUsageSelected(skill.skillId) }"
              @click="toggleSkill(skill.skillId)"
            >
              <span class="usage-star">★</span>
              <span>{{ skill.nameZh || `技能 ${skill.skillId}` }}</span>
              <span v-if="isUsageSelected(skill.skillId)" class="usage-check">已选</span>
            </button>
          </div>
        </div>
        <div v-else class="empty-mini small">打开角色神器推荐统计后显示</div>
        <div class="recommended-line">
          <span class="filter-label">当前神器命中推荐技能</span>
          <span class="recommended-count">{{ recommendedSkills.length }} 个</span>
        </div>
      </section>
    </div>

    <div v-if="artifacts.length && filteredArtifacts.length" class="artifact-grid">
      <article
        v-for="item in filteredArtifacts" :key="item.id"
        class="card artifact-card" :class="{ marked: item.isUnnecessary || item.unnecessaryByRule }"
      >
        <div class="artifact-head">
          <div class="artifact-icon img-shell">
            <AppIcon name="sparkles" :size="22" />
            <img v-if="item.artifactId" :src="assetImg('artifact', item.artifactId, 's')" alt="" draggable="false" @error="hideBroken">
            <span class="position-tag">{{ item.position }}</span>
            <span v-if="item.isLocked" class="lock-tag" title="已锁定"><AppIcon name="lock" :size="11" /></span>
          </div>
          <div class="artifact-title">
            <div class="artifact-name">神器 #{{ item.id }}</div>
            <div class="artifact-meta">
              <span class="attr-pill" :class="`attr-${item.attribute || 0}`">{{ attributeLabels[item.attribute] || '?' }}属性</span>
              <span class="meta-pill">种类 {{ item.kind || '—' }}</span>
              <span v-if="item.isQuirk" class="meta-pill quirk">特殊</span>
            </div>
          </div>
          <div class="artifact-equip img-shell">
            <AppIcon name="user" :size="16" />
            <img v-if="item.equipNpcImage" :src="assetImg('npc', item.equipNpcImage, 's')" alt="" @error="hideBroken">
            <span v-if="!item.equipNpcImage" class="empty-equip">未装备</span>
          </div>
        </div>

        <div class="status-row">
          <span v-if="item.isLocked" class="status-tag lock">已锁定</span>
          <span v-if="item.isUnnecessary" class="status-tag bad">无用标记</span>
          <span v-if="item.unnecessaryByRule" class="status-tag bad">规则判定无用</span>
          <span v-if="!item.isLocked && !item.isUnnecessary && !item.unnecessaryByRule" class="status-tag neutral">可用</span>
        </div>

        <div v-if="!item.isQuirk && item.skills?.length" class="artifact-skill-list">
          <div
            v-for="skill in item.skills" :key="skill.slot"
            class="artifact-skill" :class="[skill.ruleState, { recommended: skill.isRecommended }]"
          >
            <span class="skill-lv">Lv{{ skill.level }}</span>
            <span class="skill-quality">{{ skill.quality }}/{{ skill.maxQuality }}</span>
            <span class="skill-name" :title="skill.name">{{ skill.name || `技能 ${skill.baseSkillId}` }}</span>
            <strong class="skill-value">+{{ skill.effectValue }}</strong>
            <span v-if="skill.isRecommended" class="skill-star" title="推荐技能">★</span>
          </div>
        </div>
        <div v-else class="empty-inline">{{ item.isQuirk ? '特殊神器，无技能' : '暂无技能数据' }}</div>
      </article>
    </div>

    <div v-else class="card empty-state">
      <div class="empty-icon"><AppIcon name="sparkles" :size="28" /></div>
      <h2>{{ artifacts.length ? '没有符合筛选条件的神器' : '还没有读取到神器列表' }}</h2>
      <p v-if="artifacts.length">调整属性、技能或清理模式筛选条件后重试。</p>
      <p v-else>在左侧游戏视口打开「神器」界面，核心解析器会读取 <code>/rest/artifact/list</code> 并保存神器列表。</p>
      <div class="empty-actions">
        <button v-if="artifacts.length" class="btn" @click="resetFilters">重置筛选</button>
        <button class="btn primary" @click="refresh"><AppIcon name="reload" :size="14" /> 重新读取核心状态</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.artifact-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
.artifact-stat { display: flex; flex-direction: column; gap: 4px; padding: 12px 13px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.artifact-stat span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.artifact-stat strong { font-size: calc(22px * var(--ui-font-scale)); line-height: 1.15; font-weight: 660; font-variant-numeric: tabular-nums; }
.artifact-stat small { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }

.filter-layout { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.65fr); gap: 14px; margin-bottom: 14px; align-items: stretch; }
.filter-card, .usage-card { display: flex; flex-direction: column; gap: 10px; }
.btn.compact { height: 26px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 9px; }
.filter-line { display: flex; align-items: flex-start; gap: 10px; }
.filter-label { width: 70px; flex: none; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); padding-top: 4px; }
.chip-row { display: flex; flex-wrap: wrap; gap: 5px; }
.filter-chip { height: 25px; padding: 0 9px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.03); color: var(--muted); font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; transition: all 0.12s; }
.filter-chip:hover { background: rgba(255,255,255,0.06); color: var(--text-2); }
.filter-chip.active { color: #cfe5ff; border-color: rgba(90,162,255,0.4); background: rgba(90,162,255,0.13); box-shadow: inset 0 0 0 1px rgba(90,162,255,0.12); }
.selected-skills { display: flex; flex-wrap: wrap; gap: 5px; padding: 7px 8px; border-radius: 8px; background: rgba(90,162,255,0.055); border: 1px solid rgba(90,162,255,0.11); }
.selected-skill { display: inline-flex; align-items: center; gap: 4px; font-size: calc(10px * var(--ui-font-scale)); padding: 2px 6px; border-radius: 5px; background: rgba(90,162,255,0.13); color: #b6d8ff; }
.remove-skill { border: none; background: transparent; color: #b6d8ff; cursor: pointer; font-size: calc(13px * var(--ui-font-scale)); line-height: 1; padding: 0; }
.skill-panel { border-top: 1px solid var(--border); padding-top: 10px; }
.skill-tabs { display: flex; gap: 5px; margin-bottom: 8px; }
.skill-tab { height: 25px; padding: 0 10px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.07); background: transparent; color: var(--muted); font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.skill-tab.active { color: #dbeaff; background: rgba(90,162,255,0.12); border-color: rgba(90,162,255,0.3); }
.skill-chip-grid { display: flex; flex-wrap: wrap; gap: 5px; max-height: 190px; overflow-y: auto; padding-right: 3px; }
.skill-filter-chip { padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.065); background: rgba(255,255,255,0.025); color: var(--muted); font-size: calc(10px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.skill-filter-chip:hover { color: var(--text-2); background: rgba(255,255,255,0.055); }
.skill-filter-chip.active { color: #96e6b8; border-color: rgba(74,222,128,0.35); background: rgba(74,222,128,0.1); }

.usage-body { display: flex; align-items: flex-start; gap: 10px; }
.usage-avatar { width: 48px; height: 48px; border-radius: 10px; }
.usage-avatar img { object-fit: cover; }
.usage-skills { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.usage-skill { display: flex; align-items: center; gap: 6px; width: 100%; text-align: left; padding: 5px 7px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.05); background: rgba(255,255,255,0.025); color: var(--muted); font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.usage-skill:hover { background: rgba(255,255,255,0.05); color: var(--text-2); }
.usage-skill.active { color: #96e6b8; border-color: rgba(74,222,128,0.25); background: rgba(74,222,128,0.07); }
.usage-star { color: var(--gold); font-size: calc(11px * var(--ui-font-scale)); }
.usage-check { margin-left: auto; font-size: calc(9px * var(--ui-font-scale)); color: #96e6b8; }
.recommended-line { display: flex; justify-content: space-between; align-items: center; padding-top: 9px; border-top: 1px solid var(--border); font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.recommended-count { color: #f2cf88; font-weight: 600; }
.empty-mini.small { min-height: 65px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 8px; }

.artifact-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(315px, 1fr)); gap: 12px; align-items: stretch; }
.artifact-card { min-width: 0; display: flex; flex-direction: column; gap: 9px; transition: border-color 0.14s; }
.artifact-card.marked { border-color: rgba(255,107,107,0.18); background: linear-gradient(180deg, rgba(255,107,107,0.035), transparent 40%), var(--surface); }
.artifact-head { display: flex; align-items: center; gap: 10px; }
.img-shell { position: relative; overflow: hidden; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.06); display: grid; place-items: center; color: var(--faint); flex: none; }
.img-shell img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; }
.img-shell > svg { position: absolute; z-index: 0; opacity: 0.5; }
.artifact-icon { width: 62px; height: 62px; border-radius: 12px; }
.position-tag { position: absolute; z-index: 2; top: 3px; left: 3px; font-size: calc(8.5px * var(--ui-font-scale)); font-weight: 600; padding: 1px 4px; border-radius: 4px; background: rgba(0,0,0,0.68); color: #dbe7f7; font-family: var(--mono); }
.lock-tag { position: absolute; z-index: 2; right: 3px; top: 3px; width: 18px; height: 18px; border-radius: 5px; display: grid; place-items: center; background: rgba(240,197,107,0.2); color: #f2cf88; }
.artifact-title { flex: 1; min-width: 0; }
.artifact-name { font-size: calc(13px * var(--ui-font-scale)); font-weight: 620; color: var(--text); }
.artifact-meta { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; }
.attr-pill, .meta-pill { font-size: calc(9px * var(--ui-font-scale)); padding: 2px 5px; border-radius: 4px; color: #fff; background: #64748b; }
.attr-pill.attr-1 { background: #d94848; } .attr-pill.attr-2 { background: #367fd1; } .attr-pill.attr-3 { background: #b9852d; }
.attr-pill.attr-4 { background: #2f9e62; } .attr-pill.attr-5 { background: #c7aa2f; } .attr-pill.attr-6 { background: #7c5bd6; }
.meta-pill { color: var(--muted); background: rgba(255,255,255,0.055); }
.meta-pill.quirk { color: #c3adff; background: rgba(155,124,255,0.13); }
.artifact-equip { width: 40px; height: 40px; border-radius: 9px; }
.artifact-equip img { object-fit: cover; }
.empty-equip { font-size: calc(8px * var(--ui-font-scale)); color: var(--faint); }
.status-row { display: flex; flex-wrap: wrap; gap: 4px; }
.status-tag { font-size: calc(9px * var(--ui-font-scale)); font-weight: 600; padding: 2px 6px; border-radius: 4px; }
.status-tag.lock { color: #f2cf88; background: rgba(240,197,107,0.12); }
.status-tag.bad { color: #ff9c9c; background: rgba(255,107,107,0.12); }
.status-tag.neutral { color: #96e6b8; background: rgba(74,222,128,0.09); }
.artifact-skill-list { display: flex; flex-direction: column; gap: 4px; }
.artifact-skill { display: flex; align-items: center; gap: 5px; padding: 5px 7px; border-radius: 7px; background: rgba(255,255,255,0.026); border: 1px solid rgba(255,255,255,0.04); font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.artifact-skill.recommended { border-color: rgba(240,197,107,0.18); }
.artifact-skill.unnecessary { background: rgba(255,107,107,0.04); }
.artifact-skill.locked { background: rgba(155,124,255,0.055); }
.skill-lv { font-size: calc(9px * var(--ui-font-scale)); font-weight: 600; padding: 1px 4px; border-radius: 3px; background: rgba(90,162,255,0.13); color: #a9d0ff; }
.skill-quality { font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.skill-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.skill-value { color: #dbe7f7; font-weight: 600; font-variant-numeric: tabular-nums; }
.skill-star { color: var(--gold); font-size: calc(10px * var(--ui-font-scale)); }
.empty-inline { padding: 9px; border-radius: 8px; border: 1px dashed rgba(255,255,255,0.08); color: var(--faint); font-size: calc(10.5px * var(--ui-font-scale)); text-align: center; }
.empty-actions { display: flex; gap: 8px; justify-content: center; margin-top: 8px; }

@media (max-width: 1150px) {
  .artifact-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filter-layout { grid-template-columns: 1fr; }
}
</style>
