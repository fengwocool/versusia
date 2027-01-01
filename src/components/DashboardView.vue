<script setup>
import { computed, inject, onMounted, onUnmounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { bossImg, hideBroken, officialUrl } from '../gameAssets'
import { translateGbfReward, translateGbfText } from '../i18n/gbfZh'
import { formatNumber, formatTime, metaFor, shortPath } from '../utils'

const props = defineProps({
  state: { type: Object, required: true },
})

const coreView = inject('coreView', ref(null))
const refreshCoreView = inject('refreshCoreView', () => {})

const now = ref(Date.now())
let clock
onMounted(() => {
  clock = setInterval(() => { now.value = Date.now() }, 1000)
})
onUnmounted(() => clearInterval(clock))

const language = computed(() => ['zh', 'en'].includes(props.state.dataLanguage) ? props.state.dataLanguage : 'zh')
const t = value => translateGbfText(value, language.value)
const player = computed(() => props.state.player || {})
const stats = computed(() => props.state.stats || {})
const events = computed(() => props.state.events || [])
const dashboard = computed(() => coreView.value?.dashboard || {})

const hasPlayer = computed(() => Boolean(player.value.name || player.value.uid))
const initial = computed(() => (player.value.name || '?').trim().slice(0, 1).toUpperCase())

const captureRate = computed(() => {
  const captured = stats.value.captured || 0
  return captured ? Math.min(100, Math.round((stats.value.parsed / captured) * 100)) : 0
})

const profileTime = computed(() => {
  if (!player.value.profileUpdatedAt)
    return '尚未读取玩家资料'
  return `资料更新于 ${formatTime(player.value.profileUpdatedAt, true)}`
})

const distribution = computed(() => {
  const counts = new Map()
  for (const event of events.value) {
    const key = event.kind || 'other'
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const max = Math.max(1, ...counts.values())
  return [...counts.entries()]
    .map(([kind, count]) => ({ kind, count, label: metaFor(kind).label, color: metaFor(kind).color, width: `${Math.round((count / max) * 100)}%` }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
})

const recentEvents = computed(() => events.value.slice(0, 6))

const gachaInfo = computed(() => dashboard.value.gachaInfo || null)
const dailyCost = computed(() => dashboard.value.dailyCost || null)
const dailyRewards = computed(() => dailyCost.value?.rewardList || [])
const rewardTotal = computed(() => dailyRewards.value.reduce((sum, item) => sum + Number(item.count || 0), 0))
const dailyDateLabel = computed(() => dailyCost.value?.dateTime ? formatTime(dailyCost.value.dateTime, true).slice(5, 10) : '今日')
const activeEvents = computed(() => dashboard.value.eventList || [])
const sampoInfo = computed(() => dashboard.value.sampoInfo || null)
const skipQuest = computed(() => dashboard.value.skipQuest || { updateTime: 0, list: [] })
const skipQuestList = computed(() => skipQuest.value.list || [])
const joinedRaids = computed(() => dashboard.value.joinedRaid || [])
const displayItems = computed(() => dashboard.value.displayList || [])
const saveStoneDate = computed(() => Number(dashboard.value.saveStoneDate) || 0)

const totalStone = computed(() => {
  const stone = Number(player.value.stone) || 0
  const single = Number(player.value.tickets?.single) || 0
  const ten = Number(player.value.tickets?.ten) || 0
  return stone + single * 300 + ten * 3000
})

const savedDays = computed(() => {
  if (!saveStoneDate.value)
    return 0
  return Math.max(0, Math.floor((now.value - saveStoneDate.value * 1000) / 86400000))
})

const stoneSummary = computed(() => {
  const total = totalStone.value
  const fullIssues = Math.floor(total / 90000)
  const pulls = Math.floor((total % 90000) / 300)
  const parts = []
  if (fullIssues)
    parts.push(`${fullIssues}井`)
  if (pulls)
    parts.push(`${pulls}抽`)
  return parts.join(' ') || '0抽'
})

const eventLabels = {
  alchemist: '炼金活动',
  treasureraid: '战货活动',
  teamraid: '古战场',
  teamforce: '工会战',
  advent: '四象降临',
  godslayer: '神灭战',
  interlude: '转世外传',
  biography: '剧情活动',
  solotreasure: '剧情复刻',
  terra: '十天众战记',
}

const capabilities = [
  { title: '内嵌游戏视口', desc: 'WebContentsView + 独立登录分区', done: true },
  { title: 'CDP 网络采集', desc: 'XHR / Fetch 响应体 + WebSocket 帧', done: true },
  { title: '原版核心解析器', desc: 'parser / state / battle / party / drop 已接入', done: true },
  { title: 'SQLite 本地持久化', desc: '核心状态、事件、统计和窗口布局重启恢复', done: true },
  { title: '原版界面迁移', desc: '概览、战斗、记录、队伍、掉落已接入核心状态', done: true },
  { title: '调试事件流', desc: '接口列表、请求与响应预览', done: true },
]

function eventLabel(type) {
  return eventLabels[type] || type || '活动'
}

function missionProgress(mission) {
  if (!mission?.limit)
    return 0
  return Math.min(100, Math.round((Number(mission.number) / Number(mission.limit)) * 100))
}

function storedItemName(key) {
  const map = coreView.value?.itemNames || {}
  return map[key] || ''
}

function rewardLabel(reward) {
  const key = typeof reward === 'string' ? reward : reward?.key || ''
  if (!key)
    return '素材'
  const storedName = (typeof reward === 'object' && reward?.name) || storedItemName(key)
  if (language.value !== 'original') {
    const translated = translateGbfReward(key, reward?.imgId || '')
    if (translated)
      return translated
    if (storedName)
      return t(storedName) || storedName
  }
  if (storedName)
    return storedName
  if (key.includes('20004'))
    return '金'
  if (key.includes('215'))
    return '沙漏'
  if (key === 'artifact')
    return '神器'
  const idMatch = key.match(/^\d+_(\d+)$/)
  if (idMatch)
    return `素材 #${idMatch[1]}`
  return key.replace(/^item_/, '').replace(/_/g, ' ')
}
function rewardImage(reward) {
  if (!reward?.imgId)
    return ''
  return officialUrl(`/sp/assets/${reward.imgId}.jpg`)
}

function monitorImage(item) {
  if (!item?.imageId)
    return ''
  return officialUrl(`/sp/assets/item/article/s/${item.imageId}.jpg`)
}

function skipQuestImage(quest) {
  if (!quest?.thumbnailImage)
    return ''
  return officialUrl(`/sp/quest/assets/${quest.thumbnailImage}.png`)
}

function raidImage(raid) {
  if (!raid?.imgId)
    return ''
  return bossImg('summon', raid.imgId, 's')
}

function formatDuration(ms) {
  if (!ms || ms <= 0)
    return '00:00:00'
  const total = Math.floor(Number(ms) / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  return [hours, minutes, seconds].map(value => String(value).padStart(2, '0')).join(':')
}

function sampoRemaining() {
  if (!sampoInfo.value?.remainTime || sampoInfo.value.isFinished)
    return '—'
  return formatDuration(sampoInfo.value.remainTime - now.value)
}

function recoveryRemaining() {
  if (!sampoInfo.value?.recoveryRemainTime)
    return '—'
  return formatDuration(sampoInfo.value.recoveryRemainTime - now.value)
}

function refresh() {
  refreshCoreView?.()
}
</script>

<template>
  <div class="view">
    <header class="view-header">
      <div>
        <div class="eyebrow">DASHBOARD</div>
        <h1>概览</h1>
        <p>内嵌游戏页面，实时采集请求与 WebSocket，把太郎的核心能力搬到桌面端。</p>
      </div>
      <div class="header-actions">
        <button class="btn ghost" @click="refresh"><AppIcon name="reload" :size="14" /> 刷新</button>
        <div class="live-pill" :class="{ online: state.connection.attached }">
          <span class="pulse" />
          {{ state.connection.attached ? '采集运行中' : '等待连接' }}
        </div>
      </div>
    </header>

    <div class="dashboard-grid">
      <section class="card player-card">
        <div class="card-topline">
          <span class="card-kicker">CAPTAIN</span>
          <span class="mini-status" :class="{ ok: hasPlayer }">{{ hasPlayer ? '已识别' : '等待玩家资料' }}</span>
        </div>
        <div class="player-main">
          <div class="avatar">
            <span>{{ hasPlayer ? initial : '?' }}</span>
            <i class="avatar-ring" />
          </div>
          <div class="player-text">
            <template v-if="hasPlayer">
              <h2>{{ player.name || '未命名船长' }}</h2>
              <div class="player-meta">
                <span class="id-chip">ID {{ player.uid || '未知' }}</span>
                <span v-if="player.sex" class="id-chip soft">{{ player.sex === '1' ? '男性' : '女性' }}</span>
                <span v-if="player.guildName" class="id-chip guild" :title="player.guildName">骑空团 {{ player.guildName }}</span>
                <span v-else class="id-chip soft">未加入骑空团</span>
              </div>
              <div v-if="player.title" class="player-title" :title="player.title"><span>称号</span>{{ player.title }}</div>
            </template>
            <template v-else>
              <h2>等待识别玩家</h2>
              <p class="hint">在左侧游戏视口完成登录，并打开「我的主页」，资料会自动出现在这里。</p>
            </template>
            <div class="profile-time">
              <AppIcon name="clock" :size="13" />
              {{ profileTime }}
            </div>
          </div>
        </div>
        <div class="resource-row">
          <div class="resource">
            <span class="resource-label">宝晶石</span>
            <strong>{{ formatNumber(player.stone) }}</strong>
          </div>
          <div class="resource">
            <span class="resource-label">单抽券</span>
            <strong>{{ formatNumber(player.tickets?.single) }}</strong>
          </div>
          <div class="resource">
            <span class="resource-label">十连券</span>
            <strong>{{ formatNumber(player.tickets?.ten) }}</strong>
          </div>
        </div>
      </section>

      <section class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon blue"><AppIcon name="activity" :size="17" /></div>
          <div class="stat-value">{{ formatNumber(stats.captured) }}</div>
          <div class="stat-label">已采集接口</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon green"><AppIcon name="shield" :size="17" /></div>
          <div class="stat-value">{{ formatNumber(stats.parsed) }}</div>
          <div class="stat-label">已识别事件</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon violet"><AppIcon name="wifi" :size="17" /></div>
          <div class="stat-value">{{ formatNumber(stats.wsFrames) }}</div>
          <div class="stat-label">WebSocket 帧</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon orange"><AppIcon name="swords" :size="17" /></div>
          <div class="stat-value">{{ formatNumber(stats.battleActions) }}</div>
          <div class="stat-label">战斗动作</div>
        </div>
      </section>

      <!-- 原版首页卡片：抽卡资源 -->
      <section class="card stone-card">
        <div class="card-heading">
          <div>
            <h3>攒井与抽卡资源</h3>
            <p>{{ `攒井第 ${savedDays} 天` }}</p>
          </div>
          <span class="heading-badge accent">{{ stoneSummary }}</span>
        </div>
        <div class="stone-row">
          <div class="stone-item"><span>十连券</span><strong>{{ formatNumber(player.tickets?.ten ?? 0) }}</strong></div>
          <div class="stone-item"><span>单抽券</span><strong>{{ formatNumber(player.tickets?.single ?? 0) }}</strong></div>
          <div class="stone-item"><span>宝晶石</span><strong>{{ formatNumber(player.stone ?? 0) }}</strong></div>
        </div>
        <div class="card-foot">
          <template v-if="gachaInfo?.id">
            <span class="foot-tag">当前卡池 #{{ gachaInfo.id }}</span>
            <span v-if="gachaInfo.serviceEnd" class="foot-text">结束 {{ String(gachaInfo.serviceEnd).slice(0, 16) }}</span>
          </template>
          <span v-else class="foot-text">打开抽卡页后读取当前卡池</span>
        </div>
      </section>

      <!-- 原版首页卡片：每日统计 -->
      <section class="card daily-card">
        <div class="card-heading">
          <div>
            <h3>每日统计</h3>
            <p>{{ dailyCostDate }} · 今日消耗与素材</p>
          </div>
          <span class="heading-badge">{{ dailyRewards.length }} 种素材</span>
        </div>
        <div class="daily-tags">
          <span class="cost-tag ap"><span class="cost-pic"><AppIcon name="activity" :size="11" /></span>AP {{ formatNumber(dailyCost?.ap ?? 0) }}</span>
          <span class="cost-tag aap"><span class="cost-pic"><AppIcon name="crystal" :size="11" /></span>AAP {{ formatNumber(dailyCost?.aap ?? 0) }}</span>
          <span class="cost-tag bp"><span class="cost-pic"><AppIcon name="swords" :size="11" /></span>BP {{ formatNumber(dailyCost?.bp ?? 0) }}</span>
        </div>
        <div v-if="dailyRewards.length" class="daily-reward-row">
          <div v-for="reward in dailyRewards.slice(0, 6)" :key="reward.key" class="daily-reward" :title="`${rewardLabel(reward)} ×${reward.count}`">
            <span class="daily-reward-img">
              <AppIcon name="package" :size="12" />
              <img v-if="rewardImage(reward)" :src="rewardImage(reward)" alt="" draggable="false" @error="hideBroken">
            </span>
            <span class="daily-reward-name">{{ rewardLabel(reward) }}</span>
            <strong>×{{ reward.count }}</strong>
          </div>
          <div v-if="dailyRewards.length > 6" class="daily-more">+{{ dailyRewards.length - 6 }}</div>
        </div>
        <div v-else class="empty-mini small">完成副本结算后显示今日素材</div>
        <div class="card-foot">
          <span class="foot-text">累计获得 {{ formatNumber(rewardTotal) }} 件素材</span>
        </div>
      </section>

      <!-- 原版首页卡片：探险队 -->
      <section class="card sampo-card">
        <div class="card-heading">
          <div>
            <h3>探险队</h3>
            <p v-if="sampoInfo?.areaName">{{ t(sampoInfo.areaName) }}</p>
            <p v-else>尚未读取探险队信息</p>
          </div>
          <span v-if="sampoInfo?.areaName" class="heading-badge" :class="sampoInfo.isFinished ? 'accent' : 'warn'">{{ sampoInfo.isFinished ? '待机中' : '探险中' }}</span>
        </div>
        <template v-if="sampoInfo?.areaName">
          <div class="sampo-stats">
            <div><span>等级</span><strong>Lv.{{ sampoInfo.level ?? '—' }}</strong></div>
            <div><span>元气</span><strong>{{ sampoInfo.currentStamina ?? '—' }}/{{ sampoInfo.isFinished ? '-' : (sampoInfo.endStamina ?? '-') }}</strong></div>
            <div><span>体力上限</span><strong>{{ sampoInfo.maxStamina ?? '—' }}</strong></div>
          </div>
          <div class="sampo-timers">
            <div class="timer-row"><span>探险倒计时</span><strong>{{ sampoRemaining() }}</strong></div>
            <div class="timer-row"><span>元气全回复</span><strong>{{ recoveryRemaining() }}</strong></div>
          </div>
        </template>
        <div v-else class="empty-mini small">打开探险队页面后自动读取区域与倒计时</div>
      </section>

      <!-- 原版首页卡片：活动信息 -->
      <section class="card events-card">
        <div class="card-heading">
          <div>
            <h3>活动信息</h3>
            <p>进行中的活动与任务进度</p>
          </div>
          <span class="heading-badge">{{ activeEvents.length }} 个活动</span>
        </div>
        <div v-if="activeEvents.length" class="event-list">
          <div v-for="event in activeEvents.slice(0, 3)" :key="event.type" class="event-item">
            <div class="event-head">
              <span class="event-type">{{ eventLabel(event.type) }}</span>
              <span v-if="event.count" class="event-count">道具 {{ formatNumber(event.count) }}</span>
              <span class="event-updated">{{ event.updateTime ? formatTime(event.updateTime) : '' }}</span>
            </div>
            <div v-if="event.mission?.length" class="mission-list">
              <div v-for="(mission, index) in event.mission.slice(0, 3)" :key="index" class="mission-item">
                <div class="mission-head">
                  <span class="mission-desc">{{ mission.desc ? t(mission.desc) : t(mission.reward || '任务') }}</span>
                  <span class="mission-num">{{ mission.number }}/{{ mission.limit }}</span>
                </div>
                <div class="mission-track"><span :style="{ width: `${missionProgress(mission)}%` }" :class="{ done: mission.isAllComplete }" /></div>
              </div>
            </div>
          </div>
        </div>
        <div v-else class="empty-mini small">进入活动页面后显示任务进度</div>
      </section>

      <!-- 原版首页卡片：扫荡副本 -->
      <section class="card skip-card">
        <div class="card-heading">
          <div>
            <h3>扫荡副本</h3>
            <p>可扫荡次数</p>
          </div>
          <span class="heading-badge">{{ skipQuestList.length }} 个副本</span>
        </div>
        <div v-if="skipQuestList.length" class="skip-grid">
          <div v-for="quest in skipQuestList.slice(0, 6)" :key="quest.questId" class="skip-item" :class="{ done: !quest.limitedCount }" :title="`Quest ${quest.questId}`">
            <div class="skip-thumb img-shell">
              <AppIcon name="map" :size="18" />
              <img v-if="skipQuestImage(quest)" :src="skipQuestImage(quest)" alt="" draggable="false" @error="hideBroken">
              <span v-if="!quest.limitedCount" class="skip-done">Done</span>
            </div>
            <span class="skip-label">{{ quest.limitedCount ? `剩余 ${quest.limitedCount}` : '已完成' }}</span>
          </div>
        </div>
        <div v-else class="empty-mini small">打开扫荡副本页面后读取次数</div>
      </section>

      <!-- 原版首页卡片：素材监控 -->
      <section class="card monitor-card">
        <div class="card-heading">
          <div>
            <h3>素材监控</h3>
            <p>底部素材栏中的目标素材</p>
          </div>
          <span class="heading-badge">{{ displayItems.length }} 项</span>
        </div>
        <div v-if="displayItems.length" class="display-grid">
          <div v-for="item in displayItems.slice(0, 8)" :key="item.itemKey" class="display-item" :title="`${item.itemKey}${item.limit ? ` · 目标 ${item.limit}` : ''}`">
            <div class="display-img img-shell">
              <AppIcon name="package" :size="16" />
              <img v-if="monitorImage(item)" :src="monitorImage(item)" alt="" draggable="false" @error="hideBroken">
            </div>
            <span class="display-num" :class="{ maxed: item.limit && item.number >= item.limit }">{{ item.number }}</span>
            <span v-if="item.limit" class="display-limit">/{{ item.limit }}</span>
          </div>
        </div>
        <div v-else class="empty-mini small">通关副本后记录素材栏物品</div>
      </section>

      <!-- 原版首页卡片：参战副本 -->
      <section class="card joined-card">
        <div class="card-heading">
          <div>
            <h3>参战副本</h3>
            <p>正在参与的多人战</p>
          </div>
          <span class="heading-badge">{{ joinedRaids.length }} 个</span>
        </div>
        <div v-if="joinedRaids.length" class="joined-list">
          <div v-for="raid in joinedRaids.slice(0, 3)" :key="raid.raidId" class="joined-item">
            <div class="joined-img img-shell">
              <AppIcon name="flame" :size="18" />
              <img v-if="raidImage(raid)" :src="raidImage(raid)" alt="" draggable="false" @error="hideBroken">
            </div>
            <div class="joined-main">
              <div class="joined-head">
                <span class="joined-id">Raid {{ raid.raidId }}</span>
                <span class="joined-hp">{{ raid.hpWidth }}%</span>
              </div>
              <div class="joined-meta">
                <span>{{ raid.member?.number ?? 0 }}/{{ raid.member?.limit ?? 0 }} 人</span>
                <span>{{ formatDuration((raid.remainingTimestamp || 0) - now) }}</span>
              </div>
              <div class="joined-track"><span :style="{ width: `${Math.min(100, Number(raid.hpWidth) || 0)}%` }" /></div>
            </div>
          </div>
        </div>
        <div v-else class="empty-mini small">暂无正在参与的多人战</div>
      </section>

    </div>
  </div>
</template>

<style scoped>
.player-card { grid-column: span 7; display: flex; flex-direction: column; gap: 20px; background: radial-gradient(circle at 88% 0%, rgba(240, 197, 107, 0.13), transparent 42%), var(--surface); }
.card-topline { display: flex; align-items: center; justify-content: space-between; }
.card-kicker { font-size: calc(10px * var(--ui-font-scale)); letter-spacing: 0.18em; color: var(--gold); font-weight: 700; }
.mini-status { font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); padding: 3px 8px; border-radius: 999px; background: rgba(255,255,255,0.04); }
.mini-status.ok { color: var(--green); background: rgba(74, 222, 128, 0.09); }
.player-main { display: flex; align-items: center; gap: 18px; }
.avatar { position: relative; width: 72px; height: 72px; border-radius: 50%; display: grid; place-items: center; font-size: calc(28px * var(--ui-font-scale)); font-weight: 700; color: #1a1305; background: linear-gradient(135deg, #f4d58d, #c48c3b); flex: none; box-shadow: 0 8px 28px rgba(240, 197, 107, 0.18); }
.avatar-ring { position: absolute; inset: -5px; border-radius: 50%; border: 1px solid rgba(240, 197, 107, 0.28); }
.player-text { min-width: 0; display: flex; flex-direction: column; gap: 7px; }
.player-text h2 { margin: 0; font-size: calc(23px * var(--ui-font-scale)); font-weight: 650; letter-spacing: 0.01em; }
.player-meta { display: flex; flex-wrap: wrap; gap: 6px; }
.id-chip { font-size: calc(11px * var(--ui-font-scale)); padding: 3px 8px; border-radius: 6px; background: rgba(255,255,255,0.06); color: var(--text-2); font-variant-numeric: tabular-nums; }
.id-chip.soft { color: var(--muted); }
.id-chip.guild { color: #f0d99a; background: rgba(240, 197, 107, 0.1); }
.player-title { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; font-size: calc(11px * var(--ui-font-scale)); color: #e7cf9c; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.player-title span { flex: none; font-size: calc(9px * var(--ui-font-scale)); padding: 1px 5px; border-radius: 4px; background: rgba(240, 197, 107, 0.12); color: var(--gold); }
.hint { margin: 0; font-size: calc(12px * var(--ui-font-scale)); line-height: 1.7; color: var(--muted); max-width: 420px; }
.profile-time { display: flex; align-items: center; gap: 5px; font-size: calc(11px * var(--ui-font-scale)); color: var(--faint); }
.resource-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: auto; }
.resource { padding: 11px 13px; border-radius: 10px; background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.045); display: flex; flex-direction: column; gap: 4px; }
.resource-label { font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); }
.resource strong { font-size: calc(17px * var(--ui-font-scale)); font-weight: 650; font-variant-numeric: tabular-nums; }

.stats-grid { grid-column: span 5; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.stat-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px; display: flex; flex-direction: column; gap: 8px; position: relative; overflow: hidden; }
.stat-card::after { content: ''; position: absolute; right: -18px; bottom: -28px; width: 80px; height: 80px; border-radius: 50%; background: currentColor; opacity: 0.045; }
.stat-icon { width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; }
.stat-icon.blue { color: #7db8ff; background: rgba(90, 162, 255, 0.12); }
.stat-icon.green { color: #6ee7a8; background: rgba(74, 222, 128, 0.1); }
.stat-icon.violet { color: #b79cff; background: rgba(155, 124, 255, 0.12); }
.stat-icon.orange { color: #ffad73; background: rgba(255, 146, 86, 0.12); }
.stat-value { font-size: calc(26px * var(--ui-font-scale)); line-height: 1; font-weight: 680; font-variant-numeric: tabular-nums; margin-top: 2px; }
.stat-label { font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); }

/* --- Dashboard original-style cards --- */
.stone-card { grid-column: span 4; }
.daily-card { grid-column: span 4; }
.sampo-card { grid-column: span 4; }
.events-card { grid-column: span 6; }
.skip-card { grid-column: span 6; }
.monitor-card { grid-column: span 6; }
.joined-card { grid-column: span 6; }
.stone-card, .daily-card, .sampo-card, .events-card, .skip-card, .monitor-card, .joined-card { display: flex; flex-direction: column; }

.stone-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; }
.stone-item { padding: 9px 8px; border-radius: 9px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.045); display: flex; flex-direction: column; align-items: center; gap: 3px; }
.stone-item span { font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.stone-item strong { font-size: calc(16px * var(--ui-font-scale)); font-weight: 650; font-variant-numeric: tabular-nums; }
.card-foot { margin-top: auto; padding-top: 10px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); }
.foot-tag { padding: 2px 6px; border-radius: 4px; background: rgba(90,162,255,0.1); color: #9ac8ff; }
.foot-text { color: var(--faint); }

.daily-tags { display: flex; flex-wrap: wrap; gap: 5px; }
.cost-tag { display: inline-flex; align-items: center; gap: 4px; font-size: calc(10px * var(--ui-font-scale)); font-weight: 600; padding: 3px 7px 3px 4px; border-radius: 6px; }
.cost-pic { width: 17px; height: 17px; border-radius: 5px; display: grid; place-items: center; background: rgba(255,255,255,0.08); }
.cost-tag.ap { color: #8fe3b5; background: rgba(74,222,128,0.1); }
.cost-tag.aap { color: #9ac8ff; background: rgba(90,162,255,0.12); }
.cost-tag.bp { color: #ffa3a3; background: rgba(255,107,107,0.12); }
.daily-reward-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 9px; }
.daily-reward { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 2px 6px 2px 2px; border-radius: 7px; background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.045); font-size: calc(9px * var(--ui-font-scale)); color: var(--muted); }
.daily-reward-img { position: relative; display: grid; place-items: center; width: 24px; height: 24px; flex: none; border-radius: 5px; overflow: hidden; background: rgba(255,255,255,0.05); color: var(--faint); }
.daily-reward-img img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; }
.daily-reward-img > svg { position: absolute; z-index: 0; opacity: 0.4; }
.daily-reward-name { max-width: 66px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.daily-reward strong { color: #ffe2ae; font-weight: 600; flex: none; }
.daily-more { font-size: calc(10px * var(--ui-font-scale)); color: var(--faint); align-self: center; }

.sampo-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.sampo-stats div { padding: 8px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.045); display: flex; flex-direction: column; gap: 3px; }
.sampo-stats span { font-size: calc(9.5px * var(--ui-font-scale)); color: var(--muted); }
.sampo-stats strong { font-size: calc(11.5px * var(--ui-font-scale)); font-weight: 600; font-variant-numeric: tabular-nums; }
.sampo-timers { display: flex; flex-direction: column; gap: 5px; margin-top: 8px; }
.timer-row { display: flex; justify-content: space-between; font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); }
.timer-row strong { color: var(--text-2); font-variant-numeric: tabular-nums; font-weight: 600; }

.event-list { display: flex; flex-direction: column; gap: 9px; }
.event-item { padding: 9px 10px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); }
.event-head { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.event-type { font-size: calc(11.5px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.event-count { font-size: calc(9.5px * var(--ui-font-scale)); color: #ffc38f; background: rgba(255,146,86,0.1); padding: 2px 5px; border-radius: 4px; }
.event-updated { margin-left: auto; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); }
.mission-list { display: flex; flex-direction: column; gap: 5px; }
.mission-head { display: flex; justify-content: space-between; gap: 8px; font-size: calc(10px * var(--ui-font-scale)); color: var(--muted); }
.mission-desc { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mission-num { flex: none; font-family: var(--mono); font-size: calc(9.5px * var(--ui-font-scale)); color: var(--faint); }
.mission-track { height: 3px; border-radius: 999px; background: rgba(255,255,255,0.06); margin-top: 3px; overflow: hidden; }
.mission-track span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #5aa2ff, #5fd6c8); }
.mission-track span.done { background: linear-gradient(90deg, #4ade80, #5fd6c8); }

.skip-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.skip-item { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.skip-thumb { width: 100%; aspect-ratio: 1; border-radius: 8px; }
.skip-thumb img { object-fit: cover; }
.skip-item.done .skip-thumb { opacity: 0.55; }
.skip-done { position: absolute; z-index: 2; inset: 0; display: grid; place-items: center; background: rgba(0,0,0,0.45); color: #ff9c9c; font-size: calc(9px * var(--ui-font-scale)); font-weight: 700; }
.skip-label { font-size: calc(9px * var(--ui-font-scale)); color: var(--muted); text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.display-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
.display-item { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; }
.display-img { width: 100%; aspect-ratio: 1; border-radius: 8px; }
.display-img img { object-fit: contain; padding: 3px; }
.display-num { font-size: calc(10px * var(--ui-font-scale)); color: var(--text-2); font-variant-numeric: tabular-nums; }
.display-num.maxed { color: #ffa826; }
.display-limit { font-size: calc(8px * var(--ui-font-scale)); color: var(--faint); }

.joined-list { display: flex; flex-direction: column; gap: 8px; }
.joined-item { display: flex; gap: 9px; align-items: center; padding: 8px; border-radius: 9px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.045); }
.joined-img { width: 42px; height: 42px; border-radius: 9px; }
.joined-main { flex: 1; min-width: 0; }
.joined-head { display: flex; justify-content: space-between; font-size: calc(10.5px * var(--ui-font-scale)); }
.joined-id { color: var(--text-2); font-weight: 550; }
.joined-hp { color: #ffad73; font-variant-numeric: tabular-nums; }
.joined-meta { display: flex; justify-content: space-between; font-size: calc(9px * var(--ui-font-scale)); color: var(--faint); margin: 3px 0; }
.joined-track { height: 3px; border-radius: 999px; background: rgba(255,255,255,0.06); overflow: hidden; }
.joined-track span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #ff9d4d, #ff6b6b); }

.img-shell { position: relative; overflow: hidden; background: linear-gradient(150deg, #1a2638, #101824); border: 1px solid rgba(255,255,255,0.06); display: grid; place-items: center; color: var(--faint); flex: none; }
.img-shell img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; }
.img-shell > svg { position: absolute; z-index: 0; opacity: 0.5; }
.empty-mini.small { min-height: 68px; font-size: calc(10.5px * var(--ui-font-scale)); padding: 8px; }

.distribution-card { grid-column: span 7; }
.recent-card { grid-column: span 5; }
.bars { display: flex; flex-direction: column; gap: 10px; margin-top: 4px; }
.bar-row { display: grid; grid-template-columns: 78px minmax(0, 1fr) 28px; align-items: center; gap: 10px; font-size: calc(12px * var(--ui-font-scale)); }
.bar-label { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bar-track { height: 6px; border-radius: 999px; background: rgba(255,255,255,0.055); overflow: hidden; }
.bar-fill { height: 100%; border-radius: inherit; background: #5aa2ff; transition: width 0.35s ease; }
.bar-count { text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
.parse-progress { margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--border); }
.parse-meta { display: flex; justify-content: space-between; font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); margin-bottom: 7px; }
.parse-meta strong { color: var(--text-2); font-weight: 600; }
.progress-track { height: 4px; background: rgba(255,255,255,0.055); border-radius: 999px; overflow: hidden; }
.progress-fill { height: 100%; border-radius: inherit; background: linear-gradient(90deg, #5aa2ff, #5fd6c8); transition: width 0.4s ease; }

.recent-list { display: flex; flex-direction: column; gap: 2px; }
.recent-item { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px; align-items: start; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,0.045); }
.recent-item:last-child { border-bottom: none; padding-bottom: 0; }
.recent-text { min-width: 0; }
.recent-summary { font-size: calc(12px * var(--ui-font-scale)); color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.recent-url { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; font-family: var(--mono); }
.recent-time { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--faint); font-variant-numeric: tabular-nums; padding-top: 1px; }

.capability-card { grid-column: span 12; }
.capability-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.capability-item { display: flex; gap: 10px; padding: 11px 12px; background: rgba(255,255,255,0.028); border: 1px solid rgba(255,255,255,0.045); border-radius: 10px; }
.capability-item.pending { opacity: 0.58; }
.capability-check { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; flex: none; color: var(--green); background: rgba(74, 222, 128, 0.11); }
.capability-item.pending .capability-check { color: var(--muted); background: rgba(255,255,255,0.06); }
.capability-title { font-size: calc(12px * var(--ui-font-scale)); font-weight: 600; color: var(--text-2); }
.capability-desc { font-size: calc(10.5px * var(--ui-font-scale)); color: var(--muted); margin-top: 3px; line-height: 1.5; }
.next-note { display: flex; align-items: center; gap: 7px; margin-top: 13px; font-size: calc(11px * var(--ui-font-scale)); color: var(--muted); }
.next-note svg { color: var(--faint); flex: none; }
.demo-tip { display: flex; align-items: flex-start; gap: 8px; margin-top: 10px; padding: 10px 12px; border-radius: 9px; background: rgba(90, 162, 255, 0.07); border: 1px solid rgba(90, 162, 255, 0.13); font-size: calc(11.5px * var(--ui-font-scale)); line-height: 1.65; color: var(--text-2); }
.demo-tip svg { flex: none; color: #7db8ff; margin-top: 2px; }
.demo-tip code { background: rgba(255,255,255,0.08); padding: 1px 5px; border-radius: 4px; font-family: var(--mono); font-size: calc(10.5px * var(--ui-font-scale)); color: #dbe7f7; }

@media (max-width: 1100px) {
  .stone-card, .daily-card, .sampo-card, .events-card, .skip-card, .monitor-card, .joined-card, .player-card, .stats-grid, .distribution-card, .recent-card { grid-column: span 12; }
  .capability-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
