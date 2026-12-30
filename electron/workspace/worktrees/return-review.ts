import type { Root } from '../disk'
import { digest } from '../disk'
import { gitReader, validOid } from '../git'
import { ordinaryRef } from '../git-policy'
import { deltaArgs, deltaFiles, safeText } from '../repository/read'
import {
  returnPageSize,
  type CommitPage,
  type WorktreeComparison,
} from '../../../src/code/worktrees/return/types'
import type { WorktreeStore } from './store'

type Reader = Awaited<ReturnType<typeof gitReader>>
export const staleReturn = () => Error('授权、工作树或分支状态已变化。本次未合入，请刷新后重新核对。')
const unreadable = () => Error('无法完整核对提交范围，请刷新工作树或在原 Git 工具中查看。')
const fold = (s: string) => s.normalize('NFC').toLowerCase()

/** Only resolve the branch names on the original local registration.
 * Distinguish a missing branch from a case-only alias or symbolic ref. */
export async function heads(read: Reader, base: string, branch: string) {
  const primary = 'refs/heads/' + base,
    task = 'refs/heads/' + branch
  const records = (
    await read([
      'for-each-ref',
      '--ignore-case',
      '--format=%(refname)%00%(objectname)%00%(symref)',
      primary,
      task,
    ])
  )
    .split('\n')
    .filter(Boolean)
    .map((row) => row.split('\0'))
  function one(ref: string) {
    const matches = records.filter((fields) => fold(fields[0]) === fold(ref))
    if (!matches.length) return null
    const [name, id, sym] = matches[0]
    if (matches.length !== 1 || name !== ref || sym || !validOid(id)) throw unreadable()
    return id
  }
  const taskHead = one(task)
  if (!taskHead) throw Error('登记的任务分支已经不存在，无法确定本次要合入的提交。')
  const current = (await read(['symbolic-ref', '--quiet', '--no-recurse', 'HEAD'], true)).trim()
  const currentBranch = current.startsWith('refs/heads/') ? current.slice(11) : null
  if (currentBranch && safeText(currentBranch, 500) !== currentBranch) throw unreadable()
  return { taskHead, targetHead: one(primary), currentBranch }
}

export async function pair(root: Root, store: WorktreeStore, folderId: string) {
  const link = await store.comparison(root, folderId)
  const { primary, entry, task } = link
  await ordinaryRef(primary, 'refs/heads/' + entry.branch)
  await ordinaryRef(primary, 'refs/heads/' + entry.base)
  const read = await gitReader(primary)
  const refs = await heads(read, entry.base, entry.branch)
  const version = digest(
    JSON.stringify([
      primary.project.id,
      primary.node,
      entry,
      task?.project.id,
      link.reason,
      refs,
      read.binary,
    ]),
  )
  return { ...link, read, ...refs, version }
}
export type Pair = Awaited<ReturnType<typeof pair>>

async function ancestors(read: Reader, a: string, b: string) {
  if (!validOid(a) || !validOid(b)) throw unreadable()
  if (a === b) return [a]
  const result = (await read(['merge-base', '--all', a, b], true)).trim()
  if (!result) return []
  const values = result.split(/\r?\n/)
  if (!values.every(validOid)) throw unreadable()
  return values
}
type Range = Pick<WorktreeComparison, 'status' | 'reason' | 'range' | 'from'>
export async function boundary(info: Pair): Promise<Range> {
  const { entry, taskHead, targetHead, read, currentBranch } = info
  const { start, base } = entry
  const fallback = { range: 'created' as const, from: start }
  if (taskHead === start)
    return {
      ...fallback,
      status: 'empty',
      reason: '任务分支尚未新增提交。请在任务目录中先审阅并提交修改。',
    }
  if (!targetHead)
    return {
      ...fallback,
      status: 'blocked',
      reason: '登记的目标分支「' + base + '」已经不存在。此处仅显示创建以来的任务差异。',
    }
  if (
    !(await ancestors(read, start, taskHead)).includes(start) ||
    !(await ancestors(read, start, targetHead)).includes(start)
  )
    return {
      ...fallback,
      status: 'blocked',
      reason: '登记的起点不再同时属于两个分支的历史，请在原 Git 工具中核对分支是否已被改写。',
    }
  const common = await ancestors(read, targetHead, taskHead)
  if (common.length !== 1)
    return {
      ...fallback,
      status: 'blocked',
      reason: '无法确定唯一的共同祖先。这里仅对照工作树创建时的版本。',
    }
  if (common[0] === taskHead)
    return { ...fallback, status: 'included', reason: '目标分支已包含这些任务提交，无需重复合入。' }
  if (common[0] !== targetHead)
    return {
      range: 'separate',
      from: common[0],
      status: 'blocked',
      reason: '目标分支和任务分支已经分叉。此处只显示共同祖先以来的任务改动，请在原 Git 工具中处理分叉。',
    }
  const range = { range: 'pending' as const, from: targetHead }
  if (currentBranch !== base)
    return {
      ...range,
      status: 'blocked',
      reason:
        '合入目标固定为「' +
        base +
        '」。原仓库当前' +
        (currentBranch ? '在「' + currentBranch + '」' : '是游离提交') +
        '，请先在原仓库核对并自行切回目标分支。',
    }
  return { ...range, status: 'ready' }
}

export async function page(
  read: Reader,
  from: string,
  to: string,
  count: number,
  offset: number,
): Promise<CommitPage> {
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset % returnPageSize ||
    (offset >= count && offset !== 0)
  )
    throw unreadable()
  if (!count) return { offset: 0, items: [] }
  const values = (
    await read([
      'log',
      '--no-notes',
      '--no-show-signature',
      '--no-color',
      '--no-decorate',
      '--format=%H%x00%s',
      '-z',
      '--skip=' + offset,
      '--max-count=' + returnPageSize,
      from + '..' + to,
      '--',
    ])
  ).split('\0')
  if (values.pop() !== '' || values.length !== 2 * Math.min(returnPageSize, count - offset))
    throw unreadable()
  const items: CommitPage['items'] = []
  for (let i = 0; i < values.length; i += 2) {
    if (!validOid(values[i])) throw unreadable()
    items.push({ head: values[i], subject: safeText(values[i + 1], 220) || '未填写提交标题' })
  }
  return { offset, items }
}

export async function describe(
  root: Root,
  info: Pair,
  id: string,
  expires: number,
): Promise<WorktreeComparison> {
  const { entry, read, taskHead, targetHead, currentBranch, primary } = info
  const range = await boundary(info)
  const { from } = range
  const count =
    from === taskHead
      ? 0
      : Number((await read(['rev-list', '--count', from + '..' + taskHead, '--'])).trim())
  if (!Number.isSafeInteger(count) || count < 0) throw unreadable()
  const commits = await page(read, from, taskHead, count, 0)
  let delta: ReturnType<typeof deltaFiles> = { files: [], skipped: 0, truncated: false }
  if (from !== taskHead) {
    try {
      delta = deltaFiles(await read.bytes(deltaArgs(from, taskHead)))
    } catch {
      // Keep the pinned commit list usable when a very large or unusual file
      // listing exceeds local review limits. Such a range is never writable.
      delta = { files: [], skipped: 0, truncated: true }
    }
  }
  const result: WorktreeComparison = {
    id,
    lease: root.project.lease,
    expires,
    folderId: entry.id,
    primaryId: primary.project.id,
    primaryName: primary.project.name,
    branch: entry.branch,
    taskHead,
    base: entry.base,
    targetHead,
    currentBranch,
    start: entry.start,
    ...range,
    count,
    commits,
    ...delta,
  }
  if (info.reason) {
    result.status = 'blocked'
    result.reason = info.reason
  } else if ((delta.truncated || delta.skipped) && result.status === 'ready') {
    result.status = 'blocked'
    result.reason = '差异包含特殊、私密或过多的路径，无法完整核对。请在原有 Git 工具中处理。'
  }
  return result
}
