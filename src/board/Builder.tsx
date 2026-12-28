import { useEffect, useRef, useState } from 'react'
import { FileUp, LoaderCircle, Sparkles } from 'lucide-react'
import type { BoardData, BoardProps, DiagramNode, Layout } from './contracts'
import { boardGuide } from './agent'
import { Preview } from './Art'
import { errorText, layouts, textLimit } from './model'
import { palettes } from './palette'
import { importText, unwrap } from './parse'
import { Alert, Dialog, Options } from './ui'

export type InputMode = 'outline' | 'ai' | 'file'
interface Props {
  api: BoardProps
  mode: InputMode
  branch?: DiagramNode
  close: () => void
  accept: (data: BoardData) => Promise<void>
}
const hints: Record<InputMode, string> = { outline: '粘贴大纲', ai: '描述生成', file: '打开文件' }
const sample = '# 课程调研\n- 研究问题\n  - 学生参与度\n  - 反馈时效\n- 资料来源\n  - 访谈与问卷'
const choices = { ...layouts } as Partial<typeof layouts>
delete choices.free

export function Builder({ api, mode, close, branch, accept }: Props) {
  const [tab, change] = useState(mode)
  const [input, type] = useState('')
  const [prompt, ask] = useState('')
  const [layout, layoutAs] = useState<Layout>('mind')
  const [name, fileName] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState('')
  const [preview, show] = useState<BoardData>()
  const job = useRef<AbortController | null>(null)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => () => job.current?.abort(), [])
  const reset = () => {
    show(undefined)
    fail('')
  }
  const read = async (entry: File) => {
    reset()
    wait('读取文件')
    try {
      if (!/\.(lyboard|json|txt|md|markdown)$/i.test(entry.name))
        throw new Error('请选择 .lyboard、JSON、Markdown 或纯文本大纲。')
      if (entry.size > textLimit * 4) throw new Error('文件过大，请按主题分拆。')
      const text = await entry.text()
      if (/\.(lyboard|json)$/i.test(entry.name) && !/^\s*[\[{]/.test(text))
        throw new Error('请检查白板 JSON 格式。')
      fileName(entry.name)
      show(importText(text, undefined, layout))
    } catch (e) {
      fail(errorText(e))
    } finally {
      wait('')
    }
  }
  const produce = async () => {
    reset()
    if (tab === 'file') {
      file.current?.click()
      return
    }
    const controller = new AbortController()
    job.current = controller
    try {
      if (tab === 'outline') {
        show(importText(input, undefined, layout))
        return
      }
      if (!api.generate) return
      wait('正在生成结构')
      const description = [
        boardGuide,
        '请只返回 JSON，选择 ' + layout + ' 布局。',
        branch
          ? '请扩展下面的节点。仅输出新增分支，不重复原节点。原节点：' +
            JSON.stringify({ label: branch.label, detail: branch.detail })
          : '',
        '用户要求：' + prompt.trim(),
      ]
        .filter(Boolean)
        .join('\n')
      const output = await api.generate(description, controller.signal)
      if (controller.signal.aborted) return
      if (!unwrap(output).startsWith('{')) throw new Error('模型没有返回结构化白板，可换一种描述重试。')
      show(importText(output))
    } catch (e) {
      if (!controller.signal.aborted) fail(errorText(e))
    } finally {
      job.current = null
      wait('')
    }
  }
  const apply = async () => {
    if (!preview || busy) return
    wait('正在保存')
    try {
      await accept(preview)
      close()
    } catch (e) {
      fail(errorText(e))
      wait('')
    }
  }
  const dismiss = () => {
    job.current?.abort()
    if (busy !== '正在保存') close()
  }
  return (
    <Dialog
      title={branch ? '扩展所选节点' : '创建图解'}
      close={dismiss}
      footer={
        <>
          {busy && job.current ? (
            <button className="btn" onClick={() => job.current?.abort()}>
              停止生成
            </button>
          ) : (
            <button className="btn" disabled={!!busy} onClick={preview ? reset : dismiss}>
              {preview ? '返回调整' : '取消'}
            </button>
          )}
          {preview ? (
            <button className="btn primary" disabled={!!busy} onClick={() => void apply()}>
              {branch ? '加入白板' : '创建并编辑'}
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={!!busy || (tab === 'ai' ? !prompt.trim() : tab === 'outline' && !input.trim())}
              onClick={() => void produce()}
            >
              {tab === 'ai' && <Sparkles size={16} />}
              {tab === 'file' ? '选择文件' : '生成预览'}
            </button>
          )}
        </>
      }
    >
      <div className="form-stack">
        <Alert error={error} />
        {busy ? (
          <div className="lyb-working" role="status">
            <LoaderCircle className="spin" size={22} />
            {busy}
          </div>
        ) : preview ? (
          <>
            <div className="lyb-preview" style={{ background: palettes[preview.theme].paper }}>
              <Preview data={preview} />
            </div>
            <div className="row-data">
              <strong>{preview.title}</strong>
              <small>
                {preview.nodes.length} 个节点 · {preview.edges.length} 条连线
              </small>
            </div>
          </>
        ) : (
          <>
            <div className="switch-tabs">
              {(['file', 'outline', 'ai'] as const)
                .filter((k) => k !== 'ai' || api.generate)
                .map((k) => (
                  <button
                    key={k}
                    data-active={k === tab}
                    onClick={() => {
                      change(k)
                      reset()
                    }}
                  >
                    {hints[k]}
                  </button>
                ))}
            </div>
            {tab === 'file' ? (
              <>
                <button
                  className="lyb-drop"
                  onClick={() => file.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (e.dataTransfer.files[0]) void read(e.dataTransfer.files[0])
                  }}
                >
                  <FileUp size={27} />
                  <strong>{name || '选择一份白板文件或大纲'}</strong>
                  <span>.lyboard · JSON · Markdown · TXT</span>
                </button>
                <p className="lyb-caption">从文件创建独立副本。可编辑白板会保留位置、配色和连线。</p>
              </>
            ) : tab === 'outline' ? (
              <label className="field">
                <span>Markdown、缩进列表或白板 JSON</span>
                <textarea
                  rows={8}
                  placeholder={sample}
                  value={input}
                  onChange={(e) => type(e.target.value)}
                  maxLength={textLimit}
                />
                <small>每级缩进两个空格或一个制表符。用「 | 」分隔节点和说明。</small>
              </label>
            ) : (
              <label className="field">
                <span>要画什么图？</span>
                <textarea
                  rows={5}
                  placeholder="例：按研究问题、抽样、资料收集与分析画出访谈研究路径，标出复核环节。"
                  value={prompt}
                  onChange={(e) => ask(e.target.value)}
                  maxLength={8000}
                />
                <small>
                  {branch
                    ? '只发送描述和所选节点「' + branch.label + '」的文字及说明。'
                    : '只将这段描述和图表要求发送给当前模型。'}
                  生成后可先审阅结构。
                </small>
              </label>
            )}
            <Options label="默认布局" value={layout} items={choices as typeof layouts} choose={layoutAs} />
          </>
        )}
      </div>
      <input
        ref={file}
        type="file"
        hidden
        accept=".lyboard,.json,.md,.markdown,.txt"
        onChange={(e) => {
          const entry = e.target.files?.[0]
          e.target.value = ''
          if (entry) void read(entry)
        }}
      />
    </Dialog>
  )
}
