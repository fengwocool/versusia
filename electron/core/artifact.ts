import type { Artifact } from '@tarou/types/game'
import type { ArtifactRule } from '@tarou/types/storage'
import { artifactSkillList } from './constants/artifact'

export interface ArtifactFilter {
  strictMode: boolean
  onlyUnnecessary: boolean
  ids: number[]
}

const artifactSkillNameList = ['skill1_info', 'skill2_info', 'skill3_info', 'skill4_info'] as const
const artifactSkillFlatList = Object.values(artifactSkillList).flat()

export function getArtifactSkillName(skillId: number) {
  return artifactSkillFlatList.find(skill => skill.skillId === Math.floor(skillId / 10))?.nameZh ?? ''
}

/** 校验导入规则的数值字段，不修改原有规则阈值语义。 */
export function isArtifactRule(value: unknown): value is ArtifactRule {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return false
  const rule = value as Record<string, unknown>
  return typeof rule.limit === 'number'
    && Object.values(rule).every(item => typeof item === 'number' && Number.isFinite(item))
}

function getArtifactSkillIds(artifact: Artifact) {
  return artifactSkillNameList.map(skillName => Math.floor(artifact[skillName].skill_id / 10))
}

/** 根据本地规则判断神器是否应标记为无用。 */
export function isArtifactUnnecessary(artifact: Artifact, rule: ArtifactRule) {
  let unnecessaryCount = 0
  const skillIds = getArtifactSkillIds(artifact)

  if (skillIds.some(skillId => rule[skillId] === 2))
    return false

  for (const skillId of skillIds) {
    if (rule[skillId] === 0 && ++unnecessaryCount > rule.limit)
      return true
  }

  return false
}

/** 判断神器是否符合当前筛选条件。 */
export function matchesArtifactFilter(artifact: Artifact, rule: ArtifactRule, filter: ArtifactFilter) {
  if (filter.onlyUnnecessary && !isArtifactUnnecessary(artifact, rule))
    return false

  if (filter.ids.length === 0)
    return true

  const artifactSkillIds = getArtifactSkillIds(artifact)
  if (filter.strictMode)
    return filter.ids.every(skillId => artifactSkillIds.includes(skillId))

  return artifactSkillIds.some(skillId => filter.ids.includes(skillId))
}
