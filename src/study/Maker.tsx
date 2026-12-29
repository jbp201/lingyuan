import { useMemo, useState, useRef } from 'react'
import {
  ArrowRight,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  Highlighter,
  ListChecks,
  Minus,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { safeError, short } from '../core/app'
import { Modal, IconButton, Field, errorCaption } from '../ui/primitives'
import { limits } from './core'
import { pairs, excerpt, cloze, modelInput } from './make'
import type { CardDraft, CardFace, StudyClip } from './types'
import Chooser from './Chooser'
import Generate from './Generate'
import Review, { type Batch } from './Review'

type Props = {
  existing: CardFace[]
  clips?: StudyClip[]
  accept: (cards: CardDraft[]) => Promise<void>
  close: () => void
}
type Step = 'work' | 'local' | 'review' | 'generate'
export default function Maker({ existing, clips, accept, close }: Props) {
  const [mode, switchTo] = useState<'clip' | 'pairs'>('clip')
  const [screen, show] = useState<Step>('work')
  const [typed, input] = useState('')
  const [list, write] = useState('')
  const [colon, separator] = useState(false)
  const [source, name] = useState('')
  const [batch, ready] = useState<Batch>()
  const [book, choose] = useState(clips || [])
  const [query, search] = useState('')
  const [at, page] = useState(0)
  const [mark, select] = useState([0, 0])
  const [issue, fail] = useState('')
  const [chosen, collect] = useState<StudyClip[]>([])
  const [send, set] = useState<StudyClip[]>([])
  const area = useRef<HTMLTextAreaElement>(null)
  const filtered = useMemo(() => {
    const find = query.trim().toLocaleLowerCase()
    return find ? book.filter((item) => item.text.toLocaleLowerCase().includes(find)) : book
  }, [book, query])
  const fromFile = book.length > 0
  const current: StudyClip | undefined = fromFile
    ? filtered[at]
    : { text: typed, source: source.trim() || undefined }
  const [a, b] = mark
  const selected = !!current && a < b && !!current.text.slice(a, b).trim()
  const narrow = () => {
    if (!current || !current.text.trim()) throw Error('请先选择有内容的材料。')
    return selected ? excerpt(current, a, b) : { ...current, text: current.text.trim() }
  }
  const go = (to: number) => {
    select([0, 0])
    fail('')
    page(to)
    if (area.current) {
      area.current.setSelectionRange(0, 0)
      area.current.scrollTop = 0
    }
  }
  const start = (items: StudyClip[]) => {
    search('')
    choose(items)
    go(0)
    show('work')
  }
  const preview = (value: Batch) => {
    ready(value)
    show('review')
    fail('')
  }
  const run = (cmd: 'blank' | 'pairs' | 'add' | 'ai' | 'many') => {
    fail('')
    try {
      if (cmd === 'pairs') return preview(pairs(list, colon))
      if (cmd === 'blank') {
        if (!current) return
        return preview({ cards: [cloze(current, a, b)], issues: [] })
      }
      if (cmd === 'many' || cmd === 'add') {
        const values = cmd === 'many' ? filtered : [narrow()]
        const same = (t: StudyClip, v: StudyClip) =>
          v.origin?.key === t.origin?.key && v.origin?.cue === t.origin?.cue && v.text === t.text
        const next = chosen.concat(values.filter((v) => !chosen.some((c) => same(c, v))))
        if (next.length === chosen.length) throw Error('这段文字已在本次选段中。')
        modelInput(next, 1)
        collect(next)
        if (cmd === 'add' && fromFile && at + 1 < filtered.length) go(at + 1)
        return
      }
      const items = chosen.length ? chosen : [narrow()]
      modelInput(items, 1)
      set(items)
      show('generate')
    } catch (error) {
      fail(safeError(error))
    }
  }
  if (screen === 'local') return <Chooser select={start} back={() => show('work')} />
  if (screen === 'generate') return <Generate clips={send} back={() => show('work')} done={preview} />
  if (screen === 'review' && batch)
    return (
      <Review batch={batch} existing={existing} accept={accept} back={() => show('work')} close={close} />
    )
  return (
    <Modal
      title="从材料制卡"
      close={close}
      wide
      extra="ly-learn-modal"
      hint="本机整理不调用模型。选中词语可以制作填空卡，也可核对一组原文后请模型提问。"
      foot={
        <>
          {mode === 'pairs' ? (
            <button className="btn primary" disabled={!list.trim()} onClick={() => run('pairs')}>
              <ListChecks size={16} />
              预览问答
            </button>
          ) : (
            <>
              {batch && (
                <button className="text-btn" onClick={() => show('review')}>
                  上次预览
                </button>
              )}
              <button className="btn" disabled={!selected} onClick={() => run('blank')}>
                <Highlighter size={15} />
                做填空卡
              </button>
              <button
                className="btn primary"
                disabled={!chosen.length && !current?.text.trim()}
                onClick={() => run('ai')}
              >
                <Sparkles size={15} />
                智能出题
                <ArrowRight size={14} />
              </button>
            </>
          )}
        </>
      }
    >
      <div className="form-stack">
        <div className="lys-switches">
          <button
            aria-pressed={mode === 'clip'}
            onClick={() => {
              switchTo('clip')
              fail('')
            }}
          >
            原文选段
          </button>
          <button
            aria-pressed={mode === 'pairs'}
            onClick={() => {
              switchTo('pairs')
              fail('')
            }}
          >
            按行制卡
          </button>
        </div>
        {mode === 'pairs' ? (
          <>
            <Field
              label="粘贴问答"
              hint="每行一个问答，默认用 Tab、=>、:: 或 → 分开。也可切换为中英文冒号。"
            >
              <textarea
                aria-label="粘贴问答"
                maxLength={800000}
                rows={10}
                placeholder={
                  '怎样区分缺失值与零？ => 缺失是没有观测，零是已观测的数值。\n论文中的 DOI 有什么用？ => 持久标识并定位数字对象。'
                }
                value={list}
                onChange={(e) => write(e.target.value)}
              />
            </Field>
            <label className="row">
              <input type="checkbox" checked={colon} onChange={(e) => separator(e.target.checked)} />
              按第一个中英文冒号分隔
            </label>
          </>
        ) : (
          <>
            <div className="row spread wrap">
              <button className="btn sm" onClick={() => show('local')}>
                <BookOpenText size={16} />
                从本机资料选择
              </button>
              {fromFile ? (
                <button className="text-btn" onClick={() => start([])}>
                  改为粘贴原文
                </button>
              ) : (
                <small>可引用笔记、办公作品、回复和文字稿</small>
              )}
            </div>
            {fromFile && (
              <>
                <div className="lys-clip-nav">
                  <div className="search-box">
                    <Search size={15} />
                    <input
                      type="search"
                      value={query}
                      aria-label="在原文中查找"
                      placeholder="在原文中查找"
                      onChange={(e) => {
                        search(e.target.value)
                        go(0)
                      }}
                    />
                  </div>
                  <div className="row">
                    <IconButton
                      icon={ChevronLeft}
                      label="上一段原文"
                      disabled={!at}
                      onClick={() => go(at - 1)}
                    />
                    <input
                      type="number"
                      className="input"
                      min={1}
                      max={filtered.length || 1}
                      aria-label="材料段号"
                      value={filtered.length ? at + 1 : 0}
                      onChange={(e) => {
                        const n = Number(e.target.value)
                        if (Number.isInteger(n) && n >= 1 && n <= filtered.length) go(n - 1)
                      }}
                    />
                    <small>/ {filtered.length}</small>
                    <IconButton
                      icon={ChevronRight}
                      label="下一段原文"
                      disabled={at >= filtered.length - 1}
                      onClick={() => go(at + 1)}
                    />
                  </div>
                </div>
                {current ? (
                  <b className="lys-origin">{current.source}</b>
                ) : (
                  <p className="footnote">没有符合查找条件的文字。</p>
                )}
              </>
            )}
            {!fromFile && (
              <Field label="来源名称">
                <input
                  aria-label="原文来源"
                  value={source}
                  maxLength={limits.source}
                  placeholder="选填，例如课程讲义第 3 页"
                  onChange={(e) => name(e.target.value)}
                />
              </Field>
            )}
            {current && (
              <>
                <textarea
                  className="input lys-passage"
                  ref={area}
                  aria-label="制卡原文"
                  value={current.text}
                  rows={7}
                  readOnly={fromFile}
                  placeholder="粘贴一段话。用鼠标或长按选中想考自己的词，再点「做填空卡」。"
                  maxLength={120000}
                  onChange={(e) => {
                    input(e.target.value)
                    select([0, 0])
                  }}
                  onSelect={(e) => select([e.currentTarget.selectionStart, e.currentTarget.selectionEnd])}
                />
                <div className="row spread wrap">
                  <small>
                    {selected
                      ? '已选 ' + (b - a) + ' 字符'
                      : '本段 ' + current.text.length.toLocaleString() + ' 字符'}
                  </small>
                  <div className="row wrap">
                    {fromFile && filtered.length > 1 && filtered.length <= 12 && (
                      <button className="text-btn" onClick={() => run('many')}>
                        选取这 {filtered.length} 段
                      </button>
                    )}
                    <button className="text-btn" onClick={() => run('add')} disabled={!current.text.trim()}>
                      <Plus size={14} />
                      {selected ? '加入选中文字' : '加入本段'}
                    </button>
                  </div>
                </div>
              </>
            )}
            {!!chosen.length && (
              <section className="lys-basket">
                <div className="row spread">
                  <b>
                    已选 {chosen.length} 段 · {chosen.reduce((sum, c) => sum + c.text.length, 0)} 字符
                  </b>
                  <button className="text-btn" onClick={() => collect([])}>
                    <Minus size={15} />
                    清空选段
                  </button>
                </div>
                {chosen.map((it, i) => (
                  <div key={i} className="row spread">
                    <span>
                      {i + 1}. {short(it.text, 72)}
                    </span>
                    <IconButton
                      label={'移除选段 ' + (i + 1)}
                      icon={X}
                      onClick={() => collect(chosen.filter((_, j) => i !== j))}
                    />
                  </div>
                ))}
              </section>
            )}
            <p className="footnote">
              {chosen.length ? '智能出题只使用已选列表中的段落。' : '智能出题会预览当前选中的文字或整段。'}
              一次最多 12 段，共 7,200 字符，核对后再发送。
            </p>
          </>
        )}
        {errorCaption(issue)}
      </div>
    </Modal>
  )
}
