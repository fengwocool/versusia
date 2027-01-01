import { toRaw } from 'vue'
import * as coreState from './state'
import { registerClient } from './client'
import { battle } from './battle'
import { parseGameEvent } from './parser'
import { waitForClientStorageInitialization } from './storage/useClientStorage'
import { getRealTimeSpeed } from './utils/game'
import { getActionIcon } from './utils'
import { normalizeGameProxyConfig } from './gameProxy'
import { canUserScriptConnect, matchesUserScriptLocation, parseUserScript, parseUserScriptInput, validateUserScriptUrl } from './userScripts'
import { USER_SCRIPT_LIMITS } from './constants/userScripts'
import { getArtifactSkillName, isArtifactUnnecessary } from './artifact'
import { artifactSkillList } from './constants/artifact'
import { buildDungeonRoutePlan, getDungeonNodeIconPath, getDungeonNodeSummary, getDungeonStatusSummary } from './dungeon'
import { DUNGEON_MAP_HEIGHT, DUNGEON_MAP_WIDTH, DUNGEON_NODE_TYPE, DUNGEON_NORMAL_NODE_LIST, DUNGEON_SPECIAL_NODE_LIST } from './constants/dungeon'
import { resolveAbilityLearned, toKnownProgressLevel } from '../../shared/game-progress.mjs'

interface CoreRuntimeOptions {
  storage: any
  notify?: (payload: any) => void
  onError?: (context: string, error: unknown) => void
}

interface CoreStateEntry {
  key: string
  ref: { value: any }
  defaultValue: any
}

let runtimeOptions: CoreRuntimeOptions | undefined
let initialized = false

function cloneValue(value: unknown) {
  try {
    return structuredClone(toRaw(value))
  }
  catch {
    try {
      return JSON.parse(JSON.stringify(value))
    }
    catch {
      return value
    }
  }
}

// 在注册客户端之前记录所有状态 ref 的初始默认值，供“清空本地数据”时恢复。
const stateEntries: CoreStateEntry[] = []
for (const [key, value] of Object.entries(coreState)) {
  if (!value || typeof value !== 'object' || !('value' in (value as object)))
    continue
  stateEntries.push({
    key,
    ref: value as { value: any },
    defaultValue: cloneValue((value as { value: any }).value),
  })
}

function createStubApi() {
  return new Proxy({}, {
    get() {
      return async () => undefined
    },
  })
}

function cleanCombatText(value: any) {
  if (value === null || value === undefined)
    return ''
  return String(value)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeCombatBuff(buff: any, currentTurn = 0) {
  const endTurnCandidate = buff?.personal_debuff_end_turn ?? buff?.personal_buff_end_turn ?? buff?.end_turn
  const endTurn = Number(endTurnCandidate)
  let remaining = null
  if (Number.isFinite(endTurn) && endTurn > 0 && endTurn < 1000)
    remaining = Math.max(0, endTurn - (Number(currentTurn) || 0))
  else if (Number(buff?.remaining) > 0)
    remaining = Number(buff.remaining)
  else if (Number(buff?.remain) > 0)
    remaining = Number(buff.remain)
  const name = cleanCombatText(buff?.name ?? buff?.buff_name ?? buff?.status_name ?? '')
  return {
    status: String(buff?.status ?? ''),
    name: name || String(buff?.status ?? ''),
    detail: cleanCombatText(buff?.detail ?? buff?.description ?? buff?.comment ?? buff?.effect ?? buff?.explain ?? ''),
    isDebuff: Boolean(buff?.is_debuff),
    remaining,
  }
}

/** 将游戏 condition 接口返回的 Buff 名称/说明合并到当前战斗状态。 */
export function mergeCoreBossBuffMeta(items: unknown) {
  const list = Array.isArray(items) ? items : []
  if (!list.length)
    return 0
  const buffs = (coreState as any).battleInfo?.value?.buffInfo?.bossBuffs
  if (!Array.isArray(buffs) || !buffs.length)
    return 0
  const metaByStatus = new Map<string, any>()
  for (const raw of list) {
    if (!raw || typeof raw !== 'object')
      continue
    const item = raw as Record<string, any>
    const status = String(item.status ?? item.status_id ?? item.id ?? '')
    if (!status)
      continue
    metaByStatus.set(status, item)
    const base = status.split('_')[0]
    if (base && !metaByStatus.has(base))
      metaByStatus.set(base, item)
  }
  let merged = 0
  for (const buff of buffs) {
    if (!buff || typeof buff !== 'object')
      continue
    const status = String(buff.status ?? '')
    const meta = metaByStatus.get(status) || metaByStatus.get(status.split('_')[0])
    if (!meta)
      continue
    const name = cleanCombatText(meta.name ?? meta.buff_name ?? meta.status_name ?? meta.title ?? '')
    const detail = cleanCombatText(meta.detail ?? meta.description ?? meta.comment ?? meta.effect ?? meta.explain ?? meta.explanation ?? '')
    let changed = false
    if (name && !buff.name) {
      buff.name = name
      changed = true
    }
    else if (name && buff.name === status) {
      buff.name = name
      changed = true
    }
    if (detail && !buff.detail) {
      buff.detail = detail
      changed = true
    }
    if (changed)
      merged += 1
  }
  return merged
}

function buildCombatSection(core: any) {
  const battleInfo = core.battleInfo?.value || {}
  const bossInfo = battleInfo.bossInfo || null
  const memberInfo = Array.isArray(battleInfo.memberInfo) ? battleInfo.memberInfo : []
  const mvpInfo = Array.isArray(battleInfo.mvpInfo) ? battleInfo.mvpInfo : []
  const chatList = Array.isArray(battleInfo.chatList) ? battleInfo.chatList : []
  const buffInfo = battleInfo.buffInfo || {}
  const currentTurn = Number(bossInfo?.turn) || 0
  const summonInfo = battleInfo.summonInfo || {}
  const mapSummon = (summon: any) => {
    if (!summon || (!summon.id && !summon.image_id))
      return null
    return {
      id: String(summon.id ?? ''),
      name: String(summon.name ?? ''),
      imageId: String(summon.image_id ?? ''),
      attribute: summon.attribute ?? null,
      skill: String(summon.skill ?? ''),
      comment: String(summon.comment ?? ''),
      protectionName: String(summon.protection_name ?? ''),
      protection: String(summon.protection ?? ''),
      recast: summon.recast ?? '',
      startRecast: summon.start_recast ?? '',
      require: summon.require ?? '',
      used: Boolean(summon.used),
      isSubSkill: Boolean(summon.sub_skill_flag),
      isQuick: Boolean(summon.is_quick_summon),
      level: summon.level ?? '',
      evolution: summon.evolution ?? null,
    }
  }
  const records = Array.isArray(core.battleRecord?.value) ? core.battleRecord.value : []
  const currentRecord = bossInfo?.battleId
    ? records.find((record: any) => String(record.raid_id) === String(bossInfo.battleId)) || records[0]
    : records[0]
  const players = Array.isArray(currentRecord?.player) ? currentRecord.player : []
  const localNpcs = Array.isArray(core.localNpc?.value) ? core.localNpc.value : []
  const localNpcByMasterId = new Map<number, any>()
  for (const npc of localNpcs) {
    const masterId = Number(npc?.masterId)
    if (masterId > 0)
      localNpcByMasterId.set(masterId, npc)
  }
  const localJobAbilities = Array.isArray(core.localJobAbility?.value) ? core.localJobAbility.value : []
  const findJobAbilityIcon = (actionId: string) => {
    if (!actionId)
      return ''
    const hit = localJobAbilities.find((item: any) => String(item?.actionId ?? '') === actionId)
    return String(hit?.iconId ?? '')
  }
  const normalizeCombatAbilities = (list: any) => (Array.isArray(list) ? list : [])
    .filter((ability: any) => ability && typeof ability === 'object')
    .map((ability: any) => {
      const actionId = String(ability.actionId ?? ability.action_id ?? ability.id ?? '')
      const rawIcon = String(ability.iconId ?? ability.icon_id ?? ability.rawFields?.class_name ?? ability.class_name ?? '')
      return {
        name: String(ability.name ?? ability.skillName ?? ''),
        description: String(ability.description ?? ability.desc ?? ability.comment ?? ''),
        cooldown: ability.cooldown === null || ability.cooldown === undefined ? '' : String(ability.cooldown),
        actionId,
        iconId: rawIcon || findJobAbilityIcon(actionId),
        iconType: String(ability.iconType ?? ability.icon_type ?? ''),
        fa: Boolean(ability.fa),
      }
    })
  const namedAbilityCount = (list: any[]) => list.filter(ability => ability?.name).length
  const localDecks = Array.isArray(core.localDeck?.value) ? core.localDeck.value : []
  const currentPriority = String(core.currentDeckPriority?.value ?? '')
  const currentDeck = localDecks.find((deck: any) => String(deck?.priority ?? '') === currentPriority) || localDecks[0]
  const currentLeaderAbilities = normalizeCombatAbilities(currentDeck?.leader?.ability)
  const recordLeaderAbilities = normalizeCombatAbilities(currentRecord?.deck?.leader?.ability)
  const recordNpcList = Array.isArray(currentRecord?.deck?.npcs) ? currentRecord.deck.npcs : []
  const mapPlayer = (player: any, index: number) => {
    const isNpc = Boolean(player.is_npc)
    const masterId = Number(player.masterId) || 0
    const localNpc = isNpc && masterId ? localNpcByMasterId.get(masterId) : null
    const recordNpc = isNpc && masterId ? recordNpcList.find((npc: any) => Number(npc?.masterId) === masterId) : null
    const localAbilities = normalizeCombatAbilities(localNpc?.ability)
    const recordAbilities = normalizeCombatAbilities(recordNpc?.ability)
    const npcAbilities = namedAbilityCount(recordAbilities) > namedAbilityCount(localAbilities) ? recordAbilities : localAbilities
    const leaderAbilities = namedAbilityCount(recordLeaderAbilities) > namedAbilityCount(currentLeaderAbilities) ? recordLeaderAbilities : currentLeaderAbilities
    return {
      index,
      pid: player.pid || '',
      masterId: player.masterId ?? null,
      paramId: isNpc ? (localNpc?.paramId ?? recordNpc?.paramId ?? null) : null,
      isNpc,
      ability: isNpc ? npcAbilities : leaderAbilities,
    isDead: Boolean(player.is_dead),
    imageId: player.image_id || '',
    jobId: player.jobId ?? null,
    damage: {
      total: Number(player.damage?.total?.value) || 0,
      attack: Number(player.damage?.attack?.value) || 0,
      ability: Number(player.damage?.ability?.value) || 0,
      special: Number(player.damage?.special?.value) || 0,
      other: Number(player.damage?.other?.value) || 0,
    },
    damageTaken: {
      total: Number(player.damageTaken?.total?.value) || 0,
      attack: Number(player.damageTaken?.attack?.value) || 0,
      super: Number(player.damageTaken?.super?.value) || 0,
      other: Number(player.damageTaken?.other?.value) || 0,
    },
    useAbilityCount: Number(player.use_ability_count) || 0,
    useSpecialSkillCount: Number(player.use_special_skill_count) || 0,
    abilityUseCounts: player.ability_use_counts || {},
    abilityLastUsed: player.ability_last_used || {},
    condition: {
      buff: Array.isArray(player.condition?.buff) ? player.condition.buff.map((buff: any) => normalizeCombatBuff(buff, currentTurn)) : [],
      debuff: Array.isArray(player.condition?.debuff) ? player.condition.debuff.map((buff: any) => normalizeCombatBuff(buff, currentTurn)) : [],
    },
    }
  }
  const memberById = new Map<string, any>(memberInfo.map((member: any) => [String(member.userId ?? ''), member]))
  const selfId = String(core.userInfo?.value?.uid ?? '')
  const mvp = mvpInfo.map((item: any) => {
    const userId = String(item.userId ?? item.user_id ?? '')
    const member = memberById.get(userId)
    const contribution = Number(item.contribution ?? item.point) || 0
    return {
      userId,
      nickname: member?.nickname || item.nickname || (userId && userId === selfId ? core.userInfo?.value?.name || '' : '') || `玩家 ${userId}`,
      rank: Number(item.rank) || 0,
      point: contribution,
      contribution,
      damage: item.damage === undefined ? null : item.damage,
      isSelf: Boolean(item.isSelf || (selfId && userId === selfId)),
    }
  }).sort((a: any, b: any) => (a.rank || 9999) - (b.rank || 9999) || b.contribution - a.contribution).slice(0, 6)
  const recordMvpMembers = Array.isArray((currentRecord as any)?.mvpMembers)
    ? (currentRecord as any).mvpMembers.map((item: any) => ({
        userId: String(item.userId ?? ''),
        nickname: item.nickname || memberById.get(String(item.userId ?? ''))?.nickname || `玩家 ${item.userId ?? ''}`,
        rank: Number(item.rank) || 0,
        contribution: Number(item.contribution ?? item.point) || 0,
        damage: item.damage === undefined ? null : item.damage,
        isSelf: Boolean(item.isSelf),
      })).slice(0, 6)
    : []
  const actionQueue = Array.isArray(currentRecord?.actionQueue) ? currentRecord.actionQueue.slice(-8) : []
  return {
    active: Boolean(bossInfo),
    boss: bossInfo
      ? {
          name: bossInfo.name || '未知 Boss',
          hp: Number(bossInfo.hp) || 0,
          hpMax: Number(bossInfo.hpmax) || 0,
          hpPercent: Number(bossInfo.hpmax) ? Math.max(0, Math.min(1, Number(bossInfo.hp) / Number(bossInfo.hpmax))) : 0,
          turn: Number(bossInfo.turn) || 0,
          timer: Number(bossInfo.timer) || 0,
          countDownTime: Number(bossInfo.countDownTime) || 0,
          battleId: String(bossInfo.battleId ?? ''),
          questId: String(bossInfo.questId ?? ''),
          shareId: bossInfo.shareId || '',
          imgId: bossInfo.imgId || '',
          lv: bossInfo.lv ?? null,
          attribute: bossInfo.attribute ?? null,
          fellow: Number(bossInfo.fellow) || 1,
          limitNum: Number(bossInfo.limitNum) || 1,
          interruptText: bossInfo.interrupt_display_text || '',
          inLobby: Boolean(battleInfo.inLobby),
          leaderAttr: battleInfo.leaderAttr ?? null,
          lastSpecialName: bossInfo.lastSpecialName || '',
          lastSpecialAt: Number(bossInfo.lastSpecialAt) || 0,
          specialSkillFlag: Number(currentRecord?.special_skill_flag) || 0,
        }
      : null,
    members: memberInfo.map((member: any) => ({
      nickname: member.nickname || '未知玩家',
      userId: String(member.userId ?? ''),
      userRank: String(member.userRank ?? ''),
      jobIcon: member.jobIcon || '',
      attributeClass: member.attributeClass || '',
      isDead: Boolean(member.isDead),
      isHost: Boolean(member.isHost),
      groupNum: member.groupNum ?? 0,
    })),
    mvp,
    chat: chatList.slice(-10).map((item: any) => ({
      nickname: item.nickname || '',
      content: item.content || '',
      isStamp: Boolean(item.isStamp),
      timestamp: Number(item.timestamp) || 0,
    })),
    normalAttackInfo: battleInfo.normalAttackInfo || null,
    buffs: {
      boss: Array.isArray(buffInfo.bossBuffs) ? buffInfo.bossBuffs.map((buff: any) => normalizeCombatBuff(buff, currentTurn)) : [],
      player: Array.isArray(buffInfo.playerBuffs) ? buffInfo.playerBuffs.map((buff: any) => normalizeCombatBuff(buff, currentTurn)) : [],
    },
    summons: Array.isArray(summonInfo.summon)
      ? summonInfo.summon.map((item: any) => {
          const mapped = mapSummon(item)
          if (mapped)
            mapped.useCount = Number(currentRecord?.summon_use_counts?.[mapped.id]) || 0
          return mapped
        }).filter(Boolean)
      : [],
    supporter: mapSummon(summonInfo.supporter),
    record: currentRecord
      ? {
          raidId: String(currentRecord.raid_id ?? ''),
          questId: String(currentRecord.quest_id ?? ''),
          raidName: currentRecord.raid_name || '',
          imgId: currentRecord.imgId || '',
          turn: Number(currentRecord.turn) || 0,
          damage: currentRecord.damage || '0',
          point: Number(currentRecord.point) || 0,
          isWin: Boolean(currentRecord.isWin),
          isSolo: Boolean(currentRecord.isSolo),
          startTimestamp: Number(currentRecord.startTimestamp) || 0,
          endTimer: Number(currentRecord.endTimer) || 0,
          players: players.map(mapPlayer),
          mvpMembers: recordMvpMembers,
          deckLeaderAbility: Array.isArray(currentRecord?.deck?.leader?.ability)
            ? currentRecord.deck.leader.ability.map((ability: any) => ({
                name: ability?.name || '',
                description: ability?.description || '',
                cooldown: ability?.cooldown ?? '',
                actionId: ability?.actionId ?? ability?.action_id ?? '',
                iconId: ability?.iconId ?? ability?.icon_id ?? ability?.rawFields?.class_name ?? ability?.class_name ?? '',
                iconType: ability?.iconType ?? ability?.icon_type ?? '',
                fa: Boolean(ability?.fa),
              }))
            : [],
          deckNpcs: Array.isArray(currentRecord?.deck?.npcs)
            ? currentRecord.deck.npcs.map((npc: any) => ({
                paramId: npc?.paramId ?? null,
                masterId: npc?.masterId ?? null,
                name: npc?.name || '',
                imageId: npc?.imageId || npc?.image_id || '',
                ability: Array.isArray(npc?.ability) ? npc.ability : [],
              }))
            : [],
          actionQueue: actionQueue.map((turn: any) => ({
            turn: Number(turn.turn) || 0,
            bossHpPercent: Number(turn.bossHpPercent) || 0,
            specialSkillFlag: Number(turn.special_skill_flag) || 0,
            guardStatus: Array.isArray(turn.guard_status)
              ? turn.guard_status.map((guard: any) => ({ num: guard.num, guarded: Boolean(guard.is_guard_status) }))
              : [],
            interrupt: turn.interrupt_display_text || '',
            specialSkillInterrupt: Boolean(turn.special_skill_interrupt),
            bossHpStart: Number(turn.detail?.bossHpStart ?? turn.bossHpPercent) || 0,
            bossHpEnd: Number(turn.detail?.bossHpEnd ?? turn.bossHpPercent) || 0,
            totalDamage: Number(turn.detail?.totalDamage) || 0,
            totalDamageTaken: Number(turn.detail?.totalDamageTaken) || 0,
            playerDamage: Array.isArray(turn.detail?.playerDamage)
              ? turn.detail.playerDamage.filter((item: any) => Number(item?.total) > 0).map((item: any) => ({
                  index: Number(item.index) || 0,
                  pid: item.pid || '',
                  attack: Number(item.attack) || 0,
                  ability: Number(item.ability) || 0,
                  special: Number(item.special) || 0,
                  other: Number(item.other) || 0,
                  total: Number(item.total) || 0,
                }))
              : [],
            actions: Array.isArray(turn.actionList)
              ? turn.actionList.map((action: any) => ({
                  type: action?.type || '',
                  id: String(action?.id ?? ''),
                  name: action?.name || '',
                  iconUrl: action ? getActionIcon(action) || '' : '',
                  aim: Array.isArray(action?.aim) ? action.aim.map((item: any) => String(item)) : [],
                }))
              : [],
            normalAttackInfo: turn.normalAttackInfo || null,
          })),
        }
      : null,
  }
}

export function getCoreCombatSnapshot() {
  return JSON.parse(JSON.stringify({
    generatedAt: Date.now(),
    combat: buildCombatSection(coreState as any),
  }))
}

export async function initCoreRuntime(options: CoreRuntimeOptions) {
  runtimeOptions = options
  if (!initialized) {
    registerClient({
      type: 'desktop',
      api: createStubApi() as any,
      updates: { download: async () => {} } as any,
      storage: options.storage,
      notify: (payload: any) => options.notify?.(payload),
      message: () => {},
      confirm: async () => false,
      prompt: async () => null,
      copy: async () => {},
      loadUrl: async () => {},
      openExternalLink: () => {},
      openPopup: () => {},
    } as any)
    initialized = true
  }
  try {
    await waitForClientStorageInitialization()
    return true
  }
  catch (error) {
    runtimeOptions?.onError?.('初始化核心状态', error)
    return false
  }
}

export function parseCoreGameEvent(event: { url: string, requestData?: string | null, responseData?: any }) {
  if (!initialized)
    throw new Error('核心运行时尚未初始化')
  parseGameEvent({
    url: event.url,
    requestData: event.requestData ?? null,
    responseData: event.responseData,
  })
}

export function parseCoreWebSocket(payload: unknown) {
  if (!initialized || !payload || typeof payload !== 'object')
    return
  battle.handleWsPayloadJson(payload as any)
}

export function getCoreSnapshot() {
  const userInfo = (coreState.userInfo as any).value || {}
  const battleInfo = (coreState.battleInfo as any).value || {}
  const boss = battleInfo.bossInfo || null
  const memberInfo = Array.isArray(battleInfo.memberInfo) ? battleInfo.memberInfo : []
  const localDeck = (coreState.localDeck as any).value
  const battleRecord = (coreState.battleRecord as any).value
  const eventList = (coreState.eventList as any).value
  const questConfig = (coreState.questConfig as any).value
  const artifactList = (coreState.artifactList as any).value
  const gachaRecord = (coreState.gachaRecord as any).value
  const pendingDrops = (coreState.pendingDropInfoList as any).value
  const notificationItems = (coreState.notificationItem as any).value
  const questSettings = (coreState.questSetting as any).value
  const battleMemos = (coreState.battleMemo as any).value

  return {
    ready: initialized,
    player: {
      uid: userInfo.uid ? String(userInfo.uid) : '',
      name: typeof userInfo.name === 'string' ? userInfo.name : '',
      title: typeof userInfo.title === 'string' ? userInfo.title : '',
      guildName: typeof userInfo.guildName === 'string' ? userInfo.guildName : '',
      sex: userInfo.sex === '0' || userInfo.sex === '1' ? String(userInfo.sex) : '',
      stone: userInfo.stone === undefined || userInfo.stone === null ? null : Number(userInfo.stone),
      single: userInfo.legendticket === undefined || userInfo.legendticket === null ? null : Number(userInfo.legendticket),
      ten: userInfo.legendticket10 === undefined || userInfo.legendticket10 === null ? null : Number(userInfo.legendticket10),
      imgPc: typeof userInfo.imgPc === 'string' ? userInfo.imgPc : '',
    },
    battle: boss
      ? {
          bossName: boss.name || '未知 Boss',
          hp: Number(boss.hp) || 0,
          hpMax: Number(boss.hpmax) || 0,
          hpPercent: Number(boss.hpmax) ? Math.max(0, Math.min(1, Number(boss.hp) / Number(boss.hpmax))) : 0,
          lv: boss.lv ?? null,
          attribute: boss.attribute ?? null,
          turn: Number(boss.turn) || 0,
          timer: Number(boss.timer) || 0,
          battleId: String(boss.battleId ?? ''),
          questId: String(boss.questId ?? ''),
          shareId: boss.shareId || '',
          totalMembers: Number(boss.fellow) || Math.max(1, memberInfo.length),
          members: memberInfo.map((member: any) => ({
            userId: String(member.userId ?? ''),
            nickname: member.nickname || '未知玩家',
            isHost: Boolean(member.isHost),
            jobId: null,
          })),
          finished: false,
          result: '',
        }
      : null,
    counts: {
      decks: Array.isArray(localDeck) ? localDeck.length : 0,
      battleRecords: Array.isArray(battleRecord) ? battleRecord.length : 0,
      events: Array.isArray(eventList) ? eventList.length : 0,
      quests: Array.isArray(questConfig) ? questConfig.length : 0,
      questSettings: Array.isArray(questSettings) ? questSettings.length : 0,
      artifacts: Array.isArray(artifactList) ? artifactList.length : 0,
      gachaRecords: Array.isArray(gachaRecord) ? gachaRecord.length : 0,
      pendingDrops: Array.isArray(pendingDrops) ? pendingDrops.length : 0,
      notificationItems: Array.isArray(notificationItems) ? notificationItems.length : 0,
      battleMemos: Array.isArray(battleMemos) ? battleMemos.length : 0,
    },
  }
}

export function getCoreViewSnapshot() {
  const core = coreState as any
  const decks = Array.isArray(core.localDeck?.value) ? core.localDeck.value : []
  const npcs = Array.isArray(core.localNpc?.value) ? core.localNpc.value : []
  const localWeaponsForSkill = Array.isArray(core.localWeaponList?.value) ? core.localWeaponList.value : []
  const resolveWeaponSkillLevel = (weapon: any) => {
    if (!weapon)
      return weapon
    const explicit = weapon.skillLevel
    if (explicit !== undefined && explicit !== null && String(explicit).trim() !== '')
      return weapon
    const candidates = localWeaponsForSkill.filter((item: any) => Number(item?.masterId) === Number(weapon.masterId))
    const exact = weapon.paramId ? candidates.find((item: any) => Number(item?.paramId) === Number(weapon.paramId)) : null
    const used = candidates.find((item: any) => item?.isUsed)
    const fallback = used || candidates.slice().sort((a: any, b: any) => (Number(b?.skillLevel) || 0) - (Number(a?.skillLevel) || 0))[0]
    const level = exact?.skillLevel ?? fallback?.skillLevel
    return level === undefined || level === null ? weapon : { ...weapon, skillLevel: level }
  }
  const resolvedDecks = decks.map((deck: any) => ({
    priority: String(deck.priority ?? ''),
    attr: deck.attr ?? null,
    leader: deck.leader ?? null,
    weapons: Array.isArray(deck.weapons) ? deck.weapons.map(resolveWeaponSkillLevel) : [],
    summons: Array.isArray(deck.summons)
      ? deck.summons.map((summon: any, index: number) => ({
          ...summon,
          slotType: summon?.slotType || (summon?.isMain || index === 0 ? 'main' : index < 5 ? 'sub' : 'assist'),
        }))
      : [],
    npcs: (Array.isArray(deck.npcs) ? deck.npcs : []).map((paramId: any) => {
      const id = Number(paramId)
      return npcs.find((npc: any) => Number(npc.paramId) === id) ?? { paramId: id, isAugment: false, style: 1 }
    }),
    effects: Array.isArray(deck.effects) ? deck.effects : [],
    enhance: deck.enhance ?? null,
    supporter: deck.supporter ?? null,
    learningAbilityList: deck.learningAbilityList ?? null,
    createTime: deck.createTime ?? null,
  }))
  const records = Array.isArray(core.battleRecord?.value) ? core.battleRecord.value : []
  const recordLimit = getCoreBattleRecordLimit()
  const historyRecords = records.slice(0, Math.max(20, recordLimit)).map((record: any) => {
    const realTime = getRealTimeSpeed(record as any)
    return {
      raidId: String(record.raid_id ?? ''),
      questId: String(record.quest_id ?? ''),
      raidName: record.raid_name || '未知副本',
      imgId: record.imgId || '',
      turn: Number(record.turn) || 0,
      startTimestamp: Number(record.startTimestamp) || 0,
      startTimer: Number(record.startTimer) || 0,
      endTimer: Number(record.endTimer) || 0,
      timeText: realTime.time || '',
      speedText: realTime.set || '-',
      speed: realTime.speed || 0,
      damage: record.damage || '0',
      damageNumber: Number(String(record.damage ?? '0').replace(/,/g, '')) || 0,
      point: Number(record.point) || 0,
      mvpMembers: Array.isArray(record.mvpMembers)
        ? record.mvpMembers.slice(0, 6).map((item: any) => ({
            userId: String(item.userId ?? ''),
            nickname: item.nickname || `玩家 ${item.userId ?? ''}`,
            rank: Number(item.rank) || 0,
            contribution: Number(item.contribution ?? item.point) || 0,
            damage: item.damage === undefined ? null : item.damage,
            isSelf: Boolean(item.isSelf),
          }))
        : [],
      isSolo: Boolean(record.isSolo),
      isWin: Boolean(record.isWin),
      noReload: Boolean(record.noReload),
      deck: record.deck
        ? {
            priority: String(record.deck.priority ?? ''),
            attr: record.deck.attr ?? null,
            leaderMasterId: record.deck.leader?.masterId ?? null,
            leaderImageId: record.deck.leader?.imageId ?? '',
            npcCount: Array.isArray(record.deck.npcs) ? record.deck.npcs.length : 0,
            weaponCount: Array.isArray(record.deck.weapons) ? record.deck.weapons.filter((weapon: any) => weapon?.imageId).length : 0,
            summonCount: Array.isArray(record.deck.summons) ? record.deck.summons.filter((summon: any) => summon?.imageId).length : 0,
            weapons: Array.isArray(record.deck.weapons)
              ? record.deck.weapons.filter((weapon: any) => weapon?.imageId || weapon?.masterId).map((weapon: any) => ({
                  masterId: Number(weapon.masterId ?? weapon.id ?? 0) || 0,
                  imageId: String(weapon.imageId || ''),
                  level: weapon.level === undefined || weapon.level === null ? '' : String(weapon.level),
                  skillLevel: weapon.skillLevel === undefined || weapon.skillLevel === null ? null : Number(weapon.skillLevel),
                  arousalForm: Number(weapon.arousalForm) || 0,
                  augmentSkill: String(weapon.augmentSkill || ''),
                  isMain: Boolean(weapon.isMain),
                  skill: Array.isArray(weapon.skill)
                    ? weapon.skill.filter(Boolean).map((skill: any) => ({
                        type: String(skill.type || ''),
                        description: String(skill.description || ''),
                        image: String(skill.image || ''),
                      }))
                    : [],
                }))
              : [],
            summons: Array.isArray(record.deck.summons)
              ? record.deck.summons.filter((summon: any) => summon?.imageId || summon?.masterId).map((summon: any) => ({
                  masterId: Number(summon.masterId ?? 0) || 0,
                  imageId: String(summon.imageId || ''),
                  slotType: String(summon.slotType || (summon.isMain ? 'main' : 'sub')),
                  isMain: Boolean(summon.isMain),
                  isQuick: Boolean(summon.isQuick),
                  skillName: String(summon.skillName || ''),
                  skillComment: String(summon.skillComment || ''),
                  subSkillName: String(summon.subSkillName || ''),
                  subSkillComment: String(summon.subSkillComment || ''),
                }))
              : [],
            supporter: record.deck.supporter
              ? {
                  masterId: Number(record.deck.supporter.summonId ?? record.deck.supporter.masterId ?? 0) || 0,
                  imageId: String(record.deck.supporter.imageId || ''),
                }
              : null,
            npcs: Array.isArray(record.deck.npcs)
              ? record.deck.npcs.filter(Boolean).map((npc: any) => ({
                  paramId: Number(npc.paramId) || 0,
                  masterId: Number(npc.masterId) || 0,
                  name: String(npc.name || ''),
                  evoName: String(npc.evoName || ''),
                  imageId: String(npc.deckImageId || npc.imageId || ''),
                  attribute: Number(npc.attribute) || 0,
                  level: Number(npc.level) || null,
                  maxLevel: Number(npc.maxLevel) || null,
                  evolution: Number(npc.evolution) || null,
                  hp: Number(npc.hp) || null,
                  attack: Number(npc.attack) || null,
                  bonusHp: Number(npc.bonusHp) || null,
                  bonusAttack: Number(npc.bonusAttack) || null,
                  lbClass: Number(npc.lbClass) || null,
                  lbPoints: Number(npc.lbPoints) || null,
                  lbNextCost: Number(npc.lbNextCost) || null,
                  lbNodes: Array.isArray(npc.lbNodes)
                    ? npc.lbNodes.map((node: any) => ({
                        id: String(node.id ?? ''),
                        name: String(node.name ?? ''),
                        kind: String(node.kind ?? ''),
                        currentLevel: Number(node.currentLevel) || 0,
                        maxLevel: Number(node.maxLevel) || 0,
                        requireLp: Array.isArray(node.requireLp) ? node.requireLp.map((v: any) => Number(v) || 0) : [],
                        display: Array.isArray(node.display) ? node.display.map((v: any) => String(v ?? '')) : [],
                      }))
                    : [],
                  lbPlan: npc.lbPlan && typeof npc.lbPlan === 'object'
                    ? {
                        levels: npc.lbPlan.levels && typeof npc.lbPlan.levels === 'object' ? { ...npc.lbPlan.levels } : {},
                        updatedAt: Number(npc.lbPlan.updatedAt) || 0,
                      }
                    : null,
                  arousalLevel: Number(npc.arousalLevel) || null,
                  arousalForm: Number(npc.arousalForm) || null,
                  awakeningForm: Number(npc.awakeningForm) || null,
                  awakeningFormName: String(npc.awakeningFormName || ''),
                  exlb: Array.isArray(npc.exlb)
                    ? npc.exlb.filter(Boolean).map((group: any) => ({
                        type: String(group.type || ''),
                        bonus: Array.isArray(group.bonus)
                          ? group.bonus.filter(Boolean).map((bonus: any) => ({
                              icon: String(bonus.icon || ''),
                              name: String(bonus.name || ''),
                              value: String(bonus.value || ''),
                            }))
                          : [],
                      }))
                    : [],
                  masteryBonus: Array.isArray(npc.masteryBonus)
                    ? npc.masteryBonus.filter(Boolean).map((group: any) => ({
                        type: String(group.type || ''),
                        bonus: Array.isArray(group.bonus)
                          ? group.bonus.filter(Boolean).map((bonus: any) => ({
                              icon: String(bonus.icon || ''),
                              name: String(bonus.name || ''),
                              value: String(bonus.value || ''),
                            }))
                          : [],
                      }))
                    : [],
                  artifactId: Number(npc.artifactId) || null,
                  artifactName: String(npc.artifactName || ''),
                  artifactMaxLevel: Number(npc.artifactMaxLevel) || null,
                  artifact: Array.isArray(npc.artifact)
                    ? npc.artifact.filter(Boolean).map((skill: any) => ({
                        id: Number(skill.id) || 0,
                        name: String(skill.name || ''),
                        value: String(skill.value ?? ''),
                        icon: String(skill.icon || ''),
                        level: Number(skill.level) || 0,
                      }))
                    : [],
                  specialSkill: npc.specialSkill && typeof npc.specialSkill === 'object'
                    ? {
                        name: String(npc.specialSkill.name || ''),
                        description: String(npc.specialSkill.description || ''),
                        recast: String(npc.specialSkill.recast || ''),
                      }
                    : null,
                  ability: Array.isArray(npc.ability)
                    ? npc.ability.filter(Boolean).map((ability: any) => ({
                        name: String(ability.name || ''),
                        description: String(ability.description || ''),
                        cooldown: String(ability.cooldown || ''),
                        iconType: String(ability.iconType || ''),
                        fa: Boolean(ability.fa),
                      }))
                    : [],
                }))
              : [],
          }
        : null,
      players: Array.isArray(record.player)
        ? record.player.map((player: any) => ({
            pid: player.pid,
            masterId: player.masterId ?? null,
            isNpc: Boolean(player.is_npc),
            isDead: Boolean(player.is_dead),
            imageId: player.image_id || '',
            jobId: player.jobId ?? null,
            useAbilityCount: Number(player.use_ability_count) || 0,
            useSpecialSkillCount: Number(player.use_special_skill_count) || 0,
            abilityUseCounts: player.ability_use_counts || {},
            damage: player.damage || null,
            damageTaken: player.damageTaken || null,
          }))
        : [],
      turns: Array.isArray(record.actionQueue)
        ? record.actionQueue.map((turn: any) => ({
            turn: Number(turn.turn) || 0,
            bossHpPercent: Number(turn.bossHpPercent) || 0,
            specialSkillFlag: Number(turn.special_skill_flag) || 0,
            actionCount: Array.isArray(turn.actionList) ? turn.actionList.length : 0,
            actionTypes: Array.isArray(turn.actionList)
              ? [...new Set(turn.actionList.map((action: any) => action.type).filter(Boolean))]
              : [],
            interrupt: turn.interrupt_display_text || '',
            specialSkillInterrupt: Boolean(turn.special_skill_interrupt),
            bossHpStart: Number(turn.detail?.bossHpStart ?? turn.bossHpPercent) || 0,
            bossHpEnd: Number(turn.detail?.bossHpEnd ?? turn.bossHpPercent) || 0,
            totalDamage: Number(turn.detail?.totalDamage) || 0,
            totalDamageTaken: Number(turn.detail?.totalDamageTaken) || 0,
            playerDamage: Array.isArray(turn.detail?.playerDamage)
              ? turn.detail.playerDamage.filter((item: any) => Number(item?.total) > 0).map((item: any) => ({
                  index: Number(item.index) || 0,
                  pid: item.pid || '',
                  attack: Number(item.attack) || 0,
                  ability: Number(item.ability) || 0,
                  special: Number(item.special) || 0,
                  other: Number(item.other) || 0,
                  total: Number(item.total) || 0,
                }))
              : [],
            playerDamageTaken: Array.isArray(turn.detail?.playerDamageTaken)
              ? turn.detail.playerDamageTaken.filter((item: any) => Number(item?.total) > 0).map((item: any) => ({
                  index: Number(item.index) || 0,
                  pid: item.pid || '',
                  attack: Number(item.attack) || 0,
                  super: Number(item.super) || 0,
                  other: Number(item.other) || 0,
                  total: Number(item.total) || 0,
                }))
              : [],
            actions: Array.isArray(turn.actionList)
              ? turn.actionList.map((action: any) => ({
                  type: action.type || '',
                  id: action.id || '',
                  name: action.name || '',
                  icon: action.icon || '',
                  iconUrl: getActionIcon(action) || '',
                  aimCount: Array.isArray(action.aim) ? action.aim.length : 0,
                }))
              : [],
            normalAttackInfo: turn.normalAttackInfo || null,
          }))
        : [],
      actionCount: Array.isArray(record.actionQueue)
        ? record.actionQueue.reduce((sum: number, turn: any) => sum + (Array.isArray(turn.actionList) ? turn.actionList.length : 0), 0)
        : 0,
    }
  })

  const activeEvents = Array.isArray(core.eventList?.value)
    ? core.eventList.value.filter((event: any) => event?.isActive).map((event: any) => ({
        type: event.type,
        isActive: Boolean(event.isActive),
        count: Number(event.count) || 0,
        updateTime: Number(event.updateTime) || 0,
        mission: Array.isArray(event.mission)
          ? event.mission.slice(0, 12).map((mission: any) => ({
              reward: mission.reward || '',
              desc: mission.desc || '',
              number: Number(mission.number) || 0,
              limit: Number(mission.limit) || 0,
              isAllComplete: Boolean(mission.isAllComplete),
              isDailyMission: Boolean(mission.isDailyMission),
            }))
          : [],
      }))
    : []

  const artifactsRaw = Array.isArray(core.artifactList?.value) ? core.artifactList.value : []
  const artifactRule = core.artifactRule?.value || {}
  const artifactUsage = core.artifactUsage?.value || {}
  const recommendedSkillIds = Array.isArray(artifactUsage.filterList)
    ? artifactUsage.filterList.map((item: any) => Number(item.skillId)).filter(Boolean)
    : []
  const skillSlots = ['skill1_info', 'skill2_info', 'skill3_info', 'skill4_info'] as const
  const allArtifactSkills = Object.values(artifactSkillList).flat() as any[]
  const skillGroups = Object.entries(artifactSkillList).map(([group, list]: any, index) => ({
    group,
    label: ['I 类技能', 'II 类技能', 'III 类技能'][index] || group,
    items: list.map((skill: any) => ({
      skillId: skill.skillId,
      nameZh: skill.nameZh,
      filterId: skill.filterId,
    })),
  }))
  const ruleSummary = { limit: Number(artifactRule.limit) || 0, useful: 0, unnecessary: 0, locked: 0 }
  for (const skill of allArtifactSkills) {
    const value = artifactRule[skill.skillId]
    if (value === 0)
      ruleSummary.unnecessary += 1
    else if (value === 2)
      ruleSummary.locked += 1
    else
      ruleSummary.useful += 1
  }
  const artifactList = artifactsRaw.map((artifact: any, index: number) => {
    const skills = skillSlots.map((slot) => {
      const skill = artifact?.[slot]
      if (!skill)
        return null
      const baseSkillId = Math.floor(Number(skill.skill_id) / 10)
      return {
        slot,
        skillId: Number(skill.skill_id),
        baseSkillId,
        name: getArtifactSkillName(Number(skill.skill_id)),
        level: Number(skill.level) || 0,
        quality: Number(skill.skill_quality) || 0,
        maxQuality: slot === 'skill4_info' ? 1 : 5,
        isMaxQuality: Boolean(skill.is_max_quality),
        effectValue: skill.effect_value ?? null,
        isRecommended: recommendedSkillIds.includes(baseSkillId),
        ruleState: artifactRule[baseSkillId] === 0 ? 'unnecessary' : artifactRule[baseSkillId] === 2 ? 'locked' : 'useful',
      }
    }).filter(Boolean)
    return {
      id: artifact.id,
      artifactId: artifact.artifact_id,
      attribute: artifact.attribute ?? null,
      kind: String(artifact.kind ?? '').padStart(2, '0'),
      isLocked: Boolean(artifact.is_locked),
      isUnnecessary: Boolean(artifact.is_unnecessary),
      isQuirk: Boolean(artifact.is_quirk),
      equipNpcImage: artifact.equip_npc_info?.image || '',
      position: `${Math.floor(index / 5 + 1)}-${index % 5 + 1}`,
      unnecessaryByRule: isArtifactUnnecessary(artifact, artifactRule),
      skills,
    }
  })
  const artifactSection = {
    list: artifactList,
    stats: {
      total: artifactList.length,
      locked: artifactList.filter((item: any) => item.isLocked).length,
      unnecessary: artifactList.filter((item: any) => item.isUnnecessary || item.unnecessaryByRule).length,
      equipped: artifactList.filter((item: any) => item.equipNpcImage).length,
      quirk: artifactList.filter((item: any) => item.isQuirk).length,
    },
    rule: ruleSummary,
    usage: {
      image: artifactUsage.image || '',
      filterList: Array.isArray(artifactUsage.filterList)
        ? artifactUsage.filterList.map((item: any) => {
            const hit = allArtifactSkills.find(skill => skill.filterId === Number(item.filterId))
            return {
              filterId: Number(item.filterId),
              skillId: Number(item.skillId) || hit?.skillId || 0,
              iconType: item.iconType || '',
              nameZh: hit?.nameZh || '',
            }
          }).filter((item: any) => item.skillId)
        : [],
    },
    recommendedSkillIds,
    skillGroups,
  }

  const gachaInfoValue = core.gachaInfo?.value || {}
  const gachaRecordValue = Array.isArray(core.gachaRecord?.value) ? core.gachaRecord.value : []
  const ratioView = (ratio: any) => ratio
    ? {
        id: String(ratio.id ?? ''),
        updateTime: Number(ratio.updateTime) || 0,
        appear: Array.isArray(ratio.appear)
          ? ratio.appear.map((item: any) => ({
              id: String(item.id ?? ''),
              rate: Number(item.rate) || 0,
              cat: item.cat || 'weapon',
              type: item.type || 'r',
              incidence: Boolean(item.incidence),
            }))
          : [],
      }
    : null
  const gachaSection = {
    info: {
      id: gachaInfoValue.id != null ? String(gachaInfoValue.id) : '',
      randomKey: gachaInfoValue.randomKey || '',
      serviceStart: gachaInfoValue.serviceStart || '',
      serviceEnd: gachaInfoValue.serviceEnd || '',
    },
    ratio1: ratioView(gachaInfoValue.ratio1),
    ratio2: ratioView(gachaInfoValue.ratio2),
    records: gachaRecordValue.map((record: any) => ({
      randomKey: record.random_key || '',
      serviceStart: record.service_start || '',
      serviceEnd: record.service_end || '',
      count: Number(record.count) || 0,
      useCount: Number(record.use_count) || 0,
      ssrList: Array.isArray(record.ssrList)
        ? record.ssrList.map((item: any) => ({
            id: String(item.id ?? ''),
            type: item.type || '',
            isNew: Boolean(item.is_new),
          }))
        : [],
    })),
    resources: {
      stone: core.userInfo?.value?.stone ?? null,
      single: core.userInfo?.value?.legendticket ?? null,
      ten: core.userInfo?.value?.legendticket10 ?? null,
    },
  }

  const dungeonInfoValue = core.dungeonInfo?.value || {}
  const dungeonStatusLibrary = Array.isArray(core.dungeonStatusList?.value) ? core.dungeonStatusList.value : []
  const dungeonNodes = Array.isArray(dungeonInfoValue.nodeList)
    ? dungeonInfoValue.nodeList.map((node: any) => {
        const special = Number(node.nodeType) === DUNGEON_NODE_TYPE.SPECIAL
          ? DUNGEON_SPECIAL_NODE_LIST.find((item: any) => Number(item.incidentId) === Number(node.specialIncidentId))
          : null
        const normal = DUNGEON_NORMAL_NODE_LIST.find((item: any) => Number(item.nodeType) === Number(node.nodeType))
        return {
          nodeId: Number(node.nodeId),
          nodeType: Number(node.nodeType) || 0,
          positionX: Number(node.positionX) || 0,
          positionY: Number(node.positionY) || 0,
          adjacentNodeIds: Array.isArray(node.adjacentNodeIds) ? node.adjacentNodeIds.map(Number) : [],
          specialIncidentId: node.specialIncidentId ?? null,
          isMiasma: Boolean(node.isMiasma),
          isVisited: Boolean(node.isVisited),
          label: special?.name || normal?.name || (Number(node.nodeType) === 0 ? '空地' : `节点 ${node.nodeType}`),
          iconPath: getDungeonNodeIconPath(node as any) || '',
          description: special?.description || '',
        }
      })
    : []
  const dungeonRoutePlan = buildDungeonRoutePlan(dungeonInfoValue)
  const dungeonStatuses = (Array.isArray(dungeonInfoValue.statusList) ? dungeonInfoValue.statusList : [])
    .filter((status: any) => status.num > 0)
    .map((status: any) => ({
      ...status,
      isFavorited: dungeonStatusLibrary.some((item: any) => item.statusId === status.statusId && item.isFavorited),
    }))
    .sort((a: any, b: any) => Number(b.isFavorited) - Number(a.isFavorited) || Number(b.rarity || 0) - Number(a.rarity || 0))
  const dungeonSection = {
    active: Boolean(dungeonInfoValue.startTimestamp || dungeonNodes.length),
    turn: Number(dungeonInfoValue.turn) || 0,
    mapId: dungeonInfoValue.mapId ?? null,
    difficulty: dungeonInfoValue.difficulty ?? null,
    currentNodeId: dungeonInfoValue.currentNodeId ?? null,
    inBattle: Boolean(dungeonInfoValue.inBattle),
    startTimestamp: Number(dungeonInfoValue.startTimestamp) || 0,
    endTimestamp: Number(dungeonInfoValue.endTimestamp) || 0,
    miasma: dungeonInfoValue.miasma || null,
    party: Array.isArray(dungeonInfoValue.party) ? dungeonInfoValue.party.map((member: any) => ({ ...member })) : [],
    bossInfo: Array.isArray(dungeonInfoValue.bossInfo) ? dungeonInfoValue.bossInfo.map((boss: any) => ({ ...boss })) : [],
    lineup: Array.isArray(dungeonInfoValue.lineup) ? dungeonInfoValue.lineup.map((item: any) => ({ ...item })) : [],
    nodes: dungeonNodes,
    nodeSummary: getDungeonNodeSummary(dungeonInfoValue),
    statuses: dungeonStatuses,
    statusSummary: getDungeonStatusSummary(dungeonInfoValue),
    statusLibrary: dungeonStatusLibrary.slice(0, 200).map((status: any) => ({
      statusId: status.statusId,
      rarity: status.rarity,
      name: status.name,
      isFavorited: Boolean(status.isFavorited),
    })),
    routePlan: dungeonRoutePlan
      ? {
          mapId: dungeonRoutePlan.mapId,
          remainingTurns: dungeonRoutePlan.remainingTurns,
          startNodeId: dungeonRoutePlan.startNodeId,
          stepNodeIds: dungeonRoutePlan.stepNodeIds,
        }
      : null,
    mapSize: { width: DUNGEON_MAP_WIDTH, height: DUNGEON_MAP_HEIGHT },
  }

  const weaponList = Array.isArray(core.weaponList?.value) ? core.weaponList.value : []
  const odiantWeapons = weaponList.map((weapon: any) => ({
    position: weapon.position || '',
    masterId: Number(weapon.masterId) || 0,
    isOdiantWeapon: Boolean(weapon.isOdiantWeapon),
    skillId: weapon.skillId ?? null,
    skillDepth: Number(weapon.skillDepth) || 0,
    skillImage: weapon.skillImage || '',
  }))
  const odiantOnly = odiantWeapons.filter((weapon: any) => weapon.isOdiantWeapon)
  const odiantMasterIds = [...new Set(odiantOnly.map((weapon: any) => weapon.masterId))].sort((a, b) => a - b)
  const odiantSkillImages = [...new Set(odiantOnly.map((weapon: any) => weapon.skillImage).filter(Boolean))]
  const odiantSection = {
    weapons: odiantWeapons,
    masterIds: odiantMasterIds,
    skillImages: odiantSkillImages,
    stats: {
      total: odiantWeapons.length,
      odiantCount: odiantOnly.length,
      weaponKinds: odiantMasterIds.length,
      skillKinds: odiantSkillImages.length,
      maxDepth: odiantOnly.reduce((max: number, weapon: any) => Math.max(max, weapon.skillDepth || 0), 0),
    },
  }

  const markedUsersRaw = Array.isArray(core.markedUserList?.value) ? core.markedUserList.value : []
  const markedUsers = markedUsersRaw.map((user: any) => ({
    id: String(user.id ?? ''),
    name: String(user.name ?? ''),
    rank: String(user.rank ?? ''),
    comment: String(user.comment ?? ''),
    rate: Number.isFinite(Number(user.rate)) ? Number(user.rate) : 0,
  }))
  const ratedUsers = markedUsers.filter((user: any) => user.rate > 0)
  const patientSection = {
    markedUsers,
    stats: {
      total: markedUsers.length,
      commented: markedUsers.filter((user: any) => user.comment.trim()).length,
      rated: ratedUsers.length,
      averageRate: ratedUsers.length
        ? Number((ratedUsers.reduce((sum: number, user: any) => sum + user.rate, 0) / ratedUsers.length).toFixed(2))
        : 0,
    },
  }

  const characterList = npcs.map((npc: any) => ({
    paramId: Number(npc?.paramId) || 0,
    masterId: Number(npc?.masterId) || 0,
    name: String(npc?.name || ''),
    evoName: String(npc?.evoName || ''),
    shortName: String(npc?.shortName || ''),
    attribute: Number(npc?.attribute) || 0,
    style: Number(npc?.style) || 0,
    isAugment: Boolean(npc?.isAugment),
    arousalForm: Number(npc?.arousalForm) || 0,
    deckImageId: String(npc?.deckImageId || ''),
    detailImageId: String(npc?.detailImageId || ''),
    attack: Number.isFinite(Number(npc?.attack)) ? Number(npc.attack) : null,
    hp: Number.isFinite(Number(npc?.hp)) ? Number(npc.hp) : null,
    total: Number.isFinite(Number(npc?.total)) ? Number(npc.total) : null,
    bonusAttack: Number.isFinite(Number(npc?.bonusAttack)) ? Number(npc.bonusAttack) : null,
    bonusHp: Number.isFinite(Number(npc?.bonusHp)) ? Number(npc.bonusHp) : null,
    level: Number.isFinite(Number(npc?.level)) ? Number(npc.level) : null,
    maxLevel: Number.isFinite(Number(npc?.maxLevel)) ? Number(npc.maxLevel) : null,
    evolution: Number.isFinite(Number(npc?.evolution)) ? Number(npc.evolution) : null,
    maxEvolutionLevel: Number.isFinite(Number(npc?.maxEvolutionLevel)) ? Number(npc.maxEvolutionLevel) : null,
    releaseMaxEvolutionLevel: Number.isFinite(Number(npc?.releaseMaxEvolutionLevel)) ? Number(npc.releaseMaxEvolutionLevel) : null,
    phase: Number.isFinite(Number(npc?.phase)) ? Number(npc.phase) : null,
    domainLevel: toKnownProgressLevel(npc?.domainLevel),
    polarisLevel: toKnownProgressLevel(npc?.polarisLevel),
    rarity: Number.isFinite(Number(npc?.rarity)) ? Number(npc.rarity) : null,
    quality: Number.isFinite(Number(npc?.quality)) ? Number(npc.quality) : null,
    lbClass: Number.isFinite(Number(npc?.lbClass)) ? Number(npc.lbClass) : null,
    lbPoints: Number.isFinite(Number(npc?.lbPoints)) ? Number(npc.lbPoints) : null,
    lbGem: Number.isFinite(Number(npc?.lbGem)) ? Number(npc.lbGem) : null,
    lbExchangeRate: Number.isFinite(Number(npc?.lbExchangeRate)) ? Number(npc.lbExchangeRate) : null,
    lbNextCost: Number.isFinite(Number(npc?.lbNextCost)) ? Number(npc.lbNextCost) : null,
    arousalLevel: Number.isFinite(Number(npc?.arousalLevel)) ? Number(npc.arousalLevel) : null,
    awakeningForm: Number.isFinite(Number(npc?.awakeningForm)) ? Number(npc.awakeningForm) : null,
    awakeningFormName: String(npc?.awakeningFormName || ''),
    artifactId: Number.isFinite(Number(npc?.artifactId)) ? Number(npc.artifactId) : null,
    artifactName: String(npc?.artifactName || ''),
    artifactMaxLevel: Number.isFinite(Number(npc?.artifactMaxLevel)) ? Number(npc.artifactMaxLevel) : null,
    artifact: Array.isArray(npc?.artifact) ? npc.artifact.map((item: any) => ({
      id: Number(item?.id) || 0,
      value: String(item?.value ?? ''),
      icon: String(item?.icon || ''),
      level: Number(item?.level) || 0,
      name: String(item?.name || ''),
    })) : [],
    exlb: Array.isArray(npc?.exlb) ? npc.exlb.map((group: any) => ({
      type: String(group?.type || ''),
      bonus: Array.isArray(group?.bonus) ? group.bonus.map((bonus: any) => ({
        icon: String(bonus?.icon || ''),
        name: String(bonus?.name || ''),
        value: String(bonus?.value || ''),
      })) : [],
    })) : [],
    masteryBonus: Array.isArray(npc?.masteryBonus) ? npc.masteryBonus.map((group: any) => ({
      type: String(group?.type || 'マスタリーボーナス'),
      bonus: Array.isArray(group?.bonus) ? group.bonus.map((bonus: any) => ({
        icon: String(bonus?.icon || ''),
        name: String(bonus?.name || ''),
        value: String(bonus?.value || ''),
      })) : [],
    })) : [],
    specialSkill: npc?.specialSkill && typeof npc.specialSkill === 'object' ? {
      name: String(npc.specialSkill.name || ''),
      description: String(npc.specialSkill.description || ''),
      recast: String(npc.specialSkill.recast || ''),
    } : null,
    ability: Array.isArray(npc?.ability) ? npc.ability.filter((item: any) => item && typeof item === 'object').map((ability: any, index: number) => {
      const learned = resolveAbilityLearned(ability)
      const rawSlot = Number(ability?.slot)
      const learnedRaw = typeof learned.raw === 'string' || typeof learned.raw === 'number' || typeof learned.raw === 'boolean'
        ? learned.raw
        : undefined
      return {
        slot: Number.isInteger(rawSlot) && rawSlot > 0 ? rawSlot : index + 1,
        name: String(ability?.name || ''),
        description: String(ability?.description || ''),
        cooldown: ability?.cooldown == null ? '' : String(ability.cooldown),
        actionId: String(ability?.actionId || ''),
        iconId: String(ability?.iconId || ability?.rawFields?.class_name || ''),
        iconType: String(ability?.iconType || ''),
        fa: Boolean(ability?.fa),
        learned: learned.learned,
        ...(learned.raw !== undefined ? { learnedRaw } : {}),
      }
    }) : [],
    lbNodes: Array.isArray(npc?.lbNodes) ? npc.lbNodes.map((node: any) => ({
      id: String(node?.id || ''),
      name: String(node?.name || ''),
      kind: String(node?.kind || ''),
      image: String(node?.image || ''),
      currentLevel: Number(node?.currentLevel) || 0,
      maxLevel: Number(node?.maxLevel) || 0,
      requireLp: Array.isArray(node?.requireLp) ? node.requireLp.map((v: any) => Number(v) || 0) : [],
      requireGem: Array.isArray(node?.requireGem) ? node.requireGem.map((v: any) => Number(v) || 0) : [],
      display: Array.isArray(node?.display) ? node.display.map((v: any) => String(v ?? '')) : [],
      isAvailable: Boolean(node?.isAvailable),
    })) : [],
    listUpdatedAt: Number(npc?.listUpdatedAt) || 0,
    detailUpdatedAt: Number(npc?.detailUpdatedAt) || 0,
    lbUpdatedAt: Number(npc?.lbUpdatedAt) || 0,
    lbNodesUpdatedAt: Number(npc?.lbNodesUpdatedAt) || 0,
    awakeningUpdatedAt: Number(npc?.awakeningUpdatedAt) || 0,
  }))
  const localWeapons = Array.isArray(core.localWeaponList?.value) ? core.localWeaponList.value : []
  const localSummons = Array.isArray(core.localSummonList?.value) ? core.localSummonList.value : []
  const weaponRecords = localWeapons.map((weapon: any) => ({
    paramId: Number(weapon?.paramId) || 0,
    masterId: Number(weapon?.masterId) || 0,
    imageId: String(weapon?.imageId || ''),
    level: Number.isFinite(Number(weapon?.level)) ? Number(weapon.level) : null,
    skillLevel: Number.isFinite(Number(weapon?.skillLevel)) ? Number(weapon.skillLevel) : null,
    attack: Number.isFinite(Number(weapon?.attack)) ? Number(weapon.attack) : null,
    hp: Number.isFinite(Number(weapon?.hp)) ? Number(weapon.hp) : null,
    bonusAttack: Number.isFinite(Number(weapon?.bonusAttack)) ? Number(weapon.bonusAttack) : null,
    bonusHp: Number.isFinite(Number(weapon?.bonusHp)) ? Number(weapon.bonusHp) : null,
    total: Number.isFinite(Number(weapon?.total)) ? Number(weapon.total) : null,
    evolution: Number.isFinite(Number(weapon?.evolution)) ? Number(weapon.evolution) : null,
    phase: Number.isFinite(Number(weapon?.phase)) ? Number(weapon.phase) : null,
    quality: Number.isFinite(Number(weapon?.quality)) ? Number(weapon.quality) : null,
    isLocked: Boolean(weapon?.isLocked),
    isUsed: Boolean(weapon?.isUsed),
    isExclude: Boolean(weapon?.isExclude),
    rarity: Number.isFinite(Number(weapon?.rarity)) ? Number(weapon.rarity) : null,
    maxEvolutionLevel: Number.isFinite(Number(weapon?.maxEvolutionLevel)) ? Number(weapon.maxEvolutionLevel) : null,
    releaseMaxEvolutionLevel: Number.isFinite(Number(weapon?.releaseMaxEvolutionLevel)) ? Number(weapon.releaseMaxEvolutionLevel) : null,
    awakening: weapon?.awakening && typeof weapon.awakening === 'object' ? {
      enabled: Boolean(weapon.awakening.enabled),
      level: Number.isFinite(Number(weapon.awakening.level)) ? Number(weapon.awakening.level) : null,
      form: Number.isFinite(Number(weapon.awakening.form)) ? Number(weapon.awakening.form) : null,
      formName: String(weapon.awakening.formName || ''),
      maxLevel: Number.isFinite(Number(weapon.awakening.maxLevel)) ? Number(weapon.awakening.maxLevel) : null,
      totalBonus: Number.isFinite(Number(weapon.awakening.totalBonus)) ? Number(weapon.awakening.totalBonus) : null,
      acquiredBonus: Number.isFinite(Number(weapon.awakening.acquiredBonus)) ? Number(weapon.awakening.acquiredBonus) : null,
    } : null,
    odiant: weapon?.odiant && typeof weapon.odiant === 'object' ? {
      isOdiant: Boolean(weapon.odiant.isOdiant),
      exorcisionLevel: Number(weapon.odiant.exorcisionLevel) || 0,
      maxExorcisionLevel: Number(weapon.odiant.maxExorcisionLevel) || 0,
    } : null,
    extraSkills: Array.isArray(weapon?.extraSkills) ? weapon.extraSkills.map((skill: any) => ({
      skillId: Number(skill?.skillId) || 0,
      effectValue: String(skill?.effectValue || ''),
      showValue: String(skill?.showValue || ''),
      icon: String(skill?.icon || ''),
      depth: Number.isFinite(Number(skill?.depth)) ? Number(skill.depth) : null,
    })) : [],
    updatedAt: Number(weapon?.updatedAt) || 0,
  }))
  const summonRecords = localSummons.map((summon: any) => ({
    paramId: Number(summon?.paramId) || 0,
    masterId: Number(summon?.masterId) || 0,
    imageId: String(summon?.imageId || ''),
    level: Number.isFinite(Number(summon?.level)) ? Number(summon.level) : null,
    skillLevel: Number.isFinite(Number(summon?.skillLevel)) ? Number(summon.skillLevel) : null,
    attack: Number.isFinite(Number(summon?.attack)) ? Number(summon.attack) : null,
    hp: Number.isFinite(Number(summon?.hp)) ? Number(summon.hp) : null,
    bonusAttack: Number.isFinite(Number(summon?.bonusAttack)) ? Number(summon.bonusAttack) : null,
    bonusHp: Number.isFinite(Number(summon?.bonusHp)) ? Number(summon.bonusHp) : null,
    total: Number.isFinite(Number(summon?.total)) ? Number(summon.total) : null,
    evolution: Number.isFinite(Number(summon?.evolution)) ? Number(summon.evolution) : null,
    phase: Number.isFinite(Number(summon?.phase)) ? Number(summon.phase) : null,
    quality: Number.isFinite(Number(summon?.quality)) ? Number(summon.quality) : null,
    isLocked: Boolean(summon?.isLocked),
    isUsed: Boolean(summon?.isUsed),
    isExclude: Boolean(summon?.isExclude),
    rarity: Number.isFinite(Number(summon?.rarity)) ? Number(summon.rarity) : null,
    maxEvolutionLevel: Number.isFinite(Number(summon?.maxEvolutionLevel)) ? Number(summon.maxEvolutionLevel) : null,
    releaseMaxEvolutionLevel: Number.isFinite(Number(summon?.releaseMaxEvolutionLevel)) ? Number(summon.releaseMaxEvolutionLevel) : null,
    updatedAt: Number(summon?.updatedAt) || 0,
  }))
  const snapshot = {
    generatedAt: Date.now(),
    itemNames: { ...(core.itemNames?.value || {}) },
    materials: { ...(core.localMaterialList?.value || {}) },
    materialsUpdatedAt: Number(core.localMaterialListUpdatedAt?.value) || 0,
    characters: characterList,
    weapons: weaponRecords,
    summons: summonRecords,
    artifact: artifactSection,
    patient: patientSection,
    gacha: gachaSection,
    dungeon: dungeonSection,
    odiant: odiantSection,
    combat: buildCombatSection(core as any),
    dashboard: {
      gachaInfo: {
        id: core.gachaInfo?.value?.id ?? null,
        randomKey: core.gachaInfo?.value?.randomKey || '',
        serviceStart: core.gachaInfo?.value?.serviceStart || '',
        serviceEnd: core.gachaInfo?.value?.serviceEnd || '',
      },
      eventList: activeEvents,
      sampoInfo: core.sampoInfo?.value ?? null,
      skipQuest: core.skipQuest?.value ?? null,
      joinedRaid: Array.isArray(core.joinedRaid?.value) ? core.joinedRaid.value : [],
      displayList: Array.isArray(core.displayList?.value) ? core.displayList.value : [],
      dailyCost: core.dailyCost?.value ?? null,
      bossDropStats: core.bossDropStats?.value || {},
      saveStoneDate: core.saveStoneDate?.value ?? null,
    },
    party: {
      currentPriority: String(core.currentDeckPriority?.value ?? ''),
      decks: resolvedDecks,
    },
    drop: {
      dailyCost: core.dailyCost?.value ?? null,
      bossDropStats: core.bossDropStats?.value || {},
      dropHistory: Array.isArray(core.bossDropHistory?.value) ? core.bossDropHistory.value : [],
      battleMemo: Array.isArray(core.battleMemo?.value) ? [...core.battleMemo.value].reverse().slice(0, 30) : [],
      questConfig: Array.isArray(core.questConfig?.value) ? core.questConfig.value : [],
      pendingDrops: Array.isArray(core.pendingDropInfoList?.value) ? core.pendingDropInfoList.value.slice(0, 50) : [],
      notificationItems: Array.isArray(core.notificationItem?.value) ? core.notificationItem.value : [],
      recentRecords: Array.isArray(core.battleRecord?.value)
        ? core.battleRecord.value.slice(0, 10).map((record: any) => ({
            raid_id: record.raid_id,
            raid_name: record.raid_name,
            quest_id: record.quest_id,
            turn: record.turn,
            isWin: Boolean(record.isWin),
            startTimestamp: record.startTimestamp,
          }))
        : [],
    },
    history: {
      records: historyRecords,
    },
  }
  return JSON.parse(JSON.stringify(snapshot))
}

function normalizeMarkedUser(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('标记玩家数据格式不正确')
  const item = value as Record<string, unknown>
  if (typeof item.id !== 'string' || !item.id.trim())
    throw new Error('请填写玩家 ID')
  if (typeof item.name !== 'string' || typeof item.rank !== 'string' || typeof item.comment !== 'string')
    throw new Error('标记玩家字段格式不正确')
  if (typeof item.rate !== 'number' || !Number.isFinite(item.rate))
    throw new Error('评分必须是数字')
  return {
    id: item.id.trim(),
    name: item.name.trim(),
    rank: item.rank.trim(),
    comment: item.comment,
    rate: Math.max(0, Math.min(5, Math.floor(item.rate))),
  }
}

function readMarkedUsers() {
  const list = (coreState as any).markedUserList?.value
  return Array.isArray(list) ? list.map((user: any) => ({ ...user })) : []
}

function writeMarkedUsers(users: any[]) {
  ;(coreState as any).markedUserList.value = users
}

export function upsertMarkedUser(value: unknown) {
  const user = normalizeMarkedUser(value)
  const users = readMarkedUsers()
  const index = users.findIndex((item: any) => item.id === user.id)
  if (index === -1)
    users.unshift(user)
  else
    users[index] = user
  writeMarkedUsers(users)
  return users.length
}

export function removeMarkedUser(id: unknown) {
  if (typeof id !== 'string' || !id.trim())
    throw new Error('无效的玩家 ID')
  const users = readMarkedUsers().filter((user: any) => user.id !== id.trim())
  writeMarkedUsers(users)
  return users.length
}

export function clearMarkedUsers() {
  writeMarkedUsers([])
  return 0
}

export function importMarkedUsers(value: unknown) {
  if (!Array.isArray(value))
    throw new Error('标记玩家数据必须是数组')
  const map = new Map<string, any>()
  for (const user of readMarkedUsers())
    map.set(user.id, user)
  for (const item of value) {
    const normalized = normalizeMarkedUser(item)
    map.set(normalized.id, normalized)
  }
  const users = [...map.values()]
  writeMarkedUsers(users)
  return users.length
}

export function parseCoreUserScript(value: unknown) {
  return parseUserScript(value)
}

export function parseCoreUserScriptInput(value: unknown) {
  return parseUserScriptInput(value)
}

export function validateCoreUserScriptUrl(value: unknown) {
  return validateUserScriptUrl(value)
}

export function matchesCoreUserScript(metadata: unknown, url: string, hosts: readonly string[]) {
  return matchesUserScriptLocation(metadata as any, url, hosts)
}

export function canCoreUserScriptConnect(metadata: unknown, url: string, documentUrl: string) {
  return canUserScriptConnect(metadata as any, url, documentUrl)
}

export function getCoreUserScriptLimits() {
  return USER_SCRIPT_LIMITS
}

export function normalizeCoreGameProxyConfig(value: unknown) {
  return normalizeGameProxyConfig(value)
}

export function getCoreBattleRecordLimit() {
  const value = Number((coreState as any).battleRecordLimit?.value)
  return Number.isFinite(value) ? Math.max(1, Math.min(1000, Math.round(value))) : 10
}

export function setCoreCharacterLbPlans(plans: unknown) {
  const result: Record<string, any> = {}
  if (plans && typeof plans === 'object' && !Array.isArray(plans)) {
    for (const [key, value] of Object.entries(plans).slice(0, 5000)) {
      const planKey = String(key || '').trim()
      if (!planKey || !value || typeof value !== 'object' || Array.isArray(value))
        continue
      const rawLevels = (value as any).levels
      if (!rawLevels || typeof rawLevels !== 'object' || Array.isArray(rawLevels))
        continue
      const levels: Record<string, number> = {}
      for (const [nodeKey, level] of Object.entries(rawLevels).slice(0, 200)) {
        const numeric = Number(level)
        if (Number.isFinite(numeric))
          levels[nodeKey] = Math.max(0, Math.floor(numeric))
      }
      result[planKey] = {
        levels,
        updatedAt: Number((value as any).updatedAt) || 0,
      }
    }
  }
  const ref = (coreState as any).characterLbPlans
  if (ref)
    ref.value = result
  return result
}

export function setCoreBattleRecordLimit(value: unknown) {
  const limit = Math.max(1, Math.min(1000, Math.round(Number(value) || 10)))
  const limitRef = (coreState as any).battleRecordLimit
  if (limitRef)
    limitRef.value = limit
  const recordRef = (coreState as any).battleRecord
  if (Array.isArray(recordRef?.value) && recordRef.value.length > limit)
    recordRef.value = recordRef.value.slice(0, limit)
  return limit
}

export function getCoreBattleRecords() {
  const records = (coreState as any).battleRecord?.value
  if (!Array.isArray(records))
    return []
  try {
    return JSON.parse(JSON.stringify(records))
  }
  catch {
    return records.map((record: any) => ({ ...record }))
  }
}

export function getCoreVolume() {
  const value = Number((coreState as any).volume?.value)
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5
}

export function setCoreItemNames(entries: unknown) {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries))
    return 0
  const ref = (coreState as any).itemNames
  if (!ref)
    return 0
  const current = ref.value && typeof ref.value === 'object' && !Array.isArray(ref.value) ? { ...ref.value } : {}
  let changed = 0
  for (const [key, value] of Object.entries(entries)) {
    if (!key || typeof value !== 'string' || !value.trim())
      continue
    const name = value.trim()
    if (current[key] !== name) {
      current[key] = name
      changed += 1
    }
  }
  if (changed)
    (coreState as any).itemNames.value = current
  return changed
}

export function resetCoreState() {
  for (const entry of stateEntries) {
    try {
      entry.ref.value = cloneValue(entry.defaultValue)
    }
    catch (error) {
      runtimeOptions?.onError?.(`重置核心状态 ${entry.key}`, error)
    }
  }
}

export function getCoreStateKeys() {
  return stateEntries.map(entry => entry.key)
}
