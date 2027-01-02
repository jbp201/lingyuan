import { useMemo, useState } from 'react'
import { Copy, RefreshCw } from 'lucide-react'
import { safeError } from '../core/app'
import { Modal, Spinner } from '../ui/primitives'
import { DiffView } from '../code/DiffView'
import { fileDiff } from '../code/patch'
import { dirty } from '../code/workspace'
import type { Comparison } from './inline'
import MergeDraft, { type MergeActions } from './MergeDraft'
import '../code/code.css'
import './inline.css'

type Props = {
  data: Comparison
  close: () => void
  copy?: () => Promise<void>
  restore?: () => Promise<void>
  merge?: MergeActions
}
export default function CompareDraft({ data, close, copy, restore, merge }: Props) {
  const { tab, saved } = data
  const [busy, hold] = useState(false)
  const [error, issue] = useState('')
  const [copied, mark] = useState(false)
  const [merging, combine] = useState(false)
  const changed = !!saved && saved.version !== tab.base?.version
  const patch = useMemo(
    () =>
      saved?.text === tab.text
        ? ''
        : fileDiff({
            path: tab.path,
            before: saved?.text ?? null,
            text: tab.text,
            previous: saved?.version ?? null,
          }),
    [tab, saved],
  )
  async function perform(action: () => Promise<void>) {
    if (busy) return
    issue('')
    hold(true)
    try {
      await action()
      if (action === copy) mark(true)
      else close()
    } catch (e) {
      issue(safeError(e))
    } finally {
      hold(false)
    }
  }
  const draft = dirty(tab)
  const canMerge = !!(merge && restore && draft && tab.base && saved && changed)
  if (merging && canMerge && saved && tab.base && merge)
    return (
      <MergeDraft
        key={saved.version}
        base={tab.base.text}
        mine={tab.text}
        saved={saved}
        {...merge}
        back={() => combine(false)}
        close={close}
      />
    )
  const label = !saved ? '放弃新文件草稿' : draft ? '放弃草稿并载入此版' : '载入此版'
  return (
    <Modal
      title={!restore ? '草稿差异' : changed ? '核对外部变化' : '核对要放弃的草稿'}
      hint={tab.path}
      wide
      extra="lyc-modal lypf-compare"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          {copy && (
            <button className="btn" disabled={busy} onClick={() => void perform(copy)}>
              <Copy size={15} />
              {copied ? '已复制' : '复制草稿'}
            </button>
          )}
          <button className="btn" disabled={busy} onClick={close}>
            {!restore ? '关闭' : draft ? '保留草稿' : '关闭'}
          </button>
          {restore && (
            <button
              className={'btn ' + (draft ? 'negative' : 'primary')}
              disabled={busy}
              onClick={() => void perform(restore)}
            >
              {busy ? <Spinner /> : <RefreshCw size={15} />}
              {label}
            </button>
          )}
          {canMerge && (
            <button className="btn primary" type="button" disabled={busy} onClick={() => combine(true)}>
              合并修改
            </button>
          )}
        </>
      }
    >
      <div className="lypf-compare-labels">
        {saved && <span>− {restore ? '当前已保存版' : '开始编辑时的版本'}</span>}
        <span>+ {draft ? '未保存草稿' : '先前打开的内容'}</span>
      </div>
      {restore && draft && (
        <p className="footnote">
          {canMerge
            ? '选「合并修改」可保留两边的改动。放弃草稿会同时清除编程台里的修改。'
            : '放弃会清除编程台共用的这份草稿，不会改写项目文件。可先复制需要保留的内容。'}
        </p>
      )}
      {data.unavailable && (
        <p className="footnote">当前已保存版不可用。草稿已保留，可先复制内容，再检查项目中的文件。</p>
      )}
      {patch ? (
        <div className="lyc-patch-wrap">
          <DiffView patch={patch} />
        </div>
      ) : (
        <div className="lypf-same">正文相同，请核对文件格式和版本。</div>
      )}
      {error && (
        <p className="lyc-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}
