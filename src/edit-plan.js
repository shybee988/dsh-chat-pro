/**
 * 已发送消息的附件编辑方案。这里只做纯规则判断：
 * 页面提交开始编辑时的附件快照、要保留的旧 ID 和新增文件 ID，宿主决定是否能改、改完引用哪些文件。
 * 宿主不接触页面 IndexedDB；真正的核对与单事务写入由页面存储代理执行。
 */
import { randomUUID } from 'node:crypto'

const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 256

const isIdList = (value) =>
  Array.isArray(value) && value.every(isId) && new Set(value).size === value.length

/**
 * @param {unknown} input
 * @param {{ now?: () => number, newId?: () => string }} [options]
 * @returns {{ ok: true, apply: false } | { ok: true, apply: true, plan: object } | { ok: false, error: string }}
 */
export function planAttachmentEdit(input, options = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '请求体必须是对象' }
  }
  const { sessionId, messageId, baseFileIds, keepFileIds, addFileIds, route } = input

  // 只在提交时按当前模型路径判断。第三方路径原样走官方编辑，不应用附件修改。
  if (route !== null && route !== undefined && route?.provider !== 'webchat') {
    return { ok: true, apply: false }
  }

  if (!isId(sessionId) || !isId(messageId)) {
    return { ok: false, error: '缺少会话或消息标识' }
  }
  if (!isIdList(baseFileIds) || !isIdList(keepFileIds) || !isIdList(addFileIds)) {
    return { ok: false, error: '附件标识必须是无重复的稳定 ID 列表' }
  }
  const base = new Set(baseFileIds)
  if (keepFileIds.some((id) => !base.has(id))) {
    return { ok: false, error: '只能保留原消息里已有的附件' }
  }
  if (addFileIds.some((id) => base.has(id))) {
    return { ok: false, error: '新增附件不能复用旧附件记录' }
  }

  const now = options.now ?? Date.now
  const newId = options.newId ?? randomUUID
  const newMessageId = newId()
  const newReplyId = newId()
  if (!isId(newMessageId) || !isId(newReplyId) || newMessageId === newReplyId) {
    throw new Error('无法为编辑后的消息生成唯一标识')
  }

  const kept = new Set(keepFileIds)
  return {
    ok: true,
    apply: true,
    plan: {
      version: 1,
      sessionId,
      messageId,
      baseFileIds: [...baseFileIds],
      keepFileIds: [...keepFileIds],
      addFileIds: [...addFileIds],
      // 旧附件按原顺序保留；新增文件排在后面。移除只影响新版本，旧版本与旧记录不动。
      fileIds: [...baseFileIds.filter((id) => kept.has(id)), ...addFileIds],
      newMessageId,
      newReplyId,
      createdAt: now(),
    },
  }
}
