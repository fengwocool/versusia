import type { Ability, AttackResultJson, BattleStartJson, Buff, ChatInfoEN, ChatInfoJP, Condition, DamageScenario, GuardSettingJson, LoopDamageScenario, MultiRaidMemberInfo, PlayerDamageScenario, PlayerHit, RaidJoinMember, ResultJsonPayload, ScenarioType, SpecialScenario, SpecialSkillSetting, SummonScenario, SuperScenario, WsPayloadData } from '@tarou/types/game'
import type { LocalNpc } from '@tarou/types/party'
import type { Action, ActionQueue, BattleRecord, Player } from '@tarou/types/storage'
import type { TowerActionContext } from './tower'
import { client } from '../client'
import { NINJA_MAGIC } from '../constants/skill'
import { findLocalDeck, resolveLocalDeck } from '../party'
import { actionTriggerList, battleInfo, battleMemo, battleRecord, battleRecordLimit, characterLbPlans, dungeonInfo, localJobAbility, localNpc, localWeaponList, notificationSetting, questSetting, userInfo } from '../state'
import { deepClone, getActionIcon, getAssetImg, getJobIcon, getLocalIcon } from '../utils'
import { createBattlePlayer, getPlayerCondition, mergeBattleCondition } from './players'
import { normalizeTowerResult, resolveTowerNumber, syncTowerStart } from './tower'

export function findBattleRecord(raidId: number | string | undefined) {
  if (raidId == null)
    return
  const id = String(raidId)
  return battleRecord.value.find(record => String(record.raid_id) === id)
}

function handleStartJson(data: BattleStartJson) {
  const previous = findBattleRecord(data.raid_id)
  userInfo.value.name = data.nickname

  const boss = data.boss.param.find(b => Number(b.hp) !== 0) || data.boss.param[0]
  const leader = data.player.param[0]
  battleInfo.value.leaderAttr = leader.attr

  const interrupt_display_text = data.status?.special_skill_indicate
    ? data.status.special_skill_indicate[0]?.interrupt_display_text ?? []
    : data.special_skill_indicate
      ? data.special_skill_indicate[0]?.interrupt_display_text ?? []
      : []

  const addition = {
    restTime: data.unique_gauge_time_limit
      ? Date.now() + Number(data.unique_gauge_time_limit.rest_time) * 1000
      : undefined,
    genesis: data.unique_gauge?.id === 'genesis' ? data.unique_gauge.value : undefined,
  }

  battleInfo.value.bossInfo = {
    questId: data.quest_id,
    battleId: String(data.raid_id),
    shareId: data.twitter?.battle_id,
    imgId: getImageId(boss.cjs),
    name: boss.name.ja,
    hp: Number(boss.hp),
    hpmax: Number(boss.hpmax),
    hpPercent: getHpPercent(Number(boss.hp), Number(boss.hpmax)),
    timer: data.timer,
    countDownTime: Date.now() + data.timer * 1000,
    turn: data.turn,
    addition,
    interrupt_display_text: interrupt_display_text.join('|'),
    lv: boss.Lv,
    attribute: boss.attribute,
    limitNum: Number(data.limit_number || 1),
    fellow: data.multi_raid_member_info?.length || 1,
    turnWaiting: data.turn_waiting,
  }

  battleInfo.value.summonInfo = {
    summon: [...data.summon],
    supporter: data.supporter,
  }

  battleInfo.value.memberInfo = data.multi_raid_member_info?.map(getMemberInfo)

  // 更新肉鸽boss信息
  dungeonInfo.value.bossInfo = data.is_arcarum3
    ? data.boss.param.map(b => ({
        imageId: getImageId(b.cjs),
        hp: Number(b.hp),
        maxHp: Number(b.hpmax),
      }))
    : []

  dungeonInfo.value.inBattle = data.is_arcarum3

  handleMainConditionInfo(boss.condition, leader.condition)
  const raid = recordRaidInfo(data, previous)
  const supporter = data.supporter
  if (raid.deck && supporter?.image_id && Number(supporter.id) > 0)
    raid.deck.supporter = { summonId: supporter.id, imageId: supporter.image_id }

  if (data.scenario)
    handleAttackResultJson('start', data as AttackResultJson, undefined, !!previous?.tower)
  else if (!raid.tower && data.status?.formation)
    raid.formation = getBattleFormation(data.status)
  const turn = raid.actionQueue.at(-1)
  if (!raid.tower && turn?.turn === data.turn)
    turn.guard_status = createGuardStatus(raid.formation, data.player.param)
}

function mergeFrontNpcSkills(existing: any[] | undefined, incoming: any[]) {
  const previous = Array.isArray(existing) ? existing : []
  const merged = incoming.map((skill, index) => {
    const byAction = skill.actionId
      ? previous.find(item => item?.actionId && String(item.actionId) === String(skill.actionId))
      : undefined
    const prev = byAction || previous[index] || {}
    return {
      ...prev,
      iconType: skill.iconType || prev.iconType || '',
      fa: skill.fa,
      ...(skill.name && !prev.name ? { name: skill.name } : {}),
      ...(skill.description && !prev.description ? { description: skill.description } : {}),
      ...(skill.cooldown && !prev.cooldown ? { cooldown: skill.cooldown } : {}),
      ...(skill.actionId && !prev.actionId ? { actionId: skill.actionId } : {}),
    }
  })
  // 保留已读取但本次列表未覆盖的技能详情，避免自动战斗开关变化时丢失技能。
  for (const item of previous) {
    if (!item?.name)
      continue
    const already = merged.some(skill => (skill.actionId && item.actionId && String(skill.actionId) === String(item.actionId))
      || (skill.name && item.name && String(skill.name) === String(item.name)))
    if (!already)
      merged.push(item)
  }
  return merged
}

/** 按角色身份同步前排技能到本地资料和本场快照。 */
function updateFrontNpcAbilities(data: BattleStartJson, snapshotNpcs?: LocalNpc[]) {
  for (const character of Object.values(data.ability)) {
    if (character.mode !== 'npc')
      continue
    const player = data.player.param[character.pos]
    const masterId = Number(player?.setting_id)
    if (!player || player.leader || !masterId)
      continue
    const hitNpc = localNpc.value.find(npc => npc.masterId === masterId)
    const snapshotNpc = snapshotNpcs?.find(npc => npc.masterId === masterId)
    if (!hitNpc && !snapshotNpc)
      continue
    const flags = data.user_full_auto_permit_flag?.[character.pos]
    const skills = Object.entries(character.list).sort(([a], [b]) => Number(a) - Number(b)).map(([slot, values]) => {
      const first = values?.[0] as any
      const iconType = first?.['icon-type']
      const flag = String(flags?.[slot])
      if (!iconType || !['0', '1'].includes(flag))
        return undefined
      const actionId = first?.['ability-id'] ?? first?.ability_id ?? first?.action_id ?? first?.id ?? ''
      const name = first?.name ?? first?.ability_name ?? first?.skill_name ?? ''
      const description = first?.description ?? first?.desc ?? first?.comment ?? ''
      const cooldown = first?.['cool-time'] ?? first?.cool_time ?? first?.cooltime ?? first?.cooldown ?? first?.recast ?? ''
      return {
        iconType: String(iconType),
        fa: flag === '1',
        actionId: actionId === '' || actionId == null ? '' : String(actionId),
        name: typeof name === 'string' ? name : '',
        description: typeof description === 'string' ? description : '',
        cooldown: cooldown === '' || cooldown == null ? '' : String(cooldown),
      }
    })
    if (skills.length && skills.every(skill => skill !== undefined)) {
      const valid = skills as any[]
      if (hitNpc)
        hitNpc.ability = mergeFrontNpcSkills(hitNpc.ability, valid)
      if (snapshotNpc)
        snapshotNpc.ability = deepClone(mergeFrontNpcSkills(snapshotNpc.ability, valid))
    }
  }
}

function handleAttackResultJson(type: string, data: AttackResultJson, payload?: ResultJsonPayload, skipDamage = false) {
  if (!type || !data?.scenario)
    return
  // 初始信息漏采或多页面响应交错时，不能把另一场战斗计入当前记录。
  if (payload?.raid_id != null && String(payload.raid_id) !== battleInfo.value.bossInfo?.battleId)
    return

  const currentRaid = findBattleRecord(battleInfo.value.bossInfo?.battleId)
  let towerContext: TowerActionContext | undefined
  let towerFormation: number[] | undefined
  if (currentRaid?.tower) {
    const normalized = normalizeTowerResult(currentRaid, data, payload)
    data = normalized.data
    payload = normalized.payload
    towerContext = normalized.context
    towerFormation = normalized.formation
  }
  const scenario = data.scenario
  const isWin = scenario.some(item => item.cmd === 'win' && item.is_last_raid)
  if (isWin && notificationSetting.value.battleWin) {
    client.notify({ message: `战斗结束`, sound: 'win' })
  }

  const isLose = scenario.some(item => item.cmd === 'lose')
  if (isLose && notificationSetting.value.battleLose)
    client.notify({ message: `队伍全灭`, sound: 'lose' })

  if (!currentRaid)
    return

  const beforeBossHpPercent = Number(battleInfo.value.bossInfo?.hpPercent) || 0
  const beforePlayerStats = currentRaid.player.map(player => ({
    damage: {
      attack: Number(player.damage?.attack?.value) || 0,
      ability: Number(player.damage?.ability?.value) || 0,
      special: Number(player.damage?.special?.value) || 0,
      other: Number(player.damage?.other?.value) || 0,
      total: Number(player.damage?.total?.value) || 0,
    },
    damageTaken: {
      attack: Number(player.damageTaken?.attack?.value) || 0,
      super: Number(player.damageTaken?.super?.value) || 0,
      other: Number(player.damageTaken?.other?.value) || 0,
      total: Number(player.damageTaken?.total?.value) || 0,
    },
  }))

  if (isWin)
    currentRaid.isWin = true

  const { status } = data
  updateBossInfo(scenario, status)
  const enemySpecial = scenario.find(action => (action.cmd === 'special' || action.cmd === 'special_npc') && action.name && action.target !== 'boss')
  if (enemySpecial && battleInfo.value.bossInfo) {
    battleInfo.value.bossInfo.lastSpecialName = enemySpecial.name
    battleInfo.value.bossInfo.lastSpecialAt = Date.now()
  }

  const isSpecialSkillInterrupt = scenario.some(item => item.cmd === 'special_skill_interrupt')
  if (isSpecialSkillInterrupt) {
    const lastInterrupt = currentRaid.actionQueue.findLast(item => item.interrupt_display_text)
    if (lastInterrupt)
      lastInterrupt.special_skill_interrupt = true
  }

  const bossBuffs = scenario.findLast(item => item.cmd === 'condition' && item.to === 'boss' && item.pos === 0)
  const actionFormations = towerContext?.formations ?? getReplacementFormations(currentRaid, scenario)
  // 开幕特动也能换人，start.json 的顶层 formation 和 status.formation 分别描述动作前后的站位。
  const nextFormation = towerFormation ?? (status?.formation ? getBattleFormation(status) : actionFormations?.at(-1))

  if (type === 'start') {
    updateAbilityList(currentRaid, status?.ability)
    if (towerFormation)
      currentRaid.actionQueue.at(-1)!.guard_status = createGuardStatus(towerFormation)
  }

  let frontCondition: Condition | undefined
  scenario.forEach((action, index) => {
    if (action.cmd !== 'condition' || action.to !== 'player' || !action.condition)
      return
    const formation = actionFormations?.[index] ?? nextFormation ?? currentRaid.formation
    const num = formation[action.pos]
    const player = currentRaid.player[num]
    if (!player) {
      if (towerContext)
        console.warn('[tarou] Tower 状态位置无法映射', { index, pos: action.pos })
      return
    }
    player.condition = getPlayerCondition(action.condition)
    if (action.pos === 0)
      frontCondition = action.condition
  })

  handleMainConditionInfo(bossBuffs?.condition, frontCondition)
  if (!skipDamage)
    handleDamageStatistic(currentRaid, type, data, actionFormations, towerContext)
  else
    currentRaid.endTimer = status?.timer ?? currentRaid.endTimer
  // 本次承伤按动作发生时的站位统计，统计结束后再切换到结果阵形。
  if (nextFormation)
    currentRaid.formation = nextFormation
  if (towerContext && scenario.some(action => action.cmd === 'party_change')) {
    currentRaid.actionQueue.at(-1)!.guard_status = Object.values(status?.ability ?? {})
      .filter(ability => currentRaid.player[ability.pos])
      .map(ability => ({ num: ability.pos, is_guard_status: 0 }))
  }
  const actionTurn = handleActionQueue(currentRaid, type, data, payload)
  if (actionTurn)
    attachTurnDetail(currentRaid, actionTurn, beforeBossHpPercent, beforePlayerStats)
}

function updateBossInfo(scenario: ScenarioType[], status: AttackResultJson['status']) {
  // 更新肉鸽多boss血量信息
  dungeonInfo.value.bossInfo?.forEach((enemy, pos) => {
    const gauge = scenario.findLast(item => item.cmd === 'boss_gauge' && item.pos === pos)
    if (scenario.some(item => item.cmd === 'die' && item.to === 'boss' && item.pos === pos))
      enemy.hp = 0
    else if (gauge)
      enemy.hp = gauge.hp!
  })

  const boss = battleInfo.value.bossInfo
  if (!boss)
    return

  if (status?.fellow)
    boss.fellow = Number(status.fellow)
  if (status?.unique_gauge_time_limit)
    boss.addition.restTime = Date.now() + Number(status.unique_gauge_time_limit.rest_time) * 1000
  const unique = scenario.findLast(item => item.cmd === 'unique_gauge')
  if (unique)
    boss.addition.genesis = unique.value
  if (status?.special_skill_indicate)
    boss.interrupt_display_text = status.special_skill_indicate[0]?.interrupt_display_text.join('|')

  const gauge = scenario.findLast(item => item.cmd === 'boss_gauge' && item.pos === 0)
  const dead = scenario.some(item => item.cmd === 'die' && item.to === 'boss')
  boss.turn = status?.turn ?? boss.turn
  if (gauge)
    boss.name = gauge.name!.ja
  if (gauge || dead) {
    boss.hp = dead ? 0 : gauge!.hp!
    boss.hpPercent = dead ? 0 : getHpPercent(boss.hp, boss.hpmax)
    boss.timer = status?.timer ?? boss.timer
    if (status?.timer)
      boss.countDownTime = Date.now() + status.timer * 1000
  }
}

function summarizeNormalAttack(scenario: ScenarioType[]) {
  const summary = { hit: 0, ability: 0, special: 0, total: 0, chain: 0 }
  function addHits(hits: { value?: number }[], ability = false) {
    for (const hit of hits) {
      const value = Number(hit.value)
      if (!value)
        continue
      summary.hit++
      summary.total += value
      if (ability)
        summary.ability += value
    }
  }

  for (const [index, action] of scenario.entries()) {
    if (action.cmd === 'turn' && action.mode === 'boss')
      break
    if (action.cmd === 'attack' && action.from === 'player') {
      for (const hits of Object.values(action.damage))
        addHits(hits)
    }
    if ((action.cmd === 'special' || action.cmd === 'special_npc') && action.list) {
      summary.chain++
      summary.hit += action.total?.filter(item => item.split[0] !== '0').length ?? 0
      for (const detail of (action as SpecialScenario).list) {
        for (const hit of detail.damage) {
          summary.total += Number(hit.value)
          summary.special += Number(hit.value)
        }
      }
    }
    if (action.cmd === 'damage' && action.to === 'boss')
      addHits((action as DamageScenario).list, isAbilityDamageAction(index, scenario))
    if (action.cmd === 'loop_damage' && action.to === 'boss') {
      const ability = isAbilityDamageAction(index, scenario)
      const groups = (action as LoopDamageScenario).list
      for (let i = 0; i < groups.length; i++)
        addHits(groups[i], ability)
    }
  }
  return summary
}

function isAbilitySource(action: ScenarioType) {
  return action.to !== 'boss' && ['special', 'special_npc', 'ability'].includes(action.cmd)
}

function isAbilityDamageAction(idx: number, scenario: ScenarioType[]) {
  for (let i = idx - 1; i >= 0 && i >= idx - 4; i--) {
    const action = scenario[i]
    if (action.cmd === 'wait' || action.cmd === 'chain_cutin')
      return false
    if (isAbilitySource(action))
      break
  }
  return true
}

function handleGuardSettingJson(data: GuardSettingJson) {
  const currentRaid = findBattleRecord(data.raid_id)
  if (!currentRaid)
    return

  Object.values(data.guard_status).forEach((item) => {
    const num = resolveTowerNumber(currentRaid, item.target_num)
    if (!currentRaid.player[num])
      return
    const hit = currentRaid.actionQueue.at(-1)?.guard_status.find(i => i.num === num)
    if (hit)
      hit.is_guard_status = item.is_guard_status
  })
}

function handleSpecialSkillSettingJson(data: SpecialSkillSetting) {
  const currentRaid = findBattleRecord(data.raid_id)
  if (!currentRaid)
    return

  currentRaid.special_skill_flag = data.value
  currentRaid.actionQueue.at(-1)!.special_skill_flag = data.value
}

function parseDamageValue(value: any) {
  const number = Number(String(value ?? 0).replace(/,/g, ''))
  return Number.isFinite(number) ? number : 0
}

function normalizeMvpMembers(info: any, ranking: any[], ownDamage = 0) {
  const memberList = Array.isArray(info?.memberInfo) ? info.memberInfo : []
  const memberById = new Map(memberList.map((member: any) => [String(member.userId ?? ''), member]))
  const selfId = String(userInfo.value.uid ?? '')
  const selfName = userInfo.value.name || ''
  const list = (Array.isArray(ranking) ? ranking : [])
    .map((raw: any) => {
      const userId = String(raw?.user_id ?? raw?.userId ?? '')
      if (!userId)
        return null
      const member = memberById.get(userId)
      const contribution = Number(raw?.point ?? raw?.contribution) || 0
      const damageCandidate = raw?.damage ?? raw?.total_damage ?? raw?.damage_total
      const isSelf = Boolean(selfId && userId === selfId)
      const damage = damageCandidate !== undefined && damageCandidate !== null
        ? parseDamageValue(damageCandidate)
        : (isSelf ? parseDamageValue(ownDamage) : null)
      return {
        userId,
        nickname: member?.nickname || raw?.nickname || raw?.user_name || (isSelf ? selfName : '') || `玩家 ${userId}`,
        rank: Number(raw?.rank) || 0,
        contribution,
        point: contribution,
        damage,
        isSelf,
      }
    })
    .filter(Boolean) as any[]
  list.sort((a, b) => (a.rank || 9999) - (b.rank || 9999) || b.contribution - a.contribution)
  return list.slice(0, 6)
}

function updateMvpRanking(info: any, ranking: any[], currentRaid?: BattleRecord) {
  const members = normalizeMvpMembers(info, ranking, currentRaid?.damage as any)
  info.mvpInfo = members
  if (currentRaid)
    (currentRaid as any).mvpMembers = deepClone(members)
  return members
}

function getMemberInfo(member: MultiRaidMemberInfo | RaidJoinMember) {
  return {
    nickname: member.nickname,
    userId: member.user_id,
    userRank: String(member.level),
    jobIcon: getJobIcon(member.job_id),
    attributeClass: `ico-attribute ico-attribute-${member.pc_attribute}`,
    isDead: 'is_dead' in member && member.is_dead,
    ...('is_host' in member ? { isHost: member.is_host } : {}),
    groupNum: member.group_num,
  }
}

function getChatMessage(item: ChatInfoJP | ChatInfoEN, history = false) {
  // 历史列表按时间戳类型区分单位，实时消息按各自的接口约定处理。
  const milliseconds = history ? typeof item.timestamp === 'number' : 'userId' in item
  const timestamp = milliseconds ? Number(item.timestamp) : Math.floor(Number(item.timestamp)) * 1000
  if ('userId' in item) {
    return {
      userId: item.userId,
      timestamp,
      nickname: item.nickname,
      isStamp: item.commentData?.isStamp,
      content: history ? item.commentData?.content ?? 'stamp0.png' : item.commentData.content,
    }
  }
  return {
    userId: item.user_id,
    timestamp,
    nickname: item.user_name,
    isStamp: item.user_comment?.is_stamp,
    content: `stamp${history ? item.user_comment?.stamp_id || 0 : item.user_comment.stamp_id}.png`,
  }
}

function handleWsPayloadJson(data: WsPayloadData) {
  const info = battleInfo.value
  const boss = info.bossInfo
  if (data.bossUpdate && boss) {
    boss.hp = Number(data.bossUpdate.param.boss1_hp)
    boss.hpPercent = getHpPercent(boss.hp, boss.hpmax)
    handleMainConditionInfo(data.bossUpdate.param.boss1_condition, undefined, boss.turn)
  }
  if (data.uniqueGaugeUp && boss)
    boss.addition.genesis = data.uniqueGaugeUp.param.after_gauge
  if (data.battleFinish && boss) {
    boss.hp = 0
    boss.hpPercent = 0
  }

  if (data.memberJoin) {
    const member = data.memberJoin.member
    if (!info.memberInfo?.some(m => m.userId === member.user_id))
      info.memberInfo?.push(getMemberInfo(member))
  }
  const ranking = data.mvpUpdate?.mvpList ?? data.memberJoin?.mvpList
  if (Array.isArray(ranking) && ranking.length)
    updateMvpRanking(info, ranking, findBattleRecord(boss?.battleId))

  if (data.chatAdd || data.raidPost) {
    info.chatList ??= []
    if (data.chatAdd)
      info.chatList.push(getChatMessage(data.chatAdd))
    if (data.raidPost)
      info.chatList.push(getChatMessage(data.raidPost))
  }
  if (Array.isArray(data.raidGet))
    info.chatList = data.raidGet.map(item => getChatMessage(item, true))
}

function getBossConditions(condition: Condition, type: 'buff' | 'debuff', wsTurn?: number) {
  const uid = userInfo.value.uid
  const result: Buff[] = []
  for (const item of condition[type] ?? []) {
    const owner = item[`personal_${type}_user_id`]
    if (owner && owner !== uid)
      continue

    // HTTP 已返回完整图标，只有 WebSocket 推送的个人状态需要按当前回合处理。
    if (owner && wsTurn !== undefined) {
      const endTurn = Number(item[`personal_${type}_end_turn`])
      if (endTurn <= wsTurn)
        continue
      if (endTurn < 1000 && Number(item.icon_add_turn_flag) === 1 && item.personal_status) {
        result.push({ ...item, status: item.personal_status + (endTurn - wsTurn) })
        continue
      }
    }
    result.push(item)
  }
  return result
}

function handleMainConditionInfo(bossCondition?: Condition, playerCondition?: Condition, wsTurn?: number) {
  if (!bossCondition && !playerCondition)
    return

  const info = battleInfo.value.buffInfo ?? { bossBuffs: [], playerBuffs: [] }
  const bossBuffs = bossCondition
    ? mergeBattleCondition({
        buff: getBossConditions(bossCondition, 'buff', wsTurn),
        debuff: getBossConditions(bossCondition, 'debuff', wsTurn),
      })
    : info.bossBuffs
  const playerBuffs = playerCondition ? mergeBattleCondition(playerCondition) : info.playerBuffs
  battleInfo.value.buffInfo = { ...info, bossBuffs, playerBuffs }
}

function getBattleLeaderJobId(data: BattleStartJson) {
  const jobId = Number(data.multi_raid_member_info?.find(member => member.user_id === data.user_id)?.job_id)
  if (Number.isSafeInteger(jobId) && jobId > 0)
    return jobId

  const leader = Object.values(data.ability).find(group => group.mode === 'player')
  const actionId = leader?.list[1]?.find(entry => entry['ability-id'])?.['ability-id']
  if (actionId)
    return localJobAbility.value.find(skill => skill.actionId === String(actionId))?.jobMasterId
}

function getPlayerIndex(num: number | string | undefined) {
  return /^\d+$/.test(String(num)) ? Number(num) : -1
}

function getBattleFormation({ formation, ability }: Pick<BattleStartJson, 'formation' | 'ability'>): number[] {
  const slots: (number | string)[] = formation ?? []
  if (!formation) {
    // 技能表的站位键从 1 开始，缺少中间站位时保留空位。
    for (const [slot, member] of Object.entries(ability))
      slots[Number(slot) - 1] = member.pos
  }
  return Array.from(slots, getPlayerIndex)
}

/** replace 从该动作起换人，前面的状态与承伤仍属于原队员。 */
function getReplacementFormations(raid: BattleRecord, scenario: ScenarioType[]) {
  let formation = raid.formation
  let formations: number[][] | undefined
  for (const [index, action] of scenario.entries()) {
    if (action.cmd === 'replace' && Number.isInteger(action.pos) && action.pos >= 0) {
      const num = getPlayerIndex(action.npc)
      if (raid.player[num]) {
        formations ??= Array.from<number[]>({ length: index }).fill(formation)
        const length = Math.max(formation.length, action.pos + 1)
        formation = Array.from({ length }, (_, pos) => formation[pos] ?? -1)
        formation[action.pos] = num
      }
    }
    formations?.push(formation)
  }
  return formations
}

function createGuardStatus(formation: number[], members?: BattleStartJson['player']['param']) {
  return formation.map(num => ({ num, is_guard_status: Number(members?.[num]?.is_guard_status) === 1 ? 1 : 0 }))
}

function createTurn(turn: number, specialSkillFlag: number, formation: number[] = []): ActionQueue {
  const boss = battleInfo.value.bossInfo!
  return {
    turn,
    bossHpPercent: boss.hpPercent,
    special_skill_flag: specialSkillFlag,
    actionList: [],
    guard_status: createGuardStatus(formation),
    interrupt_display_text: boss.interrupt_display_text,
    special_skill_interrupt: false,
  }
}

function recordRaidInfo(data: BattleStartJson, hitRecord?: BattleRecord) {
  const battleId = String(data.raid_id)
  updateFrontNpcAbilities(data, hitRecord?.deck?.npcs)
  const priority = hitRecord?.deck?.priority ?? battleMemo.value.find(m => m.battleId === battleId)?.priority
  const hitDeck = findLocalDeck(priority)
  const learningList = Object.values(data.ability).find(group => group.mode === 'player')?.learning_list
  if (learningList) {
    const abilities = Object.values(learningList).map(({ icon_id: icon }) => ({
      learningAbilityId: Number(icon[0]),
      icon,
    }))
    if (hitDeck)
      hitDeck.learningAbilityList = abilities
    if (hitRecord?.deck)
      hitRecord.deck.learningAbilityList = deepClone(abilities)
  }

  if (hitRecord) {
    hitRecord.noReload = false
    if (hitRecord.tower) {
      syncTowerStart(hitRecord, data)
      return hitRecord
    }
    hitRecord.formation = getBattleFormation(data)
    // 防止死亡事件没有捕获时，角色存活状态与实际不符
    for (const player of data.player.param) {
      const hitPlayer = hitRecord.player.find(p => p.pid === player.pid.split('_')[0])
      if (hitPlayer) {
        hitPlayer.is_dead = !player.alive
      }
    }
    return hitRecord
  }
  const boss = data.boss.param[0]

  const player = data.is_tower ? [] : data.player.param.map(createBattlePlayer)

  battleInfo.value.mvpInfo = []
  battleInfo.value.chatList = []
  battleInfo.value.normalAttackInfo = { hit: 0, ability: 0, special: 0, total: 0, chain: 0 }
  const formation = data.is_tower ? [] : getBattleFormation(data)

  const actionQueue = [createTurn(data.turn, Number(data.special_skill_flag))]
  const abilityList = getAbilityList(data.ability)

  if (data.group_gauge) {
    abilityList.push(...data.group_gauge.ability_list.map(a => ({
      type: 'ability',
      id: String(a.ability_id),
      icon: a.image,
    })))
  }

  const isSolo = data.multi === 0 || (data.multi === 1 && data.multi_raid_member_info?.length === 1)

function snapshotDeckForRecord(hitDeck: any) {
  const resolved = resolveLocalDeck(hitDeck)
  if (!resolved)
    return undefined
  const snapshot: any = deepClone(resolved)
  if (Array.isArray(snapshot.npcs)) {
    const plans = characterLbPlans.value && typeof characterLbPlans.value === 'object' ? characterLbPlans.value : {}
    snapshot.npcs = snapshot.npcs.map((npc: any) => {
      if (!npc)
        return npc
      const plan = plans[String(npc.paramId || '')] || plans[String(npc.masterId || '')]
      if (plan && typeof plan === 'object' && plan.levels && typeof plan.levels === 'object')
        return { ...npc, lbPlan: deepClone(plan) }
      return npc
    })
  }
  if (Array.isArray(snapshot.weapons)) {
    snapshot.weapons = snapshot.weapons.map((weapon: any) => {
      if (!weapon || (weapon.skillLevel !== undefined && weapon.skillLevel !== null && String(weapon.skillLevel).trim() !== ''))
        return weapon
      const candidates = localWeaponList.value.filter((item: any) => Number(item?.masterId) === Number(weapon.masterId))
      const exact = weapon.paramId ? candidates.find((item: any) => Number(item?.paramId) === Number(weapon.paramId)) : null
      const used = candidates.find((item: any) => item?.isUsed)
      const level = exact?.skillLevel ?? used?.skillLevel
      return level === undefined || level === null ? weapon : { ...weapon, skillLevel: level }
    })
  }
  return snapshot
}

  const record: BattleRecord = {
    quest_id: data.quest_id,
    raid_id: data.raid_id,
    raid_name: boss.monster,
    imgId: getImageId(boss.cjs),
    turn: data.turn,
    startTimestamp: Date.now(),
    startTimer: data.timer || 0,
    endTimer: data.timer || 0,
    player,
    formation,
    special_skill_flag: Number(data.special_skill_flag),
    actionQueue,
    abilityList,
    mvpMembers: [],
    damage: '0',
    point: 0,
    noReload: true,
    isSolo,
    deck: snapshotDeckForRecord(hitDeck),
  }
  if (data.is_tower) {
    syncTowerStart(record, data)
    actionQueue[0].guard_status = createGuardStatus(record.formation)
  }
  const leader = record.player.find(player => !player.is_npc)
  if (leader)
    leader.jobId = getBattleLeaderJobId(data)
  battleRecord.value.unshift(record)

  const recordLimit = Math.max(1, Math.min(1000, Math.round(Number(battleRecordLimit.value) || 10)))
  while (battleRecord.value.length > recordLimit) {
    battleRecord.value.pop()
  }
  return battleRecord.value[0]
}

function handleDamageStatistic(currentRaid: BattleRecord, resultType: string, data: AttackResultJson, formations?: number[][], towerContext?: TowerActionContext) {
  currentRaid.endTimer = data.status?.timer ?? currentRaid.endTimer

  const leaderIndex = currentRaid.tower ? currentRaid.tower.leaderIndex ?? -1 : 0
  const findEffectPlayer = (pid: string, actionIndex: number) => {
    const members = towerContext?.members[actionIndex]
    if (!members)
      return currentRaid.player.findIndex(player => player.pid === pid)
    const matches = members.filter(index => currentRaid.player[index]?.pid === pid)
    if (matches.length === 1)
      return matches[0]
    console.warn('[tarou] Tower 特效角色无法唯一映射', { pid, actionIndex })
    return -1
  }

  function findDamageSource(idx: number, formation: number[]) {
    // 召唤和 FC 只有 damage 指令直接归主角，loop_damage 仍需回溯来源。
    if (data.scenario[idx].cmd === 'damage') {
      if (resultType === 'summon')
        return currentRaid.player[leaderIndex]?.damage.ability
      if (resultType === 'fc')
        return currentRaid.player[leaderIndex]?.damage.other
    }

    let effectPlayer = -1
    for (let i = idx - 1; i >= 0; i--) {
      const previous = data.scenario[i]
      if (previous.cmd === 'wait')
        break
      if (isAbilitySource(previous))
        return currentRaid.player[previous.num]?.damage.ability
      if (previous.cmd === 'chain_cutin')
        return currentRaid.player[formation[0]]?.damage.other
      if (previous.cmd === 'windoweffect' && previous.kind && effectPlayer === -1)
        effectPlayer = findEffectPlayer(previous.kind.split('_')[2], i)
      if ((previous.cmd === 'damage' || previous.cmd === 'loop_damage') && effectPlayer !== -1)
        return currentRaid.player[effectPlayer].damage.ability
    }
  }

  for (const [idx, action] of data.scenario.entries()) {
    const formation = formations?.[idx] ?? currentRaid.formation
    if (towerContext && action.cmd === 'party_change') {
      action.alive_list?.forEach((alive, pos) => {
        const player = currentRaid.player[formation[pos]]
        if (player)
          player.is_dead = !alive
      })
    }
    if (action.cmd === 'contribution') {
      currentRaid.point! += action.amount || 0

      const hitQuestSetting = questSetting.value.find(q => q.questId === currentRaid.quest_id)
      if (resultType === 'normal' && notificationSetting.value.pointReach && hitQuestSetting?.point && currentRaid.point! >= hitQuestSetting.point) {
        client.notify({ message: '到线啦!!!', sound: 'warning' })
      }
    }

    if (action.cmd === 'special' || action.cmd === 'special_npc') {
      const hitPlayer = currentRaid.player[action.num]
      if (hitPlayer) {
        hitPlayer.use_special_skill_count++
        hitPlayer.damage.special.value += sumSpecialDamage(action as SpecialScenario)
      }
    }
    if (action.cmd === 'attack' && action.from === 'player') {
      const hitPlayer = currentRaid.player[action.num]
      if (hitPlayer) {
        const attacks = Object.values(action.damage)
        hitPlayer.damage.attack.value += sumDamageGroups(attacks)

        // 记录连击数据
        if (!action.effect) {
          // 致死普攻如果不是ta就不记录
          const nextAction = data.scenario[idx + 1]
          const isLastAttack = nextAction?.cmd === 'normal_attack_end'
          const isTa = action.total_attack_num === 3
          const isBossAlive = attacks.every(attack => attack.every(hit => hit.hp !== 0))
          if (isLastAttack && (isBossAlive || isTa)) {
            hitPlayer.attackInfo = hitPlayer.attackInfo || { total: 0, sa: 0, da: 0, ta: 0 }
            hitPlayer.attackInfo.total++
            if (action.total_attack_num === 1)
              hitPlayer.attackInfo.sa++
            else if (action.total_attack_num === 2)
              hitPlayer.attackInfo.da++
            else if (action.total_attack_num === 3)
              hitPlayer.attackInfo.ta++
          }
        }
      }
    }
    if ((action.cmd === 'damage' || action.cmd === 'loop_damage') && action.to === 'boss') {
      const source = findDamageSource(idx, formation)
      if (source) {
        source.value += action.cmd === 'damage'
          ? sumHits((action as DamageScenario).list)
          : sumDamageGroups(Object.values((action as LoopDamageScenario).list))
      }
    }
    if (action.cmd === 'summon' && action.list.length > 0) {
      const leader = currentRaid.player[leaderIndex]
      if (leader)
        leader.damage.other.value += sumSpecialDamage(action as SummonScenario)
    }
    if ((action.cmd === 'die' || action.cmd === 'die_back') && action.to === 'player') {
      const hitPlayer = currentRaid.player[Number(action.index)]
      if (hitPlayer)
        hitPlayer.is_dead = true
    }
    if (action.cmd === 'resurrection') {
      const hitPlayer = currentRaid.player[Number(action.index)]
      if (hitPlayer)
        hitPlayer.is_dead = false
    }
    if (action.cmd === 'resurrection_back') {
      const leader = currentRaid.player[leaderIndex]
      if (leader)
        leader.is_dead = false
    }
    if (action.cmd === 'rematch')
      currentRaid.player.forEach(p => p.is_dead = false)

    // 统计承伤
    if (action.cmd === 'super' && action.target === 'player') {
      for (const item of (action as SuperScenario).list ?? [])
        recordDamageTaken(currentRaid, formation, idx, 'super', item.damage)
    }
    if (action.cmd === 'attack' && action.from === 'boss') {
      for (const hits of Object.values(action.damage))
        recordDamageTaken(currentRaid, formation, idx, 'attack', hits)
    }
    if (action.cmd === 'damage' && action.to === 'player')
      recordDamageTaken(currentRaid, formation, idx, 'other', (action as PlayerDamageScenario).list)
  }
  let damage = 0
  currentRaid.player.forEach((player) => {
    player.damage.total.value = player.damage.ability.value + player.damage.attack.value + player.damage.other.value + player.damage.special.value
    player.damageTaken.total.value = player.damageTaken.super.value + player.damageTaken.attack.value + player.damageTaken.other.value
    damage += player.damage.total.value
  })
  currentRaid.damage = damage.toLocaleString()
}

function sumHits(hits: { value?: number }[]) {
  return hits.reduce((sum, hit) => sum + hit.value!, 0)
}

function sumDamageGroups(groups: { value?: number }[][]) {
  return groups.reduce((sum, hits) => sum + sumHits(hits), 0)
}

function sumSpecialDamage(action: SpecialScenario | SummonScenario) {
  return action.list?.reduce((sum, item) => sum + sumHits(item.damage ?? []), 0) ?? 0
}

function recordDamageTaken(raid: BattleRecord, formation: number[], idx: number, type: 'attack' | 'super' | 'other', hits: PlayerHit[]) {
  for (const { pos, value } of hits) {
    const player = raid.player[formation[pos]]
    if (player)
      player.damageTaken[type].value += value
    else if (raid.tower && type === 'super')
      console.warn('[tarou] Tower 特动承伤位置无法映射', { pos })
    else if (raid.tower)
      console.warn('[tarou] Tower 承伤位置无法映射', { idx, pos })
  }
}

function getTargetIcon(player: Player) {
  return getAssetImg(player.is_npc ? 'npc' : 'leader', `${player.pid}_01`, 's')
}

function attachTurnDetail(currentRaid: BattleRecord, turn: ActionQueue, beforeBossHpPercent: number, beforeStats: any[]) {
  const bossHpEnd = Number(battleInfo.value.bossInfo?.hpPercent) || 0
  const detail: any = turn.detail || {
    bossHpStart: beforeBossHpPercent,
    bossHpEnd: beforeBossHpPercent,
    totalDamage: 0,
    totalDamageTaken: 0,
    playerDamage: currentRaid.player.map((player, index) => ({ index, pid: player.pid, attack: 0, ability: 0, special: 0, other: 0, total: 0 })),
    playerDamageTaken: currentRaid.player.map((player, index) => ({ index, pid: player.pid, attack: 0, super: 0, other: 0, total: 0 })),
  }
  detail.bossHpEnd = bossHpEnd
  currentRaid.player.forEach((player, index) => {
    const before = beforeStats[index]
    if (!before)
      return
    const dmg = detail.playerDamage[index]
    const taken = detail.playerDamageTaken[index]
    if (dmg) {
      const attack = Math.max(0, (Number(player.damage.attack.value) || 0) - before.damage.attack)
      const ability = Math.max(0, (Number(player.damage.ability.value) || 0) - before.damage.ability)
      const special = Math.max(0, (Number(player.damage.special.value) || 0) - before.damage.special)
      const other = Math.max(0, (Number(player.damage.other.value) || 0) - before.damage.other)
      const total = attack + ability + special + other
      dmg.attack += attack; dmg.ability += ability; dmg.special += special; dmg.other += other; dmg.total += total
      detail.totalDamage += total
    }
    if (taken) {
      const attack = Math.max(0, (Number(player.damageTaken.attack.value) || 0) - before.damageTaken.attack)
      const superTaken = Math.max(0, (Number(player.damageTaken.super.value) || 0) - before.damageTaken.super)
      const other = Math.max(0, (Number(player.damageTaken.other.value) || 0) - before.damageTaken.other)
      const total = attack + superTaken + other
      taken.attack += attack; taken.super += superTaken; taken.other += other; taken.total += total
      detail.totalDamageTaken += total
    }
  })
  turn.detail = detail
}

function handleActionQueue(currentRaid: BattleRecord, type: string, data: AttackResultJson, payload?: ResultJsonPayload) {
  if (!payload || !data.status)
    return
  const dieIndex = data.scenario.findIndex(action => action.cmd === 'die' && action.to === 'boss')
  if (dieIndex === 0)
    return

  const currentTurn = data.status.turn
  currentRaid.turn = currentTurn

  if (currentTurn !== currentRaid.actionQueue.at(-1)?.turn)
    currentRaid.actionQueue.push(createTurn(currentTurn, currentRaid.special_skill_flag, currentRaid.formation))

  // 普攻推进回合后，攻击及其触发的换队仍记入上一回合；击杀时不推进。
  const turn = currentRaid.actionQueue.at(type === 'normal' && dieIndex === -1 ? -2 : -1)
  const actions = turn?.actionList
  if (type === 'ability') {
    const hit = currentRaid.abilityList?.find(ability => ability.id === String(payload.ability_id))
    if (!hit)
      return

    if (payload.ability_character_num != null) {
      const player = currentRaid.player[Number(payload.ability_character_num)]
      if (player) {
        player.use_ability_count++
        const anyPlayer = player as any
        anyPlayer.ability_use_counts ||= {}
        anyPlayer.ability_last_used ||= {}
        const usedId = String(hit.id ?? '')
        const payloadAbilityId = String(payload.ability_id ?? '')
        if (usedId)
          anyPlayer.ability_use_counts[usedId] = (Number(anyPlayer.ability_use_counts[usedId]) || 0) + 1
        if (usedId)
          anyPlayer.ability_last_used[usedId] = currentTurn
        if (payloadAbilityId)
          anyPlayer.ability_last_used[payloadAbilityId] = currentTurn
        const abilityName = String((payload as any).abilityName ?? '')
        if (abilityName) {
          anyPlayer.ability_last_used[`name:${abilityName}`] = currentTurn
          anyPlayer.ability_last_used[`name:${abilityName.replace(/[＋+]+$/, '')}`] = currentTurn
        }
      }
    }

    const aim: string[] = []
    const target = payload.ability_aim_num && currentRaid.player[Number(payload.ability_aim_num)]
    if (target)
      aim.push(getTargetIcon(target))
    if (payload.ability_sub_param?.length === 2) {
      for (const num of payload.ability_sub_param) {
        if (NINJA_MAGIC.includes(payload.ability_id))
          aim.push(getLocalIcon(`${payload.ability_id}_${num}`))
        else if (currentRaid.player[Number(num)])
          aim.push(getTargetIcon(currentRaid.player[Number(num)]))
      }
    }

    const sub = hit.subAbility?.find(a => a.index === String(payload.ability_sub_param[0]))
    actions?.push({ ...hit, name: String((payload as any).abilityName ?? hit.name ?? ''), icon: hit.subAbility ? sub?.icon : hit.icon, id: sub?.id ?? hit.id, aim })
  }

  if (type === 'fc') {
    const attr = battleInfo.value.leaderAttr
    actions?.push({ type: 'fc', id: attr, icon: attr, name: 'Fatal Chain' })
  }

  if (type === 'summon') {
    const info = battleInfo.value.summonInfo
    const summon = payload.summon_id === 'supporter' ? info?.supporter : info?.summon[Number(payload.summon_id) - 1]
    if (summon) {
      ;(summon as any).used = true
      if (!Number(summon.recast))
        summon.recast = String(summon.require ?? summon.recast ?? '')
    }
    actions?.push({ type: 'summon', id: summon?.id, icon: summon?.image_id, name: summon?.name || '' })
    const summonId = String(summon?.id ?? '')
    if (summonId) {
      const anyRaid = currentRaid as any
      anyRaid.summon_use_counts ||= {}
      anyRaid.summon_use_counts[summonId] = (Number(anyRaid.summon_use_counts[summonId]) || 0) + 1
    }
  }

  if (type === 'temporary' || type === 'event/temporary') {
    const id = type === 'event/temporary' ? payload.item_id : payload.item_id || (payload.character_num ? '1' : '2')
    const player = payload.character_num && currentRaid.player[Number(payload.character_num)]
    actions?.push({
      type: type === 'temporary' && payload.item_id ? 'coopraid' : type,
      icon: id,
      id,
      ...(player ? { aim: [getTargetIcon(player)] } : {}),
    })
  }

  if (type === 'recovery')
    actions?.push({ type: 'recovery', icon: 'recovery', id: 'recovery' })

  if (type === 'normal') {
    const summary = summarizeNormalAttack(data.scenario)
    battleInfo.value.normalAttackInfo = summary
    if (turn) {
      turn.actionList.push({ icon: 'attack', id: 'attack', type: 'attack' })
      turn.normalAttackInfo = { ...summary }
    }
  }

  const partyChanges = currentRaid.tower ? data.scenario.filter(action => action.cmd === 'party_change') : []
  for (const action of partyChanges) {
    actions?.push({
      type: 'party_change',
      icon: 'party_change',
      id: String(action.main_party_num),
    })
  }
  if (type !== 'tower_party_change' || partyChanges.length)
    checkActionTrigger(actions?.at(-1))

  updateAbilityList(currentRaid, data.status.ability)
  return turn
}

// 更新技能列表
function updateAbilityList(raid: BattleRecord, ability?: Ability) {
  for (const skill of getAbilityList(ability)) {
    const hit = raid.abilityList.find(item => item.id === skill.id)
    if (hit)
      hit.icon = skill.icon
    else
      raid.abilityList.push(skill)
  }
}

function getAbilityList(rawAbility?: Ability): Action[] {
  const prefix = 'ico-ability'
  return Object.values(rawAbility ?? {}).flatMap(({ list }) => Object.values(list).map(([skill]) => ({
    type: 'ability',
    icon: skill.class.split(' ')[0].substring(prefix.length),
    id: String(skill['ability-id']),
  })))
}

function getHpPercent(hp: number, hpmax: number) {
  return Math.ceil((Number(hp) / Number(hpmax) * 100 * 100)) / 100
}

/** 切换动作提示标记，所有界面共用同一份状态。 */
export function toggleActionTrigger(action: Action) {
  const key = `${action.type}_${action.id}`
  const index = actionTriggerList.value.indexOf(key)
  if (index >= 0)
    actionTriggerList.value.splice(index, 1)
  else
    actionTriggerList.value.push(key)
}

function checkActionTrigger(action?: Action) {
  if (!notificationSetting.value.actionTrigger || !action)
    return

  const key = `${action.type}_${action.id}`
  if (actionTriggerList.value.includes(key))
    client.notify({ message: '动作触发提示', sound: 'tip', iconUrl: getActionIcon(action) })
}

function getImageId(cjs: string) {
  return cjs.split('_').at(1) ?? cjs.split('_').at(-1)!
}

export const battle = { handleAttackResultJson, handleGuardSettingJson, handleSpecialSkillSettingJson, handleStartJson, handleWsPayloadJson }
