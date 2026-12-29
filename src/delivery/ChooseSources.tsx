import { useMemo, useState } from 'react'
import { FileCode2, Send, ArrowRight } from 'lucide-react'
import type { Thread } from '../core/types'
import { safeError, scope, show, ui, threadById } from '../core/app'
import { selected } from '../core/material'
import { ownsComputer } from '../computer/session'
import { useConversationModel } from '../core/conversation-model'
import { Field, Modal, errorCaption } from '../ui/primitives'
import {
  type SourceVersion,
  SOURCE_LIMIT,
  originalFiles,
  fileProjection,
  sourceAttachment,
} from './source-review'
import './choose-sources.css'

function initial(version: SourceVersion) {
  const paths = version.set.files.map((f) => f.path)
  return version.set.files.reduce((n, f) => n + f.text.length + f.path.length + 5, 0) <= SOURCE_LIMIT
    ? paths
    : []
}

export default function ChooseSources({
  thread,
  choices,
  close,
  send,
}: {
  thread: Thread
  choices: SourceVersion[]
  close: () => void
  send?: () => void
}) {
  const [index, pick] = useState(0)
  const [paths, update] = useState(() => initial(choices[0]))
  const [issue, fail] = useState('')
  const [original] = useState(() => ({
    owner: scope(),
    thread: ui().thread,
    draft: ui().draft,
    attachments: ui().attachments,
  }))
  const { binding } = useConversationModel(thread)
  const choice = choices[index]
  const { set } = choice
  const checked = useMemo(() => {
    if (!paths.length) return { length: 0, error: '请选择需要修改或作为参考的文件。' }
    try {
      const length = fileProjection(set, paths).length
      return {
        length,
        error: length > SOURCE_LIMIT ? '内容太长，请减少文件。也可以在编程台打开副本。' : '',
      }
    } catch (e) {
      return { length: 0, error: safeError(e) }
    }
  }, [set, paths])
  const valid = () => {
    const now = ui()
    return (
      now.thread === thread.id &&
      now.thread === original.thread &&
      original.owner === scope() &&
      now.draft === original.draft &&
      now.attachments === original.attachments &&
      !thread.origin
    )
  }
  function choose(attach: boolean) {
    if (!valid()) return fail('对话已更新，请重新选择。')
    if (attach) {
      try {
        if (ownsComputer(scope(), thread.id)) throw Error('请先结束窗口授权。')
        if (ui().attachments.some((f) => f.analysis || f.work))
          throw Error('请先移除其他修订件或本机分析表。')
        const file = sourceAttachment(original.owner, thread, choice, paths)
        originalFiles(original.owner, threadById(thread.id), file)
        if (ui().attachments.some((f) => f.sourceVersion && f.id !== file.id))
          throw Error('请每次修改一组源文件。')
        selected(file)
        show({ mode: ui().mode === 'execute' ? 'execute' : 'auto', web: 'off' })
      } catch (e) {
        fail(safeError(e))
        return
      }
    }
    close()
    if (send) send()
    else
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
  }
  return (
    <Modal
      title="继续修改文件"
      small
      close={close}
      extra="ly-choose-sources"
      hint="从这一版生成新副本。未选文件原样保留，不会改动电脑文件夹或运行程序。"
      foot={
        <>
          {send && (
            <button type="button" className="text-btn subtle" onClick={() => choose(false)}>
              只发原问题
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={!!checked.error || (!!send && !binding)}
            onClick={() => choose(true)}
          >
            {send ? <Send size={15} /> : <ArrowRight size={15} />}
            {send ? '带入并发送' : '带入当前对话'}
          </button>
        </>
      }
    >
      {choices.length > 1 ? (
        <Field label="选择修改起点">
          <select
            value={index}
            onChange={(e) => {
              const i = Number(e.target.value)
              pick(i)
              update(initial(choices[i]))
              fail('')
            }}
          >
            {choices.map((v, i) => (
              <option key={v.entry + v.set.id} value={i}>
                {i + 1} · {v.set.title} · {v.set.files.length} 个文件
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <strong className="ly-change-title">{set.title}</strong>
      )}
      <div className="ly-change-recap">
        <span>
          已选 {paths.length} / {set.files.length}　{checked.length.toLocaleString()} 字符
        </span>
        {set.files.length > 1 && (
          <button
            className="text-btn"
            onClick={() => {
              fail('')
              update(paths.length === set.files.length ? [] : set.files.map((f) => f.path))
            }}
          >
            {paths.length === set.files.length ? '取消全选' : '全选'}
          </button>
        )}
      </div>
      <div className="ly-source-selection">
        {set.files.map((f) => (
          <div key={set.id + f.path} className="ly-select-line">
            <label>
              <input
                type="checkbox"
                checked={paths.includes(f.path)}
                onChange={(e) => {
                  fail('')
                  update(e.currentTarget.checked ? [...paths, f.path] : paths.filter((k) => k !== f.path))
                }}
              />
              <FileCode2 size={16} />
              <strong>{f.path}</strong>
              <small>{f.text.split('\n').length} 行</small>
            </label>
            <details>
              <summary>查看内容</summary>
              <pre>{f.text}</pre>
            </details>
          </div>
        ))}
      </div>
      {errorCaption(issue || checked.error)}
      <p className="footnote">
        本轮会把勾选文件的完整内容附给当前模型，最多 96,000 字符。之前的消息仍按会话设置作为上下文。
        {send
          ? '当前方案为 ' + (binding?.name || '未选择') + '，发送后使用模型额度。'
          : '带入后先补充具体要求，发送前不调用模型。'}
      </p>
    </Modal>
  )
}
