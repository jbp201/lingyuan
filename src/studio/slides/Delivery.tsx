import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Download, LoaderCircle } from 'lucide-react'
import type { Deck } from '../model'
import { errorText } from '../model'
import { Button, Dialog, Tabs, useStudio } from '../shared'
import { inspectSlide } from './arrange'
import { slideLayout } from './layout'
import { revealCount } from './typography'
import { DeckPreview } from './CreateDeck'
import { containsEquation } from './math-text'

export default function Delivery({
  title,
  deck,
  close,
  goto,
}: {
  title: string
  deck: Deck
  close: () => void
  goto: (at: number) => void
}) {
  const { save } = useStudio()
  const [expand, set] = useState<'standard' | 'steps'>('standard')
  const [notes, include] = useState(true)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const hasMath = useMemo(
    () =>
      deck.slides.some((s) =>
        containsEquation([s.title, s.subtitle, s.body, s.kicker, s.source].join('\n')),
      ),
    [deck],
  )
  const [formulas, checked] = useState<ReturnType<typeof import('./pptx-math').mathReport>>()
  useEffect(() => {
    if (!hasMath) return
    let live = true
    void import('./pptx-math')
      .then(({ mathReport }) => {
        if (live) checked(mathReport(deck))
      })
      .catch((e) => {
        if (live) fail(errorText(e))
      })
    return () => {
      live = false
    }
  }, [hasMath, deck])
  const report = useMemo(() => {
    let charts = 0,
      tables = 0,
      count = 0,
      speaker = 0
    const issues = deck.slides.flatMap((slide, i) => {
      const parts = slideLayout(slide, deck.theme, i + 1, deck.slides.length)
      charts += parts.filter((piece) => piece.chart).length
      tables += parts.filter((piece) => piece.table).length
      if (slide.notes.trim()) speaker++
      count += revealCount(slide, parts)
      const flags = inspectSlide(slide, deck.theme)
      return flags.length ? [{ i, flags, title: slide.title }] : []
    })
    return { charts, tables, count, issues, speaker }
  }, [deck])
  const split = expand === 'steps'
  const count = split ? report.count : deck.slides.length
  const blocked = report.issues.some((item) => item.flags.some((flag) => flag.blocking))
  const produce = async () => {
    if (busy) return
    wait(true)
    fail('')
    try {
      const { writeDeck } = await import('./pptx-export')
      const target = notes ? deck : { ...deck, slides: deck.slides.map((item) => ({ ...item, notes: '' })) }
      const name = title + (split ? ' · 分步放映' : '')
      await save(name, 'pptx', await writeDeck(name, target, split))
      close()
    } catch (error) {
      fail(errorText(error))
      wait(false)
    }
  }
  return (
    <Dialog
      title="PPTX 投影检查"
      wide
      onClose={() => {
        if (!busy) close()
      }}
      footer={
        <>
          <span className="lyx-muted lyx-flex">共 {count} 页</span>
          <Button disabled={busy} onClick={close}>
            返回修改
          </Button>
          <Button
            icon={busy ? LoaderCircle : Download}
            tone="primary"
            onClick={() => void produce()}
            disabled={busy || count > 300 || blocked || (hasMath && !formulas)}
          >
            {busy ? '正在生成' : '保存 PPTX'}
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <DeckPreview deck={deck} start={deck.active} />
        <div className="lyx-convert-head">
          原生图表 {report.charts} 个 · 可编辑表格 {report.tables} 张 · {report.speaker} 页有讲稿
        </div>
        {hasMath && (
          <div className="lyx-stack">
            <p className="lyx-muted">
              {formulas
                ? '可编辑公式 ' +
                  formulas.count +
                  ' 个。支持 Office 数学格式的演示软件可直接编辑，其余读者可查看源码回退。'
                : '正在检查数学表达式…'}
            </p>
            {formulas?.warnings.map((issue, i) => (
              <button disabled={busy} className="lyx-check-row" onClick={() => goto(issue.page)} key={i}>
                <strong>第 {issue.page + 1} 页 · 以可编辑源码保留</strong>
                <span>{issue.reason}</span>
                <code>{issue.source}</code>
              </button>
            ))}
          </div>
        )}
        {report.count > deck.slides.length && (
          <>
            <Tabs
              label="放映版本"
              value={expand}
              onChange={set}
              options={[
                ['standard', '完整页面'],
                ['steps', '分步放映副本'],
              ]}
            />
            <p className="lyx-muted">
              {split
                ? '每步另存为一页，外部演示软件翻页即可渐次显示。原讲稿仅留在每组第一页。'
                : '每页展示全部内容。分步设置保留在灵元作品中。'}
            </p>
          </>
        )}
        {report.speaker > 0 && (
          <label className="lyx-check">
            <input type="checkbox" checked={notes} onChange={(e) => include(e.target.checked)} />在 PPTX
            中包含演讲备注
          </label>
        )}
        {!notes && deck.slides.some((s) => /(?:^|\n)(?:合并前的)?完整原文\n/.test(s.notes)) && (
          <p className="lyx-deck-notice">
            部分页面只展示提要。关闭备注后，原文和补充材料将不会写入这个文件。
          </p>
        )}
        {count > 300 && <p className="lyx-error">分步后超过 300 页，请减少步骤或导出完整页面。</p>}
        {error && (
          <p className="lyx-error" role="alert">
            {error}
          </p>
        )}
        {blocked && (
          <p className="lyx-error">有超出单页容量的内容。请定位到相应页面并点「自动排版」拆分。</p>
        )}
        {report.issues.map(({ i, title, flags }) => (
          <button key={i} className="lyx-check-row" disabled={busy} onClick={() => goto(i)}>
            <strong>
              第 {i + 1} 页　{title || '未命名'} <ArrowUpRight size={14} />
            </strong>
            <span>{flags.map((issue) => issue.message).join(' ')}</span>
          </button>
        ))}
      </div>
    </Dialog>
  )
}
