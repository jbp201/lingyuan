import type { ChatEntry } from '../core/types'
import {
  copyPeer,
  remoteId,
  type DispatchRecord,
  type DispatchStage,
  type Message,
  type PeerRef,
  type Wire,
} from './wire'
import type { RemoteInput } from '../core/runner'
import { dispatchKey } from '../plans/transfer'
import { claimOf, fileLabel, REQUEST_MS } from './files/protocol'
import { renewing } from './renewal/authority'

export const terminal = (stage: DispatchStage) =>
  ['done', 'failed', 'declined', 'confirmed', 'stopped', 'unpaired'].includes(stage)
export const mutableKey = (c: RemoteInput) =>
  c.kind === 'reply'
    ? undefined
    : c.kind === 'answer'
      ? 'answer/' + c.run + '/' + c.id
      : c.kind === 'decision'
        ? 'decision/' + c.run + '/' + c.id
        : 'stop/' + c.run
export const waitingFor = (record: DispatchRecord, key: string) =>
  record.key === key && !terminal(record.stage) && record.at > Date.now() - 180000
export const timeLimit = (body: Message) =>
  body.type === 'request-files' || (body.type === 'withdraw' && body.files)
    ? REQUEST_MS
    : (body.type === 'command' && body.command.kind !== 'reply') ||
        (body.type === 'refresh' && body.renew) ||
        body.type === 'withdraw' ||
        body.type === 'run-step'
      ? 180000
      : 7 * 86400000

export function queuedReport(
  peer: PeerRef,
  wire: Wire,
  original?: DispatchRecord,
): DispatchRecord | undefined {
  const { body, id, time } = wire
  const base = { id, peer: copyPeer(peer), at: time, stage: 'sending' as const }
  if (body.type === 'refresh' && body.renew)
    return {
      ...base,
      thread: remoteId(peer, body.thread),
      title: '请求重新共享',
      key: renewing(body.thread),
      text: '请原设备重新共享这条对话，未重新发送旧回复。',
    }
  if (body.type === 'withdraw' && body.files) return
  if (body.type === 'request-files')
    return {
      ...base,
      thread: remoteId(peer, body.thread),
      title: '申请' + fileLabel(body.offer),
      files: claimOf(body),
      text: '申请原设备交付的 ' + body.offer.count + ' 个文件，等待对方核对。',
    }
  if (body.type === 'note' && body.excerpt)
    return { ...base, title: '仅发送摘录', text: '对方收到文字后自主决定如何处理，不会自动发起任务。' }
  if (body.type === 'space-share' || body.type === 'space-end')
    return {
      ...base,
      space: body.space,
      title: body.type === 'space-share' ? '项目接力' : '停止项目接力',
      text: body.type === 'space-share' ? body.title : '移除设备上的项目入口',
    }
  if (body.type === 'space-task')
    return {
      ...base,
      space: body.space,
      title: '交办项目任务',
      text: body.text.replace(/\s+/g, ' ').slice(0, 700),
      draft: body.text,
    }
  if (body.type === 'run-step')
    return {
      ...base,
      thread: remoteId(peer, body.thread),
      key: dispatchKey(body.part),
      title: '推进计划',
      text: '请原设备执行已核对的下一步',
    }
  if (body.type === 'request-recent')
    return {
      ...base,
      title: '取回最近任务',
      key: 'request-recent',
      text: '已请求最多 ' + body.limit + ' 条可共享的对话',
    }
  if (body.type === 'request-work')
    return {
      ...base,
      thread: remoteId(peer, body.thread),
      title: '取回作品',
      work: body.work,
      text: '请求原设备发送可编辑副本',
    }
  if (body.type === 'handoff')
    return {
      ...base,
      title: '交接对话',
      text: body.text.replace(/\s+/g, ' ').slice(0, 700),
      draft: body.text,
    }
  if (body.type !== 'launch' && body.type !== 'command' && body.type !== 'withdraw') return
  if (body.type === 'withdraw')
    return {
      ...base,
      title: '取回消息',
      text: '请求撤回尚未执行的任务',
      key: 'withdraw/' + body.ref,
      withdraws: body.ref,
      thread: original?.thread,
    }
  const request = body.type === 'command' ? body.command : null
  const thread = body.type === 'command' ? remoteId(peer, body.thread) : undefined
  const key = request ? mutableKey(request) : undefined
  if (request?.kind === 'stop') return { ...base, thread, key, title: '停止任务', text: '请求停止' }
  if (request?.kind === 'answer')
    return {
      ...base,
      thread,
      key,
      title: '回答提问',
      text: request.answer === null ? '请求跳过问题' : '已提交补充信息',
    }
  if (request?.kind === 'decision')
    return {
      ...base,
      thread,
      key,
      title: '审核操作',
      text: request.allow ? '允许本次操作' : '拒绝本次操作',
    }
  const draft = body.type === 'launch' ? body.text : request?.text || ''
  return {
    ...base,
    thread,
    title: request ? '补充要求' : '交办任务',
    text: draft.replace(/\s+/g, ' ').slice(0, 700),
    draft,
  }
}

export function progressFor(
  record: DispatchRecord,
  entries: ChatEntry[],
  thread: string,
): Partial<DispatchRecord> | undefined {
  if (record.files || terminal(record.stage)) return
  const index = entries.findIndex((m) => m.role === 'user' && m.id === record.id)
  if (index < 0) return
  const user = entries[index]
  const reply = entries[index + 1]
  const stage: DispatchStage =
    user.state === 'stopped'
      ? 'stopped'
      : user.state === 'queued'
        ? 'waiting'
        : reply?.role === 'assistant' && reply.state && reply.state !== 'queued'
          ? reply.state
          : 'running'
  return {
    stage,
    thread,
    note: user.state === 'queued' ? '原设备已接收，正在排队' : undefined,
    draft: stage === 'waiting' ? record.draft : undefined,
  }
}
