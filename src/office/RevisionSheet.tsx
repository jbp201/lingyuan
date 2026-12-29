import { useEffect, useRef, useState } from 'react'
import { FilePenLine, Plus, Send } from 'lucide-react'
import { selected } from '../core/material'
import { newChat, safeError, scope, show, ui } from '../core/app'
import { kindLabels } from '../core/tools'
import { useConversationModel } from '../core/conversation-model'
import type { Thread } from '../core/types'
import { Field, Modal, Row, Spinner, Toggle, errorCaption } from '../ui/primitives'
import type { Editable } from './follow'
import { currentSource, forRevision, type WorkSource } from './follow-material'
import { selectionLabel, type WorkSelection } from './selection'
import { ownsComputer } from '../computer/session'
import './follow.css'

type Props = {
  thread: Thread
  items: Editable[]
  close: () => void
  send?: () => void
  part?: { selection: WorkSelection; revision: number }
}

export default function RevisionSheet({ thread, items, close, send, part }: Props) {
  const selection = part?.selection
  const [initial] = useState(() => ({ state: ui(), owner: scope() }))
  const { binding } = useConversationModel(thread)
  const [index, pick] = useState(0)
  const [current, load] = useState<WorkSource>()
  const [notes, include] = useState(false)
  const [issue, error] = useState('')
  const [busy, wait] = useState(false)
  const [revision, refresh] = useState(0)
  const alive = useRef(true)
  const submitting = useRef(false)
  const item = items[index]
  const owner = initial.owner
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    let active = true
    load(undefined)
    include(false)
    error('')
    void currentSource(item, owner)
      .then((value) => {
        if (active) load(value)
      })
      .catch((reason) => {
        if (active) error(safeError(reason))
      })
    return () => {
      active = false
    }
  }, [item, owner, revision])
  const match = () => {
    const state = ui()
    return (
      alive.current &&
      owner === scope() &&
      state.thread === thread.id &&
      !thread.origin &&
      state.page === initial.state.page &&
      (!send ||
        (state.draft === initial.state.draft &&
          state.mode === initial.state.mode &&
          state.attachments === initial.state.attachments &&
          !state.attachments.length))
    )
  }
  const focus = () =>
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
  const save = async (fresh = false) => {
    if (!current || submitting.current) return
    submitting.current = true
    wait(true)
    try {
      const checked = await currentSource(item, owner)
      if (!match()) throw Error('当前任务已改变，请关闭后重新选择。')
      if (checked.revision !== current.revision) throw Error('原件已更新，请刷新后重新核对。')
      if (ownsComputer(owner, thread.id)) throw Error('请先结束窗口授权，再修订作品。')
      const file = forRevision(checked, owner, notes, selection)
      if (fresh) {
        const skillId =
          item.kind === 'sheet' ? 'spreadsheet' : item.kind === 'slides' ? 'slides' : 'office-clerk'
        close()
        newChat(
          '请修订所选作品《' +
            checked.title +
            '》' +
            (selection ? '（' + selectionLabel(selection) + '）' : '') +
            '，保留原件并先展示差异。我的具体要求是',
          {
            mode: 'execute',
            skillId,
            attachments: [file],
          },
        )
        focus()
      } else {
        selected(file)
        show({ mode: ui().mode === 'execute' ? 'execute' : 'auto', web: 'off' })
        close()
        if (send) send()
        else focus()
      }
    } catch (e) {
      if (alive.current) error(safeError(e))
    } finally {
      submitting.current = false
      if (alive.current) wait(false)
    }
  }
  const source = current?.content
  const type =
    source?.kind === 'slides'
      ? source.slides.length + ' 页演示'
      : source?.kind === 'sheet'
        ? source.sheets.length + ' 张工作表'
        : source?.kind === 'document'
          ? source.text.length.toLocaleString() + ' 个字符'
          : kindLabels[item.kind]
  const plain = () => {
    if (!match()) {
      error('输入内容已更新，请关闭后重新发送。')
      return
    }
    close()
    send?.()
  }
  let candidate: string | undefined, problem: string | undefined
  if (current) {
    try {
      if (part && part.revision !== current.revision)
        throw Error('原件已有变动，请关闭此窗口并在预览里重新选择。')
      candidate = forRevision(current, owner, notes, selection).text
    } catch (e) {
      problem = safeError(e)
    }
  }
  return (
    <Modal
      title={selection ? '局部修订 · ' + selectionLabel(selection) : send ? '接着修改作品' : '准备修订副本'}
      close={close}
      extra="ly-revision"
      small
      hint={
        selection
          ? '只带入选定内容。保留其他部分，确认差异后生成完整副本。若不想带入本段对话的历史，请另开对话。'
          : send
            ? '可把当前版本带入本轮。只想提问时，选择「只发原问题」。'
            : '可以留在本对话继续，也可以另开对话。确认写入后会创建一份新作品。'
      }
      foot={
        <>
          {send ? (
            <button className="text-btn subtle" disabled={busy} onClick={plain}>
              只发原问题
            </button>
          ) : (
            <button
              className="text-btn subtle"
              disabled={busy || !candidate}
              onClick={() => void save(true)}
            >
              <Plus size={15} />
              另开对话
            </button>
          )}
          <button
            className="btn primary"
            disabled={busy || !candidate || (!!send && !binding)}
            onClick={() => void save()}
          >
            {busy ? <Spinner /> : send ? <Send size={15} /> : <FilePenLine size={15} />}
            {send ? '带入并发送' : '带入当前对话'}
          </button>
        </>
      }
    >
      <div className="form-stack">
        {items.length > 1 && (
          <Field label="选择这次修改的文件">
            <select
              value={index}
              disabled={busy}
              onChange={(e) => {
                load(undefined)
                pick(Number(e.target.value))
              }}
            >
              {items.map((f, i) => (
                <option value={i} key={f.id}>
                  {kindLabels[f.kind]} · {f.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        {current && (
          <div className="ly-revision-file">
            <strong>{current.title}</strong>
            <p>{type} · 原件保留</p>
            {selection && (
              <p className="footnote">
                {selection.kind === 'sheet'
                  ? '按原始数据和公式修订。单次最多改 150 格，新公式的引用也需在范围内。'
                  : '只改这页已有的文字。页序、其他页与配图保留。'}
              </p>
            )}
            {candidate && (
              <details>
                <summary>{selection ? '核对将带入的选区' : '查看将带入的内容'}</summary>
                <pre>{candidate}</pre>
              </details>
            )}
          </div>
        )}
        {!current && !issue && (
          <p className="footnote" role="status">
            <Spinner />
            正在读取本机作品…
          </p>
        )}
        {source?.kind === 'slides' && (
          <div className="group-list">
            <Row title="同时带上讲者备注" note="关闭时只提供页面文字，已有讲稿保留在本机。">
              <Toggle value={notes} label="同时带上讲者备注" onChange={include} />
            </Row>
          </div>
        )}
        {send && (
          <p className="ly-revision-plan">
            发送至 {binding?.name || '请先选择模型'}。请先核对内容，灵元会在保存新版本前展示修改差异。
          </p>
        )}
        <p className="footnote">
          只在这一轮附带本机文字，不上传原文件和配图。
          {send ? '发送后会使用模型额度。' : '带入草稿后可以检查附件，发送前不会调用模型。'}
        </p>
        {errorCaption(issue || problem)}
        {issue && (
          <button className="text-btn" disabled={busy} onClick={() => refresh((i) => i + 1)}>
            刷新当前版本
          </button>
        )}
      </div>
    </Modal>
  )
}
