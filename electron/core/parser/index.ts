import type { StartJsonBoss, Treasure } from '@tarou/types/api'
import type { BattleStartJson, GachaRatioAppear, GachaRatioAppearItem, GachaResult, JobAbilityList, JobEquipped, NpcZenithContent } from '@tarou/types/game'
import type { Exlb } from '@tarou/types/party'
import type { AdventAdditional, GachaNpc, JoinedRaid, MySupportSummon, SampoParam } from '@tarou/types/storage'
import type { CheerioAPI } from 'cheerio'
import type { LocalNpcUpdate } from '../party'
import { load } from 'cheerio'
import dayjs from 'dayjs'
import { battle, findBattleRecord } from '../battle'
import { hasMatchingBattleDeck } from '../battle/players'
import { createBuildRecord } from '../build'
import { client } from '../client'
import { artifactSkillList } from '../constants/artifact'
import { GAME_HOSTS } from '../constants/game'
import { normalizeDropQuestId, sendDrop } from '../drop'
import { dungeon } from '../dungeon'
import { party } from '../party'
import { artifactList, artifactUsage, battleInfo, battleMemo, battleRecord, bossDropHistory, bossDropStats, buildQuestId, dailyCost, displayList, dungeonInfo, eventList, gachaInfo, gachaRecord, itemNames, joinedRaid, localJobAbility, localMaterialList, localMaterialListUpdatedAt, localNpc, localSummonList, localWeaponList, notificationItem, notificationSetting, sampoInfo, sampoSetup, sentBossInfo, skipQuest, token, uploadBuildMemo, userInfo, weaponList } from '../state'
import { formatFinishTime, formatRemainingTime, getBossImg, getOfficialUrl, imgSrcToKey, imgSrcToQuestImage, parseNumberLimit } from '../utils'
import { getDisplayList } from './display'

function readProfileGuildName($: CheerioAPI): string | null {
  const box = $('.prt-my-guild').first()
  if (!box.length)
    return null
  const text = box.text().replace(/\s+/g, ' ').trim()
  if (box.find('.txt-notjoin').length || /所属(?:無し|なし)|未加入|未所属|騎空団に所属していません/.test(text))
    return ''
  for (const selector of ['.txt-guild-name', '.prt-guild-name', '.btn-guild-name', '.guild-name', 'a[href*="guild/"]']) {
    const value = box.find(selector).first().text().replace(/\s+/g, ' ').trim()
    if (value && !/所属(?:無し|なし)|未加入|未所属|騎空団を作る/.test(value))
      return value
  }
  return ''
}
import { processEventData, updateMissions } from './events'
import { updateRecoveryItems } from './recoveryItems'

const MaxMemoLength = 50
const MaxSentBossInfoLength = 100
const uploadingBuilds = new Set<string>()

const battleActions = new Map([
  ['tower_party_change', 'tower_party_change'], // Battle Tower 切换出战队伍
  ['normal_attack_result', 'normal'], // Battle 单次攻击
  ['summon_result', 'summon'], // Battle 使用召唤
  ['fatal_chain_result', 'fc'], // Battle 使用 FC
  ['ability_result', 'ability'], // Battle 使用技能
  ['group_gauge_action_result', 'ability'], // Battle 使用 DC 连锁技能
  ['temporary_item_result', 'temporary'], // Battle 使用蓝绿药
  ['event_temporary_item_result', 'event/temporary'], // Battle 使用活动药品
  ['user_recovery', 'recovery'], // Battle 使用大红
])

export interface ParserEvent {
  url: string
  requestData?: string | null
  responseData?: any
}

/** 将平台消息统一解包为业务事件；忽略非法 JSON 与不符合契约的消息。 */
export function normalizeParserEvent(parcel: unknown): ParserEvent | undefined {
  let data = parcel
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data)
    }
    catch {
      return
    }
  }

  if (!data || typeof data !== 'object' || Array.isArray(data))
    return

  const { url, requestData, responseData } = data as { url?: unknown, requestData?: unknown, responseData?: unknown }
  if (typeof url !== 'string' || (requestData != null && typeof requestData !== 'string'))
    return

  try {
    const target = new URL(url)
    if (!['http:', 'https:'].includes(target.protocol) || !GAME_HOSTS.includes(target.host) || target.username || target.password)
      return
    return { url: target.href, requestData, responseData }
  }
  catch {
    // 无效地址不能参与身份识别或业务解析。
  }
}

function recordBattleMemo(battleId: string | number | undefined, data: {
  priority?: string | number
  questId?: string | number
  questName?: string
  finishTime?: string
}) {
  if (!battleId)
    return

  const { priority, questName = '', finishTime } = data
  const questId = normalizeDropQuestId(data.questId)
  const id = String(battleId)
  const hitMemo = battleMemo.value.find(memo => memo.battleId === id)
  if (hitMemo) {
    if (priority != null)
      hitMemo.priority = String(priority)
    if (questId)
      hitMemo.questId = questId
    hitMemo.questName = hitMemo.questName || questName
    return
  }

  const timestamp = finishTime ? formatFinishTime(finishTime) : Date.now()
  battleMemo.value.push({
    battleId: id,
    questId,
    questName,
    timestamp,
    date: dayjs(timestamp).format('YYYY-MM-DD HH:mm:ss'),
    priority: priority != null ? String(priority) : undefined,
  })
  while (battleMemo.value.length > MaxMemoLength)
    battleMemo.value.shift()
}

function uploadBuildIfNeeded(battleId: string) {
  if (!token.value || notificationSetting.value.cancelAutoUploadBuild)
    return

  const hitRecord = findBattleRecord(battleId)
  if (!hitRecord?.deck?.createTime)
    return
  if (hitRecord.isSolo && !hitRecord.isWin)
    return
  if (!hasMatchingBattleDeck(hitRecord))
    return

  const createTime = hitRecord.deck.createTime
  const key = `${hitRecord.quest_id}-${userInfo.value.uid}-${hitRecord.deck.priority}`
  const hitMemo = uploadBuildMemo.value.find(memo => memo.key === key)
  const uploadKey = `${key}:${createTime}`
  if ((hitMemo && hitMemo.value >= createTime) || uploadingBuilds.has(uploadKey))
    return

  // 去重进行中的请求；只有实际上传成功才持久化完成标记。
  uploadingBuilds.add(uploadKey)
  client.api.uploadBuild(createBuildRecord(hitRecord, userInfo.value.name || '')).then((response) => {
    if (response === undefined)
      return
    const currentMemo = uploadBuildMemo.value.find(memo => memo.key === key)
    if (currentMemo)
      currentMemo.value = Math.max(currentMemo.value, createTime)
    else
      uploadBuildMemo.value.push({ key, value: createTime })
    while (uploadBuildMemo.value.length > 100)
      uploadBuildMemo.value.shift()
  }).catch(() => {}).finally(() => uploadingBuilds.delete(uploadKey))
}

export async function parse(parcel: unknown) {
  const event = normalizeParserEvent(parcel)
  if (event)
    parseGameEvent(event)
}

/** 仅处理已经过 normalizeParserEvent 校验的事件。 */
function parseMaterialInventoryPayload(raw: unknown) {
  const items = new Map<string, number>()
  const visited = new Set<object>()
  const add = (idRaw: unknown, countRaw: unknown) => {
    const id = Number(idRaw)
    const digits = typeof countRaw === 'number' ? String(countRaw) : String(countRaw ?? '').replace(/,/g, '').trim()
    const count = digits === '' ? NaN : Number(digits)
    if (Number.isSafeInteger(id) && id > 0 && Number.isFinite(count) && count >= 0)
      items.set(`10_${id}`, Math.floor(count))
  }
  const visit = (value: any, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 8 || visited.has(value))
      return
    visited.add(value)
    if (Array.isArray(value)) {
      for (const entry of value)
        visit(entry, depth + 1)
      return
    }
    const entries = Object.entries(value)
    const numericMap = entries.length > 0 && entries.every(([key]) => /^\d+$/.test(key))
    if (numericMap) {
      for (const [key, entry] of entries) {
        if (typeof entry === 'number' || typeof entry === 'string') {
          add(key, entry)
        }
        else if (entry && typeof entry === 'object') {
          const nested = entry as any
          const count = nested.number ?? nested.num ?? nested.count ?? nested.quantity ?? nested.item_num ?? nested.amount
          if (count !== undefined)
            add(key, count)
          else
            visit(entry, depth + 1)
        }
      }
      return
    }
    const itemObj = value.item && typeof value.item === 'object'
      ? value.item
      : value.param && typeof value.param === 'object'
        ? value.param
        : value
    const idRaw = itemObj.item_id ?? itemObj.article_id ?? itemObj.itemId ?? itemObj.articleId ?? itemObj.id ?? itemObj.param_id
    const countRaw = itemObj.number ?? itemObj.num ?? itemObj.count ?? itemObj.quantity ?? itemObj.item_num ?? itemObj.amount ?? itemObj.total
    if (idRaw !== undefined && countRaw !== undefined) {
      add(idRaw, countRaw)
      return
    }
    for (const entry of entries) {
      if (entry[0] === 'item' || entry[0] === 'param' || (entry[1] && typeof entry[1] === 'object'))
        visit(entry[1], depth + 1)
    }
  }
  visit(raw)
  return items
}

export function parseGameEvent(event: ParserEvent) {
  const { url, requestData, responseData } = event
  // 游戏请求中的 uid 属于当前玩家；在任何解析和自动上传之前处理换号。
  const { pathname, searchParams } = new URL(url)
  const requestUid = searchParams.get('uid')
  if (requestUid && /^\d+$/.test(requestUid)) {
    const uid = requestUid === '0' ? '' : requestUid
    if (uid !== userInfo.value.uid)
      userInfo.value = { uid }
  }
  const nextDisplayList = getDisplayList(responseData)
  if (nextDisplayList !== undefined)
    displayList.value = nextDisplayList

  // 素材 / 道具库存：记录持有素材数量（item/article_list/页码）
  if (/\/item\/article_list(?:\/|$)/.test(url) || url.includes('/item/article_list_by_filter_mode')) {
    const items = parseMaterialInventoryPayload(responseData)
    if (items.size) {
      const mergeOnly = url.includes('article_list_by_filter_mode')
      const next: Record<string, number> = mergeOnly ? { ...(localMaterialList.value || {}) } : {}
      for (const [key, count] of items)
        next[key] = count
      localMaterialList.value = next
      localMaterialListUpdatedAt.value = Date.now()
    }
  }

  // 十贤者至贤之领域：记录已解锁领域等级
  if (/\/rest\/npcevoker\/evoker_list\/\d+/.test(url)) {
    const evokerRoot = responseData?.evoker ?? responseData?.option?.evoker ?? responseData?.data?.evoker ?? responseData
    let openCount = 0
    let nodeCount = 0
    const visited = new Set<object>()
    const scanNodes = (value: any, depth = 0) => {
      if (!value || typeof value !== 'object' || depth > 6 || visited.has(value))
        return
      visited.add(value)
      if (Array.isArray(value)) {
        for (const entry of value)
          scanNodes(entry, depth + 1)
        return
      }
      if (Object.prototype.hasOwnProperty.call(value, 'is_open')) {
        nodeCount += 1
        if (value.is_open === true || Number(value.is_open) === 1)
          openCount += 1
        return
      }
      for (const [key, entry] of Object.entries(value)) {
        if (key === 'param' || key === 'support_ability')
          continue
        if (entry && typeof entry === 'object')
          scanNodes(entry, depth + 1)
      }
    }
    scanNodes(evokerRoot)
    const evokerParam = (evokerRoot && typeof evokerRoot === 'object' && !Array.isArray(evokerRoot))
      ? (evokerRoot.param && typeof evokerRoot.param === 'object' ? evokerRoot.param : {})
      : {}
    const paramId = Number(evokerParam.npc_id ?? evokerParam.id ?? 0)
    const masterId = Number(evokerParam.npc_master_id ?? evokerParam.master_id ?? 0)
    const urlId = Number(String(url).match(/evoker_list\/(\d+)/)?.[1] || 0)
    const targets = localNpc.value.filter((npc) => {
      if (urlId && (npc.masterId === urlId || npc.paramId === urlId))
        return true
      if (paramId && npc.paramId === paramId)
        return true
      if (masterId && npc.masterId === masterId)
        return true
      return false
    })
    const requirementLevel = Number(responseData?.requirement_title_level ?? responseData?.option?.requirement_title_level)
    const domainLevel = Number.isFinite(requirementLevel) && requirementLevel > 0
      ? Math.min(4, Math.max(0, requirementLevel))
      : (nodeCount > 0 ? Math.min(4, openCount) : 0)
    for (const target of targets) {
      ;(party as any).mergeLocalNpc({
        paramId: target.paramId,
        domainLevel,
        domainRequirementLevel: Number.isFinite(requirementLevel) ? requirementLevel : 0,
      })
    }
  }

  // 十天众极星之光迹：记录当前等级
  if (/\/rest\/npcnumbers\/numbers_list\/\d+/.test(url)) {
    const raw = responseData?.option && typeof responseData.option === 'object' ? responseData.option : responseData
    const rawLevel = Number(raw?.requirement_title_level ?? raw?.level ?? NaN)
    const polarisLevel = Number.isFinite(rawLevel) ? Math.max(0, Math.min(5, rawLevel)) : 0
    const urlId = Number(String(url).match(/numbers_list\/(\d+)/)?.[1] || 0)
    const targets = localNpc.value.filter(npc => npc.masterId === urlId || npc.paramId === urlId)
    for (const target of targets) {
      ;(party as any).mergeLocalNpc({
        paramId: target.paramId,
        polarisLevel,
      })
    }
  }

  // Dashboard 处理活动信息展示
  processEventData(url, responseData)

  // 回复类道具库存记录
  if (url.includes('/item/recovery_and_evolution_list_by_filter_mode')) {
    const items = responseData?.[0]
    if (Array.isArray(items))
      updateRecoveryItems(items)
  }

  // Dashboard 每日消耗-获取自发副本AP信息
  if (url.includes('/quest/quest_data')) {
    initDailyCost()
    const payload = JSON.parse(requestData!)
    const questId = String(payload.quest_id)
    let questInfo = dailyCost.value.quest?.find(q => q.questId === questId)
    if (!questInfo) {
      questInfo = { questId, ap: 0, bossImgId: '', bossName: '', count: 0 }
      dailyCost.value.quest?.push(questInfo)
    }
    questInfo.ap = Number(responseData.action_point)
  }

  // Dashboard 每日消耗-获取沙盒自发副本APP信息
  if (url.includes('/rest/replicard/user_aap_recovery_info')) {
    initDailyCost()
    const payload = JSON.parse(requestData!)
    const questId = String(payload.quest_id)
    let questInfo = dailyCost.value.quest?.find(q => q.questId === questId)
    if (!questInfo) {
      questInfo = { questId, ap: 0, isReplicard: true, bossImgId: '', bossName: '', count: 0 }
      dailyCost.value.quest?.push(questInfo)
    }
    questInfo.ap = Number(responseData.consume_aap)
  }

  // Dashboard 每日消耗-进入自发副本
  if (url.includes('/quest/create_quest')) {
    initDailyCost()
    const payload = JSON.parse(requestData!)
    dailyCost.value.raidIds?.push(Number(responseData.raid_id))
    const questInfo = dailyCost.value.quest?.find(q => q.questId === String(payload.quest_id))
    if (questInfo) {
      if (questInfo.isReplicard)
        dailyCost.value.aap! += questInfo.ap || 0
      else
        dailyCost.value.ap! += questInfo.ap || 0
    }
    recordBattleMemo(responseData.raid_id, { priority: payload.deck_id })
  }

  // Dashboard 每日消耗-记录扫荡副本
  if (url.includes('/rest/quest/questskip/skip')) {
    initDailyCost()
    const payload = JSON.parse(requestData!)
    const questInfo = dailyCost.value.quest?.find(q => q.questId === String(payload.quest_id))
    if (questInfo)
      dailyCost.value.ap! += questInfo.ap || 0

    const skipQuestInfo = skipQuest.value.list.find(q => q.questId === String(payload.quest_id))
    if (skipQuestInfo)
      skipQuestInfo.limitedCount--
  }

  // Dashboard 批量扫荡更新可用次数
  if (url.includes('/quest/content/bulk_pro_quest_skip')) {
    const targetChapters = responseData?.option?.target_chapters
    if (Array.isArray(targetChapters)) {
      for (const target of targetChapters) {
        const chapterId = String(target?.chapter_id ?? '')
        const setCount = Number(target?.set_count)
        if (!chapterId || !Number.isFinite(setCount) || setCount <= 0)
          continue

        const skipQuestInfo = skipQuest.value.list.find(q => String(q.chapterId) === chapterId)
        if (!skipQuestInfo)
          continue

        const limitedCount = Number(skipQuestInfo.limitedCount)
        if (Number.isFinite(limitedCount))
          skipQuestInfo.limitedCount = Math.max(0, limitedCount - setCount)
      }
    }
  }

  // Dashboard 每日消耗-进入他人创建的副本
  if (url.includes('/quest/raid_deck_data_create')) {
    initDailyCost()
    const payload = JSON.parse(requestData!)
    dailyCost.value.bp! += Number(payload.select_bp)
    dailyCost.value.raidIds!.push(Number(payload.raid_id))
    recordBattleMemo(payload.raid_id, { priority: payload.user_deck_priority })
  }

  // Dashboard 记录当前正在进行的副本
  if (client.type !== 'mobile' && (url.includes('/quest/content/newassist/') || url.includes('/rest/quest/assist_list/0'))) {
    const assistRaidsData = responseData?.assist_raids_data ?? responseData?.option?.quest?.assist_list?.assist_raids_data
    if (Array.isArray(assistRaidsData)) {
      joinedRaid.value = assistRaidsData
        .filter((data: any) => data['data-raid-type'] === 0)
        .map((data: any): JoinedRaid => ({
          raidId: Number(data.raid.multi_raid_id),
          type: 'multiraid',
          imgId: data.boss_image,
          hpWidth: Number(data.boss_hp_width),
          member: {
            number: Number(data.member_count),
            limit: Number(data.assist_user_limit),
          },
          remainingTimestamp: formatRemainingTime(data.remaining_time),
        }))
    }
  }

  // Dashboard 首页数据；状态面板和点数详情直接读取响应中的模板。
  if (url.includes('/user/content/index')) {
    if (typeof responseData?.data !== 'string' || !responseData.data.trim())
      return

    const htmlString = decodeURIComponent(responseData.data)
    const $ = load(htmlString)

    const mypageName = $('.btn-user-name').first().text().trim()
    if (mypageName)
      userInfo.value.name = mypageName
    const guildButton = $('.btn-guild-name').first()
    if (guildButton.length) {
      const guildText = guildButton.text().trim()
      const guildHref = guildButton.attr('data-location-href') || ''
      const noGuild = !guildText || /notjoin/.test(guildHref) || /所属(?:無し|なし)|未加入|未所属/.test(guildText)
      userInfo.value.guildName = noGuild ? '' : guildText
    }

    const statusTemplate = $('#tpl-status-board-accordion').text().trim()
    const arcarumTemplate = $('#tpl-pop-arcarum-point-detail').text().trim()
    const followTemplate = $('#tpl-pop-follow-point-detail').text().trim()
    // 登录奖励等流程可能返回空内容或不完整首页，保留上次有效采样。
    if (!statusTemplate || !arcarumTemplate || !followTemplate)
      return

    const $status = load(statusTemplate)
    const $popArcarum = load(arcarumTemplate)
    const $popFollow = load(followTemplate)

    userInfo.value.arcarum = {
      passport: parseNumberLimit($status('.prt-arcarum-passport-box').text()),
      point: {
        weekly: parseNumberLimit($popArcarum('.txt-point-num').text()),
        total: parseNumberLimit($popArcarum('.txt-sum-num').text()),
      },
    }

    userInfo.value.artifact = parseNumberLimit($status('.prt-artifact-dropcount-info-box').text())

    userInfo.value.followPoint = {
      weekly: parseNumberLimit($popFollow('.txt-point-num').text()),
      total: parseNumberLimit($popFollow('.txt-sum-num').text()),
    }

    // 获取当前进行中的活动信息
    const currentEventList: string[] = []
    $('.btn-global-banner').each((index, element) => {
      const dataHref = $(element).data('href') as string | undefined
      if (dataHref && dataHref.startsWith('event')) {
        const eventType = dataHref.split('/')[1]?.replace(/\d/g, '')
        if (!eventType)
          return
        currentEventList.push(eventType)
      }
    })

    eventList.value.forEach((event) => {
      event.isActive = currentEventList.includes(event.type)
    })

    const mbp_limit_info = responseData.option?.mbp_limit_info

    if (!mbp_limit_info)
      return

    userInfo.value.mbp = {
      daily: {
        number: Number(mbp_limit_info[92001].limit_info[10100].data.daily.get_number),
        limit: Number(mbp_limit_info[92001].limit_info[10100].data.daily.get_limit),
      },
      weekly: {
        number: Number(mbp_limit_info[92001].limit_info[10100].data.weekly.get_number),
        limit: Number(mbp_limit_info[92001].limit_info[10100].data.weekly.get_limit),
      },
      bonus: {
        r: {
          number: Number(mbp_limit_info[92001].limit_info[20100].data.weekly.get_number),
          limit: Number(mbp_limit_info[92001].limit_info[20100].data.weekly.get_limit),
        },
        sr: {
          number: Number(mbp_limit_info[92001].limit_info[20200].data.weekly.get_number),
          limit: Number(mbp_limit_info[92001].limit_info[20200].data.weekly.get_limit),
        },
      },
      total: {
        number: Number(mbp_limit_info[92001].article.number),
        limit: Number(mbp_limit_info[92001].article.limit),
      },
    }

    userInfo.value.hmbp = {
      weekly: {
        number: Number(mbp_limit_info[92002].limit_info[10100].data.weekly.get_number),
        limit: Number(mbp_limit_info[92002].limit_info[10100].data.weekly.get_limit),
      },
      bonus: {
        crew: {
          number: Number(mbp_limit_info[92002].limit_info[20300].data.weekly.get_number),
          limit: Number(mbp_limit_info[92002].limit_info[20300].data.weekly.get_limit),
        },
      },
      total: {
        number: Number(mbp_limit_info[92002].article.number),
        limit: Number(mbp_limit_info[92002].article.limit),
      },
    }
  }

  // 本人资料中的性别、名称与友招信息。
  if (url.includes('/profile/content/index/')) {
    const profileUrl = new URL(url, 'https://game.granbluefantasy.jp')
    const profileId = profileUrl.pathname.match(/\/profile\/content\/index\/(\d+)\/?$/)?.[1]
    if (profileId && profileUrl.searchParams.get('uid') === profileId && typeof responseData?.data === 'string') {
      const $ = load(decodeURIComponent(responseData.data))
      const sex = $('.prt-change-sex .btn-change-sex').first().attr('class')?.match(/(?:^|\s)type-([01])(?=\s|$)/)?.[1]
      if (sex === '0' || sex === '1')
        userInfo.value.sex = sex
      const profileName = $('.txt-user-name').first().text().trim()
      if (profileName)
        userInfo.value.name = profileName
      const profileTitle = $('.prt-title-name').first().text().trim()
      if (profileTitle)
        userInfo.value.title = profileTitle
      const profileGuild = readProfileGuildName($)
      if (profileGuild !== null)
        userInfo.value.guildName = profileGuild
      const summonTemplate = $('#tpl-summon').html()
      const imgPc = $('.img-pc').attr('data-image-name')
      if (summonTemplate && imgPc) {
        const $summon = load(summonTemplate)
        const support: MySupportSummon = {}
        for (let i = 0; i < 7; i++) {
          for (let j = 0; j < 4; j++) {
            const key = `${i}${j}`
            support[key] = {
              imgId: $summon(`#js-fix-summon${key}`).attr('data-image-id') ?? 'empty',
              name: $summon(`#js-fix-summon${key}-name`).text().trim(),
              rank: $summon(`#js-fix-summon${key}-info`).attr('class')?.match(/bless-(.*?)-style/)?.[1] ?? '',
            }
          }
        }
        userInfo.value.imgPc = imgPc
        userInfo.value.name = $('.txt-user-name').text().trim()
        userInfo.value.support = support
      }
    }
  }

  // Dashboard 抽卡数据
  if (url.includes('/gacha/list')) {
    userInfo.value.stone = Number(responseData.stone_num)

    // 十连ticket id为 20010
    userInfo.value.legendticket10 = Number(
      responseData.legend.lineup
        .find((item: any) => item.text_btn_image === 'text_legend10')
        .legend_gacha_ticket_list.find((ticket: any) => Number(ticket.ticket_id) === 20010).ticket_num,
    )
    // 单抽ticket id为 20011
    userInfo.value.legendticket = Number(
      responseData.legend.lineup
        .find((item: any) => item.text_btn_image === 'text_legend')
        .legend_gacha_ticket_list.find((ticket: any) => Number(ticket.ticket_id) === 20011).ticket_num,
    )

    const hitLineup = responseData.legend.lineup.find((l: any) => l.class_name === 'prt-title-legend10')
    if (hitLineup) {
      gachaInfo.value.id = hitLineup.id
      gachaInfo.value.randomKey = responseData.legend.random_key
      gachaInfo.value.serviceStart = hitLineup.service_start
      gachaInfo.value.serviceEnd = hitLineup.service_end
    }
  }

  // Dashboard 探险队
  if (url.includes('/vyrnsampo/content/area_index')) {
    const progressSampoInfo = responseData.option.progress_sampo_info

    if (Object.keys(progressSampoInfo).length === 0)
      return

    const endStamina = Math.min(
      progressSampoInfo.captain_info.max_stamina,
      progressSampoInfo.captain_info.current_stamina + Math.floor(progressSampoInfo.remain_time / (60 * 10)),
    )

    sampoInfo.value = {
      areaName: `${progressSampoInfo.area_name} 线路${progressSampoInfo.route_id}`,
      remainTime: Date.now() + progressSampoInfo.remain_time * 1000,
      recoveryRemainTime: Date.now() + progressSampoInfo.captain_info.recovery_remain_time * 1000,
      currentStamina: progressSampoInfo.captain_info.current_stamina,
      endStamina,
      maxStamina: progressSampoInfo.captain_info.max_stamina,
      isFinished: progressSampoInfo.is_finished,
      level: progressSampoInfo.captain_info.adventure_level,
    }
  }

  // Dashboard 探险队队员信息
  if (url.includes('/rest/vyrnsampo/crew_list')) {
    if (!responseData || responseData.length === 0)
      return

    sampoSetup.value.crew = responseData
      .filter((item: any) => item.is_join)
      .map((item: any) => {
        const param = {
          power: 0,
          endurance: 0,
          observation: 0,
          charm: 0,
          luck: 0,
        }

        for (const skill of item.skill) {
          param.power += skill.power ?? 0
          param.endurance += skill.endurance ?? 0
          param.observation += skill.observation ?? 0
          param.charm += skill.charm ?? 0
          param.luck += skill.luck ?? 0
        }

        return {
          id: item.crew_id,
          lv: item.friendship_level,
          ...param,
        }
      })
  }

  // Dashboard 探险队地图信息
  if (url.includes('/vyrnsampo/content/area/')) {
    const teamInfo = responseData.option.team_info
    const areaInfo = responseData.option.area_info

    if (!teamInfo || Object.keys(teamInfo).length === 0 || !areaInfo || Object.keys(areaInfo).length === 0)
      return

    sampoInfo.value.recoveryRemainTime = Date.now() + teamInfo.captain_info.recovery_remain_time * 1000
    sampoInfo.value.currentStamina = teamInfo.captain_info.current_stamina
    sampoInfo.value.maxStamina = teamInfo.captain_info.max_stamina
    sampoInfo.value.level = teamInfo.captain_info.adventure_level

    sampoSetup.value.captain = {
      id: teamInfo.captain_info.captain_id,
      lv: teamInfo.captain_info.adventure_level,
      power: Number(teamInfo.captain_info.power),
      endurance: Number(teamInfo.captain_info.endurance),
      observation: Number(teamInfo.captain_info.observation),
      charm: Number(teamInfo.captain_info.charm),
      luck: Number(teamInfo.captain_info.luck),
    }

    const isEmpty = Object.values(teamInfo.cosmetic_info_list).every((item: any) => Object.keys(item).length === 0)
      && Object.values(teamInfo.crew_info_list).every((item: any) => Object.keys(item).length === 0)

    sampoSetup.value.area = sampoSetup.value.area || []
    sampoSetup.value.currentAreaId = Number(areaInfo.area_id)
    let hitArea = sampoSetup.value.area.find(a => a.id === Number(areaInfo.area_id))

    if (!hitArea) {
      hitArea = {
        id: Number(areaInfo.area_id),
        isEmpty,
        power: Number(areaInfo.recommend_power),
        endurance: Number(areaInfo.recommend_endurance),
        observation: Number(areaInfo.recommend_observation),
        charm: Number(areaInfo.recommend_charm),
        luck: Number(areaInfo.recommend_luck),
        equip: [],
      }
      sampoSetup.value.area.push(hitArea)
    }
    hitArea.isEmpty = isEmpty
    hitArea.power = Number(areaInfo.recommend_power)
    hitArea.endurance = Number(areaInfo.recommend_endurance)
    hitArea.observation = Number(areaInfo.recommend_observation)
    hitArea.charm = Number(areaInfo.recommend_charm)
    hitArea.luck = Number(areaInfo.recommend_luck)
  }

  // Dashboard 探险队装备信息
  if (url.includes('/rest/vyrnsampo/equip_cosmetic_list')) {
    const setting = JSON.parse(requestData!)
    const areaId = Number(setting.area_id)

    if (sampoSetup.value.currentAreaId !== areaId)
      return

    const hitArea = sampoSetup.value.area?.find(p => p.id === areaId)

    if (!hitArea || !hitArea.isEmpty)
      return

    const list = responseData.list

    if (!list || list.length === 0 || !sampoSetup.value.captain)
      return

    for (const item of list) {
      let hit = hitArea.equip.find(p => p.id === item.cosmetic_id)
      if (!hit) {
        hit = {
          id: item.cosmetic_id,
          slot: Number(item.slot),
          power: 0,
          endurance: 0,
          observation: 0,
          charm: 0,
          luck: 0,
        }
        hitArea.equip.push(hit)
      }
      hit.power = item.after_parameter.power - sampoSetup.value.captain.power
      hit.endurance = item.after_parameter.endurance - sampoSetup.value.captain.endurance
      hit.observation = item.after_parameter.observation - sampoSetup.value.captain.observation
      hit.charm = item.after_parameter.charm - sampoSetup.value.captain.charm
      hit.luck = item.after_parameter.luck - sampoSetup.value.captain.luck

      Object.keys(hit).forEach((key) => {
        if (hit[key as keyof SampoParam] === 0) {
          delete hit[key as keyof SampoParam]
        }
      })
    }
  }

  // Gacha 卡池数据
  if (url.includes('/gacha/provision_ratio/legend/')) {
    const regex = /\/gacha\/provision_ratio\/legend\/(\d+)\/(\d+)/
    const match = url.match(regex)

    if (!match || match[1] !== gachaInfo.value.id)
      return

    const cardType = ['weapon', 'weapon', 'summon']
    const rarityType = ['', '', 'r', 'sr', 'ssr']
    const data = responseData.appear as GachaRatioAppear[]

    const createGachaNpc = (item: GachaRatioAppear, obj: GachaRatioAppearItem): GachaNpc => ({
      id: obj.reward_id,
      rate: Number.parseFloat(obj.drop_rate) * 1000 / 100000,
      cat: cardType[item.category],
      type: rarityType[item.rarity],
      incidence: !!obj.incidence,
    })

    const ratioType = match[2] as '1' | '2'
    gachaInfo.value[`ratio${ratioType}`] = {
      id: match[1],
      updateTime: Date.now(),
      appear: data.flatMap(item => item.item.map(obj => createGachaNpc(item, obj)) || []),
    }
  }

  // Gacha 卡池角色数据
  if (url.includes('/gacha/content/release/legend/')) {
    const regex = /\/gacha\/content\/release\/legend\/(\d+)/
    const match = url.match(regex)
    if (!match)
      return

    const htmlString = decodeURIComponent(responseData.data)
    const $ = load(htmlString)

    const ids: string[] = []
    $(`.img-open-character`).each((i, el) => {
      ids.push(el.attribs.alt)
    })

    gachaInfo.value.npc = {
      id: match[1],
      updateTime: Date.now(),
      list: ids,
    }
  }

  // Dashboard 抽卡记录
  if (url.includes('gacha/result//legend')) {
    const RawData: GachaResult = responseData

    let hit = gachaRecord.value.find(pool => pool.random_key === RawData.random_key)
    if (!hit) {
      hit = {
        random_key: RawData.random_key,
        service_start: RawData.ceiling.start,
        service_end: RawData.ceiling.end,
        count: 0,
        use_count: 0,
        ssrList: [],
      }
      gachaRecord.value.unshift(hit)
    }

    // 避免刷新结果重复计算
    if (hit.use_count === Number(RawData.ceiling.use_count))
      return
    hit.use_count = Number(RawData.ceiling.use_count)

    RawData.result.forEach((item) => {
      hit!.count++
      if (item.reward_rare_val === '4') {
        hit!.ssrList.push({
          id: item.reward_id,
          type: item.reward_type,
          is_new: item.is_new,
        })
      }
    })
  }

  // Dashboard skip副本信息
  if (url.includes('/rest/quest/skip_quest_list')) {
    skipQuest.value.updateTime = Date.now()
    skipQuest.value.list = Object.values(responseData.list)
      .flat()
      .map((item: any) => ({
        chapterId: item.chapter_id,
        questId: item.quest_id,
        thumbnailImage: item.thumbnail_image,
        useItemId: item.use_item_id[0],
        limitedCount: item.limited_count,
      }))
  }

  // Party 角色列表：合并实际返回的角色基础数值、LB、觉醒并保留详细资料。
  if (/\/npc\/list\//.test(url) && Array.isArray(responseData?.list)) {
    const readNumber = (value: unknown) => {
      const number = Number(value)
      return Number.isFinite(number) ? number : undefined
    }
    for (const item of responseData.list) {
      const masterName = item?.master?.name
      const npcName = typeof masterName === 'string'
        ? masterName
        : (masterName?.ja || masterName?.name || masterName?.en || '')
      const param = item?.param || {}
      party.mergeLocalNpc({
        paramId: Number(param.id),
        masterId: Number(item?.master?.id),
        ...(npcName ? { name: String(npcName) } : {}),
        ...(param.image_id_2 ? { deckImageId: String(param.image_id_2) } : {}),
        style: Number(param.style) || 1,
        isAugment: Boolean(param.has_npcaugment_constant),
        ...(readNumber(param.attack) !== undefined ? { attack: readNumber(param.attack) } : {}),
        ...(readNumber(param.hp) !== undefined ? { hp: readNumber(param.hp) } : {}),
        ...(readNumber(param.total) !== undefined ? { total: readNumber(param.total) } : {}),
        ...(readNumber(param.level) !== undefined ? { level: readNumber(param.level) } : {}),
        ...(readNumber(param.evolution) !== undefined ? { evolution: readNumber(param.evolution) } : {}),
        ...(readNumber(param.rarity) !== undefined ? { rarity: readNumber(param.rarity) } : {}),
        ...(readNumber(param.quality) !== undefined ? { quality: readNumber(param.quality) } : {}),
        ...(readNumber(param.lb_class) !== undefined ? { lbClass: readNumber(param.lb_class) } : {}),
        ...(readNumber(param.npczenith_point) !== undefined ? { lbPoints: readNumber(param.npczenith_point) } : {}),
        ...(readNumber(param.arousal_level) !== undefined ? { arousalLevel: readNumber(param.arousal_level) } : {}),
        ...(readNumber(param.phase) !== undefined ? { phase: readNumber(param.phase) } : {}),
        ...(readNumber(param.max_level) !== undefined ? { maxLevel: readNumber(param.max_level) } : {}),
        ...(readNumber(item?.master?.max_evolution_level) !== undefined ? { maxEvolutionLevel: readNumber(item.master.max_evolution_level) } : {}),
        ...(readNumber(item?.master?.release_max_evolution_level) !== undefined ? { releaseMaxEvolutionLevel: readNumber(item.master.release_max_evolution_level) } : {}),
        ...(param.has_npcaugment_constant !== undefined ? { isAugment: Boolean(param.has_npcaugment_constant) } : {}),
        listUpdatedAt: Date.now(),
      })
    }
  }

  // Party 角色数据
  if (/\/(?:party|npc)\/npc\//.test(url)) {
    const npcDetail = responseData

    if (!npcDetail?.master?.id)
      return

    const detailMasterName = npcDetail.master.name
    const detailNpcName = typeof detailMasterName === 'string'
      ? detailMasterName
      : (detailMasterName?.ja || detailMasterName?.name || detailMasterName?.en || '')
    const detailParam = npcDetail.param || {}
    const readNumber = (value: unknown) => {
      const number = Number(value)
      return Number.isFinite(number) ? number : undefined
    }
    const evoName = typeof npcDetail.master.evo_name === 'string' ? npcDetail.master.evo_name.trim() : ''
    const shortName = typeof npcDetail.master.short_name === 'string' ? npcDetail.master.short_name.trim() : ''
    const npcInfo: LocalNpcUpdate = {
      paramId: Number(npcDetail.id),
      masterId: Number(npcDetail.master.id),
      ...(detailNpcName ? { name: String(detailNpcName) } : {}),
      ...(evoName ? { evoName } : {}),
      ...(shortName ? { shortName } : {}),
      attribute: Number(npcDetail.master.attribute),
      style: Number(detailParam.style) || Number(npcDetail.style) || 1,
      isAugment: Boolean(npcDetail.has_npcaugment_constant),
      arousalForm: Number(npcDetail.npc_arousal_form),
      ...(detailParam.image_id_9 ? { detailImageId: String(detailParam.image_id_9) } : {}),
      ...(readNumber(detailParam.attack) !== undefined ? { attack: readNumber(detailParam.attack) } : {}),
      ...(readNumber(detailParam.hp) !== undefined ? { hp: readNumber(detailParam.hp) } : {}),
      ...(readNumber(detailParam.total) !== undefined ? { total: readNumber(detailParam.total) } : {}),
      ...(readNumber(detailParam.bonus_attack) !== undefined ? { bonusAttack: readNumber(detailParam.bonus_attack) } : {}),
      ...(readNumber(detailParam.bonus_hp) !== undefined ? { bonusHp: readNumber(detailParam.bonus_hp) } : {}),
      ...(readNumber(detailParam.level) !== undefined ? { level: readNumber(detailParam.level) } : {}),
      ...(readNumber(detailParam.max_level) !== undefined ? { maxLevel: readNumber(detailParam.max_level) } : {}),
      ...(readNumber(detailParam.evolution) !== undefined ? { evolution: readNumber(detailParam.evolution) } : {}),
      ...(readNumber(detailParam.rarity) !== undefined ? { rarity: readNumber(detailParam.rarity) } : {}),
      ...(readNumber(detailParam.quality) !== undefined ? { quality: readNumber(detailParam.quality) } : {}),
      ...(readNumber(detailParam.lb_class) !== undefined ? { lbClass: readNumber(detailParam.lb_class) } : {}),
      ...(readNumber(detailParam.npczenith_point) !== undefined ? { lbPoints: readNumber(detailParam.npczenith_point) } : {}),
      ...(readNumber(detailParam.arousal_level) !== undefined ? { arousalLevel: readNumber(detailParam.arousal_level) } : {}),
      ...(readNumber(detailParam.phase) !== undefined ? { phase: readNumber(detailParam.phase) } : {}),
      ...(readNumber(npcDetail.master.max_evolution_level) !== undefined ? { maxEvolutionLevel: readNumber(npcDetail.master.max_evolution_level) } : {}),
      ...(readNumber(npcDetail.master.release_max_evolution_level) !== undefined ? { releaseMaxEvolutionLevel: readNumber(npcDetail.master.release_max_evolution_level) } : {}),
      ...(npcDetail.artifact && typeof npcDetail.artifact === 'object' ? {
        artifactId: readNumber(npcDetail.artifact.artifact_id),
        artifactName: typeof npcDetail.artifact.name === 'string' ? npcDetail.artifact.name.trim() : '',
        artifactMaxLevel: readNumber(npcDetail.artifact.max_level),
      } : {}),
      detailUpdatedAt: Date.now(),
      ...(npcDetail.special_skill ? {
        specialSkill: {
          name: String(npcDetail.special_skill.name || ''),
          description: String(npcDetail.special_skill.comment || npcDetail.special_skill.description || ''),
          recast: String(npcDetail.special_skill.recast ?? ''),
        },
      } : {}),
      ability: [],
      artifact: [],
    }

    for (let i = 1; i <= 4; i++) {
      const currentAbility = npcDetail.ability[i]
      if (currentAbility) {
        const abilityActionId = currentAbility.action_id ?? currentAbility.actionId ?? currentAbility.ability_id ?? currentAbility.id ?? ''
        const abilityCooldown = currentAbility.cool_time ?? currentAbility.cooltime ?? currentAbility.cool_time_short ?? currentAbility.initial_cool_time ?? currentAbility.cooldown ?? currentAbility.recast ?? currentAbility.turn ?? currentAbility.wait ?? ''
        const abilityDescription = currentAbility.description ?? currentAbility.desc ?? currentAbility.comment ?? currentAbility.explain ?? currentAbility.text ?? currentAbility.detail ?? ''
        const rawFields: Record<string, any> = {}
        for (const [key, value] of Object.entries(currentAbility)) {
          if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
            rawFields[key] = value
        }
        npcInfo.ability!.push({
          iconType: currentAbility.icon_type,
          fa: !!currentAbility.user_full_auto_setting_flag,
          name: currentAbility.name || '',
          description: String(abilityDescription || ''),
          cooldown: abilityCooldown === '' || abilityCooldown == null ? '' : String(abilityCooldown),
          actionId: abilityActionId === '' || abilityActionId == null ? '' : String(abilityActionId),
          rawFields,
        })
      }

      const artifactSkillInfo = npcDetail.artifact?.[`skill${i}_info`]
      if (artifactSkillInfo) {
        npcInfo.artifact!.push({
          id: artifactSkillInfo.skill_id,
          value: artifactSkillInfo.effect_value,
          icon: artifactSkillInfo.icon_image,
          level: artifactSkillInfo.level,
          name: artifactSkillInfo.name,
        })
      }
    }
    party.mergeLocalNpc(npcInfo)
  }

  // Limit Bonus 等级节点列表
  if (url.includes('/npczenith/bonus_list/')) {
    const masterId = Number(url.match(/\/npczenith\/bonus_list\/(\d+)/)?.[1])
    const bonusList = Array.isArray(responseData?.bonus_list) ? responseData.bonus_list : null
    if (!masterId || !bonusList)
      return
    const readNumber = (value: unknown) => {
      const number = Number(value)
      return Number.isFinite(number) ? number : undefined
    }
    const nodes = bonusList.map((bonus: any) => {
      const currentLevel = readNumber(bonus?.current_level) ?? 0
      const maxLevel = readNumber(bonus?.max_level) ?? 0
      const requireLp = Array.isArray(bonus?.require_lp) ? bonus.require_lp.map((v: any) => Number(v) || 0) : []
      const requireGem = Array.isArray(bonus?.require_gem) ? bonus.require_gem.map((v: any) => Number(v) || 0) : []
      return {
        id: String(bonus?.id ?? ''),
        name: String(bonus?.name ?? ''),
        kind: String(bonus?.kind ?? ''),
        image: String(bonus?.image ?? ''),
        currentLevel,
        maxLevel,
        requireLp,
        requireGem,
        display: Array.isArray(bonus?.disp_total_param) ? bonus.disp_total_param.map((v: any) => String(v ?? '')) : [],
        isAvailable: Boolean(bonus?.is_available),
      }
    })
    const nextCosts = nodes
      .filter((node: any) => node.currentLevel < node.maxLevel && node.requireLp.length)
      .map((node: any) => Number(node.requireLp[node.currentLevel] ?? node.requireLp[0]))
      .filter((value: number) => Number.isFinite(value) && value > 0)
    const lbNextCost = nextCosts.length ? Math.min(...nextCosts) : undefined
    const now = Date.now()
    for (const target of localNpc.value.filter(npc => Number(npc.masterId) === masterId)) {
      party.mergeLocalNpc({
        paramId: target.paramId,
        lbNodes: nodes,
        ...(lbNextCost !== undefined ? { lbNextCost } : {}),
        lbNodesUpdatedAt: now,
      })
    }
  }

  // Party 角色 EX LB / 觉醒 / Limit Bonus 页面信息
  if (url.includes('/npczenith/content/index')) {
    const data = responseData as NpcZenithContent | undefined
    const paramData = data?.option?.npcaugment?.param_data
    if (typeof data?.data !== 'string')
      return
    const $ = load(decodeURIComponent(data.data))
    const zen = $('div.cnt-zenith.npc').first()
    const paramId = Number(zen.attr('data-user-npc-id'))
    const masterId = Number(url.match(/\/npczenith\/content\/index\/(\d+)/)?.[1]) || $('input#id-of-npc-master').attr('value')
    const npc = localNpc.value.find(item => item.paramId === paramId)
      || localNpc.value.find(item => masterId && Number(item.masterId) === Number(masterId))
    if (!npc)
      return
    const readNumber = (value: unknown) => {
      const number = Number(value)
      return Number.isFinite(number) ? number : undefined
    }
    const classDigits = $('.prt-zenith-class .prt-zc-image span')
      .map((_, el) => {
        const cls = $(el).attr('class') || ''
        const match = cls.match(/prt-rank-num(\d)/)
        return match ? match[1] : ''
      })
      .get()
      .join('')
    const lbClass = classDigits ? Number(classDigits) : undefined
    const lbPoints = readNumber(zen.attr('data-lp'))
    const lbGem = readNumber(zen.attr('data-gem'))
    const lbExchangeRate = readNumber(zen.attr('data-exchange-rate'))
    const awakeningText = $('.txt-tabs').text() + ' ' + $('#tab-awakening').text()
    const arousalAttr = $('.btn-arousal-form').first().attr('data-arousal-level')
    const awakeningLevel = readNumber(arousalAttr) ?? (Number(awakeningText.match(/覚醒Lv\s*(\d+)/)?.[1]) || undefined)
    const formEl = $('.prt-arousal-form').first()
    const formClass = formEl.attr('class') || ''
    const awakeningForm = Number((formClass.match(/form-(\d+)/) || [])[1]) || undefined
    const awakeningFormName = formEl.text().trim()
    const toBonus = (bonus: any) => {
      const displayType = Number(bonus?.type?.disp_type)
      const value = bonus?.param?.disp_total_param ?? ''
      return {
        icon: String(bonus?.type?.image ?? ''),
        name: String(bonus?.type?.name ?? '').trim(),
        value: String(displayType === 1
          ? `+${value}`
          : displayType === 5
            ? `Lv${value}`
            : displayType === 99 ? value : `+${value}%`).trim(),
      }
    }
    let exlb: Exlb[] = []
    let masteryBonus: any[] = []
    if (Array.isArray(paramData)) {
      const groups = [
        { type: 'EXリミットボーナス', slots: [1, 2, 3] },
        { type: 'エーテリアルプラス', slots: [4] },
        { type: 'エクステンドボーナス', slots: [5] },
      ]
      const knownSlots = new Set([1, 2, 3, 4, 5])
      exlb = groups.map(({ type, slots }) => ({
        type,
        bonus: paramData.filter((bonus: any) => slots.includes(Number(bonus.slot_number))).map(toBonus),
      })).filter(group => group.bonus.length > 0)
      const leftovers = paramData.filter((bonus: any) => !knownSlots.has(Number(bonus.slot_number)))
      if (leftovers.length)
        masteryBonus.push({ type: 'マスタリーボーナス', bonus: leftovers.map(toBonus) })
    }
    const npcaugment = (data as any)?.option?.npcaugment || {}
    for (const [key, value] of Object.entries(npcaugment)) {
      if (!/master/i.test(key) || !Array.isArray(value))
        continue
      const bonus = value.map(toBonus).filter(item => item.name)
      if (bonus.length && !masteryBonus.some(group => group.bonus.length === bonus.length && group.bonus.every((item: any, index: number) => item.name === bonus[index].name && item.value === bonus[index].value)))
        masteryBonus.push({ type: 'マスタリーボーナス', bonus })
    }
    const now = Date.now()
    party.mergeLocalNpc({
      paramId: npc.paramId,
      ...(lbClass !== undefined ? { lbClass } : {}),
      ...(lbPoints !== undefined ? { lbPoints } : {}),
      ...(lbGem !== undefined ? { lbGem, lbExchangeRate: lbExchangeRate ?? undefined } : {}),
      ...(lbGem === undefined && lbExchangeRate !== undefined ? { lbExchangeRate } : {}),
      ...(awakeningLevel !== undefined ? { arousalLevel: awakeningLevel } : {}),
      ...(awakeningForm !== undefined ? { awakeningForm } : {}),
      ...(awakeningFormName ? { awakeningFormName } : {}),
      ...(exlb.length ? { exlb } : {}),
      ...(masteryBonus.length ? { masteryBonus } : {}),
      lbUpdatedAt: now,
      awakeningUpdatedAt: now,
    })
  }

  // Party 记录伤害计算设置
  if (url.includes('party/calculate_setting')) {
    const regex = /calculate_setting\/(\d+)\/(\d+)/
    const matches = url.match(regex)
    const priority = matches ? matches.slice(1).join('') : null
    if (priority)
      party.handleCalculateSetting({ priority, setting: responseData })
  }

  // Party 记录更改伤害计算设置
  if (url.includes('party/save_calculate_setting')) {
    const setting = JSON.parse(requestData!)
    party.handleCalculateSetting({ priority: String(setting.group_priority) + String(setting.priority), setting })
  }

  // Party 已装备主角技能：首槽为职业固有技能，其他槽不记录职业归属。
  if (url.includes('/party/job_equipped')) {
    const jobInfo = (responseData as JobEquipped).job
    const priority = pathname.match(/\/party\/job_equipped\/(\d+)(?:\/|$)/)?.[1]
    // 浏览候选职业也会请求此接口，只有当前职业的详情能写回队伍。
    if (priority && jobInfo.is_current_job === true) {
      party.updateDeckJob(priority, {
        masterId: jobInfo.master.id,
        learningAbilities: jobInfo.learning_ability_info?.learning_ability_list,
      })
    }

    for (let i = 1; i <= 4; i++) {
      const ability = jobInfo.ability[i]
      if (ability) {
        party.mergeLocalJobAbility({
          ...(i === 1 ? { jobMasterId: Number(jobInfo.master.id) } : {}),
          actionId: String(ability.action_id),
          iconId: ability.class_name,
          name: ability.name,
          description: String(ability.description ?? ability.desc ?? ability.comment ?? ''),
          cooldown: ability.cool_time ?? ability.cooldown ?? ability.recast ?? '',
          iconType: ability.icon_type ?? ability.class_name.split('_')[1],
          fa: Number(ability.user_full_auto_setting_flag) === 1,
        })
      }
    }
  }

  // Party 学习技能：已习得列表提供图标，管理页提供该编成完整的已装备列表。
  if (url.includes('/rest/party/acquired_learning_ability_list'))
    party.mergeLearningAbilities(responseData.list)

  const learningPriority = pathname.match(/^\/party\/content\/list_learning_ability\/(\d+)(?:\/|$)/)?.[1]
  if (learningPriority)
    party.updateDeckJob(learningPriority, { learningAbilities: responseData?.option?.learning_ability_info?.learning_ability_list })

  const learningAction = pathname.match(/^\/rest\/party\/(set_learning_ability|reset_learning_ability|copy_learning_ability_to_same_job)\/?$/)?.[1]
  if (learningAction && responseData?.success === true && requestData) {
    const { deck_priority, learning_ability_id } = JSON.parse(requestData)
    const priority = String(deck_priority)
    if (learningAction === 'copy_learning_ability_to_same_job')
      party.copyLearningAbilitiesToSameJob(priority)
    else
      party.changeLearningAbility(priority, Number(learning_ability_id), learningAction === 'set_learning_ability')
  }

  // Party 普通技能列表只提供资料，FA 由合并逻辑保留，首次采集默认关闭。
  if (url.includes('/party_ability_subaction/all/')) {
    for (const ability of Object.values((responseData as JobAbilityList).list)) {
      party.mergeLocalJobAbility({
        actionId: String(ability.action_id),
        iconId: ability.class_name,
        name: ability.name,
        iconType: ability.icon_type ?? ability.class_name.split('_')[1],
      })
    }
  }

  // Party 角色技能切换fa开关
  if (url.includes('/npc/full_auto_ability_setting')) {
    const faAbilitySetting = JSON.parse(requestData!)
    const hit = localNpc.value.find(npc => npc.paramId === Number(faAbilitySetting.user_npc_id))
    const ability = hit?.ability?.[faAbilitySetting.ability_num - 1]
    if (ability)
      ability.fa = !!faAbilitySetting.auto_execute_flag
  }

  //  Party 主角技能切换fa开关
  if (url.includes('/job/fullautosetting/pc_full_auto_setting')) {
    const faAbilitySetting = JSON.parse(requestData!)
    const hit = localJobAbility.value.find(a => a.actionId === String(faAbilitySetting.ability_id))
    if (hit)
      hit.fa = Number(faAbilitySetting.auto_execute_flag) === 1
  }

  const actionMatch = pathname.match(/\/rest\/(?:raid|multiraid)\/(\w+)\.json/)
  const actionType = actionMatch && battleActions.get(actionMatch[1])
  if (actionType) {
    const actionPayload = JSON.parse(requestData!)
    if (Array.isArray(actionPayload?.summon_recast) && battleInfo.value.summonInfo) {
      const info = battleInfo.value.summonInfo
      const list = Array.isArray(info.summon) ? info.summon : []
      actionPayload.summon_recast.forEach((value: any, index: number) => {
        if (index < list.length)
          list[index].recast = String(value ?? '0')
        else if (index === list.length && info.supporter)
          info.supporter.recast = String(value ?? '0')
      })
    }
    battle.handleAttackResultJson(actionType, responseData, actionPayload)
  }

  // Battle 战斗结算
  const resultMatch = pathname.match(/\/result(?:multi)?\/content\/(?:index|skip_raid)\/(\d+)(?:\/|$)/)
  if (resultMatch)
    handleResultContent(responseData, resultMatch[1])

  // Battle 副本 start 信息
  if (/\/rest\/(?:raid|multiraid)\/start\.json/.test(url)) {
    const battleStartJson: BattleStartJson = responseData
    if (battleStartJson.boss) {
      recordBattleMemo(battleStartJson.raid_id, {
        questId: battleStartJson.quest_id,
        questName: battleStartJson.boss.param[0].monster,
      })
    }

    battleInfo.value.inLobby = false

    // 统计每日副本
    if (dailyCost.value.dateTime && dayjs().isSame(dailyCost.value.dateTime, 'day')) {
      const hitIndex = dailyCost.value.raidIds!.findIndex(id => id === Number(battleStartJson.raid_id))

      if (hitIndex !== -1) {
        dailyCost.value.raidIds!.splice(hitIndex, 1)
        const questId = String(battleStartJson.quest_id)
        let hitQuest = dailyCost.value.quest?.find(q => q.questId === questId)
        if (!hitQuest) {
          hitQuest = { questId, ap: 0, bossImgId: '', bossName: '', count: 0 }
          dailyCost.value.quest?.push(hitQuest)
        }
        hitQuest.bossImgId = hitQuest.bossImgId || battleStartJson.boss.param[0].cjs.split('_').at(1)!
        hitQuest.bossName = hitQuest.bossName || battleStartJson.boss.param[0].monster
        hitQuest.count++
      }
    }

    // 分析副本数据
    battle.handleStartJson(battleStartJson)

    // 上传副本信息 屏蔽沙盒系列
    if (battleStartJson.is_arcarum3 || battleStartJson.is_arcarum || battleStartJson.is_replicard)
      return
    const matchName = battleStartJson.boss.param.reduce<string[]>((pre, cur) => {
      pre.push(cur.name.ja, cur.name.en)
      return pre
    }, [])
    const bossInfo: StartJsonBoss = {
      battleId: String(battleStartJson.raid_id),
      userId: battleStartJson.user_id,
      questId: battleStartJson.quest_id,
      battleTotal: Number(battleStartJson.battle.total),
      battleCount: Number(battleStartJson.battle.count),
      matchName,
      boss: battleStartJson.boss.param.map(boss => ({
        id: boss.enemy_id,
        name: boss.name.ja,
        lv: boss.Lv,
        attr: boss.attr,
        cjs: boss.cjs,
        hp: Number(boss.hpmax),
      })),
    }
    processBossInfo(bossInfo)
  }

  // Drop 记录未结算战斗信息
  if (url.includes('/quest/unclaimed_reward')) {
    for (const battle of responseData.list) {
      recordBattleMemo(battle.raid_id, {
        questName: battle.chapter_name,
        finishTime: battle.finish_time,
      })
    }

    if (client.type !== 'mobile') {
      joinedRaid.value = joinedRaid.value.filter(raid => !responseData.list.some((battle: any) => String(battle.raid_id) === String(raid.raidId)))
    }
  }

  // Build 获取自发副本的questId
  if (url.includes('/quest/content/supporter/')) {
    const regex = /\/quest\/content\/supporter\/(\d+)\//
    const match = url.match(regex)
    if (match)
      buildQuestId.value = match[1]
  }

  // Build 获取自发和参战页面自动选择的友招
  if (/\/quest\/content\/supporter(?:_raid)?\//.test(url) || /\/rest\/quest\/decks_info\//.test(url)) {
    party.handleSupporterInfo(responseData)
  }

  // Build 获取参战他人副本的questId
  if (url.includes('/quest/check_multi_start')) {
    const payload = JSON.parse(requestData!)
    if (payload.quest_id)
      buildQuestId.value = String(payload.quest_id)
  }

  // Party 记录当前队伍信息
  if (url.includes('party/deck')) {
    party.handleDeckJson(responseData.deck, { preserveCreateTime: url.includes('true') })
  }

  // 武器列表：记录全部持有武器的等级、技能、觉醒与上限解放信息
  if (/\/weapon\/list\//.test(url) && Array.isArray(responseData?.list)) {
    const readNumber = (value: unknown) => {
      const number = Number(value)
      return Number.isFinite(number) ? number : undefined
    }
    for (const item of responseData.list) {
      const p = item?.param || {}
      const m = item?.master || {}
      const paramId = Number(p.id)
      if (!Number.isSafeInteger(paramId) || paramId <= 0)
        continue
      const extraSkills = []
      if (Array.isArray(p.augment_skill_info)) {
        const icons = Array.isArray(p.augment_skill_icon_image) ? p.augment_skill_icon_image : []
        let flatIndex = 0
        for (const group of p.augment_skill_info) {
          for (const skill of Array.isArray(group) ? group : []) {
            if (!skill)
              continue
            extraSkills.push({
              skillId: readNumber(skill.skill_id) ?? 0,
              effectValue: String(skill.effect_value ?? ''),
              showValue: String(skill.show_value ?? ''),
              icon: String(icons[flatIndex] || ''),
              depth: readNumber(skill.depth) ?? null,
            })
            flatIndex += 1
          }
        }
      }
      const arousal = p.arousal || {}
      const odiant = p.odiant || {}
      const previous = localWeaponList.value.find(record => Number(record.paramId) === paramId)
      const fields = {
        paramId,
        masterId: Number(m.id || p.image_id) || 0,
        imageId: String(p.image_id || m.id || ''),
        level: readNumber(p.level) ?? previous?.level ?? null,
        attack: readNumber(p.attack) ?? previous?.attack ?? null,
        hp: readNumber(p.hp) ?? previous?.hp ?? null,
        bonusAttack: readNumber(p.bonus_attack) ?? previous?.bonusAttack ?? null,
        bonusHp: readNumber(p.bonus_hp) ?? previous?.bonusHp ?? null,
        total: readNumber(p.total) ?? previous?.total ?? null,
        skillLevel: readNumber(p.skill_level) ?? previous?.skillLevel ?? null,
        evolution: readNumber(p.evolution) ?? previous?.evolution ?? null,
        phase: readNumber(p.phase) ?? previous?.phase ?? null,
        quality: readNumber(p.quality) ?? previous?.quality ?? null,
        isLocked: p.is_locked !== undefined ? Boolean(Number(p.is_locked)) : previous?.isLocked ?? false,
        isUsed: Boolean(item.is_used),
        isExclude: Boolean(item.is_exclude),
        rarity: readNumber(m.rarity) ?? previous?.rarity ?? null,
        maxEvolutionLevel: readNumber(m.max_evolution_level) ?? previous?.maxEvolutionLevel ?? null,
        releaseMaxEvolutionLevel: readNumber(m.release_max_evolution_level) ?? previous?.releaseMaxEvolutionLevel ?? null,
        awakening: {
          enabled: Boolean(arousal.is_arousal_weapon),
          level: readNumber(arousal.level) ?? null,
          form: readNumber(arousal.form) ?? null,
          formName: String(arousal.form_name || ''),
          maxLevel: readNumber(arousal.max_level) ?? null,
          totalBonus: readNumber(arousal.total_bonus) ?? null,
          acquiredBonus: readNumber(arousal.total_acquired_bonus) ?? null,
        },
        odiant: {
          isOdiant: Boolean(odiant.is_odiant_weapon),
          exorcisionLevel: readNumber(odiant.exorcision_level) ?? 0,
          maxExorcisionLevel: readNumber(odiant.max_exorcision_level) ?? 0,
        },
        extraSkills,
        updatedAt: Date.now(),
      }
      if (previous)
        Object.assign(previous, fields)
      else
        localWeaponList.value.push(fields)
    }
  }

  // 召唤石列表：记录等级、技能等级、上限解放与基础数值
  if (/\/summon\/list\//.test(url) && Array.isArray(responseData?.list)) {
    const readNumber = (value: unknown) => {
      const number = Number(value)
      return Number.isFinite(number) ? number : undefined
    }
    for (const item of responseData.list) {
      const p = item?.param || {}
      const m = item?.master || {}
      const paramId = Number(p.id)
      if (!Number.isSafeInteger(paramId) || paramId <= 0)
        continue
      const previous = localSummonList.value.find(record => Number(record.paramId) === paramId)
      const fields = {
        paramId,
        masterId: Number(m.id || p.image_id) || 0,
        imageId: String(p.image_id || m.id || ''),
        level: readNumber(p.level) ?? previous?.level ?? null,
        skillLevel: readNumber(p.skill_level ?? p.plus_count ?? p.skill_level_value) ?? previous?.skillLevel ?? null,
        attack: readNumber(p.attack) ?? previous?.attack ?? null,
        hp: readNumber(p.hp) ?? previous?.hp ?? null,
        bonusAttack: readNumber(p.bonus_attack) ?? previous?.bonusAttack ?? null,
        bonusHp: readNumber(p.bonus_hp) ?? previous?.bonusHp ?? null,
        total: readNumber(p.total) ?? previous?.total ?? null,
        evolution: readNumber(p.evolution) ?? previous?.evolution ?? null,
        phase: readNumber(p.phase) ?? previous?.phase ?? null,
        quality: readNumber(p.quality) ?? previous?.quality ?? null,
        isLocked: p.is_locked !== undefined ? Boolean(Number(p.is_locked)) : previous?.isLocked ?? false,
        isUsed: Boolean(item.is_used),
        isExclude: Boolean(item.is_exclude),
        rarity: readNumber(m.rarity ?? p.rarity) ?? previous?.rarity ?? null,
        maxEvolutionLevel: readNumber(m.max_evolution_level) ?? previous?.maxEvolutionLevel ?? null,
        releaseMaxEvolutionLevel: readNumber(m.release_max_evolution_level) ?? previous?.releaseMaxEvolutionLevel ?? null,
        updatedAt: Date.now(),
      }
      if (previous)
        Object.assign(previous, fields)
      else
        localSummonList.value.push(fields)
    }
  }

  // Odiant 记录当前列表、回收和分解时的武器信息
  if (/\/weapon\/(?:(?:container_)?list|(?:recycling|decompose)\/list)\//.test(url) && Array.isArray(responseData?.list)) {
    weaponList.value = responseData.list.map((weapon: any, idx: number) => {
      const skillInfo = Object.values(weapon.param.augment_skill_info).flat()[0] as { skill_id: number, depth: number } | undefined
      return {
        position: `${Math.floor(idx / 4 + 1)}-${idx % 4 + 1}`,
        masterId: weapon.master.id,
        isOdiantWeapon: weapon.param.odiant.is_odiant_weapon,
        skillId: skillInfo?.skill_id,
        skillDepth: skillInfo?.depth,
        skillImage: weapon.param.augment_image[0],
      }
    })
  }

  // Artifact 记录当前神器信息
  if (url.includes('/rest/artifact/list')) {
    artifactList.value = responseData.list
  }

  // Artifact 同步神器锁定和无用标记
  if (/\/rest\/artifact\/(?:set_locked|set_unnecessary)/.test(url)) {
    const payload = JSON.parse(requestData!)
    const hitArtifact = artifactList.value.find(artifact => artifact.id === Number(payload.user_artifact_id))
    if (hitArtifact) {
      hitArtifact.is_unnecessary = payload.is_unnecessary ?? hitArtifact.is_unnecessary
      hitArtifact.is_locked = payload.is_locked ?? hitArtifact.is_locked
    }
  }

  // Artifact 记录角色神器技能排名
  if (url.includes('/rest/artifact/npc_artifact_skill_usage_analytics/')) {
    if (!responseData)
      return
    artifactUsage.value = {
      image: responseData.image,
      filterList: [
        { iconType: 'bonus_28', filterId: Number(responseData.filter_group_list[1][1].filter_id), skillId: 0 },
        { iconType: 'bonus_28', filterId: Number(responseData.filter_group_list[1][2].filter_id), skillId: 0 },
        { iconType: 'bonus_29', filterId: Number(responseData.filter_group_list[2][1].filter_id), skillId: 0 },
        { iconType: 'bonus_30', filterId: Number(responseData.filter_group_list[3][1].filter_id), skillId: 0 },
      ],
    }

    for (const filter of artifactUsage.value.filterList!) {
      const hitSkill = Object.values(artifactSkillList).flat().find(s => s.filterId === filter.filterId)
      if (hitSkill)
        filter.skillId = hitSkill.skillId
    }
  }

  // Battle 查询房间成员
  if (url.includes('/lobby/content/room_member')) {
    battleInfo.value.inLobby = true
    battleInfo.value.lobbyMemberList = []
    const htmlString = decodeURIComponent(responseData.data)
    const $ = load(htmlString)
    const memberEl = $('.prt-room-member').children()
    memberEl.each((i, elem) => {
      battleInfo.value.lobbyMemberList!.push({
        nickname: elem.attribs['data-nick-name'],
        userId: elem.attribs['data-user-id'],
        userRank: elem.attribs['data-user-rank'],
        jobIcon: $(elem).find('.img-job-icon').attr('src') ?? '',
        attributeClass: $(elem).find('.ico-attribute').attr('class') ?? '',
        isDead: false,
        groupNum: null,
      })
    })
  }

  // Battle 记录子技能
  if (/\/rest\/(?:raid|multiraid)\/get_select_if\.json/.test(url)) {
    const data = responseData
    const payload = JSON.parse(requestData!)
    const hit = findBattleRecord(payload.raid_id)
    if (!hit)
      return
    const hitAbility = hit.abilityList.find(ability => ability.id === payload.ability_id)
    if (!hitAbility)
      return
    hitAbility.subAbility = Object.values(data.select_ability_info).map((item: any) => ({
      icon: `/sp/assets/item/ability/s/${item.image}.jpg`,
      id: item.action_id,
      index: item.index,
    }))
  }

  // Battle 记录暗器设置
  if (/\/rest\/(?:raid|multiraid)\/get_hiddenweapon/.test(url)) {
  // 两个使用暗器职业的一技能ID
    const HIDDEN_WEAPON_ABILITY_ID = ['7241', '201581']
    const data = responseData
    const payload = JSON.parse(requestData!) as { raid_id: number, pid: string }
    const hit = findBattleRecord(payload.raid_id)
    if (!hit)
      return
    const hitAbility = hit.abilityList.find(ability => HIDDEN_WEAPON_ABILITY_ID.includes(ability.id || ''))
    if (!hitAbility)
      return
    hitAbility.subAbility = Object.values(data.hiddenweapon_info.set_hidden_weapon).map((item: any) => ({
      icon: `/sp/assets/item/hiddenweapon/s/${item.hiddenweapon_id}.jpg`,
      id: item.hiddenweapon_id,
      index: item.set_pos,
    }))
  }

  // Battle 记录切换 guard
  if (/\/rest\/(?:raid|multiraid)\/guard_setting\.json/.test(url)) {
    const payload = JSON.parse(requestData!)
    battle.handleGuardSettingJson({ raid_id: payload.raid_id, guard_status: responseData.guard_status })
  }

  // Battle 记录切换奥义温存
  if (/\/rest\/(?:raid|multiraid)\/special_skill_setting/.test(url)) {
    const payload = JSON.parse(requestData!)
    battle.handleSpecialSkillSettingJson(payload)
  }

  // Battle 求援后不再将当前战斗标记为 solo
  if (/\/rest\/multiraid\/assist_check/.test(url)) {
    const payload = JSON.parse(requestData!)
    const hitRecord = findBattleRecord(payload.raid_id)
    if (hitRecord)
      hitRecord.isSolo = false
  }

  // Dungeon 启动时重置数据
  if (url.includes('/rest/arcarum3/start_dungeon')) {
    dungeon.resetDungeon()
  }

  // Dungeon 记录肉鸽信息
  if (url.includes('/arcarum3/dungeon/content/index')) {
    dungeon.handleDungeonContent(responseData)
  }

  // Dungeon 结束节点事件
  if (url.includes('/rest/arcarum3/dungeon/finish_node_event')) {
    dungeonInfo.value.turn = responseData.total_turn
    const hitNode = dungeonInfo.value.nodeList?.find(n => n.nodeId === dungeonInfo.value.currentNodeId)

    if (hitNode && responseData.is_delete_node)
      hitNode.nodeType = 0
    if (hitNode && responseData.is_visited_node)
      hitNode.isVisited = true

    dungeon.updateDungeonMiasma(responseData.miasma_info)

    const appearanceList = Object.values(responseData.special_incident_appearance_info ?? {})
      .flatMap((item: any) => item.appearance_list)

    for (const appearance of appearanceList) {
      const hitNode = dungeonInfo.value.nodeList?.find(n => n.nodeId === appearance.node_id)
      if (hitNode) {
        hitNode.nodeType = 10
        hitNode.specialIncidentId = appearance.special_incident_id
      }
    }
  }
  else if (pathname.startsWith('/rest/arcarum3/dungeon/')) {
    dungeon.updateDungeonMiasma(responseData?.miasma_info)
  }

  // Dungeon 记录商店商品
  if (url.includes('/rest/arcarum3/dungeon/dungeon_shop_lineup/')) {
    dungeonInfo.value.lineup = responseData.item_list.map((item: any) => ({
      lineupId: item.lineup_id,
      statusId: item.status_id,
      comment: item.comment || item.item_comment,
      price: item.price,
      canPurchase: item.can_purchase,
    }))
  }

  // Dungeon 记录购买商店导本
  if (url.includes('/rest/arcarum3/dungeon/purchase_dungeon_shop_item')) {
    const payload = JSON.parse(requestData!)
    const hitItem = dungeonInfo.value.lineup?.find(i => i.lineupId === payload.lineup_id)
    const statusId = hitItem?.statusId

    if (statusId)
      dungeon.addDungeonStatus([statusId])
  }

  // Dungeon 更新队伍信息
  if (url.includes('/rest/arcarum3/dungeon/party_status')) {
    const partyInfo = responseData.party || responseData
    if (Array.isArray(partyInfo))
      dungeon.updateDungeonParty(partyInfo)
  }

  // Dungeon 角色换位成功后，按请求中的角色 ID 重排血量信息，主角保持首位。
  if (url.includes('/rest/arcarum3/party/update_sort_npc_deck')) {
    const { newdeck } = JSON.parse(requestData!)
    if (Array.isArray(newdeck))
      dungeon.reorderDungeonParty(newdeck)
  }

  // Dungeon 移动事件
  if (url.includes('/rest/arcarum3/dungeon/move_node')) {
    dungeonInfo.value.currentNodeId = responseData.after_current_node_id
    dungeon.processDungeonActionScenario(responseData.action_scenario_list)
  }

  // Dungeon 处理节点事件（移动、进行事件）
  if (url.includes('/rest/arcarum3/dungeon/proceed_node_event')) {
    if (url.includes('proceed_node_event_spacebook_status_add')) {
      const statusIds = JSON.parse(requestData!).status_ids ?? []
      dungeon.addDungeonStatus(statusIds)
    }
    dungeonInfo.value.turn = responseData.total_turn
    dungeonInfo.value.inBattle = false
    dungeon.processDungeonActionScenario(responseData.action_scenario_list)
  }

  // Dungeon 处理选择与继承事件
  if (/\/rest\/arcarum3\/dungeon\/(?:incident_choose|carryover_spacebook_status)/.test(url)) {
    // carryover_spacebook_status 开局继承事件
    // incident_choose 选择事件
    dungeon.processDungeonActionScenario(responseData.action_scenario_list)
  }

  // Dungeon 统计导本信息
  if (url.includes('/rest/arcarum3/dungeon/spacebook_status_list')) {
    const hasEmptyStatus = responseData.status_list.some((status: any) => !status.num)
    const filterType = searchParams.get('filter_type')
    // filterType null 表示获取当前导本、1 表示删除时列的导本、4 表示继承时的导本
    if (!hasEmptyStatus && (!filterType || filterType === '1')) {
      dungeonInfo.value.statusList = responseData.status_list.map((status: any) => ({
        statusId: status.status_id,
        rarity: status.rarity,
        name: status.name.replace(/@@/g, ''),
        num: status.num,
      }))
    }

    dungeon.updateDungeonStatus(responseData.status_list)
  }

  // Dungeon 结算信息
  if (url.includes('/arcarum3/dungeon/result/content/index')) {
    dungeonInfo.value.endTimestamp = Date.now()
  }

  // Battle 记录战斗结果
  const detailMatch = pathname.match(/\/resultmulti\/content\/detail\/(\d+)(?:\/|$)/)
  if (detailMatch) {
    const battleId = detailMatch[1]

    const htmlString = decodeURIComponent(responseData.data)
    const $ = load(htmlString)

    const questName = $('.txt-enemy-name').text().trim()
    const finishTime = $('.txt-defeat-value').first().text()
    const questImage = imgSrcToQuestImage($('.img-defeat').attr('src'))
    const treasureList = getTreasureList($)

    const dropInfo = {
      battleId,
      questName,
      questImage,
      timestamp: formatFinishTime(finishTime),
      reward: treasureList,
    }

    void sendDrop([dropInfo]).catch(() => {})
  }
}

function recordBossDropStats(battleId: string, rewards: { key: string, imgId?: string, name?: string, count: number }[]) {
  const memo = battleMemo.value.find(memo => memo.battleId === battleId)
  const record = battleRecord.value.find(item => String(item.raid_id) === String(battleId))
  const bossName = memo?.questName || record?.raid_name || ''
  const questId = memo?.questId || record?.quest_id || ''
  const key = String(questId || bossName)
  if (!key)
    return
  if (battleId && bossDropHistory.value.some(entry => String(entry?.battleId) === String(battleId)))
    return
  const previous = bossDropStats.value[key]
  const current = {
    key,
    name: bossName || previous?.name || '',
    questId: String(questId || previous?.questId || ''),
    battles: Number(previous?.battles) || 0,
    updatedAt: Number(previous?.updatedAt) || 0,
    items: { ...(previous?.items || {}) },
  }
  current.battles += 1
  current.updatedAt = Date.now()
  for (const reward of rewards) {
    const count = Number(reward?.count)
    if (!reward?.key || !Number.isFinite(count) || count <= 0)
      continue
    const old = current.items[reward.key]
    current.items[reward.key] = {
      key: reward.key,
      imgId: reward.imgId || old?.imgId || '',
      name: reward.name || old?.name || '',
      count: (Number(old?.count) || 0) + count,
      battles: (Number(old?.battles) || 0) + 1,
    }
  }
  bossDropStats.value = { ...bossDropStats.value, [key]: current }
  const battleItems = new Map<string, { key: string, imgId: string, name: string, count: number }>()
  for (const reward of rewards) {
    const count = Number(reward?.count)
    if (!reward?.key || !Number.isFinite(count) || count <= 0)
      continue
    const old = battleItems.get(reward.key)
    battleItems.set(reward.key, {
      key: reward.key,
      imgId: reward.imgId || old?.imgId || '',
      name: reward.name || old?.name || '',
      count: (Number(old?.count) || 0) + count,
    })
  }
  const historyEntry = {
    battleId: String(battleId || key),
    timestamp: current.updatedAt,
    questId: current.questId,
    bossName: current.name,
    bossKey: key,
    items: [...battleItems.values()],
  }
  bossDropHistory.value = [...bossDropHistory.value.slice(-1999), historyEntry]
}

// 处理战斗结算数据
function handleResultContent(responseData: any, battleId: string) {
  initDailyCost()
  const result_data = responseData.option?.result_data
  if (!result_data)
    return

  uploadBuildIfNeeded(battleId)
  const hitMemo = battleMemo.value.find(memo => memo.battleId === battleId)
  if (hitMemo) {
    const treasureList: Treasure[] = []

    const rewardFields = [
      'reward_list',
      'auto_decompose_summon_list',
      'auto_decompose_weapon_list',
      'auto_recycling_summon_list',
      'auto_recycling_weapon_list',
    ] as const

    for (const field of rewardFields) {
      const list = result_data.rewards[field]
      for (const [box, value] of Object.entries(list)) {
        for (const [key, item] of Object.entries(value as Record<string, any>)) {
          treasureList.push({ box, key, count: item.count })
          const itemKey = `/${item.type}/s/${item.id}.jpg`
          if (notificationItem.value.includes(itemKey)) {
            showNotifications(itemKey)
          }
        }
      }
    }

    for (const item of result_data.rewards.artifact_list) {
      treasureList.push({
        box: 'artifact',
        key: `${item.id}-icn_type_${item.attribute}-icn_weapon_${item.kind.padStart(2, '0')}`,
        count: 1,
      })
      const itemKey = '/artifact/s/301010101.jpg'
      if (notificationItem.value.includes(itemKey))
        showNotifications(itemKey)
    }

    const dropInfo = {
      battleId: hitMemo.battleId,
      questName: hitMemo.questName,
      questImage: hitMemo.questImage,
      timestamp: hitMemo.timestamp,
      reward: treasureList,
    }

    void sendDrop([dropInfo]).catch(() => {})
  }

  if (result_data.appearance?.is_quest && !result_data.appearance?.is_retry && notificationSetting.value.appearanceQuest)
    client.notify({ message: 'Hell提醒', sound: 'hell' })

  if (result_data.replicard?.has_occurred_event && notificationSetting.value.replicardEvent) {
    client.notify({
      message: '沙盒宝箱提醒',
      iconUrl: getBossImg('enemy', '4200151', 's'),
      sound: 'hell',
    })
  }

  // 非古战场副本,非扫荡副本结算时探险时间减60秒
  if (result_data.event?.event_type !== 3 && result_data.quest_type !== 28 && sampoInfo.value.remainTime) {
    sampoInfo.value.remainTime -= 60000
  }

  const isInAdvent = !!Object.keys(result_data.advent_info).length
  const storyEvents = eventList.value.filter(event => event.isActive && (
    event.type === 'solotreasure' // 更新剧情复刻道具数量
    || event.type === 'biography' // 更新剧情活动道具数量
  ))

  // 更新肉鸽导本数据
  dungeon.handleDungeonRewards(result_data.arcarum3?.reward_list)

  // 收集掉落信息
  const collectedRewards: { key: string, imgId?: string, name?: string, count: number }[] = []
  for (const element of Object.values(result_data.rewards.reward_list)) {
    for (const [key, value] of Object.entries(element as Record<string, any>)) {
      const rewardName = typeof value.name === 'string' ? value.name.trim() : (typeof value.item_name === 'string' ? value.item_name.trim() : '')
      if (rewardName)
        itemNames.value[key] = rewardName
      const reward = {
        key,
        imgId: `${value.type}/m/${value.thumbnail_img || value.id}`,
        count: Number(value.count),
        ...(rewardName ? { name: rewardName } : {}),
      }

      collectedRewards.push(reward)

      const hitReward = dailyCost.value.rewardList?.find(r => r.key === reward.key)
      if (hitReward)
        hitReward.count += reward.count
      else
        dailyCost.value.rewardList?.push(reward)

      // 更新四象讨伐章
      if (isInAdvent) {
        const additional = eventList.value.find(event => event.type === 'advent')?.additional as AdventAdditional | undefined
        if (additional) {
          const hitReward = additional.defeatReward.find(r => `item/event/defeat/${r.key}` === value.type)
          if (hitReward)
            hitReward.value += Number(value.count)
        }
      }

      // 已有库存为 0 时也要累加。
      for (const { additional } of storyEvents) {
        if (additional && Object.hasOwn(additional, key))
          additional[key] += reward.count
      }
    }
  }

  if (result_data.rewards.artifact_list.length !== 0) {
    const artifactReward = { key: 'artifact', imgId: 'artifact/m/301010101', name: '神器', count: result_data.rewards.artifact_list.length }
    collectedRewards.push(artifactReward)
    const hitReward = dailyCost.value.rewardList?.find(r => r.key === 'artifact')
    if (hitReward)
      hitReward.count += result_data.rewards.artifact_list.length
    else
      dailyCost.value.rewardList?.push({ key: 'artifact', imgId: 'artifact/m/301010101', count: result_data.rewards.artifact_list.length })
  }
  recordBossDropStats(battleId, collectedRewards)

  // 更新FP点数信息
  if (result_data.follow_point_info && Object.keys(result_data.follow_point_info).length > 0) {
    userInfo.value.followPoint = {
      weekly: {
        number: Number(result_data.follow_point_info.weekly_get_number),
        limit: Number(result_data.follow_point_info.weekly_limit_number),
      },
      total: {
        number: Number(result_data.follow_point_info.amount),
        limit: Number(result_data.follow_point_info.limit_number),
      },
    }
  }

  // 更新神器掉落结果
  if (result_data.rewards?.artifact_drop_count_info) {
    userInfo.value.artifact = {
      number: Number(result_data.rewards.artifact_drop_count_info.current_count),
      limit: Number(result_data.rewards.artifact_drop_count_info.max_count),
    }
  }

  // 更新战货活动任务信息
  updateMissions('treasureraid', result_data.popup_data?.treasureraid_mission)

  // 更新古战场活动任务信息
  updateMissions('teamraid', result_data.popup_data?.teamraid_mission_beginner)

  // 更新古战场果报古箱掉落信息
  if (result_data.character_message?.lottery_reward_info) {
    const hitItem = result_data.character_message?.lottery_reward_info.find((reward: any) => reward.item_image.includes('30711'))
    const eventInfo = eventList.value.find(event => event.type === 'teamraid')
    if (hitItem && eventInfo) {
      eventInfo.additional!.lottery.number += Number(hitItem.number)
    }
  }

  // 更新古战场贡献信息
  if (result_data.event?.data) {
    const hitItem = result_data.event?.data.find((reward: any) => reward.item_image === 'service')
    const eventInfo = eventList.value.find(event => event.type === 'teamraid')
    if (hitItem && eventInfo) {
      eventInfo.additional!.honor += Number(hitItem.get_num) + Number(hitItem.get_bonus_num)
    }
  }

  // 更新工会战活动任务信息
  updateMissions('teamforce', result_data.popup_data?.teamforce_mission)

  // 更新神灭战每日任务进度
  updateMissions('godslayer', result_data.godslayer?.godslayer_daily_mission)

  // 更新四象点数信息
  if (isInAdvent) {
    const eventInfo = eventList.value.find(event => event.type === 'advent')
    if (eventInfo) {
      eventInfo.count += result_data.advent_info.final_point
    }
  }

  // 更新四象，剧情活动和剧情复刻任务信息
  if (result_data.popup_data?.daily_mission) {
    const targetEvent = ['advent', 'solotreasure', 'biography']
    for (const eventType of targetEvent) {
      const eventInfo = eventList.value.find(event => event.type === eventType && event.isActive)
      if (!eventInfo)
        continue
      const daily_mission = result_data.popup_data.daily_mission
      const mission = eventInfo?.mission.find(m => m.desc === daily_mission.comment)
      if (mission) {
        mission.number = Number(daily_mission.num)
        mission.limit = Number(daily_mission.max_num)
        mission.isAllComplete = mission.number >= mission.limit
      }
    }
  }

  // 更新炼金活动token数量
  if (result_data.alchemist?.lottery_reward_info && Object.keys(result_data.alchemist?.lottery_reward_info).length > 0) {
    const eventInfo = eventList.value.find(event => event.type === 'alchemist')
    if (eventInfo)
      eventInfo.count = Number(result_data.alchemist.lottery_reward_info[0].possession_num)
  }

  // 更新转世外传token数量
  if (result_data.interlude_info && Object.keys(result_data.interlude_info).length > 0) {
    const eventInfo = eventList.value.find(event => event.type === 'interlude')
    if (eventInfo)
      eventInfo.count += Number(result_data.interlude_info.token)
  }

  // 更新转世外传任务信息
  if (result_data.replicard.event_mission_result?.mission_list) {
    const eventInfo = eventList.value.find(event => event.type === 'interlude')
    if (eventInfo) {
      for (const mission of eventInfo.additional!.dailyList) {
        const hitMission = result_data.replicard.event_mission_result.mission_list.find((m: any) => m.description === mission.desc)
        if (hitMission) {
          mission.number = hitMission.progress.current
          mission.limit = hitMission.progress.max
          mission.isAllComplete = hitMission.progress.current >= hitMission.progress.max
        }
      }
    }
  }

  // 更新十天众战记任务信息
  if (result_data.popup_data?.terra && Object.keys(result_data.popup_data?.terra).length > 0) {
    const eventInfo = eventList.value.find(event => event.type === 'terra')
    if (!eventInfo)
      return
    updateMissions('terra', result_data.popup_data.terra.mission)
    if (result_data.popup_data.terra.walk_point.walk_point_after)
      eventInfo.count = result_data.popup_data.terra.walk_point.walk_point_after
  }

  const display_list = responseData.display_list
  if (!display_list || !notificationSetting.value.itemGoal)
    return
  const itemList = Object.values(display_list)
  itemList.forEach((item: any) => {
    const current = Number(item.number)
    const goal = Number(item.registration_number)
    if (goal > 0 && goal <= current)
      client.notify({ message: `${item.name}达到目标数量`, sound: 'warning' })
  })
}

// 初始化每日统计
function initDailyCost() {
  if (!dailyCost.value.dateTime || !dayjs().isSame(dailyCost.value.dateTime, 'day')) {
    dailyCost.value = {
      dateTime: Date.now(),
      ap: 0,
      aap: 0,
      bp: 0,
      quest: dailyCost.value.quest?.filter(q => q.pinned).map(q => ({ ...q, count: 0 })) || [],
      raidIds: [],
      rewardList: [],
    }
  }
}

function getTreasureList($: CheerioAPI) {
  const res: Treasure[] = []

  $('.prt-item-list').children('.lis-treasure').each((i, elem) => {
    const isItem = $(elem).hasClass('btn-treasure-item')
    const isArtifact = $(elem).hasClass('btn-artifact')

    if (isItem) {
      const imgSrc = $(elem).find('.img-treasure-item').attr('src')
      const imgAlt = $(elem).find('.img-treasure-item').attr('alt')
      const itemDataKey = String($(elem).data().key)
      const itemDataId = $(elem).data().itemId
      const itemKey = imgSrcToKey(imgSrc)
      if (notificationItem.value.includes(itemKey))
        showNotifications(itemKey)

      const count = $(elem).find('.prt-article-count').text().split('x')[1]

      res.push({
        box: String($(elem).data().box),
        key: itemDataKey.startsWith('37') ? `1_${imgAlt ?? itemDataId}` : itemDataKey,
        count: count ? Number(count) : 1,
      })
    }

    if (isArtifact) {
      const imgSrc = $(elem).find('.img-artifact').attr('src')
      const itemKey = imgSrcToKey(imgSrc)
      if (notificationItem.value.includes(itemKey))
        showNotifications(itemKey)

      const artifact = $(elem).find('.img-artifact').attr('alt')
      const attr = $(elem).find('.ico-attr').attr('alt')
      const kind = $(elem).find('.ico-kind').attr('alt')
      res.push({
        box: 'artifact',
        key: `${artifact}-${attr}-${kind}`,
        count: 1,
      })
    }
  })

  return res
}

function showNotifications(itemKey: string) {
  if (!notificationSetting.value.targetItemDrop)
    return

  const length = Math.floor(Math.random() * 10) + 1
  let str = ''
  for (let i = 0; i < length; i++)
    str += 'e'

  client.notify({
    message: `G${str}t☆Daze!`,
    iconUrl: getOfficialUrl(`/sp/assets${itemKey}`),
    sound: 'drop',
  })
}

function processBossInfo(bossInfo: StartJsonBoss) {
  if (client.type === 'mobile' || !token.value)
    return

  const cacheKey = `${bossInfo.questId}:${bossInfo.battleCount}`
  const cachedIndex = sentBossInfo.value.indexOf(cacheKey)
  if (cachedIndex !== -1) {
    sentBossInfo.value.splice(cachedIndex, 1)
    sentBossInfo.value.push(cacheKey)
    return
  }

  sentBossInfo.value.push(cacheKey)
  if (sentBossInfo.value.length > MaxSentBossInfoLength)
    sentBossInfo.value.shift()

  if (Math.random() >= 0.1)
    return

  const removePending = () => {
    const index = sentBossInfo.value.indexOf(cacheKey)
    if (index !== -1)
      sentBossInfo.value.splice(index, 1)
  }
  client.api.sendBossInfo(bossInfo).then((response) => {
    if (response === undefined)
      removePending()
  }).catch(removePending)
}
