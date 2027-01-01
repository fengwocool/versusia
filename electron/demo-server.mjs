import http from 'node:http'
import { WebSocketServer } from 'ws'

const USER_ID = '123456789'
const BOSS_NAME = 'ルシファー・デモ'
const BOSS_HP_MAX = 180000000
let bossHp = 150000000
let turn = 1
let timer = 1800

function json(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function html(res, body) {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function wsFrame(event, data) {
  return `42${JSON.stringify([event, data])}`
}

function profileHtml() {
  return [
    '<div class="profile">',
    '<div class="txt-user-name">星見の船長</div>',
    '<div class="prt-change-sex"><div class="btn-change-sex type-1"></div></div>',
    '<div class="img-pc" data-image-name="npc_3040001000_01"></div>',
    '<div id="tpl-summon" style="display:none"><div id="js-fix-summon00-name">デモ召喚石</div></div>',
    '</div>',
  ].join('')
}

function demoDeck() {
  const weapons = new Array(14)
  const weaponDefs = [
    [1040001000, 1, '150', 'メイン武器奥義'],
    [1040002000, 3, '150', '武器スキル A'],
    [1040003000, 1, '100', '武器スキル B'],
    [1040004000, 6, '100', '武器スキル C'],
    [1040005000, 1, '100', '武器スキル D'],
    [1040006000, 3, '100', '武器スキル E'],
  ]
  weaponDefs.forEach(([id, seriesId, level, desc], idx) => {
    weapons[idx + 1] = {
      master: { id, series_id: seriesId, attribute: 6 },
      param: {
        image_id: `${id}_01`,
        level,
        arousal: { form: idx === 0 ? 1 : 0 },
        odiant: { is_odiant_weapon: false },
        augment_skill_icon_image: [],
      },
      skill1: { description: desc, image: `demo_skill_${idx + 1}` },
      skill2: idx === 0 ? { description: 'メイン武器第二スキル', image: 'demo_skill_second' } : null,
    }
  })
  const makeSummon = id => ({
    master: { id, rarity: 4 },
    param: { id, image_id: `${id}_01` },
  })
  const summons = new Array(6)
  for (let i = 1; i <= 5; i += 1)
    summons[i] = makeSummon(2040001000 + i)
  const subSummons = new Array(3)
  subSummons[1] = makeSummon(2040002001)
  subSummons[2] = makeSummon(2040002002)
  const npc = {}
  const npcDefs = [
    { id: 3040001000, image: '3040001000_01', attr: 6, style: 1, arousal: 2 },
    { id: 3040002000, image: '3040002000_01', attr: 6, style: 3, arousal: 1 },
    { id: 3040003000, image: '3040003000_01', attr: 6, style: 1, arousal: 3 },
    { id: 3040004000, image: '3040004000_01', attr: 6, style: 2, arousal: 2 },
  ]
  npcDefs.forEach((item, index) => {
    npc[index + 1] = {
      param: {
        id: item.id,
        image_id_3: item.image,
        has_npcaugment_constant: false,
        style: item.style,
        npc_arousal_form: item.arousal,
      },
      master: { attribute: item.attr },
    }
  })
  return {
    priority: '3050011',
    pc: {
      weapons,
      summons,
      sub_summons: subSummons,
      quick_user_summon_id: 2040001001,
      job: { master: { id: 140301 }, param: { image: 'leader_3040001000_01' } },
      param: { image: 'leader_3040001000_01' },
      familiar_id: null,
      set_action: [{ set_action_id: 'demo_action_1', name: 'デモ奥義' }],
      after_damage_info: {},
      damage_info: {
        assumed_normal_damage: 1250000,
        assumed_advantage_damage: 1600000,
        effect_value_info: [
          { icon_img: 'demo_effect_1', is_max: false, value: 30 },
          { icon_img: 'demo_effect_2', is_max: true, value: 15 },
          { icon_img: 'demo_effect_3', is_max: false, value: 10 },
        ],
        weapon_skill_enhance_param: {
          weapon_skill_enhance: 250,
          weapon_skill_enhance_magna: 180,
          weapon_skill_enhance_evil: 100,
        },
      },
    },
    npc,
  }
}

function artifactSkill(baseSkillId, level, quality, effectValue, maxQuality = 5) {
  return {
    skill_id: baseSkillId * 10,
    level,
    skill_quality: quality,
    is_max_quality: quality >= maxQuality,
    effect_value: effectValue,
  }
}

function demoArtifacts() {
  return [
    {
      id: 9001, artifact_id: '3010001000', attribute: 6, kind: 1,
      is_locked: true, is_unnecessary: false, is_quirk: false,
      equip_npc_info: { image: '3040001000_01' },
      skill1_info: artifactSkill(3002, 5, 5, 25),
      skill2_info: artifactSkill(3015, 5, 5, 20),
      skill3_info: artifactSkill(5020, 4, 4, 15),
      skill4_info: artifactSkill(3031, 5, 1, 10, 1),
    },
    {
      id: 9002, artifact_id: '3010002000', attribute: 1, kind: 2,
      is_locked: false, is_unnecessary: false, is_quirk: false,
      equip_npc_info: { image: '3040002000_01' },
      skill1_info: artifactSkill(1001, 4, 4, 18),
      skill2_info: artifactSkill(3014, 4, 4, 15),
      skill3_info: artifactSkill(5002, 4, 4, 12),
      skill4_info: artifactSkill(3031, 4, 1, 10, 1),
    },
    {
      id: 9003, artifact_id: '3010003000', attribute: 2, kind: 3,
      is_locked: false, is_unnecessary: false, is_quirk: false,
      equip_npc_info: null,
      skill1_info: artifactSkill(2001, 3, 3, 12),
      skill2_info: artifactSkill(3013, 5, 5, 20),
      skill3_info: artifactSkill(5026, 3, 3, 8),
      skill4_info: artifactSkill(3031, 4, 1, 10, 1),
    },
    {
      id: 9004, artifact_id: '3010004000', attribute: 6, kind: 1,
      is_locked: false, is_unnecessary: false, is_quirk: false,
      equip_npc_info: { image: '3040003000_01' },
      skill1_info: artifactSkill(3003, 5, 5, 22),
      skill2_info: artifactSkill(3017, 4, 4, 16),
      skill3_info: artifactSkill(5005, 4, 4, 14),
      skill4_info: artifactSkill(3031, 4, 1, 10, 1),
    },
    {
      id: 9005, artifact_id: '3010005000', attribute: 3, kind: 4,
      is_locked: false, is_unnecessary: false, is_quirk: false,
      equip_npc_info: null,
      skill1_info: artifactSkill(3007, 1, 1, 5),
      skill2_info: artifactSkill(3021, 1, 1, 5),
      skill3_info: artifactSkill(5024, 1, 1, 2),
      skill4_info: artifactSkill(3031, 1, 1, 1, 1),
    },
    {
      id: 9006, artifact_id: '3010006000', attribute: 4, kind: 1,
      is_locked: false, is_unnecessary: true, is_quirk: false,
      equip_npc_info: null,
      skill1_info: artifactSkill(3008, 2, 2, 8),
      skill2_info: artifactSkill(3018, 2, 2, 10),
      skill3_info: artifactSkill(5003, 2, 2, 6),
      skill4_info: artifactSkill(3031, 2, 1, 10, 1),
    },
    {
      id: 9007, artifact_id: '3010007000', attribute: 5, kind: 3,
      is_locked: true, is_unnecessary: false, is_quirk: false,
      equip_npc_info: { image: '3040004000_01' },
      skill1_info: artifactSkill(3010, 5, 5, 24),
      skill2_info: artifactSkill(3019, 5, 5, 25),
      skill3_info: artifactSkill(5014, 5, 5, 12),
      skill4_info: artifactSkill(3031, 5, 1, 10, 1),
    },
    {
      id: 9008, artifact_id: '3010008000', attribute: 6, kind: 2,
      is_locked: false, is_unnecessary: false, is_quirk: true,
      equip_npc_info: null,
      skill1_info: artifactSkill(1001, 1, 1, 1),
      skill2_info: artifactSkill(2001, 1, 1, 1),
      skill3_info: artifactSkill(3001, 1, 1, 1),
      skill4_info: artifactSkill(3031, 1, 1, 1, 1),
    },
  ]
}

function demoArtifactUsage() {
  return {
    image: '3040001000_01',
    filter_group_list: [
      {},
      { 1: { filter_id: 1 }, 2: { filter_id: 4 } },
      { 1: { filter_id: 15 } },
      { 1: { filter_id: 33 } },
    ],
  }
}

function demoRatio(kind) {
  if (kind === 1) {
    return {
      appear: [
        { category: 0, rarity: 4, item: [{ reward_id: '1040001000', drop_rate: '3.000', incidence: true }, { reward_id: '1040002000', drop_rate: '1.500' }] },
        { category: 2, rarity: 4, item: [{ reward_id: '2040001000', drop_rate: '1.500' }] },
        { category: 0, rarity: 3, item: [{ reward_id: '1040003000', drop_rate: '7.500' }] },
        { category: 2, rarity: 3, item: [{ reward_id: '2040002000', drop_rate: '7.500' }] },
        { category: 0, rarity: 2, item: [{ reward_id: '1040004000', drop_rate: '39.500' }, { reward_id: '1040005000', drop_rate: '39.500' }] },
      ],
    }
  }
  return {
    appear: [
      { category: 0, rarity: 4, item: [{ reward_id: '1040001000', drop_rate: '3.000', incidence: true }, { reward_id: '1040002000', drop_rate: '1.500' }] },
      { category: 2, rarity: 4, item: [{ reward_id: '2040001000', drop_rate: '1.500' }] },
      { category: 0, rarity: 3, item: [{ reward_id: '1040003000', drop_rate: '23.500' }] },
      { category: 2, rarity: 3, item: [{ reward_id: '2040002000', drop_rate: '23.500' }] },
      { category: 0, rarity: 3, item: [{ reward_id: '1040006000', drop_rate: '23.500' }] },
      { category: 2, rarity: 3, item: [{ reward_id: '2040003000', drop_rate: '23.500' }] },
    ],
  }
}

function demoGachaResult() {
  return {
    random_key: 'demo',
    ceiling: { start: '2026-12-28 12:00:00', end: '2027-01-04 11:59:59', use_count: 1 },
    result: [
      { reward_rare_val: '4', reward_id: '1040001000', reward_type: 'weapon', is_new: true },
      { reward_rare_val: '3', reward_id: '1040003000', reward_type: 'weapon', is_new: false },
      { reward_rare_val: '3', reward_id: '2040002000', reward_type: 'summon', is_new: false },
      { reward_rare_val: '2', reward_id: '1040004000', reward_type: 'weapon', is_new: false },
      { reward_rare_val: '2', reward_id: '1040005000', reward_type: 'weapon', is_new: false },
      { reward_rare_val: '2', reward_id: '1040004000', reward_type: 'weapon', is_new: false },
      { reward_rare_val: '2', reward_id: '1040005000', reward_type: 'weapon', is_new: false },
      { reward_rare_val: '2', reward_id: '1040004000', reward_type: 'weapon', is_new: false },
      { reward_rare_val: '4', reward_id: '2040001000', reward_type: 'summon', is_new: false },
      { reward_rare_val: '3', reward_id: '1040006000', reward_type: 'weapon', is_new: false },
    ],
  }
}

function demoWeapon(masterId, isOdiant, skillId, depth, skillImage) {
  return {
    master: { id: masterId },
    param: {
      odiant: { is_odiant_weapon: isOdiant },
      augment_skill_info: isOdiant && skillId ? { 1: [{ skill_id: skillId, depth }] } : {},
      augment_image: [skillImage || ''],
    },
  }
}

function demoWeapons() {
  return [
    demoWeapon(1040001000, true, 5001, 1, 'augment_5001'),
    demoWeapon(1040001000, true, 5001, 2, 'augment_5001'),
    demoWeapon(1040002000, true, 5002, 1, 'augment_5002'),
    demoWeapon(1040003000, true, 5003, 2, 'augment_5003'),
    demoWeapon(1040001000, true, 5001, 3, 'augment_5001'),
    demoWeapon(1040004000, false, null, 0, ''),
    demoWeapon(1040002000, true, 5004, 1, 'augment_5004'),
    demoWeapon(1040003000, true, 5002, 2, 'augment_5002'),
    demoWeapon(1040005000, false, null, 0, ''),
    demoWeapon(1040001000, true, 5001, 1, 'augment_5001'),
    demoWeapon(1040002000, true, 5004, 3, 'augment_5004'),
    demoWeapon(1040005000, false, null, 0, ''),
  ]
}

function demoDungeonContent() {
  return {
    option: {
      dungeon: {
        total_turn: 3,
        map_id: 7,
        difficulty: 3,
        current_node_id: 4,
        miasma_info: null,
        node_list: [
          { node_id: 1, node_type: 0, position_x: 280, position_y: 900, adjacent_node_ids: [2, 3], special_incident_id: 0, is_shrinking: false, is_visited: true },
          { node_id: 2, node_type: 2, position_x: 560, position_y: 740, adjacent_node_ids: [1, 4, 5], special_incident_id: 0, is_shrinking: false, is_visited: true },
          { node_id: 3, node_type: 5, position_x: 560, position_y: 1060, adjacent_node_ids: [1, 6], special_incident_id: 0, is_shrinking: false, is_visited: false },
          { node_id: 4, node_type: 6, position_x: 840, position_y: 620, adjacent_node_ids: [2, 7, 8], special_incident_id: 0, is_shrinking: false, is_visited: true },
          { node_id: 5, node_type: 8, position_x: 840, position_y: 880, adjacent_node_ids: [2, 9], special_incident_id: 0, is_shrinking: false, is_visited: false },
          { node_id: 6, node_type: 2, position_x: 840, position_y: 1120, adjacent_node_ids: [3, 9], special_incident_id: 0, is_shrinking: false, is_visited: false },
          { node_id: 7, node_type: 3, position_x: 1140, position_y: 540, adjacent_node_ids: [4, 10], special_incident_id: 0, is_shrinking: false, is_visited: false },
          { node_id: 8, node_type: 7, position_x: 1160, position_y: 760, adjacent_node_ids: [4, 10], special_incident_id: 0, is_shrinking: false, is_visited: false },
          { node_id: 9, node_type: 5, position_x: 1160, position_y: 1040, adjacent_node_ids: [5, 6, 11], special_incident_id: 0, is_shrinking: false, is_visited: false },
          { node_id: 10, node_type: 1, position_x: 1460, position_y: 700, adjacent_node_ids: [7, 8, 11], special_incident_id: 0, is_shrinking: false, is_visited: false },
          { node_id: 11, node_type: 6, position_x: 1460, position_y: 1040, adjacent_node_ids: [9, 10], special_incident_id: 0, is_shrinking: false, is_visited: false },
        ],
      },
    },
  }
}

function demoDungeonParty() {
  return [
    { user_npc_id: 3040000000, attribute: 6, image_id: '3040001000_01', max_hp: 32000, hp: 32000 },
    { user_npc_id: 3040001000, attribute: 6, image_id: '3040001000_01', max_hp: 25000, hp: 21500 },
    { user_npc_id: 3040002000, attribute: 6, image_id: '3040002000_01', max_hp: 22000, hp: 17800 },
    { user_npc_id: 3040003000, attribute: 6, image_id: '3040003000_01', max_hp: 24000, hp: 24000 },
  ]
}

function demoDungeonStatuses() {
  return [
    { status_id: 60, rarity: 1, name: '全种族', num: 1 },
    { status_id: 59, rarity: 1, name: '全得意', num: 1 },
    { status_id: 31, rarity: 2, name: '弱点攻击', num: 2 },
    { status_id: 42, rarity: 3, name: '不死身', num: 1 },
    { status_id: 901, rarity: 99, name: '诅咒：无法回复', num: 1 },
  ]
}

function demoResult() {
  return {
    option: {
      result_data: {
        rewards: {
          reward_list: {
            1: {
              item_20004: { type: 'item', id: '20004', thumbnail_img: '20004', count: 2 },
              item_10_215: { type: 'item', id: '10_215', thumbnail_img: '10_215', count: 1 },
            },
          },
          auto_decompose_summon_list: {},
          auto_decompose_weapon_list: {},
          auto_recycling_summon_list: {},
          auto_recycling_weapon_list: {},
          artifact_list: [],
        },
        appearance: { is_quest: true, is_retry: false },
        advent_info: {},
        replicard: {},
        event: {},
        quest_type: 0,
      },
    },
    display_list: null,
  }
}

function demoPage() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<title>Granblue Fantasy · Demo</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body {
    font-family: 'Microsoft YaHei UI', 'Segoe UI', sans-serif;
    color: #edf3fc;
    background:
      radial-gradient(circle at 50% 12%, rgba(86, 154, 255, .28), transparent 34%),
      radial-gradient(circle at 20% 48%, rgba(255, 191, 104, .12), transparent 28%),
      linear-gradient(180deg, #0b1628 0%, #0d1b2f 38%, #08101c 100%);
    min-height: 100vh;
    padding: 18px 14px 26px;
    overflow-x: hidden;
  }
  .sky { position: fixed; inset: 0; pointer-events: none; opacity: .55;
    background-image: radial-gradient(1px 1px at 12% 18%, #fff, transparent), radial-gradient(1px 1px at 72% 12%, #cfe4ff, transparent), radial-gradient(1.5px 1.5px at 36% 30%, #fff, transparent), radial-gradient(1px 1px at 84% 36%, #fff, transparent), radial-gradient(1px 1px at 22% 62%, #bcd7ff, transparent), radial-gradient(1px 1px at 64% 52%, #fff, transparent);
  }
  .wrap { position: relative; max-width: 520px; margin: 0 auto; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 18px; }
  .logo { display: flex; align-items: center; gap: 8px; }
  .crest { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; color: #1a1305; font-weight: 800; background: linear-gradient(145deg, #f8e3af, #c48d3f); box-shadow: 0 6px 20px rgba(240, 197, 107, .25); }
  .logo strong { font-size: 14px; letter-spacing: .02em; display: block; }
  .logo span { display: block; font-size: 9px; color: #9cb3d3; letter-spacing: .14em; margin-top: 2px; }
  .demo-tag { font-size: 9px; font-weight: 700; letter-spacing: .08em; color: #8fe6da; border: 1px solid rgba(95, 214, 200, .28); background: rgba(95, 214, 200, .09); padding: 4px 7px; border-radius: 6px; }
  .scene { position: relative; border-radius: 18px; overflow: hidden; border: 1px solid rgba(180, 214, 255, .16); background: linear-gradient(180deg, #173356 0%, #1c3d66 40%, #10233d 100%); min-height: 228px; padding: 16px; box-shadow: 0 18px 40px rgba(0,0,0,.35); }
  .scene::before { content: ''; position: absolute; width: 210px; height: 210px; border-radius: 50%; right: -50px; top: -60px; background: radial-gradient(circle, rgba(255, 221, 165, .5), rgba(255, 195, 110, .14) 48%, transparent 70%); }
  .scene::after { content: ''; position: absolute; left: -20%; right: -20%; bottom: -90px; height: 190px; border-radius: 50%; background: radial-gradient(ellipse at 50% 20%, rgba(107, 174, 255, .26), transparent 65%); }
  .scene-top { position: relative; z-index: 1; display: flex; justify-content: space-between; align-items: center; }
  .scene-label { font-size: 9px; letter-spacing: .16em; color: #a9c5ea; }
  .hp-tag { font-size: 10px; color: #ffd8c0; background: rgba(255, 107, 107, .16); border: 1px solid rgba(255, 107, 107, .22); padding: 3px 7px; border-radius: 6px; }
  .boss-art { position: relative; z-index: 1; height: 128px; display: flex; align-items: center; justify-content: center; }
  .boss-orb { width: 104px; height: 104px; border-radius: 50%; background: radial-gradient(circle at 38% 32%, #fff3d4, #ffb260 26%, #d35d6b 52%, #4d2a63 78%, #1c1330 100%); box-shadow: 0 0 46px rgba(255, 165, 98, .5), inset -12px -16px 28px rgba(20, 8, 30, .45); position: relative; }
  .boss-orb::before { content: ''; position: absolute; inset: 16px; border-radius: 50%; border: 1px dashed rgba(255, 240, 200, .45); }
  .boss-orb::after { content: ''; position: absolute; inset: 34px; border-radius: 50%; background: radial-gradient(circle, #fff7e4, #ffc875 55%, transparent 72%); filter: blur(1px); }
  .boss-name { position: relative; z-index: 1; text-align: center; margin-top: 2px; }
  .boss-name strong { display: block; font-size: 16px; letter-spacing: .04em; text-shadow: 0 2px 10px rgba(0,0,0,.45); }
  .boss-name span { display: block; font-size: 10px; color: #b5c9e4; margin-top: 4px; }
  .quick-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 12px 0; }
  .qstat { border-radius: 11px; padding: 10px 9px; background: rgba(255, 255, 255, .035); border: 1px solid rgba(255, 255, 255, .07); text-align: center; }
  .qstat span { display: block; font-size: 9px; color: #92a9c7; margin-bottom: 4px; }
  .qstat strong { font-size: 14px; font-variant-numeric: tabular-nums; }
  .panel { border-radius: 14px; border: 1px solid rgba(255,255,255,.075); background: rgba(10, 20, 36, .66); padding: 13px; }
  .panel-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 9px; }
  .panel-head strong { font-size: 12px; }
  .panel-head span { font-size: 9px; color: #8fa7c6; }
  .log { display: flex; flex-direction: column; gap: 7px; }
  .log-item { display: flex; align-items: center; gap: 8px; font-size: 10.5px; color: #c3d4ec; padding: 6px 8px; border-radius: 8px; background: rgba(255,255,255,.028); }
  .log-dot { width: 5px; height: 5px; border-radius: 50%; background: #5fd6c8; box-shadow: 0 0 6px rgba(95,214,200,.7); flex: none; }
  .log-time { margin-left: auto; font-size: 9px; color: #6f84a2; font-variant-numeric: tabular-nums; }
  .foot { text-align: center; font-size: 9px; color: #6f84a2; margin-top: 14px; line-height: 1.6; }
</style>
</head>
<body>
<div class="sky"></div>
<div class="wrap">
  <div class="top">
    <div class="logo"><div class="crest">G</div><div><strong>Granblue Fantasy</strong><span>DESKTOP DEMO VIEW</span></div></div>
    <div class="demo-tag">DEMO</div>
  </div>
  <div class="scene">
    <div class="scene-top"><span class="scene-label">RAID BATTLE · DEMO</span><span class="hp-tag" id="hpTag">HP 150,000,000</span></div>
    <div class="boss-art"><div class="boss-orb"></div></div>
    <div class="boss-name"><strong>${BOSS_NAME}</strong><span>模拟副本 · 用于验证桌面端采集链路</span></div>
  </div>
  <div class="quick-stats">
    <div class="qstat"><span>回合</span><strong id="turnVal">1</strong></div>
    <div class="qstat"><span>剩余时间</span><strong id="timerVal">1800s</strong></div>
    <div class="qstat"><span>采集状态</span><strong style="color:#8fe6b0">运行中</strong></div>
  </div>
  <div class="panel">
    <div class="panel-head"><strong>模拟请求日志</strong><span>对应桌面端「调试」页</span></div>
    <div class="log" id="log"></div>
  </div>
  <div class="foot">这是本地模拟游戏页面，不会连接真实游戏服务器。<br/>由 Electron 的 WebContentsView 加载，并通过 CDP 被主进程采集。</div>
</div>
<script>
  const uid = '${USER_ID}'
  const logEl = document.getElementById('log')
  function addLog(text) {
    const item = document.createElement('div')
    item.className = 'log-item'
    const dot = document.createElement('span'); dot.className = 'log-dot'
    const label = document.createElement('span'); label.textContent = text
    const time = document.createElement('span'); time.className = 'log-time'; time.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    item.append(dot, label, time)
    logEl.prepend(item)
    while (logEl.children.length > 7) logEl.lastElementChild.remove()
  }
  async function getJson(url, options) {
    const response = await fetch(url, options)
    if (!response.ok) throw new Error('HTTP ' + response.status)
    return response.json()
  }
  async function boot() {
    try {
      await getJson('/profile/content/index/' + uid + '?uid=' + uid)
      addLog('读取玩家资料 /profile/content/index')
      await new Promise(r => setTimeout(r, 450))
      const gacha = await getJson('/gacha/list?uid=' + uid)
      addLog('读取抽卡资源 /gacha/list · ' + gacha.stone_num + ' 宝晶石')
      await new Promise(r => setTimeout(r, 120))
      await Promise.all([
        getJson('/gacha/provision_ratio/legend/2/1?uid=' + uid),
        getJson('/gacha/provision_ratio/legend/2/2?uid=' + uid),
        getJson('/gacha/result//legend?uid=' + uid),
      ])
      addLog('读取卡池概率与抽卡记录')
      await new Promise(r => setTimeout(r, 450))
      await getJson('/party/deck/1?uid=' + uid)
      addLog('读取当前编成 /party/deck/1')
      await getJson('/quest/quest_data?uid=' + uid, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quest_id: '305001' }),
      })
      await getJson('/quest/create_quest?uid=' + uid, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quest_id: '305001', deck_id: '3050011' }),
      })
      addLog('创建模拟副本 /quest/create_quest')
      await Promise.all([
        getJson('/vyrnsampo/content/area_index?uid=' + uid),
        getJson('/rest/quest/skip_quest_list?uid=' + uid),
        getJson('/frontier/alchemy/content/index?uid=' + uid),
        getJson('/rest/quest/assist_list/0?uid=' + uid),
        getJson('/rest/artifact/list?uid=' + uid),
        getJson('/rest/artifact/npc_artifact_skill_usage_analytics/1?uid=' + uid),
        getJson('/weapon/container_list/0?uid=' + uid),
      ])
      addLog('读取活动、探险队、扫荡、参战、神器与禁祸信息')
      await getJson('/rest/arcarum3/start_dungeon?uid=' + uid)
      await new Promise(r => setTimeout(r, 80))
      await Promise.all([
        getJson('/arcarum3/dungeon/content/index?uid=' + uid),
        getJson('/rest/arcarum3/dungeon/party_status?uid=' + uid),
        getJson('/rest/arcarum3/dungeon/spacebook_status_list?uid=' + uid),
      ])
      addLog('读取肉鸽探索信息')
      await new Promise(r => setTimeout(r, 180))
      await getJson('/rest/raid/start.json?uid=' + uid)
      addLog('进入模拟战斗 /rest/raid/start.json')
      let attackCount = 0
      setInterval(async () => {
        try {
          const result = await getJson('/rest/raid/normal_attack_result.json?uid=' + uid, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ raid_id: 900001, uid }),
          })
          document.getElementById('turnVal').textContent = result.status.turn
          document.getElementById('timerVal').textContent = result.status.timer + 's'
          addLog('普通攻击结算 · 回合 ' + result.status.turn)
          attackCount += 1
          if (attackCount === 1) {
            await getJson('/result/content/index/900001?uid=' + uid)
            addLog('战斗结算 · 获得 2 个道具')
          }
        } catch (error) {
          addLog('攻击请求失败：' + error.message)
        }
      }, 6000)
    } catch (error) {
      addLog('演示请求失败：' + error.message)
    }
  }
  const ws = new WebSocket('ws://' + location.host + '/ws')
  ws.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data.slice(2))
      if (payload[0] === 'bossUpdate') {
        const hp = Number(payload[1].bossUpdate.param.boss1_hp)
        document.getElementById('hpTag').textContent = 'HP ' + hp.toLocaleString('en-US')
        addLog('WebSocket bossUpdate · ' + hp.toLocaleString('en-US'))
      } else if (payload[0] === 'chatAdd') {
        addLog('WebSocket chatAdd · ' + payload[1].chatAdd.nickname)
      } else if (payload[0] === 'memberJoin') {
        addLog('WebSocket memberJoin · ' + payload[1].memberJoin.member.nickname)
      }
    } catch {}
  }
  setTimeout(boot, 300)
</script>
</body>
</html>`
}

export function createDemoServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const path = url.pathname

    if (req.method === 'GET' && path === '/') {
      return html(res, demoPage())
    }
    if (req.method === 'GET' && path.startsWith(`/profile/content/index/${USER_ID}`)) {
      return json(res, 200, { data: encodeURIComponent(profileHtml()) })
    }
    if (req.method === 'GET' && path === '/gacha/list') {
      return json(res, 200, {
        stone_num: 128450,
        legend: {
          random_key: 'demo',
          lineup: [
            {
              id: '1',
              class_name: 'prt-title-legend',
              text_btn_image: 'text_legend',
              service_start: '2026-12-28 12:00:00',
              service_end: '2027-01-04 11:59:59',
              legend_gacha_ticket_list: [{ ticket_id: 20011, ticket_num: 3 }],
            },
            {
              id: '2',
              class_name: 'prt-title-legend10',
              text_btn_image: 'text_legend10',
              service_start: '2026-12-28 12:00:00',
              service_end: '2027-01-04 11:59:59',
              legend_gacha_ticket_list: [{ ticket_id: 20010, ticket_num: 5 }],
            },
          ],
        },
      })
    }
    if (req.method === 'GET' && (path.startsWith('/weapon/container_list/') || path.startsWith('/weapon/list/'))) {
      return json(res, 200, { list: demoWeapons() })
    }
    if (req.method === 'GET' && path === '/demo.user.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
      return res.end([
        '// ==UserScript==',
        '// @name URL 下载测试脚本',
        '// @version 1.2.3',
        '// @description 用于验证通过 URL 下载并导入用户脚本',
        '// @match *://*/*',
        '// @grant GM_addStyle',
        '// @run-at document-end',
        '// ==/UserScript==',
        'GM_addStyle(\'#tarou-downloaded-userscript { display: none; }\');',
      ].join('\n'))
    }
    if (req.method === 'GET' && path === '/rest/arcarum3/start_dungeon') {
      return json(res, 200, { ok: true })
    }
    if (req.method === 'GET' && path === '/arcarum3/dungeon/content/index') {
      return json(res, 200, demoDungeonContent())
    }
    if (req.method === 'GET' && path === '/rest/arcarum3/dungeon/party_status') {
      return json(res, 200, { party: demoDungeonParty() })
    }
    if (req.method === 'GET' && path === '/rest/arcarum3/dungeon/spacebook_status_list') {
      return json(res, 200, { status_list: demoDungeonStatuses() })
    }
    if (req.method === 'GET' && /^\/gacha\/provision_ratio\/legend\/2\/(1|2)$/.test(path)) {
      const kind = Number(path.split('/').at(-1))
      return json(res, 200, demoRatio(kind))
    }
    if (req.method === 'GET' && (path === '/gacha/result//legend' || path === '/gacha/result/legend')) {
      return json(res, 200, demoGachaResult())
    }
    if (req.method === 'GET' && path.startsWith('/party/deck')) {
      return json(res, 200, {
        deck: demoDeck(),
        display_list: {
          item_20004: { image: '20004', number: 12, registration_number: 50 },
          item_10_215: { image: '10_215', number: 3, registration_number: 10 },
        },
      })
    }
    if (req.method === 'GET' && path === '/vyrnsampo/content/area_index') {
      return json(res, 200, {
        option: {
          progress_sampo_info: {
            area_name: 'デモ島',
            route_id: 2,
            remain_time: 3600,
            captain_info: {
              max_stamina: 100,
              current_stamina: 62,
              recovery_remain_time: 900,
              adventure_level: 8,
            },
            is_finished: false,
          },
        },
      })
    }
    if (req.method === 'GET' && path === '/rest/quest/skip_quest_list') {
      return json(res, 200, {
        list: {
          1: [
            { chapter_id: 1, quest_id: '305001', thumbnail_image: 'lobby/305001', use_item_id: ['item_20004'], limited_count: 5 },
            { chapter_id: 2, quest_id: '305002', thumbnail_image: 'lobby/305002', use_item_id: ['item_20004'], limited_count: 0 },
          ],
        },
      })
    }
    if (req.method === 'GET' && path === '/frontier/alchemy/content/index') {
      return json(res, 200, {
        option: {
          event_item: { item_num: 1280 },
          event_mission_list: [
            {
              level: 1,
              level_details: { 1: { reward_name: '宝晶石×50', description: '完成 3 次炼金委托' } },
              progress: 1,
              max_progress: 3,
              is_all_complete: false,
              is_daily_mission: true,
            },
            {
              level: 1,
              level_details: { 1: { reward_name: '荣誉×100', description: '完成 10 次炼金委托' } },
              progress: 10,
              max_progress: 10,
              is_all_complete: true,
              is_daily_mission: false,
            },
          ],
        },
      })
    }
    if (req.method === 'GET' && path === '/rest/artifact/list') {
      return json(res, 200, { list: demoArtifacts() })
    }
    if (req.method === 'GET' && path.startsWith('/rest/artifact/npc_artifact_skill_usage_analytics/')) {
      return json(res, 200, demoArtifactUsage())
    }
    if (req.method === 'GET' && path === '/rest/quest/assist_list/0') {
      return json(res, 200, {
        assist_raids_data: [
          {
            'data-raid-type': 0,
            raid: { multi_raid_id: 912345 },
            boss_image: '2040003000',
            boss_hp_width: 72,
            member_count: 12,
            assist_user_limit: 30,
            remaining_time: '00:45:00',
          },
        ],
      })
    }
    if (req.method === 'POST' && path === '/quest/quest_data') {
      return json(res, 200, { action_point: 40 })
    }
    if (req.method === 'POST' && path === '/quest/create_quest') {
      return json(res, 200, { raid_id: 900001 })
    }
    if (req.method === 'GET' && path.startsWith('/result/content/index/')) {
      return json(res, 200, demoResult())
    }
    if (req.method === 'GET' && path === '/rest/raid/start.json') {
      bossHp = 150000000
      turn = 1
      timer = 1800
      return json(res, 200, {
        raid_id: 900001,
        quest_id: 305001,
        user_id: Number(USER_ID),
        nickname: '星見の船長',
        turn,
        timer,
        multi: 1,
        special_skill_flag: 0,
        battle: { total: 1, count: 1 },
        summon: [],
        supporter: null,
        ability: {},
        formation: [],
        boss: {
          param: [
            {
              enemy_id: 6085001000,
              name: { ja: BOSS_NAME, en: 'Lucifer Demo' },
              hp: bossHp,
              hpmax: BOSS_HP_MAX,
              Lv: 150,
              attr: 6,
              attribute: 6,
              monster: BOSS_NAME,
              cjs: '0_0',
            },
          ],
        },
        multi_raid_member_info: [
          { user_id: Number(USER_ID), nickname: '星見の船長', job_id: 140301, is_host: true, rank: 350, level: 350, group_num: 1 },
          { user_id: 223456789, nickname: '蒼空の相棒', job_id: 140201, is_host: false, rank: 320, level: 320, group_num: 2 },
          { user_id: 323456789, nickname: '碧の風', job_id: 140101, is_host: false, rank: 300, level: 300, group_num: 2 },
        ],
        player: {
          param: [
            {
              pid: '3040000000_01',
              setting_id: 0,
              leader: true,
              alive: true,
              cjs: 'leader',
              pid_image: 'leader_3040000000_01',
              attr: 6,
              condition: {},
            },
            {
              pid: '3040001000_01',
              setting_id: 3040001000,
              leader: false,
              alive: true,
              cjs: 'npc_3040001000',
              pid_image: '3040001000_01',
              attr: 6,
              condition: {},
            },
            {
              pid: '3040002000_01',
              setting_id: 3040002000,
              leader: false,
              alive: true,
              cjs: 'npc_3040002000',
              pid_image: '3040002000_01',
              attr: 6,
              condition: {},
            },
            {
              pid: '3040003000_01',
              setting_id: 3040003000,
              leader: false,
              alive: true,
              cjs: 'npc_3040003000',
              pid_image: '3040003000_01',
              attr: 6,
              condition: {},
            },
          ],
        },
        scenario: [],
      })
    }
    if (req.method === 'POST' && /^\/rest\/raid\/(normal_attack_result|ability_result)\.json$/.test(path)) {
      bossHp = Math.max(16500000, bossHp - 12500000 - Math.floor(Math.random() * 3500000))
      turn += 1
      timer = Math.max(0, timer - 6)
      const attackDamage = 1400000 + Math.floor(Math.random() * 300000)
      return json(res, 200, {
        scenario: [
          { cmd: 'attack', from: 'player', num: 0, total_attack_num: 1, effect: true, damage: { 1: [{ value: attackDamage }] } },
          { cmd: 'attack', from: 'player', num: 1, total_attack_num: 1, effect: true, damage: { 1: [{ value: Math.floor(attackDamage * 0.82) }] } },
          { cmd: 'attack', from: 'player', num: 2, total_attack_num: 1, effect: true, damage: { 1: [{ value: Math.floor(attackDamage * 0.64) }] } },
          { cmd: 'attack', from: 'player', num: 3, total_attack_num: 1, effect: true, damage: { 1: [{ value: Math.floor(attackDamage * 0.55) }] } },
          { cmd: 'boss_gauge', pos: 0, hp: bossHp, name: { ja: BOSS_NAME } },
          { cmd: 'contribution', amount: 1200 + Math.floor(Math.random() * 300) },
        ],
        status: { turn, timer },
      })
    }
    if (path === '/favicon.ico') {
      res.writeHead(204)
      return res.end()
    }
    return json(res, 404, { error: 'not found', path })
  })

  const wss = new WebSocketServer({ server, path: '/ws' })
  wss.on('connection', (socket) => {
    let tick = 0
    const push = (event, data) => {
      if (socket.readyState === socket.OPEN)
        socket.send(wsFrame(event, data))
    }
    const first = setTimeout(() => push('bossUpdate', { bossUpdate: { param: { boss1_hp: String(bossHp) } } }), 1200)
    const timerHandle = setInterval(() => {
      tick += 1
      if (tick % 3 === 1) {
        push('bossUpdate', { bossUpdate: { param: { boss1_hp: String(bossHp) } } })
      }
      else if (tick % 3 === 2) {
        push('chatAdd', {
          chatAdd: {
            userId: '223456789',
            timestamp: String(Math.floor(Date.now() / 1000)),
            nickname: '蒼空の相棒',
            commentData: { content: '加油，快打完了！' },
          },
        })
      }
      else {
        push('memberJoin', {
          memberJoin: {
            member: { user_id: 423456789, nickname: '碧の風', job_id: 140101, rank: 290, level: 290, group_num: 2 },
            mvpList: [],
          },
        })
      }
    }, 4500)
    socket.on('close', () => {
      clearTimeout(first)
      clearInterval(timerHandle)
    })
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      resolve({
        port,
        url: `http://127.0.0.1:${port}/`,
        close: () => new Promise((done) => {
          for (const client of wss.clients)
            client.terminate()
          wss.close(() => server.close(() => done()))
        }),
      })
    })
  })
}
