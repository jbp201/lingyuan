import { useMemo, useState } from 'react'
import { Download, FileArchive, FileCode2, FileText, PanelRightOpen } from 'lucide-react'
import { scope, threadById, toast, ui, openThread, safeError } from '../../core/app'
import type { ChatEntry, Thread } from '../../core/types'
import { ensureFolderReady, getWorkspace, useCode } from '../../core/workspace'
import { useProjectChat } from '../../core/project-chat'
import { chooseFiles } from '../../writing/state'
import { useSavedLocation } from '../../delivery/SavedLocation'
import { saveToFolder } from '../../folders/delivery'
import { Spinner } from '../../ui/primitives'
import { projectDocument } from '../project-documents'
import { category, fromReceipt, maxArchive, type Delivery, type ListedFile } from './records'
import './results.css'

const mime = (path: string) => {
  if (/\.docx$/i.test(path))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  if (/\.xlsx$/i.test(path)) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  if (/\.pptx$/i.test(path))
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  if (/\.pdf$/i.test(path)) return 'application/pdf'
  if (/\.csv$/i.test(path)) return 'text/csv'
  return 'text/plain;charset=UTF-8'
}
const bytes = (n: number) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B'

function Card({ source, entry, thread }: { source: Delivery; entry: string; thread: Thread }) {
  const location = useSavedLocation()
  const [pending, mark] = useState('')
  const [issue, report] = useState('')
  const [owner] = useState(scope)
  const items = source.items
  const open = async (action: 'view' | 'save' | 'zip', file?: ListedFile) => {
    if (pending) return
    const foreground = ui().page
    const check = () => {
      const now = threadById(thread.id)
      if (
        scope() !== owner ||
        ui().page !== foreground ||
        !now ||
        now.origin ||
        now.workspace?.id !== source.project ||
        !(foreground === 'thread'
          ? ui().thread === thread.id
          : foreground === 'code' && useProjectChat.getState().session?.active === thread.id) ||
        !now.entries.some((m) => m.id === entry)
      )
        throw Error('对话、账号或原项目已切换，请回到项目文件所在的回复。')
    }
    mark(action + ':' + (file?.path || ''))
    report('')
    try {
      check()
      const selected = file ? [file] : items
      if (selected.reduce((sum, item) => sum + item.bytes, 0) > maxArchive)
        throw Error('打包内容超过 50 MB，请分别另存。')
      await ensureFolderReady(thread.workspace)
      check()
      const code = await getWorkspace()
      const lease = code.project?.lease
      if (!lease || code.project?.id !== source.project) throw Error('请先打开原项目。')
      const verify = () => {
        check()
        if (
          code !== useCode.getState().workspace ||
          code.project?.lease !== lease ||
          code.getState().opening ||
          code.getState().writing
        )
          throw Error('项目正在切换或写入，请稍后核对。')
      }
      verify()
      await code.refresh()
      const parts: Record<string, Uint8Array> = Object.create(null)
      for (const item of selected) {
        verify()
        const current = await code.projectResult(item.path, lease, item.version)
        verify()
        if (!current.bytes || current.bytes.byteLength !== item.bytes || current.version !== item.version)
          throw Error('无法核对文件版本，请重新交付。')
        parts[item.path] = current.bytes
      }
      if (action === 'view' && file) {
        if (projectDocument(file.path)) return
        if (foreground === 'code') openThread(thread.id)
        if (ui().thread === thread.id && ui().page === 'thread') chooseFiles(thread.id, file.path)
        return
      }
      const name = file ? file.path.split('/').at(-1)! : '项目成果.zip'
      const type = file ? mime(file.path) : 'application/zip'
      const content = file ? parts[file.path] : (await import('fflate')).zipSync(parts, { level: 0 })
      verify()
      const saved = await saveToFolder(undefined, name, type, content)
      if (saved && owner === scope()) {
        location.remember(saved)
        toast('已另存 ' + saved.name)
      }
    } catch (error) {
      if (owner === scope()) report(safeError(error))
    } finally {
      mark('')
    }
  }
  return (
    <div className="ly-project-results">
      <div className="ly-pr-head">
        <b>项目成果</b>
        <small>{thread.workspace?.name}</small>
        {items.length > 1 && (
          <button
            type="button"
            disabled={!!pending}
            onClick={() => void open('zip')}
            aria-label="打包这些项目成果"
          >
            {pending === 'zip:' ? <Spinner /> : <FileArchive size={15} />}打包 ZIP
          </button>
        )}
      </div>
      {items.map((item) => {
        const doc = projectDocument(item.path)
        const Icon = doc ? FileText : FileCode2
        return (
          <div className="ly-pr-row" key={item.path}>
            <Icon size={17} aria-hidden />
            <div>
              <bdi dir="ltr">{item.path}</bdi>
              <small>
                {[category(item.path), bytes(item.bytes), item.note].filter(Boolean).join(' · ')}
              </small>
            </div>
            {!doc && (
              <button
                type="button"
                disabled={!!pending}
                title="查看源文件"
                aria-label={'查看成果 ' + item.path}
                onClick={() => void open('view', item)}
              >
                {pending === 'view:' + item.path ? <Spinner /> : <PanelRightOpen size={16} />}
              </button>
            )}
            <button
              type="button"
              disabled={!!pending}
              aria-label={'另存成果 ' + item.path}
              onClick={() => void open('save', item)}
            >
              {pending === 'save:' + item.path ? <Spinner /> : <Download size={15} />}另存
            </button>
          </div>
        )
      })}
      {location.button}
      {issue && <p role="alert">{issue}</p>}
    </div>
  )
}

export default function ProjectResults({ thread, entry }: { thread: Thread; entry: ChatEntry }) {
  const project = thread.workspace?.id
  const groups = useMemo(
    () =>
      !project || thread.origin
        ? []
        : (entry.steps?.flatMap((step) => {
            const source = fromReceipt(step, project)
            return source ? [{ source, id: step.id }] : []
          }) ?? []),
    [project, thread.origin, entry.steps],
  )
  return groups.map((row) => <Card key={row.id} thread={thread} entry={entry.id} source={row.source} />)
}
