import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  AlignLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Download,
  FilePenLine,
  FolderOpen,
  History,
  Redo2,
  Save,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react'
import { openStudio, safeError, scope, short, toast, warn, when } from '../core/app'
import { busy } from '../core/runner'
import type { Thread } from '../core/types'
import { platform } from '../platform'
import { Draft } from '../studio/session'
import { fileStem, type Work, type Paper } from '../studio/model'
import { createWork, flushStudioItem, loadWork, registerSave } from '../studio/library'
import { trackDeparture, waitForDeparture } from '../studio/recovery'
import { selectedRange, sourceLine, saveVersion, reviewOf } from '../studio/documents/review/notes'
import { outlineOf } from '../studio/documents/thesis/plan'
import { revealOffset, words } from '../studio/documents/editor-tools'
import { Confirm, Field, IconButton, Modal, Spinner, errorCaption } from '../ui/primitives'
import { changeTarget, choosePaper, closeWriter, type Target } from './state'
import { activeDocument, type Slice } from './submit'
import { selectionLimit, writingPair } from './contracts'
import Library from './Library'
import Prompt from './Prompt'
import Revision from './Revision'
import WriteAnswer from './WriteAnswer'
const Preview = lazy(() => import('./Preview'))

type Props = { thread: Thread; target: Target }
function Bar({ thread, paper }: { thread: Thread; paper?: boolean }) {
  return (
    <header className="ly-writing-bar">
      <b>
        <FilePenLine size={17} />
        并排写作
      </b>
      <div className="row">
        {paper && (
          <button className="text-btn" onClick={() => choosePaper(thread.id)}>
            <FolderOpen size={15} />
            换文稿
          </button>
        )}
        <IconButton label="收起写作区" icon={X} size={16} onClick={closeWriter} />
      </div>
    </header>
  )
}

export default function Pane({ thread, target }: Props) {
  const [state, set] = useState<{ key: string; draft?: Draft; issue?: string }>()
  const [again, retry] = useState(0)
  const key = target.document
  useEffect(() => {
    if (!key) {
      set(undefined)
      return
    }
    let live = true,
      release: (() => void) | undefined,
      session: Draft | undefined
    const owner = scope()
    const load = async () => {
      await waitForDeparture(owner)
      await flushStudioItem(key, owner)
      const work = await loadWork(key, owner)
      if (!live || scope() !== owner) return
      if (work.kind !== 'document' || work.content.kind !== 'document')
        throw Error('目前支持在对话旁编辑文稿。')
      const draft = (session = new Draft(work, owner))
      release = registerSave(owner, key, draft.flush)
      set({ key, draft })
    }
    void load().catch((e) => {
      if (live && scope() === owner) set({ key, issue: safeError(e) })
    })
    return () => {
      live = false
      release?.()
      if (session)
        trackDeparture(
          owner,
          session.flush().catch((e) => {
            if (scope() === owner) warn(e)
          }),
        )
    }
  }, [key, again])
  if (!key)
    return (
      <>
        <Bar thread={thread} />
        <Library thread={thread} />
      </>
    )
  if (state?.key === key && state.draft)
    return <Manuscript key={key} thread={thread} target={target} draft={state.draft} />
  return (
    <>
      <Bar thread={thread} paper />
      <div className="ly-writing-loading">
        {state?.key === key && state.issue ? (
          <>
            <span>{state.issue}</span>
            <button className="btn" onClick={() => retry((n) => n + 1)}>
              重新打开
            </button>
          </>
        ) : (
          <>
            <Spinner />
            正在读取本机作品
          </>
        )}
      </div>
    </>
  )
}

const statusName = { ready: '已保存', dirty: '正在编辑', writing: '正在保存', error: '保存失败' }
// Selection APIs use LF offsets, including on Windows. Source anchors refer to the stored text.
function rawOffset(text: string, dom: number) {
  if (!text.includes('\r')) return dom
  let pos = 0
  for (let i = 0; i < dom && pos < text.length; i++, pos++)
    if (text[pos] === '\r' && text[pos + 1] === '\n') pos++
  return pos
}
function domOffset(text: string, raw: number) {
  return text.includes('\r') ? text.slice(0, raw).replace(/\r\n/g, '\n').length : raw
}
function preserveLines(source: string, next: string) {
  if (!source.includes('\r')) return next
  const normalized = source.replace(/\r\n?/g, '\n')
  let from = 0,
    left = normalized.length,
    right = next.length
  while (from < left && from < right && normalized[from] === next[from]) from++
  while (left > from && right > from && normalized[left - 1] === next[right - 1]) {
    left--
    right--
  }
  return (
    source.slice(0, rawOffset(source, from)) +
    next.slice(from, right).replace(/\n/g, source.includes('\r\n') ? '\r\n' : '\n') +
    source.slice(rawOffset(source, left))
  )
}

type Menu = 'outline' | 'history' | 'export' | 'version' | 'recover'
function Manuscript({ thread, target, draft }: Props & { draft: Draft }) {
  const view = useSyncExternalStore(draft.subscribe, draft.read)
  const work = view.work as Work<Paper>
  const owner = draft.scope
  const paper = work.content
  const [pane, set] = useState<'edit' | 'preview'>('edit')
  const [menu, open] = useState<Menu>()
  const [range, remember] = useState({ from: 0, to: 0 })
  const [slice, ask] = useState<Slice>()
  const [name, rename] = useState('')
  const [error, fail] = useState('')
  const [saving, lock] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const top = useRef(0)
  const headings = useMemo(() => outlineOf(paper.text), [paper.text])
  const count = useMemo(() => words(paper.text), [paper.text])
  const entries = useMemo(() => {
    const lookup = new Map(thread.entries.map((m) => [m.id, m]))
    return thread.entries
      .flatMap((reply) => {
        if (!reply.writingResult) return []
        const item = writingPair(thread, reply, lookup.get(reply.writingResult.request))
        return item?.target.id === work.id ? [item] : []
      })
      .reverse()
  }, [thread, work.id])
  const current = entries.find((item) => item.reply.id === target.result)
  const inserting =
    target.insert &&
    thread.entries.find(
      (e) => e.id === target.insert && e.role === 'assistant' && e.state === 'done' && !!e.text,
    )
  useLayoutEffect(() => {
    const node = area.current
    if (!node) return
    node.setSelectionRange(range.from, range.to)
    node.scrollTop = top.current
  }, [pane, !!current])
  const pending = entries.filter(
    (item) => !item.reply.writingResult?.resolution && item.reply.state === 'done',
  )
  const valid = () => activeDocument(thread.id, work.id, owner)
  const close = () => {
    open(undefined)
    fail('')
  }
  const rememberSelection = () => {
    const node = area.current
    if (node) remember({ from: node.selectionStart, to: node.selectionEnd })
  }
  const selected = () => {
    const node = area.current
    const text = paper.text
    const from = rawOffset(text, node?.selectionStart ?? range.from)
    const to = rawOffset(text, node?.selectionEnd ?? range.to)
    return selectedRange(text, from, to)
  }
  const request = () => {
    const choice = selected()
    if (!choice.quote.trim()) {
      toast('先选中文字，或把光标放在要改写的段落中。', 'alert')
      area.current?.focus()
      return
    }
    if (choice.quote.length > selectionLimit)
      return toast('一次最多修改 ' + selectionLimit.toLocaleString() + ' 个字符，请缩小选段。', 'alert')
    ask({ ...choice, revision: work.revision })
  }
  const reveal = (start: number, length: number) => {
    close()
    set('edit')
    changeTarget({ result: undefined, mobile: 'paper' })
    requestAnimationFrame(() => {
      const node = area.current
      const doc = draft.read().work.content
      if (!node || doc.kind !== 'document') return
      const from = domOffset(doc.text, start),
        to = domOffset(doc.text, start + length)
      if (matchMedia('(pointer:fine)').matches) node.focus({ preventScroll: true })
      node.setSelectionRange(from, to)
      rememberSelection()
      revealOffset(node, from)
    })
  }
  const launch = async () => {
    try {
      await draft.flush()
      if (valid())
        openStudio({
          kind: 'document',
          itemId: work.id,
          locator: {
            offset: rawOffset(paper.text, range.from),
            length: Math.max(0, rawOffset(paper.text, range.to) - rawOffset(paper.text, range.from)),
          },
        })
    } catch (e) {
      warn(e)
    }
  }
  const version = async () => {
    if (!name.trim()) return
    lock(true)
    fail('')
    try {
      draft.change(saveVersion(paper, name.trim()))
      await draft.flush()
      if (valid()) {
        close()
        toast('已保存正文版本，可在「科研办公 → 审阅」中比较。')
      }
    } catch (e) {
      fail(safeError(e))
    } finally {
      lock(false)
    }
  }
  const copy = async () => {
    const saved = await createWork(work.title + ' · 恢复副本', work.content, owner)
    if (!valid()) return
    await draft.discard()
    choosePaper(thread.id, saved.id)
    toast('当前内容已另存，未覆盖另一处的原件。')
  }
  const exportWord = async () => {
    lock(true)
    fail('')
    try {
      const { prepareWord } = await import('../studio/documents/docx-export')
      const result = await prepareWord(work.title, paper)
      if (!valid()) return
      await platform.saveFile(
        fileStem(work.title) + '.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        result.bytes,
      )
      if (valid()) {
        close()
        toast(
          result.warnings.length
            ? '已导出。请在完整编辑器核查 ' + result.warnings.length + ' 项转换提示。'
            : '已保存 Word 文稿。',
        )
      }
    } catch (e) {
      fail(safeError(e))
    } finally {
      lock(false)
    }
  }
  const working = !!busy(thread)
  const displayError = view.error || error
  const openHelp = () => open('history')
  return (
    <>
      <Bar thread={thread} paper />
      <div className="ly-writing-title">
        <input
          aria-label="文稿标题"
          value={work.title}
          maxLength={180}
          onChange={(e) => draft.rename(e.target.value)}
        />
        <span data-status={view.status}>
          {view.status === 'ready' && <Check size={13} />}
          {statusName[view.status]}
        </span>
      </div>
      {view.error && (
        <div className="ly-writing-alert" role="alert">
          <span>{view.error}</span>
          {view.status === 'error' && (
            <>
              <button className="text-btn" onClick={() => void draft.flush().catch(warn)}>
                重试
              </button>
              <button className="text-btn" onClick={() => open('recover')}>
                另存副本
              </button>
            </>
          )}
        </div>
      )}
      {current ? (
        <Revision
          draft={draft}
          work={work}
          pair={current}
          thread={thread}
          reveal={reveal}
          back={() => changeTarget({ result: undefined })}
        />
      ) : (
        <>
          <div className="ly-writing-tools">
            <div className="ly-writing-modes" role="group" aria-label="文稿视图">
              <button aria-pressed={pane === 'edit'} onClick={() => set('edit')}>
                编辑
              </button>
              <button aria-pressed={pane === 'preview'} onClick={() => set('preview')}>
                预览
              </button>
            </div>
            <IconButton label="文稿大纲" icon={AlignLeft} size={16} onClick={() => open('outline')} />
            <IconButton
              label="撤销正文修改"
              icon={Undo2}
              size={16}
              disabled={!view.undo}
              onClick={draft.undo}
            />
            <IconButton
              label="重做正文修改"
              icon={Redo2}
              size={16}
              disabled={!view.redo}
              onClick={draft.redo}
            />
            <IconButton
              label="保留当前版本"
              icon={Save}
              size={16}
              onClick={() => {
                rename('手动保留 · ' + when(Date.now()))
                open('version')
              }}
            />
            <IconButton label="导出 Word" icon={Download} size={16} onClick={() => open('export')} />
            <IconButton
              label="在科研办公编辑"
              icon={ArrowUpRight}
              size={16}
              onClick={() => void launch()}
            />
          </div>
          {pane === 'edit' ? (
            <textarea
              ref={area}
              className="ly-writing-text"
              aria-label="并排文稿正文"
              value={paper.text}
              placeholder={'在这里写下第一段…\n\n选中文字，可以让灵元润色、精简或调整结构。'}
              onChange={(e) =>
                draft.change({ ...paper, text: preserveLines(paper.text, e.target.value) }, 'body')
              }
              onSelect={rememberSelection}
              onScroll={(e) => {
                if (e.currentTarget.clientHeight) top.current = e.currentTarget.scrollTop
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || !(e.ctrlKey || e.metaKey)) return
                const code = e.key.toLowerCase()
                if (!['z', 'y', 's', 'enter'].includes(code)) return
                e.preventDefault()
                e.stopPropagation()
                if (code === 's') void draft.flush().catch(warn)
                else if (code === 'enter') {
                  if (!working) request()
                } else if (code === 'z' && !e.shiftKey) draft.undo()
                else draft.redo()
              }}
            />
          ) : (
            <Suspense
              fallback={
                <div className="ly-writing-loading">
                  <Spinner />
                  正在排版
                </div>
              }
            >
              <Preview work={work} reveal={reveal} />
            </Suspense>
          )}
        </>
      )}
      {!current && (
        <footer className="ly-writing-status">
          <span>
            {range.to > range.from && pane === 'edit'
              ? '已选 ' + (range.to - range.from).toLocaleString() + ' 字符'
              : count.toLocaleString() + ' 字词'}
          </span>
          <button className="text-btn" onClick={openHelp}>
            <History size={15} />
            建议{pending.length ? ' ' + pending.length : ''}
            <ChevronDown size={12} />
          </button>
          {pane === 'edit' ? (
            <button
              className="btn primary sm"
              disabled={working || !paper.text.trim() || view.status === 'error'}
              onClick={request}
            >
              <Sparkles size={15} />
              {range.to > range.from ? '修改选段' : '修改本段'}
            </button>
          ) : (
            <button className="btn sm" onClick={() => set('edit')}>
              回到编辑
            </button>
          )}
        </footer>
      )}
      {slice && <Prompt selection={slice} thread={thread} draft={draft} close={() => ask(undefined)} />}
      {inserting && (
        <WriteAnswer
          key={inserting.id}
          thread={thread.id}
          entry={inserting}
          work={work}
          draft={draft}
          from={rawOffset(paper.text, Math.min(range.from, paper.text.length))}
          to={rawOffset(paper.text, Math.min(range.to, paper.text.length))}
          reveal={reveal}
        />
      )}
      {menu === 'outline' && (
        <Modal title="文稿大纲" hint={work.title} close={close} small>
          <div className="ly-writing-books">
            {headings.map((h) => (
              <button
                key={h.at}
                onClick={() => reveal(h.at, 0)}
                style={{ paddingLeft: Math.min(45, h.level * 9) }}
              >
                <small>{sourceLine(paper.text, h.at)}</small>
                <b>{h.title}</b>
              </button>
            ))}
            {!headings.length && (
              <p className="footnote">在行首输入 #、## 或 ### 和一个空格，写出标题后可以在这里定位。</p>
            )}
          </div>
        </Modal>
      )}
      {menu === 'history' && (
        <Modal title="本次对话的修改建议" close={close} hint={work.title} small>
          <div className="ly-writing-books">
            {!entries.length && (
              <p className="footnote">
                选中一段文字并点击「修改选段」。建议会保留在其原对话里，便于日后对照。
              </p>
            )}
            {entries.map((item) => {
              const m = item.reply,
                result = m.writingResult?.resolution
              return (
                <button
                  key={m.id}
                  onClick={() => {
                    close()
                    changeTarget({ result: m.id, mobile: 'paper' })
                  }}
                >
                  <span>
                    <b>{short(item.quote, 60)}</b>
                    <small>
                      {when(m.at)} ·{' '}
                      {result === 'applied'
                        ? '曾应用'
                        : result === 'copy'
                          ? '已另存'
                          : result === 'dismissed'
                            ? '保留原文'
                            : m.state === 'done'
                              ? '待核对'
                              : m.state === 'running'
                                ? '正在生成'
                                : '未完成'}
                    </small>
                  </span>
                </button>
              )
            })}
          </div>
        </Modal>
      )}
      {menu === 'version' && (
        <Modal
          title="保留当前正文版本"
          hint={'使用 ' + reviewOf(paper).versions.length + ' / 20 个版本。可在完整编辑器中比较和恢复。'}
          close={close}
          small
          foot={
            <button
              className="btn primary"
              disabled={!name.trim() || saving}
              onClick={() => void version()}
            >
              保存版本
            </button>
          }
        >
          <Field label="版本名">
            <input value={name} onChange={(e) => rename(e.target.value)} maxLength={96} />
          </Field>
          {errorCaption(error)}
        </Modal>
      )}
      {menu === 'export' && (
        <Modal
          title="导出 Word 文稿"
          hint={work.title}
          close={close}
          small
          foot={
            <button className="btn primary" disabled={saving} onClick={() => void exportWord()}>
              {saving ? <Spinner /> : <Download size={16} />}保存 Word
            </button>
          }
        >
          <p className="footnote">
            导出当前正文、图表和版式，不附本机批注与历史。请在 Word
            中更新域并核实分页。需要匿名送审、保留批注或导出其他格式时，请打开完整编辑器。
          </p>
          <button className="text-btn" disabled={saving} onClick={() => void launch()}>
            <BookOpen size={15} />
            在科研办公编辑
          </button>
          {errorCaption(displayError)}
        </Modal>
      )}
      {menu === 'recover' && (
        <Confirm title="另存恢复副本？" action="另存" close={close} confirm={copy}>
          将未保存内容和现有审阅记录保存在新文稿中。原文件不会被覆盖。
        </Confirm>
      )}
    </>
  )
}
