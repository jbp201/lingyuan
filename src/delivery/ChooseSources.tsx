import { useMemo, useState } from 'react'
import { FileCode2, Send, ArrowRight } from 'lucide-react'
import type { Thread } from '../core/types'
import { safeError, scope, show, ui, threadById } from '../core/app'
import { selected } from '../core/material'
import { ownsComputer } from '../computer/session'
import { useConversationModel } from '../core/conversation-model'
import { Field, Modal, errorCaption } from '../ui/primitives'
import { focusNote, initialFiles, sameFiles, selectedFocus, type PageDraft } from './page/focus'
import { SelectedText } from './page/SelectedText'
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
  page,
}: {
  thread: Thread
  choices: SourceVersion[]
  close: () => void
} & ({ send?: () => void; page?: never } | { page: PageDraft; send?: never })) {
  const [index, pick] = useState(0)
  const [paths, update] = useState(() => (page ? initialFiles(page) : initial(choices[0])))
  const [withPosition, include] = useState(true)
  const [issue, fail] = useState('')
  const [original] = useState(() => ({
    owner: scope(),
    thread: ui().thread,
    draft: ui().draft,
    attachments: ui().attachments,
  }))
  const { binding } = useConversationModel(thread)
  const choice = choices[index]
  const svg = !!page && /\.svg$/iu.test(page.path)
  const { set } = choice
  const available = useMemo(() => selectedFocus(page?.focus, paths), [page?.focus, paths])
  const focus = withPosition ? available : undefined
  const checked = useMemo(() => {
    if (!paths.length) return { length: 0, error: '请选择需要修改或作为参考的文件。' }
    try {
      const length = fileProjection(set, paths, focus).length
      return {
        length,
        note:
          focus &&
          focusNote(
            focus,
            set.files.filter((f) => paths.includes(f.path)),
          ),
        error:
          length > SOURCE_LIMIT
            ? focus
              ? '定位和源码合计超过 96,000 字符。请减少文件或取消定位。'
              : '内容太长，请减少文件。也可以在编程台打开副本。'
            : '',
      }
    } catch (e) {
      return { length: 0, error: safeError(e) }
    }
  }, [set, paths, focus])
  const valid = () => {
    const now = ui()
    return (
      now.thread === thread.id &&
      now.thread === original.thread &&
      original.owner === scope() &&
      (!page || page.owner === original.owner) &&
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
        const file = sourceAttachment(original.owner, thread, choice, paths, focus)
        const current = originalFiles(original.owner, threadById(thread.id), file)
        if (page && (page.stale || !sameFiles(current, set)))
          throw Error('预览版本已变化，请从原消息重新打开文件核对。')
        if (ui().attachments.some((f) => f.sourceVersion && f.id !== file.id))
          throw Error('请每次修改一组源文件。')
        if (
          page &&
          ui().attachments.some(
            (f) =>
              f.id === file.id &&
              (f.sourceVersion?.owner !== original.owner ||
                f.sourceVersion.thread !== thread.id ||
                f.sourceVersion.entry !== choice.entry ||
                f.sourceVersion.bundle !== set.id),
          )
        )
          throw Error('草稿中已有其他版本的附件，请先在原对话核对。')
        const message = page?.requirement.trim()
          ? original.draft + (original.draft ? '\n\n' : '') + page.requirement
          : original.draft
        if (page && message.length > 60000) throw Error('合并后的草稿超过 60,000 字符，请先精简要求。')
        selected(file)
        show({
          mode: ui().mode === 'execute' ? 'execute' : 'auto',
          web: 'off',
          ...(page && { draft: message }),
        })
      } catch (e) {
        fail(safeError(e))
        return
      }
    }
    if (page) page.complete()
    else close()
    if (send && !page) send()
    else
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
  }
  return (
    <Modal
      title={page ? '核对修改范围' : '继续修改文件'}
      small={!page}
      close={close}
      extra={page ? 'ly-choose-sources ly-site-review' : 'ly-choose-sources'}
      hint={
        svg
          ? '请核对当前 SVG 的完整源码和修改要求。只放入本机草稿，发送后再由模型修订新副本。'
          : page
            ? '请检查勾选文件的完整源码。预览时输入的值不会带入，修改后生成新副本，原件保留。'
            : '从这一版生成新副本。未选文件原样保留，不会改动电脑文件夹或运行程序。'
      }
      foot={
        <>
          {page && (
            <button className="btn" type="button" onClick={close}>
              返回预览
            </button>
          )}
          {send && !page && (
            <button type="button" className="text-btn subtle" onClick={() => choose(false)}>
              只发原问题
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={page?.stale || !!checked.error || (!!send && !binding)}
            onClick={() => choose(true)}
          >
            {send ? <Send size={15} /> : <ArrowRight size={15} />}
            {page ? '放入对话草稿' : send ? '带入并发送' : '带入当前对话'}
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
      {page && (
        <div className="ly-site-scope">
          {page.stale && (
            <p role="alert" className="alert-panel">
              这份交付已变化，请返回预览，重新打开当前版本核对。
            </p>
          )}
          <label>
            修改要求
            <textarea
              aria-label="核对修改要求"
              value={page.requirement}
              rows={2}
              placeholder="也可以放入草稿后再补充"
              onChange={(e) => page.edit(e.target.value)}
            />
          </label>
          {original.draft && (
            <details>
              <summary>已有草稿会保留，要求追加在末尾</summary>
              <pre>{original.draft}</pre>
            </details>
          )}
          {original.attachments.length > 0 && (
            <details>
              <summary>原草稿中的 {original.attachments.length} 份材料也请一并核对</summary>
              <ul>
                {original.attachments.map((a) => (
                  <li key={a.id}>
                    <bdi>{a.name}</bdi> ·{' '}
                    {a.sourceVersion?.bundle === set.id ? '更新为本次范围和定位' : '保留在原草稿'}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {page.focus && (
            <label className="ly-site-include">
              <input
                type="checkbox"
                disabled={!available}
                checked={!!focus}
                onChange={(e) => include(e.target.checked)}
              />
              带入所选文件中的位置和预览宽度
            </label>
          )}
          {checked.note ? (
            <pre>{checked.note}</pre>
          ) : (
            <small>按一般修订处理，不带元素定位。请在要求里说明目标。</small>
          )}
          {focus && !paths.includes(page.path) && (
            <small>
              未选网页文件，只会带入勾选文件的定位信息。若样式由多个元素共用，建议一并核对 HTML。
            </small>
          )}
        </div>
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
            <SelectedText file={f} focus={checked.note ? focus : undefined} />
          </div>
        ))}
      </div>
      {errorCaption(issue || checked.error)}
      <p className="footnote">
        本轮会把勾选文件的完整内容附给当前模型，最多 96,000 字符。之前的消息仍按会话设置作为上下文。
        {page
          ? '先放入草稿，不调用模型。移除附件即可移除定位。'
          : send
            ? '当前方案为 ' + (binding?.name || '未选择') + '，发送后使用模型额度。'
            : '带入后先补充具体要求，发送前不调用模型。'}
      </p>
    </Modal>
  )
}
