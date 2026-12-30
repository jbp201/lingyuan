import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Download, FilePlus2, Play, RotateCcw, Square } from 'lucide-react'
import { id, safeError, scope, show, threadById, ui, toast } from '../core/app'
import { selected } from '../core/material'
import type { Attachment } from '../core/types'
import { scriptNames } from '../code/isolated'
import { platform } from '../platform'
import { Modal, Spinner, errorCaption } from './primitives'
import { evaluateSnippet, snippetPath, type Snippet, type SnippetRun } from './snippet'
import './snippet.css'
const Results = lazy(() => import('../code/python-project/Results'))
const MaterialPreview = lazy(() => import('./MaterialPreview'))

interface Props {
  source: Snippet
  thread: string
  message: string
  close: () => void
}
const status = { cancelled: '已停止', finished: '运行完成', failed: '执行出错', timeout: '运行超时' }
export default function SnippetRunner({ source, thread, message, close }: Props) {
  const [owner] = useState(scope)
  const [script, edit] = useState(source.text)
  const [stdin, input] = useState('')
  const [issue, report] = useState('')
  const [progress, stage] = useState('')
  const [last, complete] = useState<SnippetRun>()
  const [review, inspect] = useState(false)
  const [quote, pick] = useState<Attachment>()
  const [saving, write] = useState(false)
  const active = useRef<AbortController | undefined>(undefined)
  const output = useRef<HTMLElement>(null)
  const name = scriptNames[source.kind]
  const busy = !!progress
  const stale = !!last && (last.source !== script || last.stdin !== stdin)
  const material = last?.result.output
  const extra = !!(last?.data?.files.length || last?.data?.output.length)
  const valid = () => {
    const t = threadById(thread)
    return (
      scope() === owner &&
      !!t &&
      !t.origin &&
      t.entries.some((e) => e.id === message && e.role === 'assistant' && e.state === 'done')
    )
  }
  useEffect(
    () => () => {
      const run = active.current
      active.current = undefined
      run?.abort()
    },
    [],
  )
  const execute = async () => {
    if (active.current || saving || !script.trim()) return
    if (!valid()) return report('原对话已变化，请从回复重新打开。')
    const run = (active.current = new AbortController())
    stage('准备运行')
    report('')
    complete(undefined)
    try {
      const next = await evaluateSnippet({ kind: source.kind, text: script }, stdin, run.signal, stage)
      if (active.current === run && valid() && !run.signal.aborted) complete(next)
    } catch (error) {
      if (active.current === run && !run.signal.aborted) report(safeError(error))
    } finally {
      if (active.current === run) {
        active.current = undefined
        stage('')
        if (run.signal.aborted) report('已停止本次运行。')
        requestAnimationFrame(() => output.current?.focus({ preventScroll: false }))
      }
    }
  }
  const save = async (result = false) => {
    if (saving || busy) return
    const str = result ? material : script
    if (!str?.length) return
    write(true)
    report('')
    try {
      await platform.saveFile(
        result ? '运行输出.txt' : snippetPath(source.kind),
        'text/plain',
        new TextEncoder().encode(str),
      )
    } catch (e) {
      report(safeError(e))
    } finally {
      write(false)
    }
  }
  const take = (file: Attachment, inline = false) => {
    const state = ui()
    if (!valid() || state.thread !== thread || state.page !== 'thread')
      throw Error('请返回原对话后再引用运行结果。')
    if (inline) {
      const draft = [state.draft, '【' + file.name + '】\n' + file.text].filter(Boolean).join('\n\n')
      if (draft.length > 60000) throw Error('提问过长，请缩小选段或作为文字附件。')
      show({ draft })
    } else selected({ ...file, reuse: false })
    close()
    toast('已放入草稿，还没有发送。')
  }
  return (
    <Modal
      title={name + ' · 本机试运行'}
      hint="本机离线运行，仅使用框内代码和输入。关闭窗口后清空。"
      extra="ly-try"
      wide
      close={() => {
        if (!saving) {
          active.current?.abort()
          close()
        }
      }}
      foot={
        <>
          <button
            className="text-btn"
            disabled={busy || saving || !script.trim()}
            onClick={() => void save()}
          >
            <Download size={15} />
            保存代码
          </button>
          {busy ? (
            <button className="btn" onClick={() => active.current?.abort()}>
              <Square size={14} />
              停止
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={saving || !script.trim() || script.length > 120000}
              onClick={() => void execute()}
            >
              <Play size={15} />
              {last ? '再运行一次' : '执行一次'}
            </button>
          )}
        </>
      }
    >
      <div className="ly-try-editor">
        <div className="ly-try-head">
          <strong>核对代码</strong>
          <small>{script.split('\n').length} 行</small>
          {script !== source.text && (
            <button disabled={busy} className="text-btn" onClick={() => edit(source.text)}>
              <RotateCcw size={14} />
              恢复原文
            </button>
          )}
        </div>
        <textarea
          aria-label="试运行代码"
          dir="ltr"
          spellCheck={false}
          readOnly={busy || saving}
          className="input"
          autoCapitalize="off"
          value={script}
          onChange={(e) => edit(e.target.value)}
        />
        {source.kind === 'python' ? (
          <details>
            <summary>标准输入{stdin ? ' · 已填写' : ''}</summary>
            <textarea
              className="input"
              rows={3}
              aria-label="标准输入"
              value={stdin}
              maxLength={24000}
              placeholder="每行一项"
              readOnly={busy}
              onChange={(e) => input(e.target.value)}
            />
          </details>
        ) : (
          <p className="footnote">独立脚本 · 不支持 DOM、Node.js 或外部依赖</p>
        )}
        {script.length > 120000 && <p className="alert-panel">代码超过 120,000 字符，请先缩小范围。</p>}
        {busy && (
          <p role="status">
            <Spinner /> {progress}
          </p>
        )}
        {errorCaption(issue)}
        {last && (
          <section className="ly-try-result" aria-label="试运行结果" ref={output} tabIndex={-1}>
            <div className="ly-try-head">
              <strong>{status[last.result.status]}</strong>
              <small>{(last.result.durationMs / 1000).toFixed(2)} 秒</small>
              {stale && <small>输入已改动，下面是上次结果。</small>}
            </div>
            {material ? (
              <pre tabIndex={0}>{material}</pre>
            ) : (
              <p className="footnote">{extra ? '结果可在下方打开。' : '这段代码没有打印文字。'}</p>
            )}
            {last.result.truncated && <p className="footnote">输出过长，只保留已显示的部分。</p>}
            <div className="ly-try-actions">
              {extra && (
                <button className="btn sm" onClick={() => inspect(true)}>
                  查看图表和文件
                </button>
              )}
              {material?.trim() && (
                <>
                  <button className="text-btn" disabled={saving} onClick={() => void save(true)}>
                    <Download size={15} />
                    另存输出
                  </button>
                  {ui().page === 'thread' && ui().thread === thread && (
                    <button
                      className="text-btn"
                      onClick={() =>
                        pick({
                          kind: 'file',
                          text: material,
                          name: name + ' 运行输出',
                          size: new Blob([material]).size,
                          id: id(),
                          excerpt: true,
                          reuse: false,
                        })
                      }
                    >
                      <FilePlus2 size={15} />
                      引用输出
                    </button>
                  )}
                </>
              )}
            </div>
          </section>
        )}
        <p className="footnote">
          {last ? '再次执行会替换本次结果。请先另存需要的文件。' : '请先核对代码。本机运行不消耗模型额度。'}
        </p>
      </div>
      {review && last?.data && (
        <Suspense fallback={<Spinner />}>
          <Results
            ephemeral
            run={{ title: name + ' 试运行', result: last.result, pythonResult: last.data }}
            close={() => inspect(false)}
          />
        </Suspense>
      )}
      {quote && (
        <Suspense fallback={<Spinner />}>
          <MaterialPreview
            file={quote}
            quote={{ source: '试运行输出', inline: (file) => take(file, true) }}
            change={(file) => take(file)}
            close={() => pick(undefined)}
          />
        </Suspense>
      )}
    </Modal>
  )
}
