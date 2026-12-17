import test from 'node:test'
import assert from 'node:assert/strict'

import { planAttachmentEdit } from '../src/edit-plan.js'

const webInput = {
  sessionId: 'session-1',
  messageId: 'message-1',
  baseFileIds: ['a', 'b'],
  keepFileIds: ['b'],
  addFileIds: ['new-1'],
  route: { provider: 'webchat', model: 'deepseek-flash' },
}
const opts = { now: () => 1234, newId: (() => { let n = 0; return () => `id-${++n}` })() }

test('网页版：保留按原顺序，替换与移除只影响新版本', () => {
  const result = planAttachmentEdit(webInput, opts)
  assert.deepEqual(result, {
    ok: true,
    apply: true,
    plan: {
      version: 1,
      sessionId: 'session-1',
      messageId: 'message-1',
      baseFileIds: ['a', 'b'],
      keepFileIds: ['b'],
      addFileIds: ['new-1'],
      fileIds: ['b', 'new-1'],
      newMessageId: 'id-1',
      newReplyId: 'id-2',
      createdAt: 1234,
    },
  })
  assert.deepEqual(webInput.baseFileIds, ['a', 'b'])
  assert.deepEqual(webInput.keepFileIds, ['b'])
})

test('网页版：只移除附件时新版本没有旧记录', () => {
  const result = planAttachmentEdit({ ...webInput, keepFileIds: [], addFileIds: [] }, opts)
  assert.equal(result.ok, true)
  assert.deepEqual(result.plan.fileIds, [])
})

test('默认网页版路由（null）与缺少 route 都按网页版处理', () => {
  assert.equal(planAttachmentEdit({ ...webInput, route: null }, opts).ok, true)
  const { route, ...withoutRoute } = webInput
  assert.equal(planAttachmentEdit(withoutRoute, opts).ok, true)
})

test('第三方模型提交时直接不应用，且不生成写回方案', () => {
  assert.deepEqual(
    planAttachmentEdit({
      route: { provider: 'openai', model: 'gpt-x' },
      keepFileIds: 'not-validated-for-other-route',
    }),
    { ok: true, apply: false }
  )
})

test('只允许保留原附件；新增不能复用旧记录；列表不能重复', () => {
  assert.equal(planAttachmentEdit({ ...webInput, keepFileIds: ['missing'] }, opts).ok, false)
  assert.equal(planAttachmentEdit({ ...webInput, addFileIds: ['a'] }, opts).ok, false)
  assert.equal(planAttachmentEdit({ ...webInput, keepFileIds: ['a', 'a'] }, opts).ok, false)
  assert.equal(planAttachmentEdit({ ...webInput, addFileIds: ['x', 'x'] }, opts).ok, false)
  assert.equal(planAttachmentEdit({ ...webInput, sessionId: '' }, opts).ok, false)
  assert.equal(planAttachmentEdit(null, opts).ok, false)
})

test('无法生成不同 ID 时拒绝方案', () => {
  assert.throws(
    () => planAttachmentEdit(webInput, { now: () => 1, newId: () => 'same' }),
    /唯一标识/
  )
})
