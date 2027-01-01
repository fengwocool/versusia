<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { assetImg, augmentSkillIcon, bonusIcon, bossImg, cachedAssetUrl, hideBroken, weaponSkillIcon } from '../gameAssets'
import { getGbfSummonInfo, getGbfWeaponInfo, translateGbfBossName, translateGbfEntity, translateGbfText } from '../i18n/gbfZh'
import { formatNumber, formatTime } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})

const language = computed(() => ['zh', 'en'].includes(props.state.dataLanguage) ? props.state.dataLanguage : 'zh')
const t = value => translateGbfText(value, language.value)
const tBoss = value => translateGbfBossName(value, language.value)
const records = computed(() => coreView.value?.history?.records || [])
const selectedKey = ref(null)
const snapshotDeck = computed(() => selectedRecord.value?.deck || null)
const snapshotWeapons = computed(() => Array.isArray(snapshotDeck.value?.weapons) ? snapshotDeck.value.weapons : [])
const snapshotSummons = computed(() => {
  const deck = snapshotDeck.value
  if (!deck)
    return []
  const list = Array.isArray(deck.summons) ? [...deck.summons] : []
  if (deck.supporter && (deck.supporter.imageId || deck.supporter.masterId))
    list.push({ ...deck.supporter, slotType: 'supporter' })
  return list
})
const snapshotNpcs = computed(() => Array.isArray(snapshotDeck.value?.npcs) ? snapshotDeck.value.npcs : [])
const hasSnapshotDetails = computed(() => snapshotWeapons.value.length > 0 || snapshotSummons.value.length > 0 || snapshotNpcs.value.length > 0)
const recordLimit = ref(10)
const recordLimitDraft = ref(10)
const recordMessage = ref('')
const recordBusy = ref(false)

const selectedRecord = computed(() => records.value.find(record => keyOf(record) === selectedKey.value) || null)
const winCount = computed(() => records.value.filter(record => record.isWin).length)
const maxDamage = computed(() => records.value.reduce((max, record) => Math.max(max, record.damageNumber || 0), 0))
const latestText = computed(() => {
  const latest = records.value[0]
  return latest?.startTimestamp ? formatTime(latest.startTimestamp, true) : '—'
})

watch(records, (list) => {
  if (selectedKey.value && !list.some(record => keyOf(record) === selectedKey.value))
    selectedKey.value = null
})

const awakeningFormLabels = { 1: '平衡', 2: '攻击', 3: '防御', 4: '连击' }
const summonSlotLabels = { main: '主召唤石', sub: '副召唤石', assist: '辅助召唤石', supporter: '好友召唤石' }
const bonusGroupLabels = {
  'EXリミットボーナス': 'EX Limit Bonus',
  'エーテリアルプラス': 'Ethereal Plus',
  'エクステンドボーナス': 'Extend Bonus',
  'マスタリーボーナス': 'Mastery Bonus',
}

function snapshotWeaponName(weapon) {
  const info = getGbfWeaponInfo(weapon?.masterId, language.value)
  return info?.name || `武器 ${weapon?.masterId || ''}`
}

function snapshotWeaponTitle(weapon) {
  const lines = [snapshotWeaponName(weapon), `Lv.${weapon?.level || '—'} · SLv.${weapon?.skillLevel ?? '—'}`]
  for (const skill of snapshotWeaponSkills(weapon)) {
    if (skill.title)
      lines.push(skill.title)
  }
  return lines.join('\n')
}

function snapshotWeaponSkills(weapon) {
  if (!weapon)
    return []
  const list = (Array.isArray(weapon.skill) ? weapon.skill : [])
    .filter(skill => skill?.image || skill?.description)
    .map((skill) => {
      const title = language.value === 'original'
        ? String(skill.description || '')
        : (translateGbfText(skill.description || '', language.value) || skill.type || '武器技能')
      return { image: skill.image || '', augment: false, title, fallback: title.slice(0, 1) || '技' }
    })
  if (weapon.augmentSkill)
    list.push({ image: weapon.augmentSkill, augment: true, title: '追加技能', fallback: '追' })
  return list
}

function snapshotWeaponSkillIcon(skill) {
  return skill?.augment ? augmentSkillIcon(skill.image) : weaponSkillIcon(skill?.image)
}

function snapshotSummonName(summon) {
  if (!summon)
    return ''
  const id = summon.masterId || summon.imageId
  const info = getGbfSummonInfo(id, language.value)
  return translateGbfEntity('summon', id, language.value) || info?.name || `召唤石 ${id || ''}`
}

function snapshotSummonTitle(summon) {
  if (!summon)
    return ''
  const lines = [snapshotSummonName(summon)]
  if (summon.skillName)
    lines.push(`技能：${t(summon.skillName)}`)
  if (summon.skillComment)
    lines.push(t(summon.skillComment))
  if (summon.subSkillName)
    lines.push(`辅助技能：${t(summon.subSkillName)}`)
  if (summon.subSkillComment)
    lines.push(t(summon.subSkillComment))
  const info = getGbfSummonInfo(summon.masterId || summon.imageId, language.value)
  const protection = info?.mainProtectionDescription || info?.subProtectionDescription || info?.protectionDescription
  if (protection)
    lines.push(`加护：${protection}`)
  return lines.join('\n')
}

function snapshotSummonImage(summon) {
  if (!summon)
    return ''
  return assetImg('summon', summon.imageId || summon.masterId, 's')
}

function snapshotNpcName(npc) {
  if (!npc)
    return ''
  return translateGbfEntity('char', npc.masterId, language.value) || t(npc.name || npc.evoName || '') || `角色 ${npc.masterId || npc.paramId || ''}`
}

function snapshotNpcImage(npc) {
  if (!npc)
    return ''
  const id = npc.imageId || (npc.masterId ? `${npc.masterId}_01` : '')
  return assetImg('npc', id, 's')
}

function snapshotNpcAwakening(npc) {
  if (!npc)
    return '—'
  const parts = []
  if (npc.arousalLevel)
    parts.push(`Lv.${npc.arousalLevel}`)
  const form = npc.awakeningFormName || awakeningFormLabels[npc.awakeningForm] || awakeningFormLabels[npc.arousalForm]
  if (form)
    parts.push(form)
  return parts.join(' · ') || '未读取 / 未觉醒'
}

function snapshotNpcLbRows(npc) {
  if (!npc)
    return []
  const planLevels = npc.lbPlan?.levels && typeof npc.lbPlan.levels === 'object' ? npc.lbPlan.levels : null
  const rows = (Array.isArray(npc.lbNodes) ? npc.lbNodes : []).map((node) => {
    const key = String(node.id || node.name || '')
    const current = Number(node.currentLevel) || 0
    const max = Number(node.maxLevel) || 0
    const hasPlan = Boolean(planLevels && Object.prototype.hasOwnProperty.call(planLevels, key))
    const planned = hasPlan ? Math.max(0, Math.min(max, Number(planLevels[key]) || 0)) : current
    return {
      key,
      name: t(node.name) || node.name || key,
      icon: node.kind ? bonusIcon(node.kind) : '',
      current,
      planned,
      max,
      hasPlan,
    }
  })
  return rows.filter(row => row.hasPlan || row.current > 0 || row.planned > 0)
}

function snapshotNpcLbPlanInfo(npc) {
  const levels = npc?.lbPlan?.levels
  if (!levels || typeof levels !== 'object' || !Object.keys(levels).length)
    return { hasPlan: false, cost: 0 }
  let cost = 0
  for (const node of npc.lbNodes || []) {
    const key = String(node.id || node.name || '')
    if (!Object.prototype.hasOwnProperty.call(levels, key))
      continue
    const level = Math.max(0, Math.min(Number(node.maxLevel) || 0, Number(levels[key]) || 0))
    const costs = Array.isArray(node.requireLp) ? node.requireLp : []
    for (let index = 0; index < level; index++)
      cost += Number(costs[index]) || 0
  }
  return { hasPlan: true, cost }
}

function snapshotNpcBonusGroups(npc) {
  if (!npc)
    return []
  const groups = []
  const pushGroup = (group) => {
    if (!group?.bonus?.length)
      return
    groups.push({
      type: group.type || '',
      label: bonusGroupLabels[group.type] || t(group.type) || group.type || '追加强化',
      bonuses: group.bonus.map(bonus => ({
        icon: bonus.icon ? bonusIcon(bonus.icon) : '',
        name: t(bonus.name) || bonus.name || '',
        value: bonus.value || '',
      })),
    })
  }
  for (const group of npc.exlb || [])
    pushGroup(group)
  for (const group of npc.masteryBonus || [])
    pushGroup(group)
  return groups
}

function snapshotNpcArtifactText(npc) {
  if (!npc)
    return ''
  const parts = []
  if (npc.artifactName)
    parts.push(npc.artifactName)
  if (npc.artifactMaxLevel)
    parts.push(`上限 Lv.${npc.artifactMaxLevel}`)
  return parts.join(' · ')
}

function keyOf(record) {
  return `${record.raidId}:${record.startTimestamp}`
}

function openDetail(record) {
  selectedKey.value = keyOf(record)
}

function backToList() {
  selectedKey.value = null
}

function refresh() {
  refreshCoreView?.()
}

async function loadRecordLimit() {
  try {
    const result = await window.tarou?.getBattleRecordLimit?.()
    if (result?.ok && Number.isFinite(Number(result.limit))) {
      recordLimit.value = Number(result.limit)
      recordLimitDraft.value = recordLimit.value
    }
  }
  catch {}
}

async function saveRecordLimit() {
  const value = Math.max(1, Math.min(1000, Math.round(Number(recordLimitDraft.value) || 10)))
  recordLimitDraft.value = value
  try {
    const result = await window.tarou?.setBattleRecordLimit?.(value)
    if (result?.ok) {
      recordLimit.value = Number(result.limit) || value
      recordLimitDraft.value = recordLimit.value
      recordMessage.value = `已设置为最多保留 ${recordLimit.value} 场战斗记录`
      refresh()
    }
    else {
      recordMessage.value = result?.error ? `保存失败：${result.error}` : '保存失败'
    }
  }
  catch (error) {
    recordMessage.value = `保存失败：${error?.message || error}`
  }
}

async function exportRecords(format) {
  if (recordBusy.value)
    return
  recordBusy.value = true
  recordMessage.value = ''
  try {
    const result = await window.tarou?.exportBattleRecords?.({ format })
    if (result?.ok)
      recordMessage.value = `已导出 ${result.count} 场战斗记录${result.format === 'csv' ? '（CSV）' : '（JSON）'}到 ${result.path}`
    else if (!result?.canceled)
      recordMessage.value = `导出失败：${result?.error || '未知错误'}`
  }
  catch (error) {
    recordMessage.value = `导出失败：${error?.message || error}`
  }
  finally {
    recordBusy.value = false
  }
}

onMounted(loadRecordLimit)

const VARIABLE_ELEMENT_NPC_MASTER_ID = 3040643000

function playerImage(player) {
  if (!player)
    return ''
  if (player.isNpc) {
    if (!player.masterId || Number(player.masterId) === VARIABLE_ELEMENT_NPC_MASTER_ID)
      return assetImg('npc', player.imageId, 's')
    const styleSuffix = String(player.imageId).endsWith('_st2') ? '_st2' : ''
    return assetImg('npc', `${player.masterId}_01${styleSuffix}`, 's')
  }
  return assetImg('leader', player.jobId ? `${player.jobId}_01` : player.imageId, 's')
}

function playerName(player, index) {
  if (!player)
    return `角色 ${index + 1}`
  if (!player.isNpc)
    return '主角'
  const masterId = player.masterId || String(player.imageId || '').match(/^(\d+)/)?.[1]
  const entityName = translateGbfEntity('char', masterId, language.value)
  if (entityName)
    return entityName
  const decks = coreView.value?.party?.decks || []
  for (const deck of decks) {
    const npc = (deck.npcs || []).find((item) => {
      const id = item.masterId || String(item.deckImageId || '').match(/^(\d+)/)?.[1]
      return String(id) === String(masterId)
    })
    if (npc?.name)
      return t(npc.name)
  }
  return masterId ? `角色 ${masterId}` : `NPC ${index + 1}`
}

function damageOf(player) {
  const damage = player?.damage || {}
  const value = key => Number(damage[key]?.value) || 0
  const total = value('total')
  const attack = value('attack')
  const ability = value('ability')
  const special = value('special')
  const other = value('other')
  const sum = Math.max(total, attack + ability + special + other, 1)
  return {
    total,
    attack,
    ability,
    special,
    other,
    attackWidth: `${(attack / sum) * 100}%`,
    abilityWidth: `${(ability / sum) * 100}%`,
    specialWidth: `${(special / sum) * 100}%`,
    otherWidth: `${(other / sum) * 100}%`,
  }
}

function mvpTotalContribution(record) {
  return (record?.mvpMembers || []).reduce((sum, item) => sum + (Number(item.contribution) || 0), 0)
}

function hpWidth(percent) {
  return `${Math.max(0, Math.min(100, Number(percent) || 0))}%`
}

function iconCacheUrl(url) {
  return cachedAssetUrl(url)
}

function turnActionLabel(action, record) {
  if (!action)
    return ''
  const name = action.name ? t(action.name) : ''
  if (name)
    return name
  const labels = { attack: '普通攻击', ability: '技能', summon: '召唤石', fc: 'Fatal Chain', recovery: '回复', temporary: '回复道具', 'event/temporary': '活动道具', coopraid: '道具', party_change: '换人', guard: '防御' }
  if (action.type === 'ability' && action.id)
    return `技能 ${action.id}`
  if (action.type === 'summon' && action.id)
    return `召唤石 ${action.id}`
  return labels[action.type] || action.type || action.id || '行动'
}

function actionTypeLabel(type) {
  const labels = { attack: '攻击', ability: '技能', summon: '召唤', fc: 'FC', recovery: '回复', temporary: '道具', 'event/temporary': '活动道具', coopraid: '道具', party_change: '换人', guard: '防御' }
  return labels[type] || type
}

function statusLabel(record) {
  if (record.isWin) return '胜利'
  return '未结算'
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">HISTORY</div>
        <h1>战斗记录</h1>
        <p>查看核心状态中保存的战斗摘要、编成快照（武器盘 / 召唤石 / 角色养成）、伤害构成与回合时间线。</p>
      </div>
      <div class="header-actions history-header-actions">
        <div class="record-limit-control">
          <span>保留条数</span>
          <input v-model.number="recordLimitDraft" type="number" min="1" max="1000" aria-label="战斗记录保存条数">
          <button class="btn ghost" @click="saveRecordLimit">保存</button>
        </div>
        <span class="heading-badge">{{ records.length }} 场记录</span>
        <button class="btn ghost" :disabled="recordBusy" @click="exportRecords('json')"><AppIcon name="download" :size="14" /> 导出 JSON</button>
        <button class="btn ghost" :disabled="recordBusy" @click="exportRecords('csv')"><AppIcon name="download" :size="14" /> 导出 CSV</button>
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
      </div>
    </header>

    <p v-if="recordMessage" class="record-message">{{ recordMessage }}</p>

    <template v-if="!selectedRecord">
      <div class="history-stats">
        <div class="history-stat">
          <span>记录总数</span>
          <strong>{{ records.length }}</strong>
          <small>当前最多保留 {{ recordLimit }} 场</small>
        </div>
        <div class="history-stat">
          <span>胜利场次</span>
          <strong>{{ winCount }}</strong>
          <small>已标记 isWin</small>
        </div>
        <div class="history-stat">
          <span>最高单场伤害</span>
          <strong>{{ maxDamage ? formatNumber(maxDamage) : '—' }}</strong>
          <small>来自当前记录</small>
        </div>
        <div class="history-stat">
          <span>最近战斗</span>
          <strong class="small">{{ latestText }}</strong>
          <small>按开始时间</small>
        </div>
      </div>

      <div v-if="!records.length" class="card empty-state">
        <div class="empty-icon"><AppIcon name="history" :size="28" /></div>
        <h2>还没有战斗记录</h2>
        <p>进入副本或多人战后，核心解析器会在 <code>start.json</code> 时创建战斗记录，并在后续动作中更新伤害、回合和结果。</p>
        <div class="empty-actions">
          <button class="btn primary" @click="refresh"><AppIcon name="reload" :size="14" /> 重新读取核心状态</button>
        </div>
      </div>

      <div v-else class="record-list">
        <article v-for="record in records" :key="keyOf(record)" class="card record-card" @click="openDetail(record)">
          <div class="record-main">
            <div class="record-boss-img img-shell">
              <AppIcon name="swords" :size="22" />
              <img
                v-if="record.imgId" :src="bossImg('enemy', record.imgId, 's')"
                :alt="record.raidName" draggable="false" @error="hideBroken"
              >
            </div>
            <div class="record-title-block">
              <div class="record-name">{{ tBoss(record.raidName) }}</div>
              <div class="record-sub">Raid {{ record.raidId || '—' }} · Quest {{ record.questId || '—' }}</div>
              <div class="record-badges">
                <span v-if="record.isSolo" class="tag solo">SOLO</span>
                <span class="tag" :class="record.isWin ? 'win' : 'active'">{{ statusLabel(record) }}</span>
                <span v-if="record.deck" class="tag">编成 {{ record.deck.priority || '—' }}</span>
                <span v-if="record.deck && record.deck.leaderMasterId" class="tag">职业 {{ record.deck.leaderMasterId }}</span>
              </div>
            </div>
            <div class="record-time">{{ formatTime(record.startTimestamp, true) }}</div>
          </div>

          <div class="record-stats">
            <div><span>伤害</span><strong>{{ formatNumber(record.damageNumber) }}</strong></div>
            <div><span>回合数</span><strong>{{ record.turn }}</strong></div>
            <div><span>操作时长 / 跑速</span><strong>{{ record.speedText && record.speedText !== '-' ? record.speedText : '—' }}</strong></div>
            <div><span>贡献</span><strong>{{ record.point ? formatNumber(Math.floor(record.point)) : '—' }}</strong></div>
          </div>

          <div class="record-foot">
            <span>{{ record.players.length }} 名角色 · {{ record.actionCount }} 次行动</span>
            <span class="detail-link">查看详情 <AppIcon name="chevron" :size="13" /></span>
          </div>
        </article>
      </div>
    </template>

    <template v-else>
      <div class="detail-toolbar">
        <button class="btn" @click="backToList"><AppIcon name="back" :size="14" /> 返回战斗记录</button>
        <span class="detail-hint">战斗详情 · {{ formatTime(selectedRecord.startTimestamp, true) }}</span>
      </div>

      <section class="card detail-hero">
        <div class="detail-boss-img img-shell">
          <AppIcon name="swords" :size="26" />
          <img
            v-if="selectedRecord.imgId" :src="bossImg('enemy', selectedRecord.imgId, 's')"
            :alt="selectedRecord.raidName" draggable="false" @error="hideBroken"
          >
        </div>
        <div class="detail-title">
          <div class="detail-name">{{ tBoss(selectedRecord.raidName) }}</div>
          <div class="detail-sub">Raid {{ selectedRecord.raidId || '—' }} · Quest {{ selectedRecord.questId || '—' }}</div>
          <div class="record-badges">
            <span v-if="selectedRecord.isSolo" class="tag solo">SOLO</span>
            <span class="tag" :class="selectedRecord.isWin ? 'win' : 'active'">{{ statusLabel(selectedRecord) }}</span>
            <span v-if="selectedRecord.deck" class="tag">编成 {{ selectedRecord.deck.priority }}</span>
            <span v-if="selectedRecord.deck" class="tag">{{ selectedRecord.deck.npcCount }} 名角色 · {{ selectedRecord.deck.weaponCount }} 把武器</span>
          </div>
        </div>
        <div class="detail-total">
          <span>总伤害</span>
          <strong>{{ formatNumber(selectedRecord.damageNumber) }}</strong>
        </div>
      </section>

      <div class="detail-stats">
        <div class="detail-stat"><span>回合数</span><strong>{{ selectedRecord.turn }}</strong></div>
        <div class="detail-stat"><span>操作时长</span><strong>{{ selectedRecord.timeText || '—' }}</strong></div>
        <div class="detail-stat"><span>跑速</span><strong>{{ selectedRecord.speedText !== '-' ? selectedRecord.speedText : '—' }}</strong></div>
        <div class="detail-stat"><span>贡献</span><strong>{{ selectedRecord.point ? formatNumber(Math.floor(selectedRecord.point)) : '—' }}</strong></div>
        <div class="detail-stat"><span>角色数</span><strong>{{ selectedRecord.players.length }}</strong></div>
        <div class="detail-stat"><span>行动次数</span><strong>{{ selectedRecord.actionCount }}</strong></div>
      </div>

      <section v-if="selectedRecord.deck && hasSnapshotDetails" class="card battle-snapshot-card">
        <div class="card-heading">
          <div>
            <h3>战斗编成快照</h3>
            <p>记录开战时的武器盘、召唤石与角色养成状态（Limit Bonus 加点方案、觉醒、追加强化）</p>
          </div>
          <span class="heading-badge">编成 {{ selectedRecord.deck.priority || '—' }}</span>
        </div>

        <div v-if="snapshotWeapons.length" class="snapshot-block">
          <div class="snapshot-block-title">武器盘 <small>{{ snapshotWeapons.length }} 把 · 主手与副手</small></div>
          <div class="snapshot-weapon-grid">
            <div
              v-for="(weapon, index) in snapshotWeapons" :key="`${weapon.masterId}-${index}`"
              class="snapshot-weapon" :class="{ main: weapon.isMain }"
              :title="snapshotWeaponTitle(weapon)"
            >
              <div class="snapshot-weapon-img img-shell">
                <AppIcon name="swords" :size="18" />
                <img v-if="weapon.imageId" :src="assetImg('weapon', weapon.imageId, 'm')" alt="" draggable="false" @error="hideBroken">
                <span v-if="weapon.isMain" class="snapshot-main-tag">主手</span>
              </div>
              <div class="snapshot-weapon-info">
                <strong>{{ snapshotWeaponName(weapon) }}</strong>
                <span>Lv.{{ weapon.level || '—' }} · SLv.{{ weapon.skillLevel ?? '—' }}</span>
                <div v-if="snapshotWeaponSkills(weapon).length" class="snapshot-skill-icons">
                  <template v-for="(skill, skillIndex) in snapshotWeaponSkills(weapon)" :key="skillIndex">
                    <img v-if="skill.image" :src="snapshotWeaponSkillIcon(skill)" :title="skill.title" alt="" draggable="false" @error="hideBroken">
                    <span v-else class="snapshot-skill-fallback" :title="skill.title">{{ skill.fallback }}</span>
                  </template>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div v-if="snapshotSummons.length" class="snapshot-block">
          <div class="snapshot-block-title">召唤石 <small>{{ snapshotSummons.length }} 个 · 主召 / 副召 / 辅助 / 好友</small></div>
          <div class="snapshot-summon-grid">
            <div
              v-for="(summon, index) in snapshotSummons" :key="`${summon.masterId}-${index}`"
              class="snapshot-summon" :class="{ main: summon.slotType === 'main' }"
              :title="snapshotSummonTitle(summon)"
            >
              <div class="snapshot-summon-img img-shell">
                <AppIcon name="sparkles" :size="16" />
                <img v-if="snapshotSummonImage(summon)" :src="snapshotSummonImage(summon)" alt="" draggable="false" @error="hideBroken">
                <span class="snapshot-summon-slot">{{ summonSlotLabels[summon.slotType] || '召唤石' }}</span>
              </div>
              <strong>{{ snapshotSummonName(summon) }}</strong>
            </div>
          </div>
        </div>

        <div v-if="snapshotNpcs.length" class="snapshot-block">
          <div class="snapshot-block-title">角色养成快照 <small>{{ snapshotNpcs.length }} 名角色</small></div>
          <div class="snapshot-npc-grid">
            <article v-for="(npc, index) in snapshotNpcs" :key="`${npc.paramId}-${npc.masterId}-${index}`" class="snapshot-npc-card">
              <div class="snapshot-npc-head">
                <div class="snapshot-npc-avatar img-shell">
                  <AppIcon name="user" :size="18" />
                  <img v-if="snapshotNpcImage(npc)" :src="snapshotNpcImage(npc)" alt="" draggable="false" @error="hideBroken">
                </div>
                <div class="snapshot-npc-title">
                  <strong>{{ snapshotNpcName(npc) }}</strong>
                  <span>Lv.{{ npc.level ?? '—' }} · 上限解放 {{ npc.evolution ?? '—' }} · LB {{ npc.lbPoints ?? '—' }}</span>
                </div>
                <div class="snapshot-awakening">
                  <span>觉醒</span>
                  <strong>{{ snapshotNpcAwakening(npc) }}</strong>
                </div>
              </div>

              <div class="snapshot-npc-section">
                <div class="snapshot-subtitle">
                  <span>Limit Bonus 加点方案</span>
                  <small v-if="snapshotNpcLbPlanInfo(npc).hasPlan">方案消耗 {{ formatNumber(snapshotNpcLbPlanInfo(npc).cost) }} LB</small>
                  <small v-else>未保存方案 · 显示当前加点</small>
                </div>
                <div v-if="snapshotNpcLbRows(npc).length" class="snapshot-lb-grid">
                  <div
                    v-for="node in snapshotNpcLbRows(npc)" :key="node.key"
                    class="snapshot-lb-node" :class="{ planned: node.hasPlan, changed: node.hasPlan && node.planned !== node.current }"
                  >
                    <img v-if="node.icon" :src="node.icon" alt="" draggable="false" @error="hideBroken">
                    <span class="snapshot-lb-name">{{ node.name }}</span>
                    <strong>方案 {{ node.planned }}/{{ node.max }}</strong>
                    <small v-if="node.hasPlan && node.planned !== node.current">当前 {{ node.current }}</small>
                  </div>
                </div>
                <div v-else class="snapshot-empty">暂无 Limit Bonus 节点数据（旧记录或未打开游戏内 Limit Bonus 页面）</div>
              </div>

              <div class="snapshot-npc-section">
                <div class="snapshot-subtitle"><span>追加强化</span></div>
                <div v-if="snapshotNpcBonusGroups(npc).length" class="snapshot-bonus-groups">
                  <div v-for="group in snapshotNpcBonusGroups(npc)" :key="group.type || group.label" class="snapshot-bonus-group">
                    <div class="snapshot-bonus-type">{{ group.label }}</div>
                    <div class="snapshot-bonus-list">
                      <span v-for="(bonus, bonusIndex) in group.bonuses" :key="`${bonus.name}-${bonusIndex}`" class="snapshot-bonus-chip">
                        <img v-if="bonus.icon" :src="bonus.icon" alt="" draggable="false" @error="hideBroken">
                        <span>{{ bonus.name }}</span>
                        <strong>{{ bonus.value }}</strong>
                      </span>
                    </div>
                  </div>
                </div>
                <div v-else class="snapshot-empty">暂无追加强化数据</div>
              </div>

              <div v-if="npc.artifactId || npc.artifactName || npc.artifact?.length" class="snapshot-npc-section">
                <div class="snapshot-subtitle">
                  <span>神器</span>
                  <small v-if="snapshotNpcArtifactText(npc)">{{ snapshotNpcArtifactText(npc) }}</small>
                </div>
                <div v-if="npc.artifact?.length" class="snapshot-bonus-list">
                  <span v-for="(skill, skillIndex) in npc.artifact" :key="`${skill.id}-${skillIndex}`" class="snapshot-bonus-chip">
                    <img v-if="skill.icon" :src="bonusIcon(skill.icon)" alt="" draggable="false" @error="hideBroken">
                    <span>{{ t(skill.name) || skill.name }}</span>
                    <strong>Lv.{{ skill.level }}{{ skill.value ? ` · ${skill.value}` : '' }}</strong>
                  </span>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section v-if="selectedRecord.mvpMembers?.length" class="card mvp-record-card">
        <div class="card-heading">
          <div>
            <h3>成员贡献前六</h3>
            <p>战斗过程中由 mvpUpdate 记录；贡献值为游戏贡献度，伤害为我方本场总伤害</p>
          </div>
          <span class="heading-badge">合计贡献 {{ formatNumber(mvpTotalContribution(selectedRecord)) }}</span>
        </div>
        <div class="mvp-record-list">
          <div v-for="member in selectedRecord.mvpMembers" :key="`${member.userId}-${member.rank}`" class="mvp-record-row" :class="{ self: member.isSelf }">
            <span class="mvp-rank">{{ member.rank || '—' }}</span>
            <span class="mvp-name">{{ member.nickname }}<em v-if="member.isSelf">（我）</em></span>
            <span class="mvp-damage">伤害 <strong>{{ member.damage != null ? formatNumber(member.damage) : '—' }}</strong></span>
            <span class="mvp-contribution">贡献 <strong>{{ formatNumber(member.contribution) }}</strong></span>
          </div>
        </div>
      </section>

      <div class="detail-layout">
        <section class="card player-damage-card">
          <div class="card-heading">
            <div>
              <h3>角色伤害</h3>
              <p>来自本场战斗记录，按核心统计口径</p>
            </div>
            <span class="heading-badge">{{ selectedRecord.players.length }} 名角色</span>
          </div>
          <div v-if="selectedRecord.players.length" class="player-list">
            <div v-for="(player, index) in selectedRecord.players" :key="`${player.pid}-${index}`" class="player-row">
              <div class="player-avatar img-shell">
                <AppIcon name="user" :size="18" />
                <img v-if="playerImage(player)" :src="playerImage(player)" alt="" draggable="false" @error="hideBroken">
              </div>
              <div class="player-main">
                <div class="player-head">
                  <span class="player-name">{{ playerName(player, index) }}</span>
                  <span class="player-role">{{ player.isNpc ? '前排角色' : '队长' }}{{ player.useAbilityCount ? ` · 技能 ${player.useAbilityCount}` : '' }}{{ player.useSpecialSkillCount ? ` · 奥义 ${player.useSpecialSkillCount}` : '' }}</span>
                  <strong class="player-total">{{ formatNumber(damageOf(player).total) }}</strong>
                </div>
                <div class="player-bar">
                  <span class="seg attack" :style="{ width: damageOf(player).attackWidth }" title="通常攻击" />
                  <span class="seg ability" :style="{ width: damageOf(player).abilityWidth }" title="技能伤害" />
                  <span class="seg special" :style="{ width: damageOf(player).specialWidth }" title="奥义伤害" />
                  <span class="seg other" :style="{ width: damageOf(player).otherWidth }" title="其他伤害" />
                </div>
                <div class="player-legend">
                  <span><i class="dot attack" /> 攻击 {{ formatNumber(damageOf(player).attack) }}</span>
                  <span><i class="dot ability" /> 技能 {{ formatNumber(damageOf(player).ability) }}</span>
                  <span><i class="dot special" /> 奥义 {{ formatNumber(damageOf(player).special) }}</span>
                  <span><i class="dot other" /> 其他 {{ formatNumber(damageOf(player).other) }}</span>
                </div>
              </div>
            </div>
          </div>
          <div v-else class="empty-mini">本场没有角色伤害数据</div>
        </section>

        <section class="card turn-card">
          <div class="card-heading">
            <div>
              <h3>回合时间线</h3>
              <p>每回合 Boss 血量与行动摘要</p>
            </div>
            <span class="heading-badge">{{ selectedRecord.turns.length }} 回合</span>
          </div>
          <div v-if="selectedRecord.turns.length" class="turn-list">
            <div v-for="(turn, index) in selectedRecord.turns" :key="`${turn.turn}-${index}`" class="turn-item">
              <div class="turn-head">
                <span class="turn-num">Turn {{ turn.turn }}</span>
                <span class="turn-hp">{{ (turn.bossHpEnd ?? turn.bossHpPercent ?? 0).toFixed(2) }}%</span>
                <span class="turn-actions">{{ turn.actionCount }} 次行动</span>
              </div>
              <div class="turn-bar"><span :style="{ width: hpWidth(turn.bossHpEnd ?? turn.bossHpPercent) }" /></div>
              <div class="turn-detail-summary">
                <span>本回合伤害 <strong>{{ formatNumber(turn.totalDamage || 0) }}</strong></span>
                <span>承伤 <strong>{{ formatNumber(turn.totalDamageTaken || 0) }}</strong></span>
                <span>Boss HP <strong>{{ (turn.bossHpStart ?? turn.bossHpPercent ?? 0).toFixed(2) }}% → {{ (turn.bossHpEnd ?? turn.bossHpPercent ?? 0).toFixed(2) }}%</strong></span>
              </div>
              <div v-if="turn.playerDamage?.length" class="turn-player-damage">
                <div v-for="item in turn.playerDamage" :key="`${turn.turn}-${item.index}`" class="turn-player-row">
                  <span class="turn-player-name">{{ playerName(selectedRecord.players[item.index] || { pid: item.pid }, item.index) }}</span>
                  <strong>{{ formatNumber(item.total) }}</strong>
                  <span class="turn-player-breakdown">攻 {{ formatNumber(item.attack) }} · 技 {{ formatNumber(item.ability) }} · 奥 {{ formatNumber(item.special) }} · 他 {{ formatNumber(item.other) }}</span>
                </div>
              </div>
              <div v-if="turn.actions?.length" class="turn-action-list">
                <span v-for="(action, actionIndex) in turn.actions" :key="`${turn.turn}-${actionIndex}`" class="turn-action-chip" :title="actionTypeLabel(action.type)">
                  <img v-if="action.iconUrl" :src="iconCacheUrl(action.iconUrl)" alt="" draggable="false" @error="hideBroken">
                  {{ turnActionLabel(action, selectedRecord) }}{{ action.aimCount ? ` ×${action.aimCount}` : '' }}
                </span>
              </div>
              <div v-if="turn.normalAttackInfo" class="turn-normal-info">
                普通攻击：{{ turn.normalAttackInfo.hit || 0 }} 段 · 伤害 {{ formatNumber(turn.normalAttackInfo.total || 0) }}<template v-if="turn.normalAttackInfo.chain"> · 连锁 {{ turn.normalAttackInfo.chain }}</template>
              </div>
              <div class="turn-foot">
                <span v-if="turn.specialSkillFlag" class="turn-flag">特殊技能</span>
                <span v-if="turn.specialSkillInterrupt" class="turn-flag danger">试炼打断</span>
                <span v-if="turn.interrupt" class="turn-interrupt">{{ t(turn.interrupt) }}</span>
                <span v-for="type in turn.actionTypes" :key="type" class="turn-action-chip">{{ actionTypeLabel(type) }}</span>
              </div>
            </div>
          </div>
          <div v-else class="empty-mini">暂无可展示的回合</div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.history-header-actions { flex-wrap: wrap; justify-content: flex-end; }
.record-limit-control { display: inline-flex; align-items: center; gap: 6px; padding: 3px 6px 3px 9px; border: 1px solid var(--border); border-radius: 8px; background: rgba(255,255,255,0.03); color: var(--muted); font-size: calc(10px * var(--ui-font-scale)); }
.record-limit-control input { width: 62px; height: 26px; padding: 0 6px; border-radius: 6px; border: 1px solid var(--border); background: rgba(0,0,0,0.18); color: var(--text-2); font-family: inherit; font-size: calc(10.5px * var(--ui-font-scale)); font-variant-numeric: tabular-nums; outline: none; }
.record-limit-control .btn { min-height: 26px; padding: 0 9px; font-size: calc(10px * var(--ui-font-scale)); }
.record-message { margin: -4px 0 12px; padding: 8px 11px; border-radius: 8px; border: 1px solid rgba(90,162,255,0.25); background: rgba(90,162,255,0.09); color: #9ac8ff; font-size: calc(10.5px * var(--ui-font-scale)); word-break: break-all; }
.history-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
.history-stat { display: flex; flex-direction: column; gap: 4px; padding: 12px 13px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border); }
.history-stat span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.history-stat strong { font-size: calc(22px * var(--ui-font-scale)); line-height: 1.15; font-weight: 660; font-variant-numeric: tabular-nums; }
.history-stat strong.small { font-size: calc(13px * var(--ui-font-scale)); line-height: 1.5; }
.history-stat small { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }

.record-list { display: flex; flex-direction: column; gap: 10px; }
.record-card { cursor: pointer; display: flex; flex-direction: column; gap: 12px; transition: border-color 0.14s, background 0.14s; }
.record-card:hover { border-color: rgba(90, 162, 255, 0.32); background: #131b29; }
.record-main { display: flex; align-items: center; gap: 12px; }
.img-shell { position: relative; overflow: hidden; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.06); display: grid; place-items: center; color: var(--faint); flex: none; }
.img-shell img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; }
.img-shell > svg { position: absolute; z-index: 0; opacity: 0.55; }
.record-boss-img { width: 62px; height: 62px; border-radius: 12px; }
.record-title-block { flex: 1; min-width: 0; }
.record-name { font-size: calc(15px * var(--ui-font-scale)); font-weight: 620; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.record-sub { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); margin-top: 3px; font-family: var(--mono); }
.record-badges { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 7px; }
.tag { font-size: calc(9px * var(--ui-font-scale)); font-weight: 600; padding: 2px 6px; border-radius: 5px; color: var(--muted); background: rgba(255,255,255,0.055); white-space: nowrap; }
.tag.solo { color: #f2cf88; background: rgba(240,197,107,0.12); }
.tag.win { color: #96e6b8; background: rgba(74,222,128,0.1); }
.tag.active { color: #ffb585; background: rgba(255,146,86,0.12); }
.record-time { flex: none; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); font-variant-numeric: tabular-nums; }
.record-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.045); }
.record-stats div { display: flex; flex-direction: column; gap: 3px; }
.record-stats span { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.record-stats strong { font-size: calc(13px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.record-foot { display: flex; align-items: center; justify-content: space-between; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.detail-link { display: inline-flex; align-items: center; gap: 3px; color: #9ac8ff; }

.detail-toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.detail-hint { font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); }
.detail-hero { display: flex; align-items: center; gap: 14px; margin-bottom: 10px; background: radial-gradient(circle at 88% 0%, rgba(255,146,86,0.1), transparent 45%), var(--surface); }
.detail-boss-img { width: 76px; height: 76px; border-radius: 14px; }
.detail-title { flex: 1; min-width: 0; }
.detail-name { font-size: calc(21px * var(--ui-font-scale)); font-weight: 660; }
.detail-sub { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--faint); margin-top: 3px; font-family: var(--mono); }
.detail-total { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; flex: none; }
.detail-total span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.detail-total strong { font-size: calc(23px * var(--ui-font-scale)); font-weight: 680; color: #ffe2ae; font-variant-numeric: tabular-nums; }
.detail-stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
.detail-stat { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border-radius: 10px; background: var(--surface); border: 1px solid var(--border); }
.detail-stat span { font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.detail-stat strong { font-size: calc(14px * var(--ui-font-scale)); font-weight: 620; font-variant-numeric: tabular-nums; }
.mvp-record-card { margin-bottom: 12px; }
.mvp-record-list { display: flex; flex-direction: column; gap: 5px; }
.mvp-record-row { display: flex; align-items: center; gap: 10px; padding: 6px 9px; border-radius: 7px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); font-size: calc(11px * var(--ui-font-scale)); }
.mvp-record-row.self { background: rgba(90,162,255,0.09); border-color: rgba(90,162,255,0.18); }
.mvp-rank { width: 22px; flex: none; text-align: center; font-family: var(--mono); font-size: calc(10px * var(--ui-font-scale)); color: var(--gold); }
.mvp-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.mvp-name em { font-style: normal; color: var(--faint); font-size: calc(9px * var(--ui-font-scale)); }
.mvp-damage, .mvp-contribution { flex: none; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); white-space: nowrap; }
.mvp-damage strong, .mvp-contribution strong { color: var(--text-2); font-weight: 600; font-variant-numeric: tabular-nums; }
.detail-layout { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.85fr); gap: 14px; align-items: stretch; }
.player-list { display: flex; flex-direction: column; gap: 10px; }
.player-row { display: flex; gap: 10px; align-items: flex-start; }
.player-avatar { width: 38px; height: 38px; border-radius: 9px; }
.player-avatar img { object-fit: cover; }
.player-main { flex: 1; min-width: 0; }
.player-head { display: flex; align-items: baseline; gap: 7px; }
.player-name { font-size: calc(12px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.player-role { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.player-total { font-size: calc(12.5px * var(--ui-font-scale)); font-weight: 650; font-variant-numeric: tabular-nums; flex: none; }
.player-bar { height: 7px; border-radius: 999px; background: rgba(255,255,255,0.06); overflow: hidden; display: flex; margin: 6px 0 5px; }
.seg { height: 100%; display: block; }
.seg.attack, .dot.attack { background: #ff9c6b; }
.seg.ability, .dot.ability { background: #6ea8ff; }
.seg.special, .dot.special { background: #ffd166; }
.seg.other, .dot.other { background: #9b8cff; }
.player-legend { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.player-legend span { display: inline-flex; align-items: center; gap: 4px; }
.dot { width: 6px; height: 6px; border-radius: 2px; display: inline-block; }

.turn-list { display: flex; flex-direction: column; gap: 10px; max-height: 520px; overflow-y: auto; padding-right: 3px; }
.turn-item { padding: 9px 10px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); }
.turn-head { display: flex; align-items: center; gap: 7px; font-size: calc(10.5px * var(--ui-font-scale)); }
.turn-num { font-weight: 600; color: var(--text-2); }
.turn-hp { margin-left: auto; color: #ffc38f; font-variant-numeric: tabular-nums; }
.turn-actions { color: var(--faint); }
.turn-detail-summary { display: flex; flex-wrap: wrap; gap: 4px 10px; margin: 5px 0; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.turn-detail-summary strong { color: var(--text-2); font-variant-numeric: tabular-nums; font-weight: 600; }
.turn-player-damage { display: flex; flex-direction: column; gap: 3px; margin: 5px 0; padding-top: 5px; border-top: 1px dashed rgba(255,255,255,0.06); }
.turn-player-row { display: grid; grid-template-columns: minmax(70px, 1fr) auto; gap: 2px 8px; font-size: calc(9.5px * var(--ui-font-scale)); }
.turn-player-name { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.turn-player-row strong { color: var(--text-2); font-variant-numeric: tabular-nums; }
.turn-player-breakdown { grid-column: 1 / -1; font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); }
.turn-action-list { display: flex; flex-wrap: wrap; gap: 4px; margin: 5px 0; }
.turn-action-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; background: rgba(90,162,255,0.1); color: #9ac8ff; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.2; }
.turn-action-chip img { width: 26px; height: 26px; border-radius: 5px; object-fit: contain; flex: none; background: rgba(255,255,255,0.05); }
.turn-normal-info { font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); margin-top: 3px; }
.turn-bar { height: 4px; border-radius: 999px; background: rgba(255,255,255,0.06); overflow: hidden; margin: 6px 0; }
.turn-bar span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #ff9d4d, #ff6b6b); transition: width 0.3s; }
.turn-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.turn-flag { padding: 1px 5px; border-radius: 4px; background: rgba(240,197,107,0.12); color: var(--gold); }
.turn-flag.danger { background: rgba(255,107,107,0.12); color: #ff9c9c; }
.turn-interrupt { color: var(--muted); }
.turn-action-chip { padding: 4px 8px; border-radius: 6px; background: rgba(90,162,255,0.1); color: #9ac8ff; }
.empty-actions { margin-top: 8px; }


.battle-snapshot-card { margin-bottom: 12px; display: flex; flex-direction: column; gap: 12px; }
.snapshot-block { display: flex; flex-direction: column; gap: 7px; }
.snapshot-block + .snapshot-block { padding-top: 12px; border-top: 1px solid var(--border); }
.snapshot-block-title { display: flex; align-items: baseline; gap: 7px; font-size: calc(11.5px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.snapshot-block-title small { font-size: calc(9px * var(--ui-font-scale)); font-weight: 400; color: var(--faint); }
.snapshot-weapon-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 6px; }
.snapshot-weapon { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 6px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.055); background: rgba(255,255,255,0.025); }
.snapshot-weapon.main { border-color: rgba(240,197,107,0.3); background: rgba(240,197,107,0.05); }
.snapshot-weapon-img { position: relative; width: 48px; height: 48px; border-radius: 6px; flex: none; }
.snapshot-weapon-img img { object-fit: contain; padding: 2px; }
.snapshot-main-tag { position: absolute; z-index: 3; left: 2px; top: 2px; padding: 0 3px; border-radius: 3px; background: rgba(5,10,18,0.8); color: var(--gold); font-size: calc(7.5px * var(--ui-font-scale)); }
.snapshot-weapon-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.snapshot-weapon-info > strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(10px * var(--ui-font-scale)); color: var(--text-2); font-weight: 600; }
.snapshot-weapon-info > span { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--muted); font-family: var(--mono); }
.snapshot-skill-icons { display: flex; flex-wrap: wrap; gap: 2px; align-items: center; }
.snapshot-skill-icons img { width: 16px; height: 16px; object-fit: contain; border-radius: 3px; background: rgba(255,255,255,0.04); }
.snapshot-skill-fallback { display: inline-grid; place-items: center; width: 16px; height: 16px; border-radius: 3px; background: linear-gradient(145deg, rgba(90,162,255,0.55), rgba(240,197,107,0.5)); color: #fff; font-size: calc(8px * var(--ui-font-scale)); font-weight: 700; }
.snapshot-summon-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(148px, 1fr)); gap: 6px; }
.snapshot-summon { display: flex; align-items: center; gap: 7px; min-width: 0; padding: 5px 6px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.055); background: rgba(255,255,255,0.025); }
.snapshot-summon.main { border-color: rgba(90,162,255,0.3); background: rgba(90,162,255,0.06); }
.snapshot-summon-img { position: relative; width: 40px; height: 40px; border-radius: 6px; flex: none; }
.snapshot-summon-img img { object-fit: contain; padding: 2px; }
.snapshot-summon-slot { position: absolute; z-index: 3; left: 1px; bottom: 1px; padding: 0 3px; border-radius: 3px; background: rgba(5,10,18,0.8); color: #cfe5ff; font-size: calc(7px * var(--ui-font-scale)); }
.snapshot-summon > strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(9.5px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.snapshot-npc-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(310px, 1fr)); gap: 8px; align-items: start; }
.snapshot-npc-card { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 8px; border-radius: 10px; border: 1px solid var(--border); background: rgba(255,255,255,0.022); }
.snapshot-npc-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.snapshot-npc-avatar { width: 40px; height: 52px; border-radius: 7px; flex: none; }
.snapshot-npc-avatar img { object-fit: cover; }
.snapshot-npc-title { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.snapshot-npc-title strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(11px * var(--ui-font-scale)); color: var(--text); }
.snapshot-npc-title span { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.snapshot-awakening { flex: none; max-width: 105px; display: flex; flex-direction: column; align-items: flex-end; gap: 1px; text-align: right; }
.snapshot-awakening span { font-size: calc(8px * var(--ui-font-scale)); color: var(--faint); }
.snapshot-awakening strong { font-size: calc(8.5px * var(--ui-font-scale)); color: #ffd9a8; font-weight: 600; line-height: 1.35; }
.snapshot-npc-section { display: flex; flex-direction: column; gap: 4px; padding-top: 6px; border-top: 1px dashed rgba(255,255,255,0.07); }
.snapshot-subtitle { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--text-2); font-weight: 600; }
.snapshot-subtitle small { font-size: calc(8px * var(--ui-font-scale)); font-weight: 400; color: var(--faint); }
.snapshot-lb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 4px; }
.snapshot-lb-node { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 4px; min-width: 0; padding: 4px 5px; border-radius: 6px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); font-size: calc(8.5px * var(--ui-font-scale)); }
.snapshot-lb-node img { width: 14px; height: 14px; object-fit: contain; flex: none; }
.snapshot-lb-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.snapshot-lb-node strong { flex: none; color: var(--muted); font-weight: 500; font-variant-numeric: tabular-nums; }
.snapshot-lb-node.planned { border-color: rgba(90,162,255,0.2); }
.snapshot-lb-node.changed { border-color: rgba(240,197,107,0.3); background: rgba(240,197,107,0.055); }
.snapshot-lb-node.changed strong { color: var(--gold); }
.snapshot-lb-node small { width: 100%; font-size: calc(7.5px * var(--ui-font-scale)); color: var(--faint); }
.snapshot-bonus-groups { display: flex; flex-direction: column; gap: 5px; }
.snapshot-bonus-group { display: flex; flex-direction: column; gap: 3px; }
.snapshot-bonus-type { font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); }
.snapshot-bonus-list { display: flex; flex-wrap: wrap; gap: 3px; }
.snapshot-bonus-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 2px 5px; border-radius: 5px; background: rgba(90,162,255,0.08); border: 1px solid rgba(90,162,255,0.13); font-size: calc(8.5px * var(--ui-font-scale)); color: var(--muted); }
.snapshot-bonus-chip img { width: 14px; height: 14px; object-fit: contain; flex: none; }
.snapshot-bonus-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.snapshot-bonus-chip strong { flex: none; color: var(--text-2); font-weight: 600; }
.snapshot-empty { font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); padding: 2px 0; }

@media (max-width: 1100px) {
  .history-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .detail-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .detail-layout { grid-template-columns: 1fr; }
}
</style>
