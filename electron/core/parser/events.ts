import type { AdventAdditional, EventInfo, Mission, TeamforceAdditional, TeamraidAdditional } from '@tarou/types/storage'
import type { CheerioAPI } from 'cheerio'
import { load } from 'cheerio'
import { getEventGachaBoxNum } from '../constants/event'
import { eventList } from '../state'

function saveEvent(info: EventInfo) {
  const index = eventList.value.findIndex(event => event.type === info.type)
  if (index === -1)
    eventList.value.push(info)
  else
    eventList.value[index] = info
}

function levelMission(m: any, level: { reward_name: string, description: string }, isDailyMission: boolean): Mission {
  return {
    reward: level.reward_name,
    desc: level.description,
    number: Number(m.progress),
    limit: Number(m.max_progress),
    isAllComplete: m.is_all_complete,
    isDailyMission,
  }
}

function dailyMissions($: CheerioAPI, type: 'advent' | 'story') {
  const popup = load($('#tpl-pop-check-daily-mission').text())
  const complete = type === 'advent' ? 3 : 5
  const missions: Mission[] = []
  popup('.prt-mission-info').each((_, el) => {
    const row = popup(el)
    const description = row.find('.prt-mission-description')
    const desc = type === 'advent' ? description.text() : description.html()!
    const [number, limit] = row.find('.prt-mission-complete').length
      ? [complete, complete]
      : row.find('.prt-mission-progress').text().split('/').map(s => Number(s.replace(/\D+/g, '')))
    missions.push({ desc, number, limit, reward: '', isDailyMission: true, isAllComplete: number >= limit })
  })
  return missions
}

interface MissionProgress {
  description: string
  numerator: string | number
  denominator: string | number
}

export function updateMissions(type: string, result?: {
  progress?: MissionProgress | MissionProgress[]
  achieve_mission?: { description: string }[]
}) {
  if (!result)
    return
  const missions = eventList.value.find(event => event.type === type)?.mission
  if (!missions)
    return

  // 工会战返回单个进度，其余活动返回进度数组。完成状态覆盖同次响应中的普通进度。
  const progress = result.progress ?? []
  for (const item of Array.isArray(progress) ? progress : [progress]) {
    const mission = missions.find(m => m.desc === item.description)
    if (mission) {
      mission.number = Number(item.numerator)
      mission.limit = Number(item.denominator)
      mission.isAllComplete = mission.number >= mission.limit
    }
  }
  // 达成时触发的任务
  for (const item of result.achieve_mission ?? []) {
    const mission = missions.find(m => m.desc === item.description)
    if (mission) {
      mission.number = mission.limit
      mission.isAllComplete = true
    }
  }
}

export function processEventData(url: string, responseData: any) {
  // 战货活动
  if (/\/treasureraid\d+\/top\/content\/newindex/.test(url)) {
    if (!responseData.option)
      return

    const eventType = 'treasureraid'
    const $ = load(decodeURIComponent(responseData.data))
    const gachaInfo = $('.prt-gacha-infomation')
    const boxNum = gachaInfo.length ? Number((gachaInfo.data('box-num') as string).match(/\d+/)![0]) : 0
    const gachaPoint = gachaInfo.length ? Number(gachaInfo.find('.txt-gacha-point').text()) : 0
    const eventInfo = {
      type: eventType,
      isActive: true,
      mission: responseData.option.event_mission_list.map((m: any) => levelMission(m, m.level_details[m.level], m.is_daily_mission)),
      count: getEventGachaBoxNum({ eventType, currentToken: gachaPoint, drawnBox: boxNum }),
      updateTime: Date.now(),
    }

    saveEvent(eventInfo)
  }

  // 古战场
  if (/\/teamraid\d+\/top\/content\/index/.test(url)) {
    if (!responseData.option)
      return

    const eventType = 'teamraid'
    const $ = load(decodeURIComponent(responseData.data))
    const progressInfo = $('.prt-progress-info')
    const gachaPoint = Number(progressInfo.find('em').eq(0).text())
    const [number, limit] = progressInfo.find('em').eq(1).text().split('/').map(Number)
    const honor = Number(progressInfo.find('em').eq(3).text().replace(/,/g, ''))
    const lottery = { number: Number.isNaN(number) ? 0 : number, limit: Number.isNaN(limit) ? 0 : limit }
    const isBattleShow = !!$('.prt-battle-show').length
    const log = {
      guild1: $('.prt-battle-show').find('.txt-guild-name').text(),
      guild2: $('.prt-battle-show').find('.txt-rival-name').text(),
      key: getJapanMMDD(),
      point: [
        Date.now(),
        Number($('.prt-battle-show').find('.txt-guild-point').text().replace(/,/g, '')),
        Number($('.prt-battle-show').find('.txt-rival-point').text().replace(/,/g, '')),
      ],
    }

    const firstPoint = [getJapan7AMTimestamp(), 0, 0]

    const reg = /teamraid(\d+)/
    const match = url.match(reg)
    const eventNo = match ? match[1] : undefined

    const eventInfo: EventInfo & { additional: TeamraidAdditional } = {
      type: eventType,
      isActive: true,
      mission: responseData.option.mission_beginner_list.map((m: any) => levelMission(m, m.level_details[m.level], m.is_daily_mission)),
      count: 0,
      updateTime: Date.now(),
      additional: {
        eventNo: Number(eventNo),
        drawnBox: 0,
        gachaPoint,
        lottery,
        honor,
        targetHonor: 0,
        hasSpReward: $('.cnt-enemy-reward-result').length > 0,
        log: { ...log, point: [] },
        record: {
          user: '',
          guild: '',
          log: $('#cnt-guild-record').toString(),
        },
      },
    }

    const index = eventList.value.findIndex(event => event.type === eventType)
    const eventLog = eventInfo.additional.log

    if (index === -1) {
      eventLog.point = [firstPoint, log.point]
      eventList.value.push(eventInfo)
    }
    else {
      const existingEvent = eventList.value[index] as EventInfo & { additional: TeamraidAdditional }
      const existingEventLog = existingEvent.additional?.log
      eventInfo.additional.drawnBox = existingEvent.additional?.drawnBox || 0
      eventInfo.additional.targetHonor = existingEvent.additional?.targetHonor || 0

      if (isBattleShow) {
        eventLog.point = existingEventLog?.key === log.key
          ? [...existingEventLog.point, log.point]
          : [firstPoint, log.point]
        eventLog.guild1 = log.guild1
        eventLog.guild2 = log.guild2
        eventLog.key = log.key
      }
      else {
        eventInfo.additional.log = { ...existingEventLog }
      }

      // 间隔小于一分钟的不记录
      if (eventLog.point.length > 1 && (eventLog.point.at(-1)![0] - eventLog.point.at(-2)![0]) < 60 * 1000) {
        eventLog.point.pop()
      }
      eventLog.point = eventLog.point.filter(p => !Number.isNaN(p[1]) && !Number.isNaN(p[2]))

      if (eventInfo.additional.eventNo === existingEvent.additional.eventNo) {
        eventInfo.additional.record.user = existingEvent.additional.record?.user ?? ''
        eventInfo.additional.record.guild = existingEvent.additional.record?.guild ?? ''
      }
      eventList.value[index] = eventInfo
    }
  }

  // 古战场战货（teamraid）和工会战战货（teamforce）共用面板
  const gacha = url.match(/\/(teamraid\d+|teamforce)\/gacha\/content\/index/)
  if (gacha) {
    const eventType = gacha[1] === 'teamforce' ? 'teamforce' : 'teamraid'
    const eventInfo = eventList.value.find(event => event.type === eventType)
    if (!eventInfo || !eventInfo.additional)
      return
    const $ = load(decodeURIComponent(responseData.data))
    const gachaInfo = $('.prt-gacha-infomation')
    if (!gachaInfo.length) {
      eventInfo.additional.drawnBox = 0
      return
    }
    const boxNum = Number((gachaInfo.data('box-num') as string).match(/\d+/)![0])
    const gachaPoint = Number(gachaInfo.find('.txt-current-point').text())

    eventInfo.additional.drawnBox = boxNum
    eventInfo.additional.gachaPoint = gachaPoint
  }

  // 古战场个排/团排结果
  if (/\/teamraid\d+\/ranking\/content\/(?:user|totalguild)/.test(url)) {
    const eventInfo = eventList.value.find(event => event.type === 'teamraid') as (EventInfo & { additional: TeamraidAdditional }) | undefined
    if (!eventInfo?.additional.record)
      return

    const $ = load(decodeURIComponent(responseData.data))
    if (url.includes('/ranking/content/user'))
      eventInfo.additional.record.user = $('.prt-my-ranking').toString()
    else
      eventInfo.additional.record.guild = $('.prt-my-ranking').toString()
  }

  // 工会战
  if (/\/teamforce\/top\/content\/index\/\d+/.test(url)) {
    if (!responseData.option)
      return

    const eventType = 'teamforce'

    const $ = load(decodeURIComponent(responseData.data))
    const remainDailyPlayLimit = Number($('.prt-strong-quest-remain').text())

    const eventInfo: EventInfo & { additional: TeamforceAdditional } = {
      type: eventType,
      isActive: true,
      mission: Object.values(responseData.option.mission_list).map((m: any) => levelMission(m, m.level_details[m.level], false)),
      count: remainDailyPlayLimit,
      updateTime: Date.now(),
      additional: {
        drawnBox: 0,
        gachaPoint: 0,
      },
    }

    const previous = eventList.value.find(event => event.type === eventType)?.additional
    eventInfo.additional.drawnBox = previous?.drawnBox || 0
    eventInfo.additional.gachaPoint = previous?.gachaPoint || 0
    saveEvent(eventInfo)
  }

  // 炼金活动
  if (url.includes('/frontier/alchemy/content/index')) {
    if (!responseData.option)
      return

    const eventType = 'alchemist'
    const eventInfo = {
      type: eventType,
      isActive: true,
      mission: responseData.option.event_mission_list.map((m: any) => levelMission(m, m.level_details[m.level], !!m.is_daily_mission)),
      count: Number(responseData.option.event_item.item_num),
      updateTime: Date.now(),
    }

    saveEvent(eventInfo)
  }

  // 神灭战
  if (url.includes('rest/godslayer/top/quest_list')) {
    const daily = (responseData.daily_mission ?? []).flatMap((m: any) => {
      const level = m.level_details.length === 1
        ? m.level_details[0]
        : m.level_details.find((detail: { level: number }) => detail.level === m.level)
      return level ? levelMission(m, level, true) : []
    })
    const bosses = responseData.boss_quest_mission.map((m: any) => ({
      reward: m.item_message,
      desc: m.quest_name,
      number: Number(m.is_clear.map((b: boolean) => b ? '1' : '0').join('')),
      limit: m.is_clear.length,
      isAllComplete: m.is_clear.every((b: boolean) => b),
      isDailyMission: false,
    }))
    saveEvent({
      type: 'godslayer',
      isActive: true,
      mission: [...daily, ...bosses],
      count: Number(responseData.memorial_info.memorial_level),
      updateTime: Date.now(),
    })
  }

  // 四象降临
  if (url.includes('/advent/top/content/newindex')) {
    const eventType = 'advent'
    const $ = load(decodeURIComponent(responseData.data))
    const [point] = $('.prt-point').text().replace(/,/g, '').split('/').map(Number)

    const missionList = dailyMissions($, 'advent')

    const defeatSort = [
      { id: '4', label: '朱雀討伐章', key: 'platinum' },
      { id: '1', label: '玄武討伐章', key: 'copper' },
      { id: '3', label: '白虎討伐章', key: 'gold' },
      { id: '2', label: '青龙討伐章', key: 'silver' },
      { id: '5', label: '瑞神討伐章', key: 'diamond' },
    ]
    const defeatReward: { id: string, label: string, key: string, value: number }[] = []
    $('.prt-boss-tab .btn-boss-tab').each((i, el) => {
      const defeatInfo = defeatSort[i]
      defeatReward.push({ ...defeatInfo, value: Number($(el).text().replace(/\D+/g, '')) })
    })

    const eventInfo: EventInfo & { additional: AdventAdditional } = {
      type: eventType,
      isActive: true,
      mission: missionList,
      count: point,
      updateTime: Date.now(),
      additional: {
        defeatReward,
      },
    }

    saveEvent(eventInfo)
  }

  // 转世外传
  if (url.includes('/interlude/top/content/index')) {
    if (!responseData.option)
      return

    const eventType = 'interlude'

    const dailyList: Mission[] = []
    const daily_popup = responseData.option.daily_popup
    for (const mission of daily_popup) {
      dailyList.push({
        reward: mission.reward_name,
        desc: mission.description,
        number: mission.progress.current,
        limit: mission.progress.max,
        isAllComplete: mission.progress.current >= mission.progress.max,
        isDailyMission: true,
      })
    }

    const missionList: Mission[] = []
    const missionInfo = responseData.option.current_progress.missions_cleared
    const sort = { 1: 'C级任务', 2: 'B级任务', 3: 'A级任务', 4: 'S级任务' }
    for (const [key, label] of Object.entries(sort)) {
      const mission = missionInfo[key]
      missionList.push({
        reward: '',
        desc: label,
        number: mission.current,
        limit: mission.max,
        isAllComplete: mission.current >= mission.max,
        isDailyMission: false,
      })
    }

    const eventInfo = {
      type: eventType,
      isActive: true,
      mission: missionList,
      count: Number(responseData.option.current_progress.sephira_token_balance),
      updateTime: Date.now(),
      additional: {
        dailyList,
      },
    }

    if (!dailyList.length)
      eventInfo.additional.dailyList = eventList.value.find(event => event.type === eventType)?.additional?.dailyList || []
    saveEvent(eventInfo)
  }

  // 转世外传任务
  if (url.includes('/rest/interlude/mission/mission_list')) {
    const eventType = 'interlude'
    const eventInfo = eventList.value.find(event => event.type === eventType)
    if (!eventInfo)
      return

    const list = responseData.list.filter((m: any) => !m.mission_rank)

    for (const mission of list) {
      const hitMission = eventInfo.additional!.dailyList.find((m: Mission) => m.desc === mission.description)
      if (hitMission) {
        hitMission.number = mission.progress.current
        hitMission.limit = mission.progress.max
        hitMission.isAllComplete = mission.progress.current >= mission.progress.max
      }
      else {
        eventInfo.additional!.dailyList.unshift({
          reward: mission.reward_name,
          desc: mission.description,
          number: mission.progress.current,
          limit: mission.progress.max,
          isAllComplete: mission.progress.current >= mission.progress.max,
          isDailyMission: true,
        })
      }
    }
  }

  // 剧情活动（biography）与剧情复刻（solotreasure）
  const story = url.match(/\/(biography|solotreasure)\d+\/top\/content\/newindex/)
  if (story) {
    if (!responseData.option)
      return

    const eventType = story[1]
    const $ = load(decodeURIComponent(responseData.data))
    const missionList = dailyMissions($, 'story')

    const articleInfo = Object.values(responseData.option.status.article_item).reduce((obj: Record<string, number>, item: any) => {
      obj[`${item.item_kind}_${item.id}`] = Number(item.possessed)
      return obj
    }, {} as Record<string, number>)

    const eventInfo = {
      type: eventType,
      isActive: true,
      mission: missionList,
      count: 0,
      updateTime: Date.now(),
      additional: articleInfo,
    }

    saveEvent(eventInfo)
  }

  // 十天众战记
  if (url.includes('/terra/content/index')) {
    if (!responseData.option)
      return

    const eventType = 'terra'
    const map_info = responseData.option.map_info

    const eventInfo = {
      type: eventType,
      isActive: true,
      mission: [
        ...responseData.option.daily_mission_list.map((m: any) => levelMission(m, m.level_details.find((d: any) => d.level === m.level), true)),
        ...responseData.option.mission_list.map((m: any) => levelMission(m, m.level_details.find((d: any) => d.level === m.level), false)),
      ],
      count: map_info.current_walk_point,
      updateTime: Date.now(),
      additional: {
        current_loop_num: map_info.current_loop_num,
        remain_square_num_to_goal: map_info.remain_square_num_to_goal,
      },
    }

    saveEvent(eventInfo)
  }
}

// 获取日本时区的MM-DD
function getJapanMMDD(): string {
  const now = new Date()
  const utcTimestamp = now.getTime() + now.getTimezoneOffset() * 60 * 1000
  const japanTimestamp = utcTimestamp + 9 * 60 * 60 * 1000
  const japanDate = new Date(japanTimestamp)
  const month = String(japanDate.getMonth() + 1).padStart(2, '0')
  const date = String(japanDate.getDate()).padStart(2, '0')
  return `${month}-${date}`
}

function getJapan7AMTimestamp(): number {
  const localDate = new Date()
  const year = localDate.getFullYear()
  const month = localDate.getMonth()
  const day = localDate.getDate()
  const japan7AM = new Date(Date.UTC(year, month, day, 7 - 9, 0, 0, 0))
  return japan7AM.getTime()
}
