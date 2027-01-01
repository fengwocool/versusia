import type { Condition, PlayerParam } from '@tarou/types/game'
import type { BattleRecord, Player } from '@tarou/types/storage'

export function mergeBattleCondition(condition: Condition) {
  const seen = new Set<string>()
  return [...condition.buff ?? [], ...condition.debuff ?? []].filter(({ status }) => {
    if (seen.has(status))
      return false
    seen.add(status)
    return true
  })
}

export function getPlayerCondition(condition: Condition) {
  return { buff: mergeBattleCondition(condition), coating_value: condition.coating_value ?? 0 }
}

export function createBattlePlayer(raw: PlayerParam): Player {
  const masterId = Number(raw.setting_id)
  return {
    pid: raw.pid.split('_')[0],
    masterId: !raw.leader && Number.isSafeInteger(masterId) && masterId > 0 ? masterId : undefined,
    is_dead: !raw.alive,
    is_npc: raw.cjs.startsWith('npc'),
    image_id: raw.pid_image,
    use_ability_count: 0,
    use_special_skill_count: 0,
    ability_use_counts: {},
    damage: {
      total: { comment: '总计', value: 0 },
      attack: { comment: '通常攻击&反击', value: 0 },
      ability: { comment: '技能伤害', value: 0 },
      special: { comment: '奥义伤害', value: 0 },
      other: { comment: '其他', value: 0 },
    },
    damageTaken: {
      total: { comment: '总计', value: 0 },
      attack: { comment: '通常攻击&反击', value: 0 },
      super: { comment: '特动', value: 0 },
      other: { comment: '其他', value: 0 },
    },
    condition: getPlayerCondition(raw.condition),
  }
}

/** 按 NPC 名单核对单队配置，不从皮肤或立绘 ID 推测角色身份。 */
export function hasMatchingBattleDeck(record: BattleRecord): boolean {
  if (!record.deck || record.tower)
    return false

  const npcs = record.player.filter(player => player.is_npc)
  if (!npcs.length || npcs.length !== record.deck.npcs.length)
    return false

  const masterIds = record.deck.npcs.map(npc => npc.masterId)
  return npcs.every((npc) => {
    if (!npc.masterId)
      return false
    const index = masterIds.indexOf(npc.masterId)
    if (index === -1)
      return false
    masterIds.splice(index, 1)
    return true
  })
}
