import type { BuildResDto } from '@tarou/types/api'
import type { BattleRecord } from '@tarou/types/storage'
import { getRealTimeSpeed } from './utils/game'

/** 历史详情与自动上传共用记录快照，不从当前本地编成重新读取资料。 */
export function createBuildRecord(record: BattleRecord, userName: string): BuildResDto {
  const { time, speed } = getRealTimeSpeed(record)
  return {
    partyKey: record.deck && record.deck.npcs.every(npc => npc.masterId)
      ? record.deck.leader.masterId + record.deck.npcs.map(npc => npc.masterId).join('')
      : '',
    userName,
    questId: record.quest_id,
    raidId: record.raid_id,
    bossImage: record.imgId,
    turn: record.turn,
    createTime: record.startTimestamp,
    realTime: time,
    realSpeed: speed,
    point: record.point,
    damage: record.damage,
    isSolo: record.isSolo,
    deck: record.deck,
    detail: { player: record.player.map(({ condition: _, ...player }) => player), actionQueue: record.actionQueue },
    noReload: record.noReload,
  }
}
