import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  WandSparkles,
} from 'lucide-react'
import type { Deck, Slide, SlideLayout } from '../model'
import { Button, Dialog, Tabs } from '../shared'
import { layouts } from './outline'
import { Canvas } from './Canvas'
import { builds, revealCount } from './typography'
import { arrangeDeck, inspectSlide } from './arrange'
import { continuationCount, reflowOutline } from './reflow'
import { DeckPreview, ThemeChoice, preview } from './CreateDeck'
import { slideLayout } from './layout'

interface Props {
  deck: Deck
  save: (deck: Deck) => void
  close: () => void
}
export function Design({ deck, save, close }: Props) {
  const [slide, set] = useState(deck.slides[deck.active])
  const [step, move] = useState(1)
  const patch = (change: Partial<Slide>) => set((s) => ({ ...s, ...change }))
  const demo = { ...deck, slides: deck.slides.map((s, i) => (i === deck.active ? slide : s)) }
  const enabled = builds.includes(slide.layout)
  const limit = revealCount(slide, slideLayout(slide, deck.theme, deck.active + 1, deck.slides.length))
  const lines = slide.body.split(/\r?\n/)
  const cycle = (i: number, direction: number) => {
    const copy = lines.slice()
    copy.splice(i + direction, 0, copy.splice(i, 1)[0])
    patch({ body: copy.join('\n') })
  }
  const current = Math.min(step, limit)
  return (
    <Dialog
      title="页面设计"
      wide
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button icon={Check} tone="primary" onClick={() => save(demo)}>
            应用到本页
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <div className="lyx-convert-preview">
          <Canvas deck={demo} page={deck.active} step={current} />
          {limit > 1 && (
            <div className="lyx-line">
              <Button
                icon={ChevronLeft}
                disabled={current === 1}
                label="预览上一步"
                onClick={() => move(current - 1)}
              />
              <span className="lyx-muted">
                第 {current} / {limit} 步
              </span>
              <Button
                icon={ChevronRight}
                disabled={current === limit}
                label="预览下一步"
                onClick={() => move(current + 1)}
              />
            </div>
          )}
        </div>
        <div className="lyx-fields">
          <label className="lyx-field">
            本页版式
            <select
              value={slide.layout}
              onChange={(e) => {
                patch({ layout: e.target.value as SlideLayout })
                move(1)
              }}
            >
              {Object.entries(layouts).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <ThemeChoice
            inherit
            theme={slide.theme || ''}
            choose={(theme) => patch({ theme: theme || undefined })}
          />
          <label className="lyx-field">
            章节短标题
            <input
              value={slide.kicker || ''}
              placeholder="例如，研究设计"
              onChange={(e) => patch({ kicker: e.target.value })}
            />
          </label>
          <label className="lyx-field">
            副标题
            <input
              value={slide.subtitle || ''}
              placeholder="可选，补充口径或给出背景"
              onChange={(e) => patch({ subtitle: e.target.value || undefined })}
            />
          </label>
          <label className="lyx-field">
            页脚来源与单位
            <input
              value={slide.source || ''}
              placeholder="例如，财务报表 · 万元"
              onChange={(e) => patch({ source: e.target.value })}
            />
          </label>
        </div>
        {enabled && (
          <>
            <strong>逐步呈现</strong>
            <Tabs
              label="逐步呈现"
              value={slide.build || 'all'}
              options={[
                ['all', '一次展示'],
                ['each', '逐项出现'],
                ['pairs', '每次两项'],
              ]}
              onChange={(value) => {
                patch({ build: value === 'all' ? undefined : value })
                move(1)
              }}
            />
            <p className="lyx-muted">
              放映和演练中逐步显示。普通 PPTX 保留完整页面，要在其他软件复现步骤可导出「分步放映副本」。
            </p>
            {lines.length <= 25 && (
              <>
                <strong>内容顺序</strong>
                <div className="lyx-sequences">
                  {lines.map((line, i) => (
                    <div className="lyx-inline" key={i}>
                      <span>{i + 1}</span>
                      <input
                        className="lyx-flex"
                        value={line}
                        aria-label={'第 ' + (i + 1) + ' 项'}
                        placeholder="主标题｜补充说明"
                        onChange={(e) =>
                          patch({ body: lines.map((l, j) => (j === i ? e.target.value : l)).join('\n') })
                        }
                      />
                      <Button icon={ArrowUp} label="向上" disabled={!i} onClick={() => cycle(i, -1)} />
                      <Button
                        icon={ArrowDown}
                        label="向下"
                        disabled={i === lines.length - 1}
                        onClick={() => cycle(i, 1)}
                      />
                      <Button
                        icon={Trash2}
                        label="删除此项"
                        disabled={lines.length === 1}
                        onClick={() => patch({ body: lines.filter((_, j) => i !== j).join('\n') })}
                      />
                    </div>
                  ))}
                </div>
                <Button icon={Plus} onClick={() => patch({ body: slide.body + '\n' })}>
                  增加一项
                </Button>
              </>
            )}
          </>
        )}
        {inspectSlide(slide, deck.theme).map((issue, i) => (
          <p className="lyx-deck-notice" key={i}>
            {issue.message}
          </p>
        ))}
      </div>
    </Dialog>
  )
}

export function Arrange({ deck, save, close, goto }: Props & { goto: (at: number) => void }) {
  const [scope, choose] = useState<'page' | 'all'>('page')
  const [smart, enable] = useState(true)
  const [recover, group] = useState(false)
  const continuations = useMemo(() => continuationCount(deck), [deck])
  const rebuild = scope === 'all' && recover
  const result = useMemo(
    () =>
      preview(() =>
        rebuild ? reflowOutline(deck) : { deck: arrangeDeck(deck, scope === 'all', smart), notices: [] },
      ),
    [deck, scope, smart, rebuild],
  )
  const notes = useMemo(
    () =>
      deck.slides.flatMap((slide, i) => {
        const issues = inspectSlide(slide, deck.theme)
        return issues.length ? [{ i, issues, title: slide.title }] : []
      }),
    [deck],
  )
  return (
    <Dialog
      title="自动排版与投影检查"
      wide
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button
            icon={WandSparkles}
            tone="primary"
            disabled={!result.value}
            onClick={() => result.value && save(result.value.deck)}
          >
            应用排版
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <div className="lyx-wrap">
          <Tabs
            label="排版范围"
            value={scope}
            onChange={choose}
            options={[
              ['page', '当前页'],
              ['all', '整套演示'],
            ]}
          />
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={rebuild || smart}
              disabled={rebuild}
              onChange={(e) => enable(e.target.checked)}
            />
            自动推荐版式
          </label>
        </div>
        {scope === 'all' && (
          <label className="lyx-check">
            <input type="checkbox" checked={recover} onChange={(e) => group(e.target.checked)} />
            合并同名文字续页并重新识别大纲{continuations ? '（' + continuations + ' 张续页）' : ''}
          </label>
        )}
        {result.value ? (
          <>
            <DeckPreview
              key={scope + String(smart) + String(rebuild)}
              deck={result.value.deck}
              start={result.value.deck.active}
            />
            <p className="lyx-muted">
              排版后共 {result.value.deck.slides.length}{' '}
              页。长内容与数据表会拆页，原讲稿保留在对应的第一页。{result.value.notices.join('')}
              确认后可撤销。
            </p>
          </>
        ) : (
          <p className="lyx-error">{result.error}</p>
        )}
        <strong>原稿投影检查 · {notes.length} 页需核对</strong>
        {notes.length ? (
          notes.map(({ i, issues, title }) => (
            <button key={i} className="lyx-check-row" onClick={() => goto(i)}>
              <strong>
                第 {i + 1} 页　{title || '未命名'}
              </strong>
              <span>{issues.map((p) => p.message).join(' ')}</span>
            </button>
          ))
        ) : (
          <p className="lyx-muted">未发现明显的字号、容量与标签问题。字体和换行会受投影设备影响。</p>
        )}
      </div>
    </Dialog>
  )
}
