export const CHANGELOG_PATH = 'changelog.json'
export const UPDATE_REPOSITORY = 'fengwocool/versusia'

export function validateVersion(version) {
  if (typeof version !== 'string'
    || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){0,3}$/.test(version)
    || version.split('.').some(part => Number(part) > 65535)) {
    throw new Error('版本号必须为 1-4 段数字格式')
  }
}

export function compareVersions(left, right) {
  validateVersion(left)
  validateVersion(right)
  const leftParts = left.split('.').map(Number)
  const rightParts = right.split('.').map(Number)
  for (let i = 0; i < Math.max(leftParts.length, rightParts.length); i += 1) {
    const difference = (leftParts[i] ?? 0) - (rightParts[i] ?? 0)
    if (difference !== 0)
      return Math.sign(difference)
  }
  return 0
}

export function parseChangelog(value) {
  if (!Array.isArray(value) || value.length === 0)
    throw new Error('更新日志必须是非空数组')
  return value.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)
      || typeof entry.date !== 'string' || !entry.date.trim()) {
      throw new Error('更新日志的日期不能为空')
    }
    validateVersion(entry.version)
    if (!Array.isArray(entry.content) || entry.content.length === 0)
      throw new Error('更新日志必须包含非空内容分组')
    const content = entry.content.map((section) => {
      if (!section || typeof section !== 'object' || Array.isArray(section)
        || !('title' in section) || typeof section.title !== 'string' || !section.title.trim()
        || !('content' in section) || !Array.isArray(section.content) || section.content.length === 0) {
        throw new Error('更新日志的分组标题和内容不能为空')
      }
      return {
        title: section.title,
        content: section.content.map((item) => {
          if (typeof item !== 'string' || !item.trim())
            throw new Error('更新日志的内容条目必须是非空字符串')
          return item
        }),
      }
    })
    return { date: entry.date, version: entry.version, content }
  })
}

export function normalizeReleaseRepository(value) {
  if (!value?.trim())
    throw new Error('请配置发布仓库')
  const repository = value.trim()
  if (!/^[a-z\d][a-z\d-]*\/[a-z\d][\w.-]*$/i.test(repository))
    throw new Error('发布仓库必须采用 owner/repo 格式')
  return repository
}

export function getReleaseTag(version) {
  validateVersion(version)
  return version
}

export function getUpdateAssetName(target, version) {
  validateVersion(version)
  switch (target) {
    case 'extension': return `Tarou-Extension-${version}.zip`
    case 'win-x64': return `Versusia-${version}-win-x64-setup.exe`
    case 'mac-arm64': return `Versusia-${version}-mac-arm64.dmg`
    case 'android': return `Versusia-Android-${version}.apk`
    default: throw new Error(`未知更新目标：${target}`)
  }
}

export function getChangelogUrl(repository) {
  return `https://raw.githubusercontent.com/${normalizeReleaseRepository(repository)}/main/${CHANGELOG_PATH}`
}

export function getDownloadUrl(repository, version, target = 'extension') {
  return `https://github.com/${normalizeReleaseRepository(repository)}/releases/download/${getReleaseTag(version)}/${getUpdateAssetName(target, version)}`
}

export function getReleaseUrl(repository, version) {
  return `https://github.com/${normalizeReleaseRepository(repository)}/releases/tag/${getReleaseTag(version)}`
}

export async function checkDesktopUpdates(options = {}) {
  const currentVersion = options.currentVersion
  validateVersion(currentVersion)
  const repository = normalizeReleaseRepository(options.repository || UPDATE_REPOSITORY)
  const fetchImpl = options.fetchImpl || fetch
  const timeoutMs = Number(options.timeoutMs) || 15000
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  try {
    const response = await fetchImpl(getChangelogUrl(repository), {
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok)
      throw new Error(`读取更新日志失败：HTTP ${response.status}`)
    const changelog = parseChangelog(await response.json())
    const latest = changelog[0]
    if (changelog.some(entry => compareVersions(entry.version, latest.version) > 0))
      throw new Error('更新日志首条必须是最新版本')
    const hasUpdate = compareVersions(latest.version, currentVersion) > 0
    return {
      currentVersion,
      repository,
      hasUpdate,
      latestVersion: latest.version,
      latest,
      releases: changelog.slice(0, 3),
      downloadUrl: hasUpdate ? getDownloadUrl(repository, latest.version, 'win-x64') : '',
      releaseUrl: hasUpdate ? getReleaseUrl(repository, latest.version) : '',
      checkedAt: Date.now(),
    }
  }
  catch (error) {
    if (timedOut || error?.name === 'AbortError')
      throw new Error(`更新检测超时（${Math.round(timeoutMs / 1000)} 秒）`)
    throw error
  }
  finally {
    clearTimeout(timer)
  }
}
