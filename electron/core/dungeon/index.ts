import type { DungeonActionScenario, DungeonContent, DungeonMiasmaInfo, DungeonPartyStatus, DungeonReward, DungeonScenarioStatus } from '@tarou/types/game'
import type { DungeonInfo, DungeonNode, DungeonRoutePlan } from '@tarou/types/storage'
import { DUNGEON_ACTION_TYPE as Action, DUNGEON_NORMAL_NODE_LIST, DUNGEON_ROUTE_MAX_TURNS, DUNGEON_SPECIAL_NODE_LIST, DUNGEON_NODE_TYPE as NodeType, statusSummaryOptions } from '../constants/dungeon'
import { dungeonInfo, dungeonStatusList } from '../state'

export interface DungeonNormalNodeSummary {
  nodeType: number
  icon: string
  comment: string
  count: number
}

export interface DungeonSpecialNodeSummary {
  nodeType: number
  incidentId: number
  hasBackground?: boolean
  icon: string
  comment: string
  description: string
  count: number
}

export function getDungeonStatusSummary(info: Partial<DungeonInfo>) {
  return statusSummaryOptions.map(({ label, status }) => ({
    label,
    value: status.reduce((total, item) => total + (info.statusList?.find(current => current.statusId === item.id)?.num ?? 0) * item.value, 0),
  }))
}

export function getDungeonNormalNodeSummary(info: Partial<DungeonInfo>): DungeonNormalNodeSummary[] {
  return DUNGEON_NORMAL_NODE_LIST.flatMap((node) => {
    const count = info.nodeList?.filter(item => item.nodeType === node.nodeType).length ?? 0
    return count ? [{ nodeType: node.nodeType, icon: String(node.nodeType), comment: node.name, count }] : []
  })
}

export function getDungeonSpecialNodeSummary(info: Partial<DungeonInfo>): DungeonSpecialNodeSummary[] {
  return DUNGEON_SPECIAL_NODE_LIST.flatMap((node) => {
    const count = info.nodeList?.filter(item => item.nodeType === NodeType.SPECIAL && item.specialIncidentId === node.incidentId).length ?? 0
    return count ? [{ nodeType: NodeType.SPECIAL, ...node, count }] : []
  })
}

export function getDungeonNodeSummary(info: Partial<DungeonInfo>) {
  return [...getDungeonNormalNodeSummary(info), ...getDungeonSpecialNodeSummary(info)]
}

export function getDungeonNodeIconPath(node: DungeonNode) {
  if (node.nodeType === NodeType.NONE)
    return null
  const iconName = node.nodeType === NodeType.SPECIAL
    ? DUNGEON_SPECIAL_NODE_LIST.find(item => item.incidentId === node.specialIncidentId)?.icon.replace('.png', '')
    : String(node.nodeType)
  return iconName ? `/sp/arcarum3/assets/node_icon/${iconName}.png` : null
}

function getAdjacentNodeIds(node: DungeonNode, nodes: Map<number, DungeonNode>) {
  return [...new Set(node.adjacentNodeIds)].filter(id => nodes.has(id)).sort((a, b) => a - b)
}

/** 按移动步数查找全部并列最短路线，每条路线包含当前位置和目标节点。 */
export function getDungeonShortestPaths(info: Partial<DungeonInfo>, targetNodeId: number): number[][] {
  const nodes = new Map((info.nodeList ?? []).map(node => [node.nodeId, node]))
  const start = info.currentNodeId
  if (start === undefined || !nodes.has(start) || !nodes.has(targetNodeId))
    return []

  // 按层搜索，保留每个节点在上一层的所有前驱；目标出队时其前驱已收集完整。
  const reached = new Map([[start, { distance: 0, parents: [] as number[] }]])
  const queue = [start]
  for (const id of queue) {
    if (id === targetNodeId)
      break
    const distance = reached.get(id)!.distance + 1
    for (const next of getAdjacentNodeIds(nodes.get(id)!, nodes)) {
      const existing = reached.get(next)
      if (!existing) {
        reached.set(next, { distance, parents: [id] })
        queue.push(next)
      }
      else if (existing.distance === distance) {
        existing.parents.push(id)
      }
    }
  }
  if (!reached.has(targetNodeId))
    return []

  const paths: number[][] = []
  const path: number[] = []
  function collectPaths(id: number) {
    path.push(id)
    if (id === start) {
      paths.push([...path].reverse())
    }
    else {
      for (const parent of reached.get(id)!.parents)
        collectPaths(parent)
    }
    path.pop()
  }
  collectPaths(targetNodeId)
  return paths
}

/** 在第九回合结束前规划剩余移动，允许回头；起点和重复节点不计收益。 */
export function buildDungeonRoutePlan(info: Partial<DungeonInfo>): DungeonRoutePlan | undefined {
  const turn = info.turn
  if (turn === undefined || !Number.isInteger(turn) || turn < 0 || turn >= DUNGEON_ROUTE_MAX_TURNS)
    return
  const remainingTurns = DUNGEON_ROUTE_MAX_TURNS - turn
  const nodes = new Map((info.nodeList ?? []).map(node => [node.nodeId, node]))
  const startNodeId = info.currentNodeId
  if (startNodeId === undefined || !nodes.has(startNodeId))
    return

  const adjacentIds = new Map([...nodes].map(([id, node]) => [id, getAdjacentNodeIds(node, nodes)]))
  const visited = new Set([startNodeId])
  const path: number[] = []
  let bestPath: number[] = []
  let bestScore = [0, 0, 0]

  function search(nodeId: number, total: number, chests: number, battles: number) {
    if (path.length) {
      const score = [total, chests, battles]
      const difference = score.map((value, index) => value - bestScore[index]).find(value => value !== 0) ?? 0
      // 邻接点按 ID 升序遍历，同分同长度时保留首次遇到的路线。
      if (difference > 0 || (difference === 0 && path.length < bestPath.length)) {
        bestScore = score
        bestPath = [...path]
      }
    }
    if (path.length === remainingTurns)
      return

    for (const nextId of adjacentIds.get(nodeId) ?? []) {
      const firstVisit = !visited.has(nextId)
      const type = nodes.get(nextId)!.nodeType
      const chest = type === NodeType.TREASURE_CHEST
      const battle = type === NodeType.ENCOUNT_NORMAL
      const gain = firstVisit && (battle || type === NodeType.INCIDENT || chest)
      path.push(nextId)
      visited.add(nextId)
      search(nextId, total + Number(gain), chests + Number(gain && chest), battles + Number(gain && battle))
      path.pop()
      if (firstVisit)
        visited.delete(nextId)
    }
  }

  search(startNodeId, 0, 0, 0)
  if (!bestPath.length)
    return

  return {
    mapId: info.mapId,
    remainingTurns,
    startNodeId,
    stepNodeIds: bestPath,
    nodeList: [...nodes.values()].map(node => ({ ...node, adjacentNodeIds: [...node.adjacentNodeIds] })),
  }
}

function readDungeonMiasma(info?: DungeonMiasmaInfo | null): DungeonInfo['miasma'] {
  const after = info?.after
  const level = Number(after?.level)
  return after?.is_miasmic && (level === 1 || level === 2)
    ? {
        level,
        centerX: Number(after.center_position_x ?? 0),
        centerY: Number(after.center_position_y ?? 0),
        step: Number(after.step ?? 0),
        basePatternId: Number(after.base_pattern_id ?? 0),
        patternId: Number(after.pattern_id ?? 0),
      }
    : undefined
}

function applyDungeonBossAppearance(info?: DungeonMiasmaInfo | null) {
  const before = info?.before
  const after = info?.after
  // 二阶段后续响应也会携带同一个中心节点，只有升阶段时才生成 Boss。
  if (!before?.is_miasmic || Number(before.level) !== 1 || !after?.is_miasmic || Number(after.level) !== 2 || after.center_node_id == null)
    return
  const nodeId = Number(after.center_node_id)
  const node = dungeonInfo.value.nodeList?.find(node => node.nodeId === nodeId)
  if (node)
    node.nodeType = NodeType.ENCOUNT_BOSS
}

function updateDungeonMiasma(info?: DungeonMiasmaInfo | null) {
  if (info === undefined)
    return
  dungeonInfo.value.miasma = readDungeonMiasma(info)
  applyDungeonBossAppearance(info)
  const nodes = dungeonInfo.value.nodeList ?? []
  if (!info?.after?.is_miasmic) {
    for (const node of nodes) {
      if (node.isMiasma)
        node.isMiasma = false
    }
  }
  else if (info.shrink_node_ids?.length) {
    const affected = new Set(info.shrink_node_ids.map(Number))
    for (const node of nodes) {
      if (affected.has(node.nodeId))
        node.isMiasma = true
    }
  }
}

function handleDungeonContent(data: DungeonContent) {
  const dungeon = data.option?.dungeon
  if (!dungeon?.node_list)
    return
  dungeonInfo.value.turn = dungeon.total_turn
  dungeonInfo.value.mapId = dungeon.map_id
  dungeonInfo.value.difficulty = dungeon.difficulty
  dungeonInfo.value.currentNodeId = dungeon.current_node_id
  dungeonInfo.value.miasma = readDungeonMiasma(dungeon.miasma_info)
  dungeonInfo.value.nodeList = dungeon.node_list.map(node => ({
    nodeId: node.node_id,
    nodeType: node.node_type,
    positionX: node.position_x,
    positionY: node.position_y,
    adjacentNodeIds: node.adjacent_node_ids,
    specialIncidentId: node.special_incident_id,
    isMiasma: node.is_shrinking,
    isVisited: node.is_visited,
  }))
  applyDungeonBossAppearance(dungeon.miasma_info)
}

function resetDungeon() {
  dungeonInfo.value = {
    statusList: [],
    startTimestamp: Date.now(),
  }
}

function updateDungeonParty(party: DungeonPartyStatus[]) {
  dungeonInfo.value.party = party.map(member => ({
    paramId: Number(member.user_npc_id),
    attribute: String(member.attribute),
    imageId: member.image_id,
    maxHp: Number(member.max_hp),
    hp: Number(member.hp),
  }))
}

function reorderDungeonParty(paramIds: number[]) {
  const party = dungeonInfo.value.party
  if (!party?.length || paramIds.length !== party.length - 1 || new Set(paramIds).size !== paramIds.length)
    return

  const npcs = new Map(party.slice(1).filter(member => member.paramId).map(member => [member.paramId, member]))
  const ordered = paramIds.flatMap((id) => {
    const member = npcs.get(id)
    return member ? [member] : []
  })
  if (npcs.size === paramIds.length && ordered.length === paramIds.length)
    dungeonInfo.value.party = [party[0], ...ordered]
}

function processDungeonActionScenario(scenarios: DungeonActionScenario[] = []) {
  for (const scenario of scenarios) {
    if (scenario.after_party_status)
      updateDungeonParty(scenario.after_party_status)
    const action = scenario.action_type
    if (action === Action.TELEPORT || action === Action.UPDATE_NODE_TO_CLEARED) {
      if (action === Action.TELEPORT) {
        if (scenario.warp_node_id !== undefined)
          dungeonInfo.value.currentNodeId = scenario.warp_node_id
        for (const id of scenario.visited_node_ids ?? []) {
          const node = dungeonInfo.value.nodeList?.find(item => item.nodeId === id)
          if (node)
            node.isVisited = true
        }
      }
      for (const id of scenario.delete_node_ids ?? []) {
        const node = dungeonInfo.value.nodeList?.find(item => item.nodeId === id)
        if (node)
          node.nodeType = NodeType.NONE
      }
    }
    if (action === Action.FOCUS_NODE && scenario.special_incident_id) {
      const node = dungeonInfo.value.nodeList?.find(item => item.nodeId === scenario.node_id)
      if (node)
        node.specialIncidentId = scenario.special_incident_id
    }
    // 进入战斗
    if (action === Action.BATTLE)
      dungeonInfo.value.turn = (dungeonInfo.value.turn ?? 0) + 1
    if (action === Action.BOOK_EFFECT_GAIN) {
      updateDungeonStatus(scenario.status_list)
      addDungeonStatus(scenario.status_list?.map(item => item.status_id) ?? [])
    }
    if (action === Action.BOOK_EFFECT_GAIN_SELECT)
      updateDungeonStatus(scenario.status_list)
    if (action === Action.BOOK_EFFECT_REMOVE) {
      for (const status of scenario.status_list ?? []) {
        const userStatus = dungeonInfo.value.statusList?.find(item => item.statusId === status.status_id)
        if (userStatus)
          userStatus.num--
      }
    }
  }
}

function addDungeonStatus(ids: number[]) {
  dungeonInfo.value.statusList ??= []
  for (const id of ids) {
    const userStatus = dungeonInfo.value.statusList.find(item => item.statusId === id)
    if (userStatus) {
      userStatus.num++
    }
    else {
      const status = dungeonStatusList.value.find(item => item.statusId === id)
      if (status)
        dungeonInfo.value.statusList.push({ ...status, num: 1 })
    }
  }
}

function updateDungeonStatus(statuses: DungeonScenarioStatus[] = []) {
  for (const status of statuses) {
    const current = dungeonStatusList.value.find(item => item.statusId === status.status_id)
    const userStatus = dungeonInfo.value.statusList?.find(item => item.statusId === status.status_id)
    // 结算掉落不含稀有度，未知时暂不分类，后续由完整导本信息补齐。
    const next = { statusId: status.status_id, rarity: status.rarity ?? current?.rarity ?? userStatus?.rarity ?? 0, name: status.name.replace(/@@/g, '') }
    if (current)
      Object.assign(current, next)
    else
      dungeonStatusList.value.push({ ...next, isFavorited: false })
    if (userStatus)
      Object.assign(userStatus, next)
  }
}

function handleDungeonRewards(rewards: DungeonReward[] = []) {
  const statuses = rewards.filter(item => item.reward_type === 4).flatMap(item => item.detail ?? [])
  updateDungeonStatus(statuses)
  addDungeonStatus(statuses.map(item => item.status_id))
}

export const dungeon = {
  resetDungeon,
  handleDungeonContent,
  updateDungeonMiasma,
  updateDungeonParty,
  reorderDungeonParty,
  processDungeonActionScenario,
  addDungeonStatus,
  updateDungeonStatus,
  handleDungeonRewards,
}
