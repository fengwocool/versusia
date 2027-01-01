<script setup>
import { computed, inject, onMounted, onUnmounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import HoverTip from './HoverTip.vue'
import { abilityIcon, assetImg, bossImg, cachedAssetUrl, hideBroken, officialUrl } from '../gameAssets'
import { getGbfSkillColor, getGbfSkillInfo, getGbfStatusLabel, getGbfSummonInfo, translateGbfBossName, translateGbfEntity, translateGbfText } from '../i18n/gbfZh'
import { formatNumber, formatPercent, formatTime } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const now = ref(Date.now())
const combat = ref(null)
let timer
let combatRefreshTimer
let combatSeq = 0

async function refreshCombat() {
  const seq = ++combatSeq
  try {
    const snapshot = await window.tarou?.getCombatSnapshot()
    if (seq === combatSeq && snapshot)
      combat.value = snapshot.combat || null
  }
  catch {
    // 保留上一次战斗数据
  }
}

onMounted(() => {
  timer = setInterval(() => { now.value = Date.now() }, 1000)
  refreshCombat()
})
onUnmounted(() => {
  clearInterval(timer)
  if (combatRefreshTimer)
    clearTimeout(combatRefreshTimer)
  if (joinIdCopiedTimer)
    clearTimeout(joinIdCopiedTimer)
})

watch(() => props.state.core?.version, () => {
  if (combatRefreshTimer)
    return
  combatRefreshTimer = setTimeout(() => {
    combatRefreshTimer = null
    refreshCombat()
  }, 220)
})

const language = computed(() => ['zh', 'en'].includes(props.state.dataLanguage) ? props.state.dataLanguage : 'zh')
const t = value => translateGbfText(value, language.value)
const tBoss = value => translateGbfBossName(value, language.value)
const battle = computed(() => props.state.battle)
const boss = computed(() => battle.value?.boss || {})
const bossImgId = computed(() => combatBoss.value?.imgId || boss.value.imgId || combat.value?.record?.imgId || '')
const joinId = computed(() => String(combat.value?.boss?.shareId || battle.value?.shareId || '').trim())
const joinIdCopied = ref(false)
let joinIdCopiedTimer = null
async function copyJoinId() {
  if (!joinId.value)
    return
  try {
    if (window.tarou?.copyText)
      await window.tarou.copyText(joinId.value)
    else if (navigator.clipboard?.writeText)
      await navigator.clipboard.writeText(joinId.value)
    joinIdCopied.value = true
    if (joinIdCopiedTimer)
      clearTimeout(joinIdCopiedTimer)
    joinIdCopiedTimer = setTimeout(() => { joinIdCopied.value = false }, 1600)
  }
  catch {
    joinIdCopied.value = false
  }
}
const combatBoss = computed(() => combat.value?.boss || {})
const members = computed(() => {
  const map = new Map()
  for (const member of [...(battle.value?.members || []), ...(combat.value?.members || [])]) {
    const key = String(member?.userId || member?.nickname || '')
    if (key && !map.has(key))
      map.set(key, member)
  }
  return [...map.values()]
})
const contributionRanking = computed(() => {
  const byId = new Map(members.value.map(member => [String(member.userId || ''), member]))
  return (combat.value?.mvp || [])
    .map(item => ({
      ...item,
      contribution: Number(item.contribution ?? item.point) || 0,
      nickname: item.nickname || byId.get(String(item.userId || ''))?.nickname || `玩家 ${item.userId || ''}`,
    }))
    .filter(item => item.userId || item.nickname)
    .sort((a, b) => (Number(a.rank) || 9999) - (Number(b.rank) || 9999) || b.contribution - a.contribution)
    .slice(0, 6)
})
const totalContribution = computed(() => contributionRanking.value.reduce((sum, item) => sum + item.contribution, 0))
const logs = computed(() => [...(battle.value?.logs || [])].reverse())
const bossBuffs = computed(() => {
  const list = combat.value?.buffs?.boss || []
  return [...list].sort((a, b) => {
    const ar = a?.remaining === null || a?.remaining === undefined ? 9999 : Number(a.remaining)
    const br = b?.remaining === null || b?.remaining === undefined ? 9999 : Number(b.remaining)
    return ar - br
  })
})
const bossBuffTurn = computed(() => Number(combat.value?.record?.turn ?? combat.value?.boss?.turn ?? battle.value?.turn ?? 0) || 0)
const currentDeck = computed(() => {
  const party = coreView.value?.party || {}
  const decks = party.decks || []
  return decks.find(deck => deck.priority === party.currentPriority) || decks[0] || null
})
const combatPlayers = computed(() => combat.value?.record?.players || [])
const combatTurns = computed(() => combat.value?.record?.actionQueue || [])
function hpWidth(percent) {
  return `${Math.max(0, Math.min(100, Number(percent) || 0))}%`
}
function turnActionLabel(action) {
  const name = action?.name ? t(action.name) : ''
  if (name)
    return name
  const labels = { attack: '普通攻击', ability: '技能', summon: '召唤石', fc: 'Fatal Chain', recovery: '回复', temporary: '回复道具', 'event/temporary': '活动道具', coopraid: '道具', party_change: '换人', guard: '防御' }
  if (action?.type === 'ability' && action?.id)
    return `技能 ${action.id}`
  if (action?.type === 'summon' && action?.id)
    return `召唤石 ${action.id}`
  return labels[action?.type] || action?.type || action?.id || '行动'
}
function turnPlayerName(item) {
  const index = Number(item?.index) || 0
  const player = combatPlayers.value.find(entry => Number(entry.index) === index) || { pid: item?.pid || '', isNpc: false }
  return teamPlayerName(player, index)
}
const teamSummons = computed(() => {
  const deckSummons = currentDeck.value?.summons || []
  const liveList = combat.value?.summons || []
  const roleLabel = { main: '主召唤石', sub: '副召唤石', assist: '辅助召唤石', supporter: '好友召唤石' }
  const roleForDeck = (summon, index) => roleLabel[summon?.slotType] || roleLabel[summon?.isMain || index === 0 ? 'main' : 'sub']
  if (liveList.length) {
    const liveIds = new Set(liveList.map(item => String(item.id)))
    const cards = liveList.map((item, index) => {
      const matchedDeck = deckSummons.find(summon => String(summon.masterId) === String(item.id)) || null
      const role = matchedDeck ? roleForDeck(matchedDeck, index) : (index === 0 ? roleLabel.main : roleLabel.sub)
      const wiki = getGbfSummonInfo(item.id || matchedDeck?.masterId, language.value)
      const protectionDescription = role === roleLabel.main
        ? (wiki?.mainProtectionDescription || wiki?.subProtectionDescription)
        : (wiki?.subProtectionDescription || wiki?.mainProtectionDescription)
      return {
        key: `live-${item.id || 'summon'}-${index}`,
        id: String(item.id || ''),
        imageId: item.imageId || matchedDeck?.imageId || '',
        name: item.name || '',
        role,
        skill: wiki?.activeName || (item.skill ? t(item.skill) : matchedDeck?.skillName || ''),
        comment: wiki?.activeDescription || (item.comment ? t(item.comment) : matchedDeck?.skillComment || ''),
        passiveSkill: wiki?.protectionName || (item.protectionName ? t(item.protectionName) : matchedDeck?.subSkillName || ''),
        passiveComment: protectionDescription || (item.protection ? t(item.protection) : matchedDeck?.subSkillComment || ''),
        recast: item.recast ?? matchedDeck?.recast ?? '',
        startRecast: item.startRecast ?? matchedDeck?.startRecast ?? '',
        require: item.require ?? matchedDeck?.require ?? '',
        used: Boolean(item.used || matchedDeck?.used),
        attribute: item.attribute ?? matchedDeck?.attribute ?? '',
        useCount: Number(item.useCount) || 0,
        isLive: true,
      }
    })
    // 只有当前编成与战斗主召唤石一致时，才补充未出现在战斗列表中的辅助召唤石；
    // 避免切换队伍后把旧编成的召唤石混进当前战斗。
    const deckMain = deckSummons.find(summon => summon.isMain || summon.slotType === 'main') || deckSummons[0]
    const sameTeam = Boolean(deckMain && liveList[0] && String(deckMain.masterId) === String(liveList[0].id))
    if (sameTeam) {
      deckSummons.forEach((summon, index) => {
        if (liveIds.has(String(summon.masterId)))
          return
        cards.push({
          key: `${summon.masterId || 'summon'}-${index}`,
          id: String(summon.masterId || ''),
          imageId: summon.imageId || '',
          name: '',
          role: roleForDeck(summon, index),
          skill: summon.skillName || '',
          comment: summon.skillComment || '',
          passiveSkill: summon.subSkillName || '',
          passiveComment: summon.subSkillComment || '',
          recast: summon.recast ?? '',
          startRecast: summon.startRecast ?? '',
          require: summon.require ?? '',
          used: Boolean(summon.used),
          attribute: summon.attribute ?? '',
          useCount: 0,
          isLive: false,
        })
      })
    }
    return cards.filter(item => item.imageId || item.name)
  }
  return deckSummons.map((summon, index) => ({
    key: `${summon.masterId || 'summon'}-${index}`,
    id: String(summon.masterId || ''),
    imageId: summon.imageId || '',
    name: '',
    role: roleForDeck(summon, index),
    skill: summon.skillName || '',
    comment: summon.skillComment || '',
    passiveSkill: summon.subSkillName || '',
    passiveComment: summon.subSkillComment || '',
    recast: summon.recast ?? '',
    startRecast: summon.startRecast ?? '',
    require: summon.require ?? '',
    used: Boolean(summon.used),
    attribute: summon.attribute ?? '',
    useCount: 0,
    isLive: false,
  })).filter(item => item.imageId || item.name)
})
const teamSupporter = computed(() => {
  const live = combat.value?.supporter
  if (live?.id || live?.imageId)
    return live
  return currentDeck.value?.supporter || null
})
const supporterWiki = computed(() => {
  const supporter = teamSupporter.value
  return getGbfSummonInfo(supporter?.id || supporter?.summonId || supporter?.masterId, language.value)
})

function buffIcon(buff) {
  const status = String(buff?.status || '').replace(/-/g, '')
  return status ? officialUrl(`/sp/ui/icon/status/x64/status_${status}.png`) : ''
}

function findDeckNpc(player) {
  if (!player?.isNpc)
    return null
  const masterId = Number(player.masterId)
  const pid = String(player.pid || '')
  const imagePrefix = String(player.imageId || '').split('_')[0]
  const matches = []
  for (const npc of [...(currentDeck.value?.npcs || []), ...(combat.value?.record?.deckNpcs || [])]) {
    const matched = Number(npc.masterId) === masterId
      || (String(npc.paramId) === pid && pid)
      || Boolean(imagePrefix && String(npc.deckImageId || npc.imageId || '').match(/^(\d+)/)?.[1] === imagePrefix)
    if (matched)
      matches.push(npc)
  }
  if (!matches.length)
    return null
  const namedCount = npc => (Array.isArray(npc?.ability) ? npc.ability.filter(ability => ability?.name).length : 0)
  return [...matches].sort((a, b) => namedCount(b) - namedCount(a))[0]
}

function teamPlayerName(player, index) {
  if (!player)
    return `角色 ${index + 1}`
  if (!player.isNpc) {
    const name = props.state.player?.name
    return name ? `主角 · ${name}` : '主角'
  }
  const deckNpc = findDeckNpc(player)
  const masterId = player.masterId || deckNpc?.masterId || String(deckNpc?.deckImageId || '').match(/^(\d+)/)?.[1]
  const entityName = translateGbfEntity('char', masterId, language.value)
  if (entityName)
    return entityName
  if (deckNpc?.name)
    return t(deckNpc.name)
  return `角色 ${masterId || index + 1}`
}

function teamPlayerPortrait(player) {
  if (!player?.imageId)
    return ''
  return assetImg(player.isNpc ? 'npc' : 'leader', player.imageId, 'raid_normal')
}

function teamPlayerRole(player) {
  if (!player)
    return ''
  return player.isNpc ? '队伍角色' : '主角'
}

function abilityActionId(ability) {
  return String(ability?.actionId ?? ability?.action_id ?? ability?.id ?? ability?.ability_id ?? '')
}

function iconCacheUrl(url) {
  return cachedAssetUrl(url)
}

function abilityIconUrl(ability) {
  if (!ability)
    return ''
  const direct = String(ability.iconId ?? ability.icon_id ?? ability.rawFields?.class_name ?? ability.class_name ?? ability.icon ?? '')
  if (direct) {
    if (direct.startsWith('/sp'))
      return cachedAssetUrl(officialUrl(direct))
    if (/^https?:/i.test(direct))
      return cachedAssetUrl(direct)
    return cachedAssetUrl(abilityIcon(direct))
  }
  return ''
}

function formatSkillCooldown(value) {
  const text = String(value ?? '').trim()
  if (!text)
    return ''
  return /回合/.test(text) ? (text.startsWith('冷却') ? text : `冷却 ${text}`) : `冷却 ${text} 回合`
}

function parseCooldownTurns(value) {
  if (value === null || value === undefined)
    return 0
  const match = String(value).match(/\d+/)
  return match ? Number(match[0]) : 0
}

function skillLastUsed(player, ability) {
  const map = player?.abilityLastUsed || {}
  const id = abilityActionId(ability)
  const name = String(ability?.name || '')
  const candidates = [id, name ? `name:${name}` : '', name ? `name:${name.replace(/[＋+]+$/, '')}` : '']
  for (const key of candidates) {
    if (key && map[key] !== undefined && map[key] !== null)
      return Number(map[key])
  }
  return null
}

function memberSkills(player) {
  if (!player)
    return []
  const list = []
  const currentTurn = Number(combat.value?.record?.turn ?? combat.value?.boss?.turn ?? battle.value?.turn ?? 0) || 0
  const pushAbility = (ability) => {
    if (!ability?.name) {
      const id = abilityActionId(ability)
      if (id || ability?.iconType) {
        list.push({
          name: '技能信息未读取',
          description: '',
          cooldown: '',
          usage: Number((player.abilityUseCounts || {})[id]) || 0,
          color: getGbfSkillColor(ability),
          iconUrl: abilityIconUrl(ability),
        })
      }
      return
    }
    const manual = getGbfSkillInfo(ability.name, language.value)
    const description = manual.description ? t(manual.description) : (ability.description ? t(ability.description) : '')
    const total = parseCooldownTurns(ability.cooldown) || parseCooldownTurns(manual.cooldown)
    const lastUsed = skillLastUsed(player, ability)
    let cooldown = ''
    if (lastUsed !== null && total > 0) {
      const remaining = Math.max(0, total - Math.max(0, currentTurn - lastUsed))
      cooldown = remaining > 0 ? `剩余冷却 ${remaining} 回合` : '可用'
    }
    else if (total > 0) {
      cooldown = `冷却 ${total} 回合`
    }
    else if (manual.cooldown) {
      cooldown = `冷却 ${manual.cooldown}`
    }
    const id = abilityActionId(ability)
    list.push({
      name: t(ability.name),
      description,
      cooldown,
      usage: Number((player.abilityUseCounts || {})[id]) || 0,
      color: getGbfSkillColor(ability),
      iconUrl: abilityIconUrl(ability),
    })
  }
  const namedCount = list => (Array.isArray(list) ? list.filter(ability => ability?.name).length : 0)
  const pickAbilities = (...lists) => lists.reduce((best, current) => {
    const candidate = Array.isArray(current) ? current : []
    return namedCount(candidate) > namedCount(best) ? candidate : best
  }, [])
  if (!player.isNpc) {
    const abilities = pickAbilities(
      player.ability,
      currentDeck.value?.leader?.ability,
      combat.value?.record?.deckLeaderAbility,
    )
    for (const ability of abilities)
      pushAbility(ability)
  }
  else {
    const npc = findDeckNpc(player)
    const recordNpc = (combat.value?.record?.deckNpcs || []).find(item => Number(item.masterId) === Number(player.masterId))
    const abilities = pickAbilities(player.ability, npc?.ability, recordNpc?.ability)
    for (const ability of abilities)
      pushAbility(ability)
  }
  return list
}
const teamTotalDamage = computed(() => combatPlayers.value.reduce((sum, player) => sum + (Number(player?.damage?.total) || 0), 0))

function damageShare(player) {
  const total = teamTotalDamage.value
  if (!total)
    return 0
  return Math.max(0, Math.min(1, (Number(player?.damage?.total) || 0) / total))
}

function damageBreakdown(player) {
  const damage = player?.damage || {}
  const total = Number(damage.total) || 0
  const attack = Number(damage.attack) || 0
  const ability = Number(damage.ability) || 0
  const special = Number(damage.special) || 0
  const other = Number(damage.other) || 0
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

function takenBreakdown(player) {
  const damage = player?.damageTaken || {}
  const total = Number(damage.total) || 0
  const attack = Number(damage.attack) || 0
  const superDamage = Number(damage.super) || 0
  const other = Number(damage.other) || 0
  const sum = Math.max(total, attack + superDamage + other, 1)
  return {
    total,
    attack,
    super: superDamage,
    other,
    attackWidth: `${(attack / sum) * 100}%`,
    superWidth: `${(superDamage / sum) * 100}%`,
    otherWidth: `${(other / sum) * 100}%`,
  }
}

function summonName(summon) {
  const id = summon?.id || summon?.summonId || summon?.masterId
  return translateGbfEntity('summon', id, language.value) || t(summon?.name || '')
}

function supporterName(supporter) {
  const id = supporter?.id || supporter?.summonId || supporter?.masterId
  return translateGbfEntity('summon', id, language.value) || t(supporter?.name || '辅助召唤石')
}

function supporterImage(supporter) {
  return supporter?.imageId ? assetImg('summon', supporter.imageId, 's') : ''
}

function summonAttribute(summon) {
  const value = Number(summon?.attribute)
  return attributeLabels[value] || summon?.attribute || ''
}

function summonTooltipContent(summon) {
  const blocks = []
  if (summon.comment)
    blocks.push(t(summon.comment))
  if (summon.passiveComment)
    blocks.push(`辅助：${t(summon.passiveComment)}`)
  return blocks.join('\n\n')
}

function supporterTooltipContent(summon) {
  const wiki = supporterWiki.value
  const blocks = []
  const active = wiki?.activeDescription || (summon.comment || summon.detail || summon.protection ? t(summon.comment || summon.detail || summon.protection) : '')
  if (active)
    blocks.push(active)
  const passive = wiki?.passiveDescription || ''
  if (passive)
    blocks.push(`辅助：${passive}`)
  return blocks.join('\n\n')
}

function summonCooldown(summon) {
  if (!summon?.isLive)
    return '被动加护'
  const recast = Number(summon.recast) || 0
  const start = Number(summon.startRecast) || 0
  if (recast > 0)
    return `剩余冷却 ${recast} 回合`
  if (!summon.used && start > 0)
    return `初次冷却 ${start} 回合`
  return '可使用'
}

function buffDisplayName(buff) {
  const status = String(buff?.status || '')
  const rawName = String(buff?.name || '')
  const translatedName = rawName && rawName !== status ? t(rawName) : ''
  const mapped = getGbfStatusLabel(status, language.value)
  if (mapped)
    return mapped
  if (translatedName)
    return translatedName
  if (buff?.detail)
    return t(buff.detail)
  return `状态 ${status.split('_')[0] || ''}`
}

function buffRemainingText(buff) {
  if (buff?.remaining === null || buff?.remaining === undefined)
    return '永续'
  const remaining = Math.max(0, Number(buff.remaining) || 0)
  return remaining > 0 ? `剩余 ${remaining} 回合` : '本回合结束'
}

function buffTitle(buff) {
  const parts = [buffDisplayName(buff), buffRemainingText(buff)]
  if (buff?.detail)
    parts.push(t(buff.detail))
  return parts.join(' · ')
}
const remaining = computed(() => {
  if (!battle.value) return 0
  const elapsed = Math.floor((now.value - (battle.value.updatedAt || now.value)) / 1000)
  return Math.max(0, Number(battle.value.timer || 0) - Math.max(0, elapsed))
})

const hpPercent = computed(() => {
  const value = boss.value.hpPercent ?? (boss.value.hpMax ? boss.value.hp / boss.value.hpMax : 0)
  return Math.max(0, Math.min(1, Number(value) || 0))
})
const hpTone = computed(() => hpPercent.value > 0.5 ? 'high' : hpPercent.value > 0.2 ? 'mid' : 'low')
const statusLabel = computed(() => {
  if (!battle.value) return ''
  if (!battle.value.finished) return '战斗中'
  return battle.value.result === 'win' ? '战斗胜利' : battle.value.result === 'lose' ? '队伍全灭' : '战斗结束'
})
const statusTone = computed(() => {
  if (!battle.value) return 'idle'
  if (!battle.value.finished) return 'active'
  return battle.value.result === 'lose' ? 'lose' : 'win'
})

const attributeLabels = { 1: '火', 2: '水', 3: '土', 4: '风', 5: '光', 6: '暗' }

function openHome() {
  window.tarou?.gameAction('home')
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">BATTLE</div>
        <h1>战斗信息</h1>
        <p>通过 HTTP 战斗响应与 WebSocket 推送实时刷新 Boss 血量、回合和成员动态。</p>
      </div>
      <div v-if="battle" class="header-actions">
        <div class="battle-status" :class="statusTone">
          <span class="status-dot" />
          {{ statusLabel }}
        </div>
      </div>
    </header>

    <div v-if="!battle" class="empty-state card">
      <div class="empty-icon"><AppIcon name="swords" :size="30" /></div>
      <h2>还没有进行中的战斗</h2>
      <p>进入副本或多人战后，这里会自动出现 Boss 状态。也可以运行演示模式查看实时效果。</p>
      <div class="empty-steps">
        <div class="empty-step"><span>1</span> 在左侧游戏视口进入战斗</div>
        <div class="empty-step"><span>2</span> 解析器读取 <code>start.json</code></div>
        <div class="empty-step"><span>3</span> WebSocket 帧持续更新血量与聊天</div>
      </div>
      <button class="btn primary" @click="openHome">
        <AppIcon name="home" :size="15" />
        打开游戏首页
      </button>
    </div>

    <div v-else class="combat-layout">
      <section class="card boss-card">
        <div class="boss-topline">
          <span class="card-kicker">BOSS</span>
          <span class="kind-badge badge-red">{{ battle.kind === 'multiraid' ? '多人战' : '单人 / 副本' }}</span>
        </div>
        <div class="boss-title-row">
          <div class="boss-title-main">
            <div class="boss-portrait img-shell">
              <AppIcon name="skull" :size="26" />
              <img v-if="bossImgId" :src="bossImg('enemy', bossImgId, 's')" :alt="boss.name || 'Boss'" draggable="false" @error="hideBroken">
            </div>
            <div class="boss-title-text">
              <h2>{{ boss.name ? tBoss(boss.name) : '未知 Boss' }}</h2>
              <div class="boss-meta">
                <span v-if="boss.lv" class="meta-chip">Lv.{{ boss.lv }}</span>
                <span v-if="boss.attribute" class="meta-chip">{{ attributeLabels[boss.attribute] || `属性 ${boss.attribute}` }}属性</span>
              </div>
              <div v-if="combatBoss?.interruptText || combatBoss?.lastSpecialName" class="boss-special-alert">
                <div class="boss-special-head">敌方特殊技提示</div>
                <div v-if="combatBoss.lastSpecialName" class="boss-special-line"><span>最近发动</span><strong>{{ t(combatBoss.lastSpecialName) }}</strong></div>
                <div v-if="combatBoss.interruptText" class="boss-special-line"><span>当前条件</span><strong>{{ t(combatBoss.interruptText) }}</strong></div>
              </div>
            </div>
          </div>
          <div class="boss-side">
            <div v-if="joinId" class="raid-id-box" :title="`参战 ID：${joinId}`">
              <span class="raid-id-label">参战 ID</span>
              <code class="raid-id-value">{{ joinId }}</code>
              <button class="raid-copy-btn" :class="{ copied: joinIdCopied }" @click="copyJoinId">{{ joinIdCopied ? '已复制' : '复制' }}</button>
            </div>
            <div class="hp-percent">{{ formatPercent(hpPercent) }}</div>
          </div>
        </div>

        <div class="hp-block">
          <div class="hp-labels">
            <span>HP</span>
            <span><strong>{{ formatNumber(boss.hp) }}</strong> / {{ formatNumber(boss.hpMax) }}</span>
          </div>
          <div class="hp-track">
            <div class="hp-fill" :class="hpTone" :style="{ width: `${hpPercent * 100}%` }" />
          </div>
        </div>

        <div class="boss-stats">
          <div class="boss-stat">
            <span>回合</span>
            <strong>{{ battle.turn ?? '—' }}</strong>
          </div>
          <div class="boss-stat">
            <span>剩余时间</span>
            <strong>{{ remaining }}s</strong>
          </div>
          <div class="boss-stat">
            <span>参战人数</span>
            <strong>{{ battle.totalMembers || members.length }}</strong>
          </div>
          <div class="boss-stat">
            <span>特殊槽</span>
            <strong>{{ battle.gauge ?? '—' }}</strong>
          </div>
        </div>

        <div v-if="bossBuffs.length" class="boss-buff-section">
          <div class="boss-buff-head">
            <span>敌方 Buff</span>
            <span>{{ bossBuffs.length }} 个 · 第 {{ bossBuffTurn }} 回合</span>
          </div>
          <div class="boss-buff-list">
            <div
              v-for="(buff, index) in bossBuffs" :key="`${buff.status}-${index}`"
              class="boss-buff-item" :class="{ timed: buff.remaining !== null && buff.remaining !== undefined }"
              :title="buffTitle(buff)"
            >
              <img v-if="buffIcon(buff)" :src="buffIcon(buff)" alt="" @error="hideBroken">
              <span class="boss-buff-name">{{ buffDisplayName(buff) }}</span>
              <span class="boss-buff-remain">{{ buffRemainingText(buff) }}</span>
            </div>
          </div>
        </div>

        <div class="boss-footer">
          <span><AppIcon name="clock" :size="13" /> 最近更新 {{ formatTime(battle.updatedAt) }}</span>
          <span v-if="battle.questId">Quest {{ battle.questId }}</span>
        </div>
      </section>

      <section class="card room-card">
        <div class="card-heading">
          <div>
            <h3>房间成员</h3>
            <p>来自 start.json 与 WebSocket 成员加入事件，贡献按实时 mvpUpdate 排名</p>
          </div>
          <span class="heading-badge">{{ members.length }} 人</span>
        </div>
        <div v-if="contributionRanking.length" class="contribution-section">
          <div class="contribution-head">
            <span>贡献前六</span>
            <span>合计 {{ formatNumber(totalContribution) }}</span>
          </div>
          <div class="contribution-list">
            <div v-for="item in contributionRanking" :key="`${item.userId}-${item.rank}`" class="contribution-item" :class="{ self: item.isSelf }">
              <span class="contribution-rank">{{ item.rank || '—' }}</span>
              <span class="contribution-name">{{ item.nickname }}<em v-if="item.isSelf">（我）</em></span>
              <strong class="contribution-point">{{ formatNumber(item.contribution) }}</strong>
            </div>
          </div>
        </div>
        <div v-if="members.length" class="member-list">
          <div v-for="member in members" :key="member.userId" class="member-item">
            <div class="member-avatar">{{ (member.nickname || '?').slice(0, 1) }}</div>
            <div class="member-text">
              <div class="member-name">
                {{ member.nickname || '未知玩家' }}
                <span v-if="member.isHost" class="host-tag">房主</span>
              </div>
              <div class="member-id">ID {{ member.userId || '—' }}</div>
            </div>
          </div>
        </div>
        <div v-else class="empty-mini">暂无成员信息</div>

        <div v-if="battle.lastChat" class="chat-box">
          <div class="chat-title"><AppIcon name="chat" :size="13" /> 最新聊天</div>
          <div class="chat-message">
            <strong>{{ battle.lastChat.nickname }}</strong>
            <span>{{ battle.lastChat.content }}</span>
          </div>
        </div>
      </section>

      <section class="card combat-team-card">
        <div class="card-heading">
          <div>
            <h3>队伍角色与伤害</h3>
            <p>来自当前战斗记录，按角色统计造成的伤害类型与承受伤害；全队合计伤害 {{ formatNumber(teamTotalDamage) }} · 悬停技能查看描述</p>
          </div>
          <span class="heading-badge">{{ combatPlayers.length }} 名角色</span>
        </div>
        <div v-if="combatPlayers.length" class="team-grid">
          <article v-for="(player, index) in combatPlayers" :key="`${player.pid || index}-${index}`" class="team-member-card" :class="{ dead: player.isDead }">
            <div class="team-member-head">
              <div class="team-portrait img-shell">
                <AppIcon name="user" :size="34" />
                <img v-if="teamPlayerPortrait(player)" :src="teamPlayerPortrait(player)" alt="" draggable="false" @error="hideBroken">
              </div>
              <div class="team-member-info">
                <div class="team-member-name">{{ teamPlayerName(player, index) }}</div>
                <div class="team-member-meta">
                  <span>{{ teamPlayerRole(player) }}</span>
                  <span v-if="player.isDead" class="team-dead-tag">战斗不能</span>
                  <span>技能 {{ player.useAbilityCount }} · 奥义 {{ player.useSpecialSkillCount }}</span>
                </div>
                <div class="team-total-row">
                  <div class="team-total-damage">{{ formatNumber(damageBreakdown(player).total) }}</div>
                  <span class="team-damage-share">占比 {{ formatPercent(damageShare(player)) }}</span>
                </div>
              </div>
            </div>
            <div class="team-damage-bar" title="伤害类型构成">
              <span class="seg attack" :style="{ width: damageBreakdown(player).attackWidth }" title="普通攻击" />
              <span class="seg ability" :style="{ width: damageBreakdown(player).abilityWidth }" title="技能伤害" />
              <span class="seg special" :style="{ width: damageBreakdown(player).specialWidth }" title="奥义伤害" />
              <span class="seg other" :style="{ width: damageBreakdown(player).otherWidth }" title="其他伤害" />
            </div>
            <div class="team-damage-grid">
              <span><i class="dot attack" />普通攻击 <strong>{{ formatNumber(damageBreakdown(player).attack) }}</strong></span>
              <span><i class="dot ability" />技能 <strong>{{ formatNumber(damageBreakdown(player).ability) }}</strong></span>
              <span><i class="dot special" />奥义 <strong>{{ formatNumber(damageBreakdown(player).special) }}</strong></span>
              <span><i class="dot other" />其他 <strong>{{ formatNumber(damageBreakdown(player).other) }}</strong></span>
            </div>
            <div v-if="memberSkills(player).length" class="team-skills">
              <HoverTip
                v-for="(skill, skillIndex) in memberSkills(player)" :key="skillIndex"
                block
                :content="skill.description || ''"
                :title="skill.name"
              >
                <div class="team-skill-row" :style="{ borderLeftColor: skill.color }">
                  <div class="team-skill-head">
                    <img v-if="skill.iconUrl" class="team-skill-icon" :src="skill.iconUrl" alt="" draggable="false" @error="hideBroken">
                    <i v-else class="team-skill-dot" :style="{ background: skill.color }" />
                    <span class="team-skill-name">{{ skill.name }}</span>
                    <span v-if="skill.cooldown" class="team-skill-cd">{{ skill.cooldown }}</span>
                    <span class="team-skill-use">使用 {{ skill.usage }} 次</span>
                  </div>
                </div>
              </HoverTip>
            </div>
            <div class="team-taken-row">
              <span>承受伤害</span>
              <strong>{{ formatNumber(takenBreakdown(player).total) }}</strong>
              <div class="team-taken-bar" title="承受伤害构成">
                <span class="seg attack" :style="{ width: takenBreakdown(player).attackWidth }" />
                <span class="seg special" :style="{ width: takenBreakdown(player).superWidth }" />
                <span class="seg other" :style="{ width: takenBreakdown(player).otherWidth }" />
              </div>
            </div>
            <div class="team-taken-legend">
              <span>普攻 {{ formatNumber(takenBreakdown(player).attack) }}</span>
              <span>特动 {{ formatNumber(takenBreakdown(player).super) }}</span>
              <span>其他 {{ formatNumber(takenBreakdown(player).other) }}</span>
            </div>
          </article>
        </div>
        <div v-else class="empty-mini">本场战斗暂无角色伤害记录</div>
      </section>

      <section class="card combat-summon-card">
        <div class="card-heading">
          <div>
            <h3>召唤石信息</h3>
<p>当前编成召唤石与战斗中可用的召唤效果 · 悬停召唤石查看描述</p>
          </div>
          <span class="heading-badge">{{ teamSummons.length }} 个召唤石</span>
        </div>
        <div v-if="teamSummons.length || teamSupporter" class="combat-summon-grid">
          <HoverTip
            v-for="summon in teamSummons" :key="summon.key"
            block
            :content="summonTooltipContent(summon)"
            :title="summonName(summon)"
          >
            <article class="combat-summon-item">
              <div class="combat-summon-img img-shell">
                <AppIcon name="sparkles" :size="22" />
                <img v-if="summon.imageId" :src="assetImg('summon', summon.imageId, 's')" alt="" draggable="false" @error="hideBroken">
              </div>
              <div class="combat-summon-info">
                <div class="combat-summon-head">
                  <strong>{{ summonName(summon) }}</strong>
                  <span class="combat-role-tag">{{ summon.role }}</span>
                </div>
                <div class="combat-summon-meta">
                  <span v-if="summonAttribute(summon)">{{ summonAttribute(summon) }}属性</span>
                  <span>{{ summonCooldown(summon) }}</span>
                  <span v-if="summon.isLive">使用 {{ summon.useCount }} 次</span>
                </div>
                <div v-if="summon.skill" class="combat-summon-skill">{{ t(summon.skill) }}</div>
                <div v-if="summon.passiveSkill" class="combat-summon-skill">辅助：{{ t(summon.passiveSkill) }}</div>
              </div>
            </article>
          </HoverTip>
          <HoverTip
            v-if="teamSupporter"
            block
            :content="supporterTooltipContent(teamSupporter)"
            :title="supporterName(teamSupporter)"
          >
            <article class="combat-summon-item supporter-item">
              <div class="combat-summon-img img-shell">
                <AppIcon name="sparkles" :size="22" />
                <img v-if="supporterImage(teamSupporter)" :src="supporterImage(teamSupporter)" alt="" draggable="false" @error="hideBroken">
              </div>
              <div class="combat-summon-info">
                <div class="combat-summon-head">
                  <strong>{{ supporterName(teamSupporter) }}</strong>
                  <span class="combat-role-tag supporter">辅助召唤石</span>
                </div>
                <div class="combat-summon-meta">
                  <span v-if="summonAttribute(teamSupporter)">{{ summonAttribute(teamSupporter) }}属性</span>
                  <span>好友支援</span>
                </div>
                <div v-if="supporterWiki?.activeName || teamSupporter.skill" class="combat-summon-skill">{{ supporterWiki?.activeName || t(teamSupporter.skill) }}</div>
              </div>
            </article>
          </HoverTip>
        </div>
        <div v-else class="empty-mini">尚未读取到召唤石信息</div>
      </section>

      <section v-if="combatTurns.length" class="card combat-turns-card">
        <div class="card-heading">
          <div>
            <h3>每回合战斗详情</h3>
            <p>实时记录每回合 Boss HP 变化、伤害、承伤、角色伤害构成与行动列表</p>
          </div>
          <span class="heading-badge">{{ combatTurns.length }} 个回合</span>
        </div>
        <div class="combat-turn-list">
          <article v-for="(turn, index) in combatTurns" :key="`${turn.turn}-${index}`" class="combat-turn-item">
            <div class="combat-turn-head">
              <span class="combat-turn-num">Turn {{ turn.turn }}</span>
              <span class="combat-turn-hp">{{ (turn.bossHpEnd ?? turn.bossHpPercent ?? 0).toFixed(2) }}%</span>
              <span class="combat-turn-actions">{{ turn.actions?.length || 0 }} 次行动</span>
            </div>
            <div class="combat-turn-bar"><span :style="{ width: hpWidth(turn.bossHpEnd ?? turn.bossHpPercent) }" /></div>
            <div class="combat-turn-summary">
              <span>本回合伤害 <strong>{{ formatNumber(turn.totalDamage || 0) }}</strong></span>
              <span>承伤 <strong>{{ formatNumber(turn.totalDamageTaken || 0) }}</strong></span>
              <span>Boss HP <strong>{{ (turn.bossHpStart ?? turn.bossHpPercent ?? 0).toFixed(2) }}% → {{ (turn.bossHpEnd ?? turn.bossHpPercent ?? 0).toFixed(2) }}%</strong></span>
            </div>
            <div v-if="turn.playerDamage?.length" class="combat-turn-players">
              <div v-for="item in turn.playerDamage" :key="`${turn.turn}-${item.index}`" class="combat-turn-player">
                <span class="combat-turn-player-name">{{ turnPlayerName(item) }}</span>
                <strong>{{ formatNumber(item.total) }}</strong>
                <small>攻 {{ formatNumber(item.attack) }} · 技 {{ formatNumber(item.ability) }} · 奥 {{ formatNumber(item.special) }} · 他 {{ formatNumber(item.other) }}</small>
              </div>
            </div>
            <div v-if="turn.actions?.length" class="combat-turn-action-list">
              <span v-for="(action, actionIndex) in turn.actions" :key="`${turn.turn}-${actionIndex}`" class="combat-turn-action-chip">
                <img v-if="action.iconUrl" :src="iconCacheUrl(action.iconUrl)" alt="" draggable="false" @error="hideBroken">
                {{ turnActionLabel(action) }}{{ action.aim?.length ? ` ×${action.aim.length}` : '' }}
              </span>
            </div>
            <div v-if="turn.normalAttackInfo" class="combat-turn-normal">
              普通攻击：{{ turn.normalAttackInfo.hit || 0 }} 段 · 伤害 {{ formatNumber(turn.normalAttackInfo.total || 0) }}<template v-if="turn.normalAttackInfo.chain"> · 连锁 {{ turn.normalAttackInfo.chain }}</template>
            </div>
            <div v-if="turn.interrupt || turn.specialSkillFlag || turn.specialSkillInterrupt" class="combat-turn-flags">
              <span v-if="turn.specialSkillFlag" class="turn-flag">特殊技能</span>
              <span v-if="turn.specialSkillInterrupt" class="turn-flag danger">试炼打断</span>
              <span v-if="turn.interrupt" class="turn-interrupt-text">{{ t(turn.interrupt) }}</span>
            </div>
          </article>
        </div>
      </section>

      <section class="card log-card">
        <div class="card-heading">
          <div>
            <h3>战斗时间线</h3>
            <p>战斗开始、动作响应和 WebSocket 事件</p>
          </div>
          <span class="heading-badge">{{ logs.length }} 条</span>
        </div>
        <div v-if="logs.length" class="timeline">
          <div v-for="(log, index) in logs" :key="`${log.at}-${index}`" class="timeline-item">
            <span class="timeline-dot" />
            <div class="timeline-text">{{ t(log.text) }}</div>
            <span class="timeline-time">{{ formatTime(log.at) }}</span>
          </div>
        </div>
        <div v-else class="empty-mini">暂无战斗记录</div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.battle-status { display: inline-flex; align-items: center; gap: 7px; padding: 6px 12px; border-radius: 999px; font-size: calc(12px * var(--ui-font-scale)); font-weight: 550; border: 1px solid transparent; }
.battle-status.active { color: #ffad73; background: rgba(255, 146, 86, 0.1); border-color: rgba(255, 146, 86, 0.2); }
.battle-status.win { color: var(--green); background: rgba(74, 222, 128, 0.1); border-color: rgba(74, 222, 128, 0.2); }
.battle-status.lose { color: #ff8c8c; background: rgba(255, 107, 107, 0.1); border-color: rgba(255, 107, 107, 0.2); }
.status-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; box-shadow: 0 0 10px currentColor; }

.empty-state { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 46px 30px; gap: 10px; }
.empty-icon { width: 64px; height: 64px; border-radius: 20px; display: grid; place-items: center; color: #ffad73; background: rgba(255, 146, 86, 0.1); border: 1px solid rgba(255, 146, 86, 0.15); margin-bottom: 6px; }
.empty-state h2 { margin: 0; font-size: calc(18px * var(--ui-font-scale)); font-weight: 650; }
.empty-state p { margin: 0; max-width: 440px; font-size: calc(12.5px * var(--ui-font-scale)); line-height: 1.75; color: var(--muted); }
.empty-steps { display: flex; flex-direction: column; gap: 7px; margin: 12px 0 6px; text-align: left; }
.empty-step { display: flex; align-items: center; gap: 9px; font-size: calc(12px * var(--ui-font-scale)); color: var(--text-2); }
.empty-step span { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,255,255,0.06); font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); flex: none; }
.empty-step code { font-family: var(--mono); font-size: calc(11px * var(--ui-font-scale)); color: #d7e4f5; background: rgba(255,255,255,0.06); padding: 1px 5px; border-radius: 4px; }

.combat-layout { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.85fr); gap: 14px; align-items: stretch; }
.boss-card { grid-column: 1; display: flex; flex-direction: column; gap: 18px; background: radial-gradient(circle at 85% 0%, rgba(255, 98, 98, 0.12), transparent 45%), var(--surface); }
.contribution-section { display: flex; flex-direction: column; gap: 6px; padding: 9px 10px; border-radius: 10px; background: rgba(240, 197, 107, 0.05); border: 1px solid rgba(240, 197, 107, 0.14); }
.contribution-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.contribution-list { display: flex; flex-direction: column; gap: 4px; }
.contribution-item { display: flex; align-items: center; gap: 8px; padding: 4px 6px; border-radius: 6px; background: rgba(0,0,0,0.14); font-size: calc(10.5px * var(--ui-font-scale)); }
.contribution-item.self { background: rgba(90, 162, 255, 0.1); }
.contribution-rank { width: 18px; flex: none; text-align: center; font-family: var(--mono); font-size: calc(9.5px * var(--ui-font-scale)); color: #f2cf88; }
.contribution-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.contribution-name em { font-style: normal; color: var(--faint); font-size: calc(9px * var(--ui-font-scale)); }
.contribution-point { flex: none; font-variant-numeric: tabular-nums; color: #ffe2ae; }
.boss-special-alert { margin-top: 8px; padding: 8px 10px; border-radius: 9px; background: rgba(255, 146, 86, 0.08); border: 1px solid rgba(255, 146, 86, 0.22); display: flex; flex-direction: column; gap: 4px; }
.boss-special-head { font-size: calc(10px * var(--ui-font-scale)); font-weight: 600; color: #ffc38f; }
.boss-special-line { display: flex; align-items: baseline; gap: 8px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.boss-special-line span { flex: none; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }
.boss-special-line strong { color: #ffd7b0; font-weight: 600; }
.boss-buff-section { display: flex; flex-direction: column; gap: 8px; padding-top: 2px; }
.boss-buff-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); }
.boss-buff-head span:last-child { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); font-family: var(--mono); }
.boss-buff-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 6px; max-height: 250px; overflow-y: auto; padding-right: 2px; align-items: stretch; }
.boss-buff-item { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 6px 8px; border-radius: 8px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); font-size: calc(10.5px * var(--ui-font-scale)); color: var(--text-2); }
.boss-buff-item.timed { border-color: rgba(255,173,115,0.25); }
.boss-buff-item img { width: 34px; height: 34px; object-fit: contain; flex: none; }
.boss-buff-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.boss-buff-remain { flex: none; font-size: calc(9.5px * var(--ui-font-scale)); color: #ffc38f; white-space: nowrap; }
.room-card { grid-column: 2; grid-row: auto; }
.log-card, .combat-turns-card { grid-column: 1 / -1; }
.combat-turn-list { display: flex; flex-direction: column; gap: 8px; max-height: 520px; overflow-y: auto; padding-right: 3px; }
.combat-turn-item { padding: 9px 10px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); }
.combat-turn-head { display: flex; align-items: center; gap: 8px; font-size: calc(10.5px * var(--ui-font-scale)); }
.combat-turn-num { font-weight: 600; color: var(--text-2); }
.combat-turn-hp { margin-left: auto; color: #ffc38f; font-variant-numeric: tabular-nums; }
.combat-turn-actions { color: var(--faint); }
.combat-turn-bar { height: 4px; border-radius: 999px; background: rgba(255,255,255,0.06); overflow: hidden; margin: 6px 0; }
.combat-turn-bar span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #ff9d4d, #ff6b6b); transition: width 0.3s; }
.combat-turn-summary { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); margin-bottom: 5px; }
.combat-turn-summary strong { color: var(--text-2); font-variant-numeric: tabular-nums; }
.combat-turn-players { display: flex; flex-direction: column; gap: 3px; padding-top: 5px; margin-bottom: 5px; border-top: 1px dashed rgba(255,255,255,0.06); }
.combat-turn-player { display: grid; grid-template-columns: minmax(70px, 1fr) auto; gap: 2px 8px; font-size: calc(9.5px * var(--ui-font-scale)); }
.combat-turn-player-name { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.combat-turn-player strong { color: var(--text-2); font-variant-numeric: tabular-nums; }
.combat-turn-player small { grid-column: 1 / -1; font-size: calc(8.5px * var(--ui-font-scale)); color: var(--faint); }
.combat-turn-action-list { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.combat-turn-action-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; background: rgba(90,162,255,0.1); color: #9ac8ff; font-size: calc(10.5px * var(--ui-font-scale)); line-height: 1.2; }
.combat-turn-action-chip img { width: 26px; height: 26px; border-radius: 5px; object-fit: contain; flex: none; background: rgba(255,255,255,0.05); }
.combat-turn-normal { margin-top: 4px; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }
.combat-turn-flags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 5px; align-items: center; }
.combat-turn-flags .turn-flag { padding: 1px 5px; border-radius: 4px; background: rgba(240,197,107,0.12); color: var(--gold); font-size: calc(9px * var(--ui-font-scale)); }
.combat-turn-flags .turn-flag.danger { background: rgba(255,107,107,0.12); color: #ff9c9c; }
.combat-turn-flags .turn-interrupt-text { font-size: calc(9px * var(--ui-font-scale)); color: var(--muted); }
.combat-team-card, .combat-summon-card { grid-column: 1 / -1; }
.team-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 10px; align-items: stretch; }
.team-member-card { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 11px; background: rgba(255,255,255,0.024); border: 1px solid rgba(255,255,255,0.055); min-width: 0; }
.team-member-card.dead { opacity: 0.62; }
.team-member-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
.team-portrait { width: 74px; height: 102px; border-radius: 10px; flex: none; overflow: hidden; position: relative; display: grid; place-items: center; background: rgba(255,255,255,0.035); }
.team-portrait img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; }
.team-portrait > svg { position: absolute; z-index: 0; opacity: 0.4; }
.team-member-info { min-width: 0; flex: 1; }
.team-member-name { font-size: calc(12px * var(--ui-font-scale)); font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.team-member-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; margin-top: 2px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.team-dead-tag { color: #ff9c9c; }
.team-total-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-top: 4px; }
.team-total-damage { font-size: calc(16px * var(--ui-font-scale)); font-weight: 680; color: #ffdb9f; font-variant-numeric: tabular-nums; }
.team-damage-share { flex: none; font-size: calc(10px * var(--ui-font-scale)); font-weight: 600; color: #9ecbff; padding: 2px 6px; border-radius: 999px; background: rgba(90, 162, 255, 0.12); border: 1px solid rgba(90, 162, 255, 0.18); }
.team-damage-bar, .team-taken-bar { display: flex; height: 6px; border-radius: 999px; overflow: hidden; background: rgba(255,255,255,0.06); }
.team-damage-bar .seg, .team-taken-bar .seg { height: 100%; min-width: 0; }
.seg.attack { background: #ffad73; } .seg.ability { background: #5aa2ff; } .seg.special { background: #ff78be; } .seg.other { background: #9b7cff; }
.team-damage-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 8px; font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.team-damage-grid span { display: flex; align-items: center; gap: 4px; min-width: 0; }
.team-damage-grid strong { margin-left: auto; color: var(--text-2); font-weight: 550; font-variant-numeric: tabular-nums; }
.dot { width: 6px; height: 6px; border-radius: 2px; display: inline-block; flex: none; }
.dot.attack { background: #ffad73; } .dot.ability { background: #5aa2ff; } .dot.special { background: #ff78be; } .dot.other { background: #9b7cff; }
.team-skills { display: flex; flex-direction: column; gap: 4px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.05); }
.team-skill-row { padding: 7px 8px; border-radius: 8px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.04); border-left: 3px solid #94a3b8; }
.team-skill-dot { width: 10px; height: 10px; border-radius: 50%; flex: none; display: inline-block; }
.team-skill-icon { width: 30px; height: 30px; border-radius: 6px; object-fit: contain; flex: none; background: rgba(255,255,255,0.05); }
.team-skill-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.team-skill-name { min-width: 0; flex: 1; font-size: calc(10px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.team-skill-cd { flex: none; font-size: calc(8.5px * var(--ui-font-scale)); color: #9fcbff; }
.team-skill-use { flex: none; font-size: calc(8.5px * var(--ui-font-scale)); color: #ffc38f; font-variant-numeric: tabular-nums; }
.team-skill-desc { margin-top: 2px; font-size: calc(9px * var(--ui-font-scale)); line-height: 1.5; color: var(--muted); }
.team-taken-row { display: flex; align-items: center; gap: 7px; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.team-taken-row strong { color: var(--text-2); font-weight: 550; font-variant-numeric: tabular-nums; margin-right: auto; }
.team-taken-bar { width: 96px; height: 5px; flex: none; }
.team-taken-legend { display: flex; flex-wrap: wrap; gap: 3px 8px; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }
.combat-summon-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px; align-items: stretch; }
.combat-summon-item { display: flex; gap: 9px; align-items: flex-start; padding: 9px; border-radius: 10px; background: rgba(255,255,255,0.024); border: 1px solid rgba(255,255,255,0.05); min-width: 0; }
.combat-summon-item.supporter-item { border-color: rgba(240, 197, 107, 0.2); }
.combat-summon-img { width: 58px; height: 58px; flex: none; border-radius: 9px; position: relative; overflow: hidden; display: grid; place-items: center; background: rgba(255,255,255,0.035); }
.combat-summon-img img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; }
.combat-summon-img > svg { position: absolute; z-index: 0; opacity: 0.4; }
.combat-summon-info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
.combat-summon-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.combat-summon-head strong { font-size: calc(11.5px * var(--ui-font-scale)); font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.combat-role-tag { flex: none; font-size: calc(8.5px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; background: rgba(90,162,255,0.12); color: #9fcbff; }
.combat-role-tag.supporter { background: rgba(240,197,107,0.12); color: #f0d99a; }
.combat-summon-meta { display: flex; flex-wrap: wrap; gap: 4px 8px; font-size: calc(9px * var(--ui-font-scale)); color: var(--muted); }
.combat-summon-skill { font-size: calc(10px * var(--ui-font-scale)); color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.combat-summon-comment { margin: 1px 0 0; font-size: calc(9.5px * var(--ui-font-scale)); line-height: 1.55; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.boss-topline { display: flex; align-items: center; justify-content: space-between; }
.card-kicker { font-size: calc(10px * var(--ui-font-scale)); letter-spacing: 0.18em; color: #ff9c7c; font-weight: 700; }
.boss-title-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
.boss-title-main { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
.boss-title-text { min-width: 0; }
.boss-portrait { width: 76px; height: 76px; border-radius: 12px; flex: none; }
.boss-portrait img { object-fit: contain; padding: 3px; }
.boss-title-row h2 { margin: 0 0 9px; font-size: calc(23px * var(--ui-font-scale)); font-weight: 660; letter-spacing: 0.01em; }
.boss-meta { display: flex; flex-wrap: wrap; gap: 6px; }
.meta-chip { font-size: calc(11px * var(--ui-font-scale)); padding: 3px 8px; border-radius: 6px; background: rgba(255,255,255,0.055); color: var(--text-2); }
.boss-side { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; flex: none; }
.raid-id-box { display: flex; align-items: center; gap: 6px; padding: 5px 7px; border-radius: 8px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); }
.raid-id-label { font-size: calc(9px * var(--ui-font-scale)); color: var(--muted); white-space: nowrap; }
.raid-id-value { font-family: var(--mono); font-size: calc(10.5px * var(--ui-font-scale)); color: var(--text-2); white-space: nowrap; }
.raid-copy-btn { height: 22px; padding: 0 7px; border-radius: 5px; border: 1px solid rgba(90,162,255,0.28); background: rgba(90,162,255,0.1); color: #cfe5ff; font-size: calc(9px * var(--ui-font-scale)); cursor: pointer; font-family: inherit; }
.raid-copy-btn:hover { background: rgba(90,162,255,0.18); color: #fff; }
.raid-copy-btn.copied { border-color: rgba(74,222,128,0.3); background: rgba(74,222,128,0.12); color: #9be7b5; }
.hp-percent { font-size: calc(26px * var(--ui-font-scale)); font-weight: 700; font-variant-numeric: tabular-nums; color: #ffe3c2; letter-spacing: -0.02em; }
.hp-block { display: flex; flex-direction: column; gap: 8px; }
.hp-labels { display: flex; justify-content: space-between; font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); font-variant-numeric: tabular-nums; }
.hp-labels strong { color: var(--text); font-weight: 600; }
.hp-track { height: 12px; border-radius: 999px; background: rgba(255,255,255,0.06); overflow: hidden; box-shadow: inset 0 1px 3px rgba(0,0,0,0.35); }
.hp-fill { height: 100%; border-radius: inherit; transition: width 0.45s cubic-bezier(0.22, 1, 0.36, 1), background 0.3s; }
.hp-fill.high { background: linear-gradient(90deg, #ff9d4d, #ff6b6b); }
.hp-fill.mid { background: linear-gradient(90deg, #ffd166, #ff9d4d); }
.hp-fill.low { background: linear-gradient(90deg, #ff6b6b, #d64545); box-shadow: 0 0 16px rgba(255, 107, 107, 0.4); }
.boss-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 9px; }
.boss-stat { padding: 11px 12px; border-radius: 10px; background: rgba(255,255,255,0.032); border: 1px solid rgba(255,255,255,0.045); display: flex; flex-direction: column; gap: 4px; }
.boss-stat span { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.boss-stat strong { font-size: calc(16px * var(--ui-font-scale)); font-weight: 650; font-variant-numeric: tabular-nums; }
.boss-footer { display: flex; justify-content: space-between; align-items: center; padding-top: 12px; border-top: 1px solid var(--border); font-size: calc(11px * var(--ui-font-scale)); color: var(--faint); }
.boss-footer span { display: inline-flex; align-items: center; gap: 5px; }

.member-list { display: flex; flex-direction: column; gap: 4px; }
.member-item { display: flex; align-items: center; gap: 10px; padding: 7px 0; }
.member-avatar { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; font-size: calc(12px * var(--ui-font-scale)); font-weight: 650; color: #d9e6f8; background: linear-gradient(145deg, #27384f, #1a2638); border: 1px solid rgba(255,255,255,0.07); flex: none; }
.member-text { min-width: 0; }
.member-name { font-size: calc(12px * var(--ui-font-scale)); font-weight: 550; color: var(--text-2); display: flex; align-items: center; gap: 6px; }
.member-id { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); margin-top: 2px; font-family: var(--mono); }
.host-tag { font-size: calc(9px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; color: var(--gold); background: rgba(240, 197, 107, 0.12); font-weight: 600; }
.chat-box { margin-top: 14px; padding-top: 13px; border-top: 1px solid var(--border); }
.chat-title { display: flex; align-items: center; gap: 6px; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); margin-bottom: 7px; }
.chat-message { display: flex; flex-direction: column; gap: 3px; padding: 9px 11px; border-radius: 9px; background: rgba(255,255,255,0.035); font-size: calc(11.5px * var(--ui-font-scale)); line-height: 1.55; }
.chat-message strong { color: #9ecbff; font-weight: 600; }
.chat-message span { color: var(--text-2); }

.timeline { display: flex; flex-direction: column; }
.timeline-item { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.045); font-size: calc(12px * var(--ui-font-scale)); }
.timeline-item:last-child { border-bottom: none; padding-bottom: 0; }
.timeline-dot { width: 6px; height: 6px; border-radius: 50%; background: #ffad73; box-shadow: 0 0 7px rgba(255, 173, 115, 0.55); }
.timeline-text { color: var(--text-2); line-height: 1.55; }
.timeline-time { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--faint); font-variant-numeric: tabular-nums; }

@media (max-width: 1500px) {
  .combat-layout { grid-template-columns: 1fr; }
  .room-card, .log-card, .combat-team-card, .combat-summon-card { grid-column: 1; grid-row: auto; }
  .boss-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
