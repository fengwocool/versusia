import type { AccountInfo, BuildResDto, DropInfo } from '@tarou/types/api'
import type { BattleInfo } from '@tarou/types/battle'
import type { Artifact } from '@tarou/types/game'
import type { LearningAbility, LocalDeck, LocalJobAbility, LocalNpc } from '@tarou/types/party'
import type { ArtifactRule, ArtifactUsage, BattleMemo, BattleRecord, Bookmark, CombatPanelSetting, ConfigSyncMetadata, DailyCost, DisplayItem, DungeonInfo, DungeonStatus, EventInfo, GachaInfo, GachaRecord, JoinedRaid, MarkedUser, NotificationSetting, OdiantWeapon, Quest, QuestSetting, RecoveryItem, SampoInfo, SampoSetup, SkipQuest, UserInfo, Widget } from '@tarou/types/storage'
import { StorageSerializers } from '@vueuse/core'
import { defaultArtifactRule } from './constants/artifact'
import { DESKTOP_STORAGE_KEYS } from './constants/desktop'
import { defaultCombatPanelSetting, defaultNotificationItem, defaultNotificationSetting, defaultWidget } from './constants/storage'
import { useClientStorage } from './storage/useClientStorage'

// 桌面端
export const desktopDeveloperMode = useClientStorage<boolean>(DESKTOP_STORAGE_KEYS.developerMode, false)

// 插件端
export const obTabId = useClientStorage<number>('obTabId', 0)

// 移动端
export const activeModal = useClientStorage<string | null>('activeModal', null)
export const pinnedModals = useClientStorage<string[]>('pinnedModals', [])

// 设置
export const accountToken = useClientStorage<string>('accountToken', '')
export const token = useClientStorage<string>('token', '')
export const accountInfo = useClientStorage<Partial<AccountInfo>>('accountInfo', {})
export const accountSessionNotice = useClientStorage<string>('accountSessionNotice', '')
export const configSyncMetadata = useClientStorage<ConfigSyncMetadata | null>('configSyncMetadata', null, { serializer: StorageSerializers.object })
export const bookmarks = useClientStorage<Bookmark[]>('bookmarks', [])
export const volume = useClientStorage<number>('volume', 0.5)
export const notificationSetting = useClientStorage<NotificationSetting>('notificationSetting', defaultNotificationSetting)
export const notificationItem = useClientStorage<string[]>('notificationItem', defaultNotificationItem)
export const itemNames = useClientStorage<Record<string, string>>('itemNames', {})
export const combatPanelSetting = useClientStorage<CombatPanelSetting>('combatPanelSetting', defaultCombatPanelSetting)

// 首页
export const userInfo = useClientStorage<Partial<UserInfo>>('userInfo', {})
export const gachaRecord = useClientStorage<GachaRecord[]>('gachaRecord', [])
export const saveStoneDate = useClientStorage<number>('saveStoneDate', Math.floor(Date.now() / 1000))
export const recoveryItemList = useClientStorage<RecoveryItem[]>('recoveryItemList', [])
export const eventList = useClientStorage<EventInfo[]>('eventList', [])
export const displayList = useClientStorage<DisplayItem[]>('displayList', [])
export const dailyCost = useClientStorage<Partial<DailyCost>>('dailyCost', {})
export const joinedRaid = useClientStorage<JoinedRaid[]>('joinedRaid', [])
export const widgetList = useClientStorage<Widget[]>('widgetList', defaultWidget)
export const skipQuest = useClientStorage<SkipQuest>('skipQuest', { updateTime: 0, list: [] })
export const sampoInfo = useClientStorage<Partial<SampoInfo>>('sampoInfo', {})
export const sampoSetup = useClientStorage<Partial<SampoSetup>>('sampoSetup', {})

// 战斗
export const battleInfo = useClientStorage<Partial<BattleInfo>>('battleInfo', {})
export const battleRecord = useClientStorage<BattleRecord[]>('battleRecord', [])
export const battleRecordLimit = useClientStorage<number>('battleRecordLimit', 10)
export const characterLbPlans = useClientStorage<Record<string, any>>('characterLbPlans', {})
export const specBossBuff = useClientStorage<string[]>('specBossBuff', [])
export const specPlayerBuff = useClientStorage<string[]>('specPlayerBuff', [])
export const questSetting = useClientStorage<QuestSetting[]>('questSetting', [])
export const onlyShowSpecBuff = useClientStorage<boolean>('onlyShowSpecBuff', false)
export const actionTriggerList = useClientStorage<string[]>('actionTriggerList', [])

// 掉落
export const questConfig = useClientStorage<Quest[]>('questConfig', [])
export const battleMemo = useClientStorage<BattleMemo[]>('battleMemo', [])
export const pendingDropInfoList = useClientStorage<DropInfo[]>('pendingDropInfoList', [])
export const bossDropStats = useClientStorage<Record<string, any>>('bossDropStats', {})
export const bossDropHistory = useClientStorage<any[]>('bossDropHistory', [])
export const dropRetryAt = useClientStorage<number>('dropRetryAt', 0)
export const sentBossInfo = useClientStorage<string[]>('sentBossInfo', [])

// 队伍
export const currentDeckPriority = useClientStorage<string>('currentDeckPriority', '')
export const localDeck = useClientStorage<LocalDeck[]>('localDeck', [])
export const localJobAbility = useClientStorage<LocalJobAbility[]>('localJobAbility', [])
export const localLearningAbility = useClientStorage<LearningAbility[]>('localLearningAbility', [])
export const localNpc = useClientStorage<LocalNpc[]>('localNpc', [])
export const localWeaponList = useClientStorage<any[]>('localWeaponList', [])
export const localSummonList = useClientStorage<any[]>('localSummonList', [])
export const localMaterialList = useClientStorage<Record<string, number>>('localMaterialList', {})
export const localMaterialListUpdatedAt = useClientStorage<number>('localMaterialListUpdatedAt', 0)

// 禁祸筛选
export const weaponList = useClientStorage<OdiantWeapon[]>('weaponList', [])

// 用户标记
export const markedUserList = useClientStorage<MarkedUser[]>('markedUserList', [])

// 神器
export const artifactList = useClientStorage<Artifact[]>('artifactList', [])
export const artifactRule = useClientStorage<ArtifactRule>('artifactRule', defaultArtifactRule)
export const artifactUsage = useClientStorage<Partial<ArtifactUsage>>('artifactUsage', {})

// 配置查询
export const buildQuestId = useClientStorage('buildQuestId', '')
export const buildNpcFilter = useClientStorage<number[]>('buildNpcFilter', [])
export const uploadBuildMemo = useClientStorage<{ key: string, value: number }[]>('uploadBuildMemo', [])
export const viewedBuildMemo = useClientStorage<{ key: string, value: number, error: boolean }[]>('viewedBuildMemo', [])
export const buildRecord = useClientStorage<Partial<BuildResDto>>('buildRecord', {})

// 抽卡
export const gachaInfo = useClientStorage<GachaInfo>('gachaInfo', {})

// 肉鸽
export const dungeonInfo = useClientStorage<Partial<DungeonInfo>>('dungeonInfo', {})
export const dungeonStatusList = useClientStorage<DungeonStatus[]>('dungeonStatusList', [])
