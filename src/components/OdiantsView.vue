<script setup>
import { computed, inject, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { assetImg, augmentSkillIcon, hideBroken } from '../gameAssets'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})

const odiant = computed(() => coreView.value?.odiant || { weapons: [], masterIds: [], skillImages: [], stats: {} })
const weapons = computed(() => odiant.value.weapons || [])
const stats = computed(() => odiant.value.stats || {})
const masterIds = computed(() => odiant.value.masterIds || [])
const skillImages = computed(() => odiant.value.skillImages || [])

const selectedMaster = ref(null)
const selectedSkill = ref(null)

const visibleWeapons = computed(() => weapons.value.filter(matches))

function matches(weapon) {
  if (!weapon?.isOdiantWeapon)
    return false
  if (selectedMaster.value !== null && Number(weapon.masterId) !== Number(selectedMaster.value))
    return false
  if (selectedSkill.value && weapon.skillImage !== selectedSkill.value)
    return false
  return true
}

function toggleMaster(masterId) {
  selectedMaster.value = selectedMaster.value === masterId ? null : masterId
}

function toggleSkill(skillImage) {
  selectedSkill.value = selectedSkill.value === skillImage ? null : skillImage
}

function resetFilters() {
  selectedMaster.value = null
  selectedSkill.value = null
}

function refresh() {
  refreshCoreView?.()
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">ODIANT</div>
        <h1>禁祸祛除</h1>
        <p>读取核心状态中的武器列表，筛选带有禁祸标记的武器，并按武器种类与潜在技能图标查看技能深度。</p>
      </div>
      <div class="header-actions">
        <span class="heading-badge">{{ stats.odiantCount || 0 }} 把禁祸武器</span>
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <div class="odiant-stats">
      <div class="odiant-stat">
        <span>扫描武器</span>
        <strong>{{ stats.total || 0 }}</strong>
        <small>来自武器列表接口</small>
      </div>
      <div class="odiant-stat">
        <span>禁祸武器</span>
        <strong>{{ stats.odiantCount || 0 }}</strong>
        <small>is_odiant_weapon = true</small>
      </div>
      <div class="odiant-stat">
        <span>武器种类</span>
        <strong>{{ stats.weaponKinds || 0 }}</strong>
        <small>去重后的 masterId</small>
      </div>
      <div class="odiant-stat">
        <span>技能种类 / 最大深度</span>
        <strong>{{ stats.skillKinds || 0 }} / D{{ stats.maxDepth || 0 }}</strong>
        <small>潜在技能图标与深度</small>
      </div>
    </div>

    <div v-if="weapons.length" class="filter-layout">
      <section class="card filter-card">
        <div class="card-heading">
          <div>
            <h3>筛选条件</h3>
            <p>选择武器种类或技能图标进行组合筛选</p>
          </div>
          <button class="btn ghost compact" :disabled="selectedMaster === null && !selectedSkill" @click="resetFilters">重置筛选</button>
        </div>
        <div class="filter-row">
          <span class="filter-label">武器种类</span>
          <div class="filter-chips">
            <button class="chip" :class="{ active: selectedMaster === null }" @click="selectedMaster = null">全部</button>
            <button
              v-for="masterId in masterIds" :key="masterId"
              class="weapon-chip" :class="{ active: selectedMaster === masterId }"
              :title="`武器 ${masterId}`"
              @click="toggleMaster(masterId)"
            >
              <span class="chip-img img-shell">
                <AppIcon name="swords" :size="15" />
                <img :src="assetImg('weapon', masterId, 's')" alt="" @error="hideBroken">
              </span>
              <span class="chip-label">{{ masterId }}</span>
            </button>
          </div>
        </div>
        <div class="filter-row">
          <span class="filter-label">技能图标</span>
          <div class="filter-chips">
            <button class="chip" :class="{ active: !selectedSkill }" @click="selectedSkill = null">全部</button>
            <button
              v-for="skillImage in skillImages" :key="skillImage"
              class="skill-chip" :class="{ active: selectedSkill === skillImage }"
              :title="skillImage"
              @click="toggleSkill(skillImage)"
            >
              <span class="chip-img img-shell">
                <AppIcon name="sparkles" :size="15" />
                <img :src="augmentSkillIcon(skillImage)" alt="" @error="hideBroken">
              </span>
              <span class="chip-label">{{ skillImage.replace(/^augment_/, '') }}</span>
            </button>
          </div>
        </div>
      </section>
    </div>

    <div v-if="!weapons.length" class="card empty-state">
      <div class="empty-icon"><AppIcon name="shield" :size="28" /></div>
      <h2>还没有读取到武器列表</h2>
      <p>在左侧游戏视口打开武器列表或禁祸相关页面，核心解析器会读取 <code>/weapon/container_list</code> 并筛选禁祸武器。</p>
      <div class="empty-actions">
        <button class="btn primary" @click="refresh"><AppIcon name="reload" :size="14" /> 重新读取核心状态</button>
      </div>
    </div>

    <template v-else>
      <div v-if="!visibleWeapons.length" class="no-match">
        <AppIcon name="info" :size="14" />
        <span>没有符合当前筛选条件的禁祸武器。</span>
        <button class="btn ghost compact" @click="resetFilters">重置筛选</button>
      </div>
      <div class="weapon-grid">
        <div
          v-for="weapon in weapons" :key="weapon.position || `${weapon.masterId}-${weapon.skillId}`"
          class="weapon-card" :class="{ visible: matches(weapon) }"
          :title="matches(weapon) ? `武器 ${weapon.masterId} · 技能 ${weapon.skillId ?? '—'} · 深度 ${weapon.skillDepth || '—'}` : '非禁祸武器或已被筛选'"
        >
          <template v-if="matches(weapon)">
            <div class="weapon-img img-shell">
              <AppIcon name="swords" :size="26" />
              <img :src="assetImg('weapon', weapon.masterId, 's')" alt="" draggable="false" @error="hideBroken">
              <span class="depth-tag" :class="`depth-${weapon.skillDepth || 0}`">D{{ weapon.skillDepth || '—' }}</span>
            </div>
            <div class="skill-badge img-shell">
              <AppIcon name="sparkles" :size="15" />
              <img v-if="weapon.skillImage" :src="augmentSkillIcon(weapon.skillImage)" alt="" @error="hideBroken">
            </div>
            <div class="weapon-meta">
              <span class="weapon-skill">技能 {{ weapon.skillId ?? '—' }}</span>
              <span class="weapon-depth">深度 {{ weapon.skillDepth || '—' }}</span>
            </div>
            <div class="weapon-position">{{ weapon.position }}</div>
          </template>
          <template v-else>
            <AppIcon name="layers" :size="20" />
            <span class="placeholder-position">{{ weapon.position }}</span>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.odiant-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
.odiant-stat { display: flex; flex-direction: column; gap: 4px; padding: 12px 13px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.odiant-stat span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.odiant-stat strong { font-size: calc(22px * var(--ui-font-scale)); line-height: 1.15; font-weight: 660; font-variant-numeric: tabular-nums; }
.odiant-stat small { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }

.filter-layout { margin-bottom: 14px; }
.filter-card { display: flex; flex-direction: column; gap: 10px; }
.btn.compact { height: 25px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 0 9px; }
.filter-row { display: flex; align-items: flex-start; gap: 10px; }
.filter-label { width: 70px; flex: none; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); padding-top: 5px; }
.filter-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.03); color: var(--muted); font-size: calc(10.5px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.chip:hover { background: rgba(255,255,255,0.06); color: var(--text-2); }
.chip.active { color: #cfe5ff; border-color: rgba(90,162,255,0.4); background: rgba(90,162,255,0.13); }
.weapon-chip, .skill-chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 7px 3px 4px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.03); color: var(--muted); cursor: pointer; font-family: inherit; }
.weapon-chip:hover, .skill-chip:hover { background: rgba(255,255,255,0.06); color: var(--text-2); }
.weapon-chip.active, .skill-chip.active { color: #cfe5ff; border-color: rgba(90,162,255,0.45); background: rgba(90,162,255,0.13); box-shadow: inset 0 0 0 1px rgba(90,162,255,0.12); }
.chip-img { width: 28px; height: 28px; border-radius: 6px; }
.chip-img img { object-fit: contain; }
.chip-label { font-size: calc(9.5px * var(--ui-font-scale)); font-family: var(--mono); max-width: 92px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.no-match { display: flex; align-items: center; gap: 7px; margin-bottom: 10px; padding: 8px 10px; border-radius: 8px; background: rgba(255,146,86,0.07); border: 1px solid rgba(255,146,86,0.14); color: #ffb585; font-size: calc(10.5px * var(--ui-font-scale)); }
.no-match svg { flex: none; }
.no-match .btn { margin-left: auto; }

.weapon-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; align-items: stretch; }
.weapon-card { min-width: 0; position: relative; min-height: 168px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.055); background: rgba(255,255,255,0.02); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: var(--faint); overflow: hidden; padding: 8px; }
.weapon-card.visible { background: var(--surface); border-color: var(--border); color: var(--muted); }
.weapon-img { width: 82px; height: 112px; border-radius: 9px; background: linear-gradient(150deg, #1a2638, #101824); }
.weapon-img img { object-fit: contain; padding: 2px; }
.img-shell { position: relative; overflow: hidden; border: 1px solid rgba(255,255,255,0.06); display: grid; place-items: center; color: var(--faint); }
.img-shell img { position: relative; z-index: 1; width: 100%; height: 100%; }
.img-shell > svg { position: absolute; z-index: 0; opacity: 0.5; }
.depth-tag { position: absolute; z-index: 2; top: 4px; left: 4px; min-width: 22px; height: 20px; padding: 0 4px; border-radius: 5px; display: grid; place-items: center; font-size: calc(9px * var(--ui-font-scale)); font-weight: 700; color: #06111f; background: #5fd6c8; }
.depth-tag.depth-2 { background: #f0c56b; }
.depth-tag.depth-3 { background: #ff9c6c; }
.depth-tag.depth-0 { background: #64748b; color: #dbe7f7; }
.skill-badge { position: absolute; z-index: 2; right: calc(50% - 50px); top: 96px; width: 30px; height: 30px; border-radius: 7px; background: #111722; box-shadow: 0 2px 8px rgba(0,0,0,0.35); }
.skill-badge img { object-fit: contain; padding: 2px; }
.weapon-meta { display: flex; gap: 8px; font-size: calc(9px * var(--ui-font-scale)); color: var(--muted); margin-top: 2px; }
.weapon-skill { font-family: var(--mono); }
.weapon-depth { color: var(--faint); }
.weapon-position { font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.placeholder-position { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.empty-actions { margin-top: 8px; }

@media (max-width: 1100px) {
  .odiant-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .weapon-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
