import { shallowRef, watch } from 'vue'
import { accountInfo, accountSessionNotice, dropRetryAt, pendingDropInfoList, token, userInfo } from '../state'
import { waitForClientStorageInitialization } from '../storage/useClientStorage'

/** 即使身份先变更再恢复原值，也不能接收变更前的响应。 */
export const accountSessionVersion = shallowRef(0)
export const accountSessionResetting = shallowRef(false)
let initialized = false

export function invalidateAccountSession(message: string) {
  accountSessionVersion.value++
  token.value = ''
  accountInfo.value = {}
  accountSessionNotice.value = message
}

export function checkAccountPlayer() {
  if (token.value && userInfo.value.uid && accountInfo.value.uid && accountInfo.value.uid !== userInfo.value.uid)
    invalidateAccountSession('游戏账号已变化，请重新登录对应的太郎账号')
}

export function clearPendingDrops() {
  pendingDropInfoList.value = []
  dropRetryAt.value = 0
}

/** 结束当前游戏身份，保留太郎凭据，等待重新识别玩家。 */
export function clearGameLoginState() {
  accountSessionVersion.value++
  userInfo.value.uid = ''
  clearPendingDrops()
}

watch(token, () => accountSessionVersion.value++, { flush: 'sync' })
watch(() => userInfo.value.uid, (uid, previousUid) => {
  accountSessionVersion.value++
  if (!initialized)
    return
  if (previousUid && uid !== previousUid)
    clearPendingDrops()
  checkAccountPlayer()
}, { flush: 'sync' })

void waitForClientStorageInitialization().then(() => {
  initialized = true
  checkAccountPlayer()
})
