import { lazy, Suspense, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpenCheck, FileText, Presentation, Table2 } from 'lucide-react'
import type { Deck, Paper, SlideTheme, Workbook } from '../model'
import { errorText } from '../model'
import { Button, Dialog, useStudio } from '../shared'
import { Canvas } from './Canvas'
import {
  chaptersOf,
  paperDeck,
  selectSeries,
  sheetGrid,
  usedArea,
  workbookDeck,
  type DraftDeck,
  type WorkbookOptions,
} from './from-work'
import { layouts, themes } from './outline'
import './deck.css'
import './authoring.css'

interface Common {
  title: string
  close: () => void
}
type Props = Common & ({ paper: Paper; paperId?: string } | { book: Workbook; area?: string })
const Defense = lazy(() => import('./defense'))

export function DeckPreview({ deck, start = 0 }: { deck: Deck; start?: number }) {
  const [selected, set] = useState(start)
  const index = Math.max(0, Math.min(deck.slides.length - 1, selected))
  return (
    <div className="lyx-convert-preview">
      <Canvas deck={deck} page={index} />
      <div className="lyx-line">
        <Button label="预览上一页" icon={ArrowLeft} disabled={!index} onClick={() => set(index - 1)} />
        <span className="lyx-muted">
          {index + 1} / {deck.slides.length}　{layouts[deck.slides[index].layout]}
        </span>
        <Button
          label="预览下一页"
          icon={ArrowRight}
          disabled={index === deck.slides.length - 1}
          onClick={() => set(index + 1)}
        />
      </div>
    </div>
  )
}

export function preview<T>(
  create: () => T,
): { value: T; error?: undefined } | { error: string; value?: undefined } {
  try {
    return { value: create() }
  } catch (e) {
    return { error: errorText(e) }
  }
}

export function ThemeChoice({
  theme,
  choose,
  inherit,
}: {
  theme: SlideTheme | ''
  choose: (value: SlideTheme | '') => void
  inherit?: boolean
}) {
  return (
    <label className="lyx-field">
      配色方案
      <select value={theme} onChange={(e) => choose(e.target.value as SlideTheme | '')}>
        {inherit && <option value="">跟随整套演示</option>}
        {Object.entries(themes).map(([key, c]) => (
          <option key={key} value={key}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  )
}
function Frame({
  title,
  close,
  children,
  result,
  source,
  alternate,
  titleInput,
}: Common & {
  children: React.ReactNode
  alternate?: React.ReactNode
  titleInput?: { value: string; set: (next: string) => void }
  result: ReturnType<typeof preview<DraftDeck>>
  source: 'paper' | 'sheet'
}) {
  const { start } = useStudio()
  const draft = result.value
  const [fallback, renameFallback] = useState(
    (title + (source === 'paper' ? ' · 答辩稿' : ' · 数据汇报')).slice(0, 150),
  )
  const name = titleInput?.value ?? fallback
  const rename = titleInput?.set ?? renameFallback
  return (
    <Dialog
      title={source === 'paper' ? '论文转演示' : '表格转汇报'}
      wide
      onClose={close}
      footer={
        <>
          <span className="lyx-muted lyx-flex">
            {draft ? '预计 ' + draft.deck.slides.length + ' 页' : '请检查选择'}
          </span>
          <Button onClick={close}>取消</Button>
          <Button
            icon={Presentation}
            tone="primary"
            disabled={!draft || !name.trim()}
            onClick={() => {
              if (draft) {
                close()
                start(name.trim(), draft.deck)
              }
            }}
          >
            生成可编辑演示
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <div className="lyx-convert-head">
          {source === 'paper' ? <FileText size={18} /> : <Table2 size={18} />}
          <span>
            在本机按原始内容生成独立副本。
            {source === 'paper' ? '不附带导师批注或历史版本。' : '使用当前计算结果，原表后续修改不会同步。'}
          </span>
        </div>
        {alternate}
        {draft ? (
          <DeckPreview deck={draft.deck} />
        ) : (
          <p className="lyx-error" role="alert">
            {result.error}
          </p>
        )}
        {!!draft?.warnings.length && (
          <div className="lyx-deck-notice">
            {draft.warnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
        )}
        <label className="lyx-field">
          新演示名称
          <input value={name} onChange={(e) => rename(e.target.value)} maxLength={150} />
        </label>
        {children}
      </div>
    </Dialog>
  )
}

function FromPaper({ title, paper, close, paperId }: Common & { paper: Paper; paperId?: string }) {
  const [defense, authoring] = useState(false)
  const [name, rename] = useState(() => (title + ' · 答辩稿').slice(0, 150))
  const sections = useMemo(() => chaptersOf(title, paper), [title, paper])
  const [selected, pick] = useState(() => new Set(sections.chapters.map((item) => item.index)))
  const [references, cite] = useState(true)
  const [images, illustrate] = useState(true)
  const [author, include] = useState(false)
  const [theme, color] = useState<SlideTheme>('campus')
  const draft = useMemo(
    () =>
      preview(() =>
        paperDeck(title, paper, { selected, references, images, theme, includeAuthor: author }),
      ),
    [title, paper, selected, references, images, theme, author],
  )
  if (defense)
    return (
      <Suspense
        fallback={
          <div className="lyx-busy" role="status">
            打开答辩编排…
          </div>
        }
      >
        <Defense
          title={title}
          paper={paper}
          id={paperId}
          theme={theme}
          back={() => authoring(false)}
          close={close}
        />
      </Suspense>
    )
  return (
    <Frame
      title={title}
      close={close}
      source="paper"
      result={draft}
      titleInput={{ value: name, set: rename }}
      alternate={
        <div className="lyx-wrap">
          <Button icon={BookOpenCheck} tone="soft" onClick={() => authoring(true)}>
            编排答辩证据页
          </Button>
          <small>另选原文、图表和工作簿数据，逐页准备讲稿。下方快速生成设置保留。</small>
        </div>
      }
    >
      <ThemeChoice theme={theme} choose={(value) => color(value || 'campus')} />
      <div className="lyx-wrap">
        <label className="lyx-check">
          <input type="checkbox" checked={images} onChange={(e) => illustrate(e.target.checked)} />
          保留插图
        </label>
        <label className="lyx-check">
          <input type="checkbox" checked={references} onChange={(e) => cite(e.target.checked)} />
          附已引文献
        </label>
        {!!paper.author && (
          <label className="lyx-check">
            <input type="checkbox" checked={author} onChange={(e) => include(e.target.checked)} />
            封面含署名
          </label>
        )}
      </div>
      <div className="lyx-line">
        <strong>
          选择章节 · {selected.size} / {sections.chapters.length}
        </strong>
        <Button
          onClick={() =>
            pick(
              selected.size === sections.chapters.length
                ? new Set()
                : new Set(sections.chapters.map((c) => c.index)),
            )
          }
        >
          {selected.size === sections.chapters.length ? '取消全选' : '全选'}
        </Button>
      </div>
      <div className="lyx-chapters">
        {sections.chapters.map((chapter) => (
          <label className="lyx-check" key={chapter.index}>
            <input
              type="checkbox"
              checked={selected.has(chapter.index)}
              onChange={() => {
                const next = new Set(selected)
                if (next.has(chapter.index)) next.delete(chapter.index)
                else next.add(chapter.index)
                pick(next)
              }}
            />
            <span>{chapter.name}</span>
          </label>
        ))}
      </div>
      <p className="lyx-muted">正文按标题和段落拆页，表格保留原始数值。长篇论文建议先勾选答辩重点章节。</p>
    </Frame>
  )
}

function FromSheet({ title, close, book, area }: Common & { book: Workbook; area?: string }) {
  const [opts, set] = useState<WorkbookOptions>({
    theme: 'business',
    sheet: book.active,
    area: area || usedArea(book, book.active),
    firstHeader: true,
    category: 0,
    graph: 'auto',
    table: true,
    stats: false,
    omitTotals: true,
  })
  const patch = (changes: Partial<WorkbookOptions>) => set({ ...opts, ...changes })
  const source = useMemo(
    () => preview(() => sheetGrid(book, opts.sheet, opts.area, opts.firstHeader)),
    [book, opts.area, opts.sheet, opts.firstHeader],
  )
  const grid = source.value
  const series = grid ? selectSeries(grid, opts.category, opts.columns, opts.omitTotals) : undefined
  const draft = useMemo(() => preview(() => workbookDeck(title, book, opts)), [book, title, opts])
  return (
    <Frame title={title} close={close} source="sheet" result={draft}>
      <div className="lyx-fields">
        <label className="lyx-field">
          工作表
          <select
            value={opts.sheet}
            onChange={(e) => {
              const sheet = Number(e.target.value)
              patch({ sheet, area: usedArea(book, sheet), category: 0, columns: undefined })
            }}
          >
            {book.sheets.map((sheet, i) => (
              <option key={i} value={i}>
                {sheet.name}
              </option>
            ))}
          </select>
        </label>
        <label className="lyx-field">
          数据范围
          <input
            value={opts.area}
            placeholder="如 A1:D10"
            onChange={(e) => patch({ area: e.target.value, category: 0, columns: undefined })}
          />
        </label>
        {grid && (
          <label className="lyx-field">
            类别列
            <select
              value={opts.category}
              onChange={(e) => patch({ category: +e.target.value, columns: undefined })}
            >
              {grid.header.map((name, i) => (
                <option key={i} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="lyx-field">
          图表形式
          <select
            value={opts.graph}
            onChange={(e) => patch({ graph: e.target.value as WorkbookOptions['graph'] })}
          >
            <option value="auto">按数据推荐</option>
            <option value="columns">柱状图</option>
            <option value="bars">条形图</option>
            <option value="line">折线图</option>
            <option value="none">不生成图表</option>
          </select>
        </label>
      </div>
      <div className="lyx-wrap">
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={opts.firstHeader}
            onChange={(e) => patch({ firstHeader: e.target.checked, columns: undefined })}
          />
          首行是列名
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={opts.table}
            onChange={(e) => patch({ table: e.target.checked })}
          />
          附数据表
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={opts.stats}
            onChange={(e) => patch({ stats: e.target.checked })}
          />
          首项指标概览
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={opts.omitTotals}
            onChange={(e) => patch({ omitTotals: e.target.checked, columns: undefined })}
          />
          图表排除合计行
        </label>
      </div>
      {grid && series && (opts.graph !== 'none' || opts.stats) && (
        <div className="lyx-stack">
          <strong>数值列 · 最多 4 项</strong>
          <div className="lyx-wrap">
            {series.numericColumns.map((i) => (
              <label key={i} className="lyx-check">
                <input
                  type="checkbox"
                  checked={series.chosen.includes(i)}
                  disabled={!series.chosen.includes(i) && series.chosen.length >= 4}
                  onChange={() =>
                    patch({
                      columns: series.chosen.includes(i)
                        ? series.chosen.filter((n) => n !== i)
                        : [...series.chosen, i],
                    })
                  }
                />
                {grid.header[i]}
              </label>
            ))}
          </div>
          <p className="lyx-muted">
            仅列出每行均有数值的列。请将单位相同的数据放在同一张图里，并核查合计行与缺值。
          </p>
        </div>
      )}
      <ThemeChoice theme={opts.theme} choose={(value) => patch({ theme: value || 'business' })} />
    </Frame>
  )
}

export default function CreateDeck(props: Props) {
  return 'paper' in props ? <FromPaper {...props} /> : <FromSheet {...props} />
}
