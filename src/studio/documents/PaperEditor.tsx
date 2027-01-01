import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bold,
  Braces,
  Captions,
  ClipboardCheck,
  Superscript,
  MessagesSquare,
  Presentation,
  GalleryVerticalEnd,
  Heading2,
  ImagePlus,
  Italic,
  List,
  ListTree,
  Quote,
  Search,
  Settings2,
  Sparkles,
  Table2,
  TextQuote,
} from 'lucide-react'
import { PaperPreview } from './PaperPreview'
import { Assistant, Button, Dialog, Empty, Tabs, useStudio, Toolstrip, type EditorProps } from '../shared'
import { budget, figureKey, readFigure } from '../media'
import { CitationDialog } from './CitationDialog'
import {
  allocateCitationKey,
  publicSource,
  citationLocation,
  citeLabels,
  compileCitations,
  reservedKeys,
} from '../research/citations'
import type { Start } from './refproof/changes'
import { type Paper, type PaperStyle } from '../model'
import { PaperFormat, PaperCheck } from './PaperOptions'
import { words, revealOffset, insertFootnote } from './editor-tools'
import { previewMath } from './typesetting'
import { FormulaDialog, FootnoteDialog } from './FormulaDialog'
import './paper.css'
import { outlineOf } from './thesis/plan'
import { paperOffsets } from './paper-offsets'

const CreateDeck = lazy(() => import('../slides/CreateDeck'))
const PosterEditor = lazy(() => import('../poster'))
const ReviewDesk = lazy(() => import('./review/ReviewDesk'))

const ThesisDialog = lazy(() => import('./thesis'))
const CaptionDialog = lazy(() => import('./thesis/CaptionDialog'))
const CrossReferences = lazy(() => import('./crossrefs'))
const RefProof = lazy(() => import('./refproof'))

type Pane = 'source' | 'both' | 'view'
type Tool =
  | 'format'
  | 'thesis'
  | 'caption'
  | 'crossrefs'
  | 'refproof'
  | 'outline'
  | 'search'
  | 'cite'
  | 'ai'
  | 'check'
  | 'formula'
  | 'footnote'
  | 'review'
  | 'presentation'
  | 'poster'

const pageStyles: Record<PaperStyle, string> = { paper: '论文', report: '报告', memo: '简报' }
export default function PaperEditor({ value, title, id, change, locator }: EditorProps<Paper>) {
  const { run, notify } = useStudio()
  const figurePick = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  const [pane, setPane] = useState<Pane>('both')
  const [tool, setTool] = useState<Tool>()
  const [repair, preset] = useState<{ seed?: Start; origin?: Paper }>()
  const resumeCitations = tool === 'refproof' && repair?.origin === value
  const proofSource = useRef(value)
  proofSource.current = value
  const [range, setRange] = useState([0, 0])
  const [find, setFind] = useState('')
  const [replace, setReplace] = useState('')
  const [sync, setSync] = useState(true)
  const mode = narrow && pane === 'both' ? 'source' : pane
  const { text, references, citationStyle } = value
  const offsets = useMemo(() => paperOffsets(text), [text])
  const latestOffsets = useRef(offsets)
  latestOffsets.current = offsets
  const [arrival, arrive] = useState<{ line: number; from: number; to: number }>()
  useEffect(() => {
    if (!arrival) return
    const timer = window.setTimeout(() => arrive(undefined), 6500)
    return () => window.clearTimeout(timer)
  }, [arrival])
  useEffect(() => arrive(undefined), [text, id])
  const citations = useMemo(
    () => compileCitations(text, references, citationStyle),
    [text, references, citationStyle],
  )
  const structure = useMemo(() => outlineOf(text), [text])
  const count = useMemo(() => words(text), [text])
  const reading = useMemo(() => previewMath(citations.markdown), [citations.markdown])
  const hits = find ? text.split(find).length - 1 : 0
  const close = () => {
    setTool(undefined)
    preset(undefined)
  }
  const proof = (item?: Start) => {
    preset({ seed: item, origin: tool === 'cite' ? value : undefined })
    setTool('refproof')
  }
  const patch = (item: Partial<Paper>, group?: string) => change({ ...value, ...item }, group)
  const selection = (): [number, number] =>
    area.current
      ? [offsets.toSource(area.current.selectionStart), offsets.toSource(area.current.selectionEnd)]
      : [text.length, text.length]

  useEffect(() => {
    const observer = new ResizeObserver(([size]) => setNarrow(size.contentRect.width < 780))
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const target =
      locator?.sourceKey && locator.offset === undefined
        ? citationLocation(text, locator.sourceKey)
        : locator
    if (target?.offset === undefined) {
      if (locator?.sourceKey) notify('正文中未找到该题录的引文标记。可以在「引文」中查看题录。')
      return
    }
    if (mode === 'view') setPane('source')
    const at = Math.min(text.length, Math.max(0, target.offset))
    const end = Math.min(text.length, at + Math.max(0, target.length ?? 0))
    const frame = requestAnimationFrame(() => {
      const input = area.current
      if (!input) return
      const start = offsets.toView(at),
        stop = offsets.toView(end)
      if (matchMedia('(pointer:fine)').matches) input.focus({ preventScroll: true })
      else {
        const line = input.value.slice(0, start).split('\n').length
        arrive({ line, from: start, to: stop })
      }
      input.setSelectionRange(start, stop)
      revealOffset(input, start)
    })
    return () => cancelAnimationFrame(frame)
  }, [locator])
  function focus(at: number, end = at, scroll = false, mapping?: ReturnType<typeof paperOffsets>) {
    if (mode === 'view') setPane('source')
    requestAnimationFrame(() => {
      const input = area.current
      if (!input) return
      input.focus()
      const index = mapping ?? latestOffsets.current
      input.setSelectionRange(index.toView(at), index.toView(end))
      if (scroll) revealOffset(input, index.toView(at))
    })
  }
  function splice(start: number, end: number, insert: string, extra: Partial<Paper> = {}) {
    patch({ text: text.slice(0, start) + insert + text.slice(end), ...extra })
    focus(start + insert.length)
  }
  function revealReference(body: string, at: number, end: number) {
    close()
    focus(at, end, true, paperOffsets(body))
  }
  function wrap(prefix: string, suffix: string, fallback: string) {
    const [a, b] = selection()
    const selected = text.slice(a, b) || fallback
    splice(a, b, prefix + selected + suffix)
    focus(a + prefix.length, a + prefix.length + selected.length)
  }
  function lines(prefix: string) {
    const [a, b] = selection()
    const beginning = text.lastIndexOf('\n', Math.max(-1, a - 1)) + 1
    const target = text
      .slice(beginning, b)
      .split('\n')
      .map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : prefix + line))
    splice(beginning, b, target.join('\n'))
  }
  function insertFigure(file?: File) {
    if (!file) return
    const [a, b] = selection()
    run('正在处理插图', async () => {
      if (file.size > 14 * 1024 * 1024) throw new Error('单张插图不能超过 14 MB。')
      const picture = await readFigure(new Uint8Array(await file.arrayBuffer()), file.type)
      const saved = Object.fromEntries(
        Object.entries(value.figures || {}).filter(
          ([id]) =>
            text.includes(id) ||
            value.review?.versions.some((version) => version.text.includes(id)) ||
            value.review?.threads.some(
              (thread) => thread.original.includes(id) || thread.suggestion?.includes(id),
            ),
        ),
      )
      budget(Object.values(saved), picture)
      const id = figureKey()
      const caption = (text.slice(a, b) || file.name.replace(/\.[^.]+$/, ''))
        .replace(/[\[\]\n]/g, ' ')
        .slice(0, 160)
      splice(a, b, '\n\n![' + caption + '](' + id + ')\n\n', { figures: { ...saved, [id]: picture } })
    })
  }
  function show(next: Tool) {
    let positions = selection()
    if (next === 'review') {
      const picked = window.getSelection()
      const quote = picked?.toString().trim()
      if (quote && preview.current?.contains(picked?.anchorNode || null)) {
        const at = text.indexOf(quote)
        if (at < 0 || text.indexOf(quote, at + 1) >= 0) {
          notify('无法在源码中唯一定位，请在编辑区选中原句。', true)
          if (mode === 'view') setPane('source')
          return
        }
        positions = [at, at + quote.length]
      }
    }
    setRange(positions)
    if (next === 'search' && positions[0] !== positions[1]) setFind(text.slice(...positions))
    setTool(next)
  }
  const selected = text.slice(range[0], range[1])
  const pending = value.review?.threads.filter((t) => t.status === 'open').length || 0
  const footnoteKey = () => {
    let id = 1
    while (text.includes('[^fn' + id + ']')) id++
    return 'fn' + id
  }
  const toolbar = [
    { icon: Heading2, label: '小标题', click: () => lines('## ') },
    { icon: Bold, label: '加粗', click: () => wrap('**', '**', '重点') },
    { icon: Italic, label: '斜体', click: () => wrap('*', '*', '斜体') },
    { icon: List, label: '列表', click: () => lines('- ') },
    { icon: TextQuote, label: '引用段落', click: () => lines('> ') },
    {
      icon: Table2,
      label: '插入表格',
      click: () => wrap('\n\n| 项目 | 数值 |\n| --- | --- |\n| ', ' |  |\n\n', '内容'),
    },
    { icon: ImagePlus, label: '插入本机图片', click: () => figurePick.current?.click() },
    { icon: Captions, label: '图表题注', click: () => show('caption') },
    { icon: Braces, label: 'LaTeX 公式', click: () => show('formula') },
    { icon: Superscript, label: '插入脚注', click: () => show('footnote') },
  ]
  return (
    <div ref={root} className="lyx-surface">
      <input
        type="file"
        hidden
        ref={figurePick}
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          insertFigure(file)
        }}
      />
      <Toolstrip>
        <Tabs<Pane>
          label="文稿视图"
          value={mode}
          onChange={setPane}
          options={
            narrow
              ? [
                  ['source', '编辑'],
                  ['view', '预览'],
                ]
              : [
                  ['source', '编辑'],
                  ['both', '双栏'],
                  ['view', '预览'],
                ]
          }
        />
        <Button label="排版设置" icon={Settings2} onClick={() => show('format')}>
          排版
        </Button>
        <Button
          label="导师审阅"
          icon={MessagesSquare}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => show('review')}
        >
          审阅 {pending || ''}
        </Button>
        <Button label="插入文献" icon={Quote} onClick={() => show('cite')}>
          引文 {citations.ordered.length || ''}
        </Button>
        <Button icon={Presentation} onClick={() => show('presentation')}>
          转为演示
        </Button>
        <Button icon={GalleryVerticalEnd} onClick={() => show('poster')}>
          学术海报
        </Button>
        <Button icon={ClipboardCheck} onClick={() => show('check')}>
          自查
        </Button>
        <Button icon={Sparkles} tone="soft" onClick={() => show('ai')}>
          改写
        </Button>
        <span className="lyx-vert" />
        {mode !== 'view' &&
          toolbar.map(({ icon, label, click }) => (
            <Button key={label} icon={icon} label={label} onClick={click} />
          ))}
        <span className="lyx-tool-push" />
        <Button label="文稿大纲" icon={ListTree} onClick={() => show('outline')} />
        <Button label="查找和替换" icon={Search} onClick={() => show('search')} />
      </Toolstrip>
      <div className={'lyx-paper-work lyx-paper-' + mode}>
        {mode !== 'view' && (
          <textarea
            ref={area}
            className="lyx-manuscript"
            aria-label="文稿正文"
            onPointerDown={() => arrive(undefined)}
            spellCheck={false}
            placeholder="输入正文或粘贴 Markdown"
            value={text}
            onChange={(e) => patch({ text: e.target.value }, 'typing')}
            onScroll={(e) => {
              const input = e.currentTarget,
                to = preview.current
              if (sync && to)
                to.scrollTop =
                  ((to.scrollHeight - to.clientHeight) * input.scrollTop) /
                  Math.max(1, input.scrollHeight - input.clientHeight)
            }}
            onKeyDown={(e) => {
              if (!e.ctrlKey && !e.metaKey) return
              const key = e.key.toLowerCase()
              if (e.altKey && (key === 'm' || key === 'f')) {
                e.preventDefault()
                show(key === 'm' ? 'review' : 'footnote')
                return
              }
              if (key === 'b' || key === 'i') {
                e.preventDefault()
                toolbar[key === 'b' ? 1 : 2].click()
              }
              if (key === 'f') {
                e.preventDefault()
                show('search')
              }
            }}
          />
        )}
        {mode !== 'source' && (
          <PaperPreview
            value={value}
            title={title}
            preview={preview}
            reading={reading}
            structure={structure}
            focus={focus}
            citations={citations}
          />
        )}
      </div>
      <div className="lyx-foot">
        {arrival ? (
          <button
            type="button"
            className="lyx-paper-arrival"
            onClick={() => {
              const input = area.current
              if (!input) return
              input.focus({ preventScroll: true })
              input.setSelectionRange(arrival.from, arrival.to)
              revealOffset(input, arrival.from)
              arrive(undefined)
            }}
          >
            <span role="status">已定位到第 {arrival.line} 行</span>
            <b>编辑</b>
          </button>
        ) : (
          <span>
            {count.toLocaleString()} 字词　{structure.length} 个标题　{pageStyles[value.style]}
          </span>
        )}
        {citations.unresolved.length ? (
          <button className="lyx-error" onClick={() => show('cite')}>
            待补题录 {citations.unresolved.length} 条
          </button>
        ) : (
          <span>{citeLabels[citationStyle]}</span>
        )}
        {mode === 'both' && (
          <label className="lyx-check">
            <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />
            同步滚动
          </label>
        )}
      </div>
      {tool === 'formula' && (
        <FormulaDialog
          selected={selected}
          close={close}
          insert={(formula) => {
            close()
            splice(range[0], range[1], formula)
          }}
        />
      )}
      {tool === 'footnote' && (
        <FootnoteDialog
          keyName={footnoteKey()}
          close={close}
          insert={(content) => {
            const marker = '[^' + footnoteKey() + ']'
            close()
            const result = insertFootnote(text, range[1], marker, content)
            patch({ text: result.text })
            if (result.relocated) notify('当前位置是脚注定义，已将新脚注标记移到上一段正文。')
            focus(result.caret)
          }}
        />
      )}
      {tool === 'presentation' && (
        <Suspense fallback={null}>
          <CreateDeck title={title} paper={value} paperId={id} close={close} />
        </Suspense>
      )}
      {tool === 'poster' && (
        <Suspense
          fallback={
            <div className="lyx-busy" role="status">
              正在打开学术海报…
            </div>
          }
        >
          <PosterEditor title={title} paper={value} paperId={id} close={close} />
        </Suspense>
      )}
      {tool === 'review' && (
        <Suspense fallback={null}>
          <ReviewDesk
            paper={value}
            range={range}
            update={change}
            title={title}
            close={close}
            focus={focus}
          />
        </Suspense>
      )}
      {tool === 'check' && (
        <PaperCheck
          paper={value}
          close={close}
          focus={focus}
          references={() => setTool('crossrefs')}
          proof={() => proof()}
        />
      )}
      {tool === 'crossrefs' && (
        <Suspense
          fallback={
            <div className="lyx-busy" role="status">
              正在核对图表引用…
            </div>
          }
        >
          <CrossReferences
            paper={value}
            close={close}
            locate={(at, end) => revealReference(text, at, end)}
            caption={(at) => {
              setRange([at, at])
              setTool('caption')
            }}
            format={() => setTool('thesis')}
            apply={(next, at, end, count) => {
              change(next)
              revealReference(next.text, at, end)
              notify('已修改 ' + count + ' 处图表编号，可一次撤销。')
            }}
          />
        </Suspense>
      )}
      {tool === 'format' && (
        <PaperFormat value={value} patch={patch} close={close} thesis={() => setTool('thesis')} />
      )}
      {tool === 'thesis' && (
        <Suspense
          fallback={
            <div className="lyx-busy" role="status">
              打开论文排版…
            </div>
          }
        >
          <ThesisDialog
            title={title}
            paper={value}
            headings={structure}
            apply={(next) => change(next)}
            close={close}
          />
        </Suspense>
      )}
      {tool === 'caption' && (
        <Suspense fallback={null}>
          <CaptionDialog
            paper={value}
            cursor={range[0]}
            close={close}
            replace={splice}
            references={() => setTool('crossrefs')}
          />
        </Suspense>
      )}
      {tool === 'outline' && (
        <Dialog title="文稿大纲" onClose={close}>
          {!structure.length ? (
            <Empty icon={ListTree} title="还没有标题">
              <p>用 # 和空格标出标题，就可以从这里跳转。</p>
            </Empty>
          ) : (
            <div className="lyx-outline">
              {structure.map((section) => (
                <button
                  key={section.at}
                  style={{ paddingLeft: (section.level - 1) * 16 + 8 }}
                  onClick={() => {
                    close()
                    focus(section.at, section.at, true)
                  }}
                >
                  {section.title}
                </button>
              ))}
            </div>
          )}
        </Dialog>
      )}
      {tool === 'search' && (
        <Dialog
          title="查找和替换"
          onClose={close}
          footer={
            <>
              <span className="lyx-muted lyx-flex">{hits} 处匹配</span>
              <Button
                disabled={!hits}
                onClick={() => {
                  const found = text.indexOf(find, range[1])
                  const at = found < 0 ? text.indexOf(find) : found
                  close()
                  focus(at, at + find.length, true)
                }}
              >
                下一处
              </Button>
              <Button
                disabled={!hits}
                tone="primary"
                onClick={() => {
                  patch({ text: text.replaceAll(find, () => replace) })
                  close()
                }}
              >
                全部替换
              </Button>
            </>
          }
        >
          <div className="lyx-stack">
            <label className="lyx-field">
              查找
              <input autoFocus value={find} onChange={(e) => setFind(e.target.value)} />
            </label>
            <label className="lyx-field">
              替换为
              <input value={replace} onChange={(e) => setReplace(e.target.value)} />
            </label>
          </div>
        </Dialog>
      )}
      {tool === 'refproof' && (
        <Suspense
          fallback={
            <div className="lyx-busy" role="status">
              正在核对引文…
            </div>
          }
        >
          <RefProof
            paper={value}
            title={title}
            preset={repair?.seed}
            resume={
              resumeCitations
                ? () => {
                    preset(undefined)
                    setTool('cite')
                  }
                : undefined
            }
            close={close}
            locate={(at, end) => revealReference(text, at, end)}
            apply={({ next, at, end, notice }) => {
              if (proofSource.current !== value) throw Error('文稿已变化。')
              change(next)
              if (at === undefined || end === undefined) close()
              else revealReference(next.text, at, end)
              notify(notice)
            }}
          />
        </Suspense>
      )}
      {(tool === 'cite' || resumeCitations) && (
        <CitationDialog
          paused={resumeCitations}
          value={value}
          missing={citations.unresolved}
          proof={() => proof()}
          onStyle={(style) => patch({ citationStyle: style })}
          onInsert={(item, locator, missingKey) => {
            if (missingKey) {
              proof({ key: missingKey, source: item })
              return
            }
            const matching = references.filter((entry) => entry.key === item.key)
            // The combined picker can carry a newer warning or a completed
            // record. Never silently substitute an older same-key snapshot.
            const same = matching.length === 1 && matching[0] === item && /^[\w:.-]+$/.test(item.key)
            const source = same
              ? item
              : {
                  ...publicSource(item),
                  ...(item.readings?.length ? { readings: item.readings } : {}),
                  key: allocateCitationKey(item.key, reservedKeys(text, references)),
                }
            const next = same ? references : [...references, source]
            close()
            const citation = '[@' + source.key + (locator ? ', ' + locator : '') + ']'
            splice(range[1], range[1], citation, { references: next })
            if (source.key !== item.key)
              notify('已使用独立标识 [@' + source.key + ']，其他引文保持原有来源。')
          }}
          close={close}
        />
      )}
      {tool === 'ai' && (
        <Assistant
          title={selected ? '修订选中文本' : '润色文稿'}
          excerpt={selected || text}
          choices={[
            '润色语句，保持事实和引文标记不变',
            '检查逻辑并给出具体修改意见',
            '整理为会议纪要',
            '提炼中英文摘要和关键词',
          ]}
          onClose={close}
          applyLabel={selected ? '替换选区' : '追加到文末'}
          onApply={(reply) =>
            selected ? splice(range[0], range[1], reply) : splice(text.length, text.length, '\n\n' + reply)
          }
        />
      )}
    </div>
  )
}
