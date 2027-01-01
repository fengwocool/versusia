import dungeonSpecialEvents from './dungeonSpecialEvents.json'

/** 探索副本的界面与接口常量。 */
export const NODE_CONNECT_LINE_OFFSET = {
  X: 44,
  Y: 86,
}

export const DUNGEON_ACTION_TYPE = {
  TELEPORT: 5,
  UPDATE_NODE_TO_CLEARED: 7,
  FOCUS_NODE: 11,
  BATTLE: 100,
  BOOK_EFFECT_GAIN: 400,
  BOOK_EFFECT_GAIN_SELECT: 401,
  BOOK_EFFECT_REMOVE: 402,
} as const

export const DUNGEON_NODE_TYPE = {
  NONE: 0,
  ENCOUNT_BOSS: 1,
  ENCOUNT_NORMAL: 2,
  ENCOUNT_HARD: 3,
  ENCOUNT_GUARDIAN: 4,
  INCIDENT: 5,
  TREASURE_CHEST: 6,
  RECOVERY_HP: 7,
  SHOP: 8,
  TELEPORT: 9,
  SPECIAL: 10,
  ENCOUNT_VERY_HARD: 11,
}

export const DUNGEON_MIASMA_CIRCLE_RADIUS = {
  1: 670,
  2: 67,
} as const

/** 探索副本普通节点的游戏定义。 */
export const DUNGEON_NORMAL_NODE_LIST = [
  { nodeType: DUNGEON_NODE_TYPE.INCIDENT, name: '事件' },
  { nodeType: DUNGEON_NODE_TYPE.ENCOUNT_NORMAL, name: '战斗' },
  { nodeType: DUNGEON_NODE_TYPE.TREASURE_CHEST, name: '宝箱' },
  { nodeType: DUNGEON_NODE_TYPE.RECOVERY_HP, name: '恢复' },
  { nodeType: DUNGEON_NODE_TYPE.SHOP, name: '商店' },
  { nodeType: DUNGEON_NODE_TYPE.TELEPORT, name: '传送' },
  { nodeType: DUNGEON_NODE_TYPE.ENCOUNT_HARD, name: '强敌' },
  { nodeType: DUNGEON_NODE_TYPE.ENCOUNT_VERY_HARD, name: '超强敌' },
  { nodeType: DUNGEON_NODE_TYPE.ENCOUNT_GUARDIAN, name: '君临者' },
  { nodeType: DUNGEON_NODE_TYPE.ENCOUNT_BOSS, name: 'Boss' },
]

/** 探索副本特殊节点的游戏定义。 */
export const DUNGEON_SPECIAL_NODE_LIST = dungeonSpecialEvents

/** 探索副本地图原始画布尺寸。 */
export const DUNGEON_MAP_WIDTH = 2680
export const DUNGEON_MAP_HEIGHT = 1830

export const DUNGEON_ROUTE_MAX_TURNS = 9

/** 探索副本书籍效果的汇总规则。 */
export const statusSummaryOptions = [
  { label: '全种族', status: [{ id: 60, value: 1 }] },
  { label: '全得意', status: [{ id: 59, value: 1 }] },
  { label: '弱点攻击', status: [{ id: 31, value: 1 }] },
  { label: '必中', status: [{ id: 32, value: 1 }] },
  { label: '不死身', status: [{ id: 42, value: 1 }] },
  { label: '再使用', status: [{ id: 81, value: 1 }] },
  { label: '召唤CD1', status: [{ id: 83, value: 1 }] },
  { label: 'hit减cd', status: [{ id: 92, value: 1 }] },
  { label: '奥义减cd', status: [{ id: 75, value: 1 }] },
  {
    label: '加护',
    status: [
      { id: 24, value: 60 },
      { id: 79, value: 180 },
    ],
  },
]
