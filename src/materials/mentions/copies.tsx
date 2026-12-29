import { useState } from 'react'
import { patchThread, scope, show, ui } from '../../core/app'
import type { Attachment, Thread } from '../../core/types'
import { MAX_CONTEXT_CHARS, MAX_CONTEXT_PARTS } from '../../code/context-parts'
import './copies.css'

const prefix = 'project-quote:'
export const originOf = (owner: string, id: string, name: string, tabsOnly = false) =>
  prefix + JSON.stringify(tabsOnly ? [owner, id, name, 'tab'] : [owner, id, name])
export const isCodeCopy = (file: Attachment) =>
  file.kind === 'file' && file.id.startsWith('lyc_') && file.source?.startsWith(prefix)

function location(value: Attachment) {
  try {
    const origin = JSON.parse((value.source ?? '').slice(prefix.length))
    if (
      Array.isArray(origin) &&
      (origin.length === 3 || (origin.length === 4 && origin[3] === 'tab')) &&
      origin.every((item) => typeof item === 'string')
    ) {
      return {
        owner: origin[0] as string,
        project: origin[1] as string,
        name: origin[2] as string,
        fromTab: origin[3] === 'tab',
      }
    }
  } catch {
    /* Unknown references require a new selection. */
  }
}

type Permission = { owner: string; thread?: string; target?: string; files: Attachment[]; turn?: string }
export function useProjectCopies(
  files: Attachment[],
  folder: Thread['workspace'],
  conversation: Thread | undefined,
  earlier: { entry: string; file: Attachment }[],
) {
  const [permit, approve] = useState<Permission>()
  const owner = scope(),
    target = folder?.id
  const thread = conversation?.id
  const turn = conversation?.entries.at(-1)?.id
  const prior =
    conversation?.usePriorMaterials === false ? [] : earlier.filter((item) => isCodeCopy(item.file))
  const code = [...files.filter(isCodeCopy), ...prior.map((item) => item.file)]
  const other = code.filter((f) => {
    const origin = location(f)
    return (
      !origin ||
      origin.owner !== owner ||
      (origin.project !== target && !(origin.fromTab && target === undefined))
    )
  })
  const allowed =
    permit &&
    permit.target === target &&
    permit.thread === thread &&
    permit.turn === turn &&
    permit.owner === owner &&
    permit.files.length === other.length &&
    permit.files.every((file, i) => other[i] === file)
  const stale = other.some((f) => location(f)?.owner !== owner)
  const carried = prior.filter((item) => other.includes(item.file))
  const source = Array.from(new Set(other.map((f) => location(f)?.name).filter(Boolean))).join('、')
  const size = code.reduce((sum, f) => sum + (f.text?.length ?? 0), 0)
  const problem =
    code.length > MAX_CONTEXT_PARTS || size > MAX_CONTEXT_CHARS
      ? prior.length
        ? '项目摘录合计最多 8 份、24,000 字符，请在「上文资料」中关闭沿用或缩短选段。'
        : '项目摘录合计最多 8 份、24,000 字符，请缩短选段。'
      : stale
        ? '有来自其他资料空间的项目附件，请移除后重新选择。'
        : other.length && !allowed
          ? '请先核对来自原项目的文件摘录。'
          : ''
  function remove() {
    const current = ui()
    if (owner !== scope() || current.thread !== thread) return
    show({ attachments: current.attachments.filter((f) => !other.includes(f)) })
    if (thread && carried.length)
      patchThread(thread, (t) => ({
        entries: t.entries.map((entry) => {
          const originals = carried.filter((item) => item.entry === entry.id)
          if (!originals.length) return entry
          return {
            ...entry,
            attachments: entry.attachments?.map((file) =>
              originals.some((item) => item.file === file) ? { ...file, reuse: false } : file,
            ),
          }
        }),
      }))
    approve(undefined)
  }
  const banner = other.length ? (
    <aside className="ly-at-origin" aria-label="原项目摘录">
      <span role="status">
        {stale
          ? '其他资料空间的文件摘录不能直接发送。'
          : '来自原项目「' +
            source +
            '」的 ' +
            other.length +
            (carried.length ? ' 份文件摘录，含上文 ' + carried.length + ' 份。' : ' 份文件摘录。') +
            (allowed ? '已允许用于本次提问。' : '继续使用只会带入已选文字。')}
      </span>
      <div>
        <button type="button" className="text-btn" onClick={remove}>
          {carried.length ? '不再带入' : '移除副本'}
        </button>
        {!stale && (
          <button
            type="button"
            className="text-btn"
            onClick={() => approve(allowed ? undefined : { owner, target, thread, turn, files: other })}
          >
            {allowed ? '取消允许' : '继续使用副本'}
          </button>
        )}
      </div>
    </aside>
  ) : null
  return { banner, problem }
}
