import type { AttackResultJson, BattleStartJson, ResultJsonPayload, TowerBattleFields } from '@tarou/types/game'
import type { BattleRecord } from '@tarou/types/storage'
import { NINJA_MAGIC } from '../constants/skill'
import { createBattlePlayer, getPlayerCondition } from './players'

export interface TowerActionContext {
  formations: number[][]
  members: number[][]
}

function diagnose(message: string, detail: unknown) {
  console.warn(`[tarou] Tower ${message}`, detail)
}

/** 接口角色编号与战场位置是两套编号，无法识别时不猜测归属。 */
export function resolveTowerNumber(raid: BattleRecord, num: number, partyNum = raid.tower?.activePartyNum): number {
  if (!raid.tower)
    return num
  const index = partyNum === undefined ? undefined : raid.tower.parties[partyNum]?.numberToPlayerIndex[num]
  if (index === undefined) {
    diagnose('角色编号无法映射', { partyNum, num })
    return -1
  }
  return index
}

function resolveFormation(raid: BattleRecord, partyNum: number, raw?: number[]) {
  return (raw ?? raid.tower!.parties[partyNum]?.formation ?? [])
    .map(num => resolveTowerNumber(raid, num, partyNum))
}

const partyNumbers = [1, 2, 3]

function getActiveParty(data: TowerBattleFields, fallback?: number) {
  if (data.tower_front_party_num !== undefined)
    return Number(data.tower_front_party_num)
  if (data.tower_party) {
    const candidates = partyNumbers.filter(num => !Object.hasOwn(data.tower_party!.param, num))
    if (candidates.length === 1)
      return candidates[0]
  }
  return fallback
}

function syncParty(raid: BattleRecord, data: TowerBattleFields, partyNum: number, activePartyNum: number) {
  const active = partyNum === activePartyNum && !!data.player
  const players = active ? data.player!.param : data.tower_party?.param[partyNum]
  if (!players)
    return

  const tower = raid.tower!
  const party = tower.parties[partyNum] ??= { slots: {}, numberToPlayerIndex: {}, formation: [] }
  const hasPlaceholder = active && data.without_pc && players[0]?.leader
  const abilities = active ? [] : Object.values(data.tower_ability?.[partyNum] ?? {})

  for (const rawSlot of Object.keys(players).filter(key => /^\d+$/.test(key)).map(Number)) {
    const raw = players[rawSlot]
    if (!raw?.pid || (hasPlaceholder && rawSlot === 0))
      continue
    const slot = hasPlaceholder ? rawSlot - 1 : rawSlot
    let index = party.slots[slot]
    if (index === undefined) {
      if (raid.player.length >= 12) {
        diagnose('实际成员超过十二人', { partyNum, slot })
        continue
      }
      index = raid.player.length
      party.slots[slot] = index
      raid.player.push(createBattlePlayer(raw))
    }
    else if (raid.player[index].pid !== raw.pid.split('_')[0]) {
      diagnose('成员槽位与角色不符', { partyNum, slot, pid: raw.pid })
      for (const [num, mappedIndex] of Object.entries(party.numberToPlayerIndex)) {
        if (mappedIndex === index)
          delete party.numberToPlayerIndex[Number(num)]
      }
      continue
    }
    else {
      raid.player[index].is_dead = !raw.alive
      raid.player[index].condition = getPlayerCondition(raw.condition)
    }
    if (raw.leader)
      tower.leaderIndex = index

    // 当前队数组包含原始角色编号；待机队通过技能数据核对编号，不使用阵形顺序推算身份。
    const pid = raid.player[index].pid
    const matches = abilities.filter(item => item.src.split('/').at(-1)?.split(/[_.]/)[0] === pid)
    const num = active ? rawSlot : matches.length === 1 ? Number(matches[0].pos) : undefined
    if (num !== undefined)
      party.numberToPlayerIndex[num] = index
    else if (!Object.values(party.numberToPlayerIndex).includes(index))
      diagnose('待机成员缺少唯一角色编号', { partyNum, slot, pid: raw.pid })
  }
}

function syncParties(raid: BattleRecord, data: TowerBattleFields, activePartyNum: number) {
  for (const partyNum of partyNumbers)
    syncParty(raid, data, partyNum, activePartyNum)

  for (const [num, formation] of Object.entries(data.tower_formation ?? {})) {
    const party = raid.tower!.parties[Number(num)]
    if (party)
      party.formation = formation.map(Number)
  }
  const activeParty = raid.tower!.parties[activePartyNum]
  if (activeParty && data.formation)
    activeParty.formation = data.formation.map(Number)
}

/** 新记录按队号建立名单；刷新仅同步已确定的槽位，不重置累计值。 */
export function syncTowerStart(raid: BattleRecord, data: BattleStartJson) {
  const activePartyNum = getActiveParty(data, raid.tower?.activePartyNum)
  if (activePartyNum === undefined) {
    diagnose('缺少当前队号', {})
    return
  }
  raid.tower ??= { activePartyNum, parties: {} }
  raid.tower.activePartyNum = activePartyNum
  syncParties(raid, data, activePartyNum)
  raid.formation = resolveFormation(raid, activePartyNum)
}

/** 仅复制需要归一化的字段，保留原始响应；每个动作保存当时的队伍和阵形。 */
export function normalizeTowerResult(raid: BattleRecord, raw: AttackResultJson, payload?: ResultJsonPayload) {
  const tower = raid.tower!
  const inputPartyNum = tower.activePartyNum
  const beforeFormation = Object.fromEntries(Object.entries(tower.parties).map(([num, party]) => [num, [...party.formation]]))
  const lastChange = raw.scenario.findLast(action => action.cmd === 'party_change')
  const finalPartyNum = lastChange?.main_party_num ?? getActiveParty(raw.status ?? {}, inputPartyNum) ?? inputPartyNum
  if (raw.status)
    syncParties(raid, raw.status, finalPartyNum)

  let partyNum = inputPartyNum
  const context: TowerActionContext = { formations: [], members: [] }
  const formations: number[][] = []
  const members: number[][] = []
  const scenario = raw.scenario.map((action) => {
    if (action.cmd === 'party_change' && action.main_party_num !== undefined)
      partyNum = Number(action.main_party_num)
    const formation = formations[partyNum] ?? resolveFormation(raid, partyNum, beforeFormation[partyNum])
    if (!formation.includes(-1))
      formations[partyNum] = formation
    context.formations.push(formation)
    context.members.push(members[partyNum] ??= Object.values(tower.parties[partyNum]?.slots ?? {}))
    if ((action.cmd === 'attack' && action.from === 'player') || ['special', 'special_npc', 'ability'].includes(action.cmd))
      return { ...action, num: resolveTowerNumber(raid, Number(action.num), partyNum) }
    if ((['die', 'die_back'].includes(action.cmd) && action.to === 'player') || action.cmd === 'resurrection')
      return { ...action, index: resolveTowerNumber(raid, Number(action.index), partyNum) }
    return action
  })

  const number = (value: string | undefined) => value == null || value === '' ? value : String(resolveTowerNumber(raid, Number(value), inputPartyNum))
  const normalizedPayload = payload
    ? {
        ...payload,
        ability_character_num: number(payload.ability_character_num)!,
        ability_aim_num: number(payload.ability_aim_num),
        character_num: number(payload.character_num),
        ability_sub_param: payload.ability_sub_param?.length === 2 && !NINJA_MAGIC.includes(payload.ability_id)
          ? payload.ability_sub_param.map(num => resolveTowerNumber(raid, Number(num), inputPartyNum))
          : payload.ability_sub_param,
      }
    : undefined

  tower.activePartyNum = Number(finalPartyNum)
  const formation = resolveFormation(raid, tower.activePartyNum)
  const ability = raw.status?.ability && Object.fromEntries(Object.entries(raw.status.ability).map(([key, value]) => [key, {
    ...value,
    pos: resolveTowerNumber(raid, Number(value.pos)),
  }]))
  const data: AttackResultJson = {
    ...raw,
    scenario,
    status: raw.status ? { ...raw.status, ability: ability!, formation: formation.map(String) } : undefined,
  }
  return { data, payload: normalizedPayload, context, formation }
}
