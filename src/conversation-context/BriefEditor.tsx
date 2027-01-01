import { useId, useState } from 'react'
import { ChevronRight, Pin } from 'lucide-react'
import { safeError, toast } from '../core/app'
import type { Thread } from '../core/types'
import { Modal } from '../ui/primitives'
import { briefLimit, briefText, sameBriefScope, savedBrief } from './brief'
import { saveBrief } from './session'
import { number } from './policy'

type Editing = { base: Thread; value: string }

export function BriefEditor({
  owner,
  thread,
  disabled,
}: {
  owner: string
  thread: Thread
  disabled: boolean
}) {
  const item = savedBrief(thread)
  const [edit, set] = useState<Editing>()
  const [error, fail] = useState('')
  const hint = useId()
  if (thread.origin || thread.originNode || thread.remoteSpace || thread.sourceUnavailable) return null
  const moved = !!item && !sameBriefScope(thread, item)
  const title = !item
    ? '设置'
    : moved
      ? '项目已变化'
      : thread.historyRange
        ? '暂停使用'
        : number(item.text.length) + ' 字符'
  const close = () => {
    set(undefined)
    fail('')
  }
  const save = () => {
    if (!edit || disabled) return
    try {
      const value = briefText(edit.value)
      saveBrief(owner, edit.base, value)
      close()
      toast(
        !value
          ? '已清除固定要点。'
          : thread.historyRange
            ? '要点已保留，切回连续对话后使用。'
            : '本对话要点已保存，未发送请求。',
      )
    } catch (e) {
      fail(safeError(e))
    }
  }
  return (
    <>
      <button
        className="ly-cctx-brief"
        type="button"
        onClick={() => set({ base: thread, value: item?.text ?? '' })}
        aria-haspopup="dialog"
        aria-label="固定要点"
        aria-description={title}
      >
        <Pin size={15} />
        固定要点
        <small>{title}</small>
        <ChevronRight size={16} />
      </button>
      {edit && (
        <Modal
          title="固定要点"
          small
          close={close}
          extra="ly-brief-sheet"
          hint="只在这条对话使用，不会替换原有问答。"
          foot={
            <>
              <button type="button" className="btn" onClick={close}>
                取消
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={
                  disabled ||
                  (!item && !edit.value.trim()) ||
                  (!moved && edit.value.trim() === item?.text) ||
                  edit.value.trim().length > briefLimit
                }
                onClick={save}
              >
                {!edit.value.trim() && item ? '确认清除' : moved ? '用于当前项目' : '保存要点'}
              </button>
            </>
          }
        >
          {(thread.historyRange || moved) && (
            <p className="footnote" role="status">
              {moved && '关联项目已变化。原要点暂停使用，请核对后再决定是否沿用。'}
              {thread.historyRange && '当前上文范围暂停使用要点，切回连续对话后生效。'}
            </p>
          )}
          <label className="field">
            <span>需要一直记住的要求</span>
            <textarea
              className="input"
              rows={6}
              value={edit.value}
              aria-describedby={hint}
              autoComplete="off"
              spellCheck={false}
              readOnly={disabled}
              placeholder="写下目标、术语或交付要求"
              onChange={(e) => {
                set({ ...edit, value: e.target.value })
                fail('')
              }}
            />
          </label>
          <div className="row spread">
            <small className="footnote" id={hint}>
              {number(edit.value.trim().length)} / {number(briefLimit)} 字符
            </small>
            {!!edit.value && !disabled && (
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  set({ ...edit, value: '' })
                  fail('')
                }}
              >
                清空文本
              </button>
            )}
          </div>
          <p className="footnote">
            连续对话发送普通提问时会把要点提供给当时选择的模型。不要放入密码或敏感内容。要点不会赋予工具权限。
          </p>
          <details>
            <summary>使用范围</summary>
            <p className="footnote">
              要点留在本机原对话中。切换模型后依然生效。联网、设备交办、窗口操作、计划步骤和独立编辑等请求不自动带入。其他设备可能看到已同步的回答。实际带入情况可在请求回查中查看。
            </p>
          </details>
          {disabled && (
            <p className="footnote" role="status">
              任务结束后可编辑。
            </p>
          )}
          {(error || edit.value.trim().length > briefLimit) && (
            <p role="alert" className="alert-panel">
              {error || '要点过长，请缩短后再保存。'}
            </p>
          )}
        </Modal>
      )}
    </>
  )
}
