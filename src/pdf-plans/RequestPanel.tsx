import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  FilePlus2,
  FileStack,
  FolderOpen,
  HardDrive,
  ScanLine,
  Sparkles,
  X,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import type { Source } from '../assemble/pages'
import { maxFile, MB } from '../assemble/pages'
import { available, describeSize, type Room } from './files'
import { examples } from './local'
import { manifest, maxExpression, maxInstruction } from './plan'
import { assertOwner } from './work'
import { threadById, ui } from '../core/app'

export type Mode = 'local' | 'model' | 'json'

export function RequestPanel({
  sources,
  room,
  setSources,
  mode,
  setMode,
  prompt,
  setPrompt,
  attachments,
  draftFiles,
  selectedDraft,
  add,
  works,
  sample,
  endpoint,
  unavailable,
  retryText,
}: {
  sources: Source[]
  room: Room
  setSources: (list: Source[]) => void
  mode: Mode
  setMode: (mode: Mode) => void
  prompt: string
  setPrompt: (value: string) => void
  attachments: number
  draftFiles: File[]
  selectedDraft: number
  add: (files: File[]) => void
  works: () => void
  sample: () => void
  endpoint?: string
  unavailable?: string
  retryText: boolean
}) {
  const picker = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const free = available(sources, room)
  const suggestions = examples(manifest(sources))
  const local = mode === 'local'
  const max = local ? maxExpression : maxInstruction
  function swap(i: number, j: number) {
    const next = sources.slice()
    ;[next[i], next[j]] = [next[j], next[i]]
    setSources(next)
  }
  return (
    <div className="pdpl-split">
      <section className="pdpl-input">
        <div className="pdpl-heading">
          <h3>
            <FileStack size={17} />
            本机原件
          </h3>
          {sources.length > 0 && (
            <span>
              {sources.length} 份 · {room.pages - free.pages} 页 · {describeSize(room.bytes - free.bytes)}
            </span>
          )}
        </div>
        <input
          hidden
          type="file"
          multiple
          accept=".pdf,application/pdf"
          data-pdf-plans-files=""
          ref={picker}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (files.length) add(files)
          }}
        />
        <div className="pdpl-selectors">
          {draftFiles.length > 0 && (
            <button className="btn" disabled={!free.sources} onClick={() => add(draftFiles)}>
              <FilePlus2 size={16} />
              加入草稿原件 · {draftFiles.length}
            </button>
          )}
          <button className="btn" disabled={!free.sources} onClick={() => picker.current?.click()}>
            <FilePlus2 size={16} />
            选择 PDF
          </button>
          <button className="btn" disabled={!free.sources} onClick={works}>
            <FolderOpen size={16} />
            科研办公
          </button>
        </div>
        {sources.length ? (
          <ul className="pdpl-sources">
            {sources.map((source, i) => (
              <li key={source.id}>
                <b className="pdpl-code">{source.id}</b>
                <div>
                  <strong title={source.file.name}>{source.file.name}</strong>
                  <small>
                    {source.count} 页 · {describeSize(source.file.size)}
                    {!!source.marked.length && ' · 含批注'}
                    {source.layers && ' · 含图层'}
                  </small>
                </div>
                <div className="pdpl-order">
                  <IconButton
                    label={'上移 ' + source.id}
                    icon={ArrowUp}
                    size={15}
                    disabled={!i}
                    onClick={() => swap(i, i - 1)}
                  />
                  <IconButton
                    label={'下移 ' + source.id}
                    icon={ArrowDown}
                    size={15}
                    disabled={i === sources.length - 1}
                    onClick={() => swap(i, i + 1)}
                  />
                  <IconButton
                    label={'移除 ' + source.id}
                    icon={X}
                    size={15}
                    onClick={() => setSources(sources.filter((s) => s !== source))}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="pdpl-blank">
            <div className="pdpl-art" aria-hidden>
              <span>A</span>
              <span>B</span>
            </div>
            <b>合并、提取、拆分或调整方向</b>
            <p>可分批添加。原件只在当前面板中使用。</p>
            <button className="text-btn" onClick={sample}>
              <BookOpen size={15} />
              用两份课堂样例试试
            </button>
          </div>
        )}
        <p className="pdpl-hint">
          {sources.length ? '代号保持不变，上下移动可改合并顺序。' : ''}单份不超过 {maxFile / MB}{' '}
          MB。合计不超过 {room.bytes / MB} MB、{room.pages} 页。
        </p>
        <p className="pdpl-hint">请选择你有权处理的 PDF。这里不上传原件，也不带入科研办公里的阅读笔记。</p>
        {!!selectedDraft && (
          <p className="pdpl-hint">
            已从当前草稿取用 {selectedDraft} 份原件。排页不发送普通对话，原有附件仍留在输入框。
          </p>
        )}
        {!!attachments && (
          <p className="pdpl-warn">
            对话里另有 {attachments} 个附件未加入本次排页。稍后发送普通对话时，请单独检查附件。
          </p>
        )}
      </section>
      <section className="pdpl-input">
        <div className="pdpl-heading">
          <h3>
            <ScanLine size={17} />
            排页要求
          </h3>
        </div>
        <div className="pdpl-modes" role="group" aria-label="排页方式">
          <button aria-pressed={local} onClick={() => setMode('local')}>
            <HardDrive size={16} />
            仅本机
          </button>
          <button aria-pressed={!local} onClick={() => setMode('model')}>
            <Sparkles size={16} />
            当前模型
          </button>
        </div>
        {local ? (
          <p className="pdpl-hint">本机识别常用页码要求。不调用模型，也不会自动改用在线处理。</p>
        ) : (
          <div>
            <p className="pdpl-hint">
              {endpoint
                ? '将使用 ' + endpoint + '。'
                : '当前模型不可用。' + (unavailable || '请先选择模型，或使用仅本机方式。')}
            </p>
            <p className="pdpl-hint">只请模型安排页序，可能产生用量。下一步先检查将发送的文字。</p>
            {retryText && (
              <label className="pdpl-checkbox">
                <input
                  type="checkbox"
                  checked={mode === 'json'}
                  onChange={(e) => setMode(e.target.checked ? 'json' : 'model')}
                />
                本次让模型仅回复结构化文字，不请求工具调用
              </label>
            )}
          </div>
        )}
        <textarea
          ref={input}
          aria-label="PDF 排页要求"
          placeholder={
            local
              ? sources.length > 1
                ? '例如「按当前顺序合并」或「各取首页」。指定页码时，写上方的原件代号。'
                : '例如「提取第 1 到 3 页」或「每 2 页一份」。'
              : '例如「将 A 的首页放在 B 的最后一页前，其他页按原顺序接在后面」'
          }
          rows={4}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
        <div className="pdpl-helper">
          <small className={prompt.trim().length > max ? 'pdpl-warn' : ''}>
            {prompt.trim().length} / {max}
          </small>
          {prompt && (
            <button
              className="text-btn"
              onClick={() => {
                setPrompt('')
                input.current?.focus()
              }}
            >
              清空要求
            </button>
          )}
        </div>
        {prompt.trim().length > max && <p className="pdpl-warn">要求过长，请精简至 {max} 字以内。</p>}
        {local && sources.length > 1 && (
          <p className="pdpl-hint">
            页码按每份原件单独算。例如{' '}
            <code>
              {sources[0].id}:1; {sources[1].id}:*
            </code>{' '}
            表示先放 {sources[0].id} 的首页，再接上 {sources[1].id} 的全部页。
          </p>
        )}
        {!!suggestions.length && (
          <div className="pdpl-chips" aria-label="填入示例要求">
            {suggestions.map((example) => (
              <button
                key={example.title}
                className="btn sm"
                title={example.text}
                onClick={() => {
                  setPrompt(example.text)
                  input.current?.focus()
                }}
              >
                {example.title}
              </button>
            ))}
          </div>
        )}
        <details className="pdpl-help">
          <summary>怎么写页码和分份</summary>
          <p>按 PDF 实际张序从 1 开始，和纸面印刷的页码可能不同。文件代号见原件列表。</p>
          <p>
            <code>A:3-1; B:2@90</code> 依次取 A 第 3、2、1 页，再接 B 第 2 页并顺时针转 90 度。
          </p>
          <p>
            <code>A:1-2 | A:3-5</code> 分为两份。竖线表示另起一份，分号表示接在同一份后面。
          </p>
          <p>
            <code>A:*</code> 全部页，<code>A:!2,4</code> 去掉第 2、4 页。需要保留其他页并旋转时可写「A 第 2
            页向右转 90 度」。
          </p>
          <p>按内容识别空白页、目录或章名需要你先找出页码。这里不读取 PDF 正文来理解指令。</p>
        </details>
      </section>
    </div>
  )
}

export function OfficePicker({
  owner,
  room,
  add,
  close,
}: {
  owner: string
  room: Room
  add: (ids: string[]) => void
  close: () => void
}) {
  const [list, setList] = useState<{ id: string; title: string; here: boolean }[]>()
  const [problem, setProblem] = useState('')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [limit, more] = useState(60)
  useEffect(() => {
    let active = true
    void (async () => {
      assertOwner(owner)
      const { listStudioItems } = await import('../studio/library')
      if (!active) return
      assertOwner(owner)
      const items = await listStudioItems(owner)
      if (active) {
        assertOwner(owner)
        const here = new Set<string>()
        const activeThread = threadById(ui().thread)
        if (activeThread && !activeThread.origin)
          for (const entry of activeThread.entries) {
            if (entry.role !== 'assistant' || entry.windowTask || entry.origin || entry.sentBy) continue
            for (const asset of entry.artifacts ?? []) if (asset.kind === 'pdf') here.add(asset.id)
          }
        setList(
          items
            .filter((s) => s.kind === 'pdf')
            .map(({ id, title }) => ({ id, title, here: here.has(id) }))
            .sort((a, b) => Number(b.here) - Number(a.here)),
        )
      }
    })().catch(() => {
      if (active) setProblem('暂时无法列出本机 PDF，请重新打开。')
    })
    return () => {
      active = false
    }
  }, [owner])
  const view = list?.filter((v) => v.title.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Modal
      title="从科研办公选择 PDF"
      extra="pdpl-modal"
      close={close}
      hint="按勾选顺序加入，只使用已保存的原 PDF。"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!picked.length} onClick={() => add(picked)}>
            加入 {picked.length} 份
          </button>
        </>
      }
    >
      <input
        className="pdpl-field"
        placeholder="按作品名搜索"
        aria-label="搜索 PDF 作品"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          more(60)
        }}
      />
      {problem ? (
        <p role="alert">{problem}</p>
      ) : !view ? (
        <Spinner />
      ) : !view.length ? (
        <p className="pdpl-hint">{list?.length ? '没有匹配的 PDF。' : '科研办公里还没有 PDF。'}</p>
      ) : (
        <ul className="pdpl-picker">
          {view.slice(0, limit).map((item) => {
            const slot = picked.indexOf(item.id)
            return (
              <li key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={slot >= 0}
                    disabled={slot < 0 && picked.length >= room.sources}
                    onChange={() =>
                      setPicked(slot >= 0 ? picked.filter((id) => id !== item.id) : [...picked, item.id])
                    }
                  />
                  <span>{item.title}</span>
                  {item.here && <small className="pdpl-here">本对话</small>}
                  {slot >= 0 && <b>{slot + 1}</b>}
                </label>
              </li>
            )
          })}
        </ul>
      )}
      {view && view.length > limit && (
        <button className="btn sm" onClick={() => more(limit + 60)}>
          显示更多
        </button>
      )}
    </Modal>
  )
}
