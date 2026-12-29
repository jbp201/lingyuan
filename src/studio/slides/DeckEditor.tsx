import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  PanelsTopLeft,
  ListTree,
  ChartColumn,
  WandSparkles,
  TriangleAlert,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Copy,
  ImagePlus,
  Plus,
  Presentation,
  Timer,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Button, Dialog, Assistant, Toolstrip, useStudio, type EditorProps } from '../shared'
import type { Deck, Rehearsal, Slide, SlideLayout, SlideTheme } from '../model'
import { emptySlide, layouts, themes, deckFromText } from './outline'
import { budget, readFigure } from '../media'
import './deck.css'
import './authoring.css'
import { isData } from './data'
import { inspectSlide } from './arrange'
import { DataEditor } from './DataEditor'
import { Design, Arrange } from './Design'
import { OutlineImport, isBlankPresentation } from './OutlineImport'
import { Gallery } from './themes/Gallery'
import { themeChip } from './themes/catalog'

import { Canvas, Presenter, RehearsalDialog } from './Presenter'

export default function DeckEditor({ value: deck, change, title }: EditorProps<Deck>) {
  const { run, notify } = useStudio()
  const file = useRef<HTMLInputElement>(null)
  const [tool, setTool] = useState<
    'play' | 'ai' | 'remove' | 'rehearse' | 'timing' | 'design' | 'data' | 'arrange' | 'outline' | 'gallery'
  >()
  const [goal, setGoal] = useState(deck.goalSeconds ?? 600)
  const { active, slides } = deck
  const current = slides[active]
  const palette = themes[current.theme || deck.theme]
  const selected = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  const close = useCallback(() => setTool(undefined), [])
  function patch(changes: Partial<Slide>, key?: string) {
    change(
      { ...deck, slides: slides.map((s, i) => (i === active ? { ...s, ...changes } : s)) },
      key ? active + ':' + key : undefined,
    )
  }
  function insert(additions: Slide[]) {
    if (slides.length + additions.length > 300) {
      notify('每份演示最多 300 页。', true)
      return
    }
    change({
      ...deck,
      slides: [...slides.slice(0, active + 1), ...additions, ...slides.slice(active + 1)],
      active: active + 1,
    })
  }
  function move(to: number, from = active) {
    if (to === from || !slides[from]) return
    const next = slides.slice()
    next.splice(from, 1)
    next.splice(to, 0, slides[from])
    change({ ...deck, active: to, slides: next })
  }
  const finish = (session?: Rehearsal) => {
    if (session)
      change({
        ...deck,
        goalSeconds: session.goalSeconds,
        rehearsals: [session, ...(deck.rehearsals ?? [])].slice(0, 15),
      })
    close()
  }
  const dataPage = isData(current.layout)
  const audit = useMemo(() => slides.map((s) => inspectSlide(s, deck.theme)), [slides, deck.theme])
  const totalIssues = audit.filter((row) => row.length).length
  const save = (value: Deck) => {
    change(value)
    close()
  }
  const hint: Partial<Record<SlideLayout, string>> = {
    bars: '类别与数值 · 支持制表符或名称加冒号',
    columns: '柱状图数据 · 首行列名',
    line: '折线图数据 · 首行列名',
    table: '表格内容 · 首行列名',
    compare: '双栏对照 · 空行分栏，或按行数平分',
    metrics: '每行一个指标，名称：数值｜说明',
    equation: '第一行输入 $$公式$$，后续可加说明',
    steps: '每行一个步骤，标题｜说明',
    closing: '每行一个结论，标题｜说明',
  }
  return (
    <div className="lyx-surface">
      <input
        type="file"
        ref={file}
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(event) => {
          const picture = event.target.files?.[0]
          event.target.value = ''
          if (!picture) return
          run('正在准备配图', async () => {
            if (picture.size > 14 * 1024 * 1024) throw new Error('单张插图不能超过 14 MB。')
            const image = await readFigure(new Uint8Array(await picture.arrayBuffer()), picture.type)
            budget(
              slides.map((s, i) => (i === active ? undefined : s.image)),
              image,
            )
            patch({ image, layout: current.layout === 'cover' ? 'cover' : 'image' })
          })
        }}
      />
      <Toolstrip>
        <Button icon={Presentation} tone="primary" onClick={() => setTool('play')}>
          放映
        </Button>
        <Button icon={PanelsTopLeft} onClick={() => setTool('design')}>
          页面设计
        </Button>
        <Button icon={ListTree} onClick={() => setTool('outline')} disabled={slides.length >= 300}>
          从大纲排版
        </Button>
        <Button icon={ChartColumn} onClick={() => setTool('data')}>
          {dataPage ? '编辑数据' : '新增数据页'}
        </Button>
        <Button icon={Timer} onClick={() => setTool('timing')}>
          演练
        </Button>
        <Button icon={Plus} disabled={slides.length >= 300} onClick={() => insert([emptySlide()])}>
          新页
        </Button>
        <Button
          icon={ImagePlus}
          label={current.image ? '替换配图' : '添加配图'}
          onClick={() => file.current?.click()}
        />
        <Button
          icon={Copy}
          label="复制当前页"
          disabled={slides.length >= 300}
          onClick={() => insert([{ ...current }])}
        />
        <Button icon={ArrowLeft} label="向前移动" disabled={!active} onClick={() => move(active - 1)} />
        <Button
          icon={ArrowRight}
          label="向后移动"
          disabled={active === slides.length - 1}
          onClick={() => move(active + 1)}
        />
        <Button
          icon={Trash2}
          label="删除当前页"
          disabled={slides.length < 2}
          onClick={() => setTool('remove')}
        />
        <span className="lyx-vert" />
        <select
          aria-label="当前页版式"
          value={current.layout}
          onChange={(e) => patch({ layout: e.target.value as SlideLayout })}
        >
          {Object.entries(layouts).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="整套演示配色"
          value={deck.theme}
          onChange={(e) => change({ ...deck, theme: e.target.value as SlideTheme })}
        >
          {Object.entries(themes).map(([key, design]) => (
            <option key={key} value={key}>
              {design.label}
            </option>
          ))}
        </select>
        <Button tone="soft" icon={Sparkles} className="lyx-tool-push" onClick={() => setTool('ai')}>
          演示助手
        </Button>
      </Toolstrip>
      <div className="lyx-deck">
        <div className="lyx-slide-list">
          {slides.map((s, i) => (
            <button
              key={i}
              ref={i === active ? selected : undefined}
              onClick={() => {
                if (i !== active) change({ ...deck, active: i }, 'slide-selection')
              }}
              type="button"
              draggable
              data-problem={!!audit[i].length}
              onDragStart={(event) => event.dataTransfer.setData('application/x-ly-page', String(i))}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes('application/x-ly-page')) event.preventDefault()
              }}
              onDrop={(event) => {
                const raw = event.dataTransfer.getData('application/x-ly-page')
                if (!raw) return
                event.preventDefault()
                move(i, Number(raw))
              }}
              title={s.title}
              aria-current={i === active ? 'page' : undefined}
              aria-label={'第 ' + (i + 1) + ' 页 ' + s.title}
            >
              <span>{i + 1}</span>
              <Canvas deck={deck} page={i} />
            </button>
          ))}
        </div>
        <section className="lyx-deck-page">
          <div className="lyx-stage" onDoubleClick={() => setTool(dataPage ? 'data' : 'design')}>
            <Canvas deck={deck} page={active} />
          </div>
          <div className="lyx-page-visuals">
            <div className="lyx-inline lyx-flex">
              <button
                type="button"
                className="ly-themed-trigger"
                aria-label={'选择演示风格，当前' + palette.label}
                title="预览并选择演示风格"
                onClick={() => setTool('gallery')}
              >
                <i aria-hidden style={{ background: themeChip(current.theme || deck.theme, palette) }} />
                {palette.label}
                <ChevronDown size={14} aria-hidden />
              </button>
              <strong className="lyx-truncate">{layouts[current.layout]}</strong>
              {dataPage && (
                <Button icon={ChartColumn} tone="soft" onClick={() => setTool('data')}>
                  数据表
                </Button>
              )}
            </div>
            <Button icon={WandSparkles} tone="outline" onClick={() => setTool('arrange')}>
              自动排版
            </Button>
          </div>
          <div className="lyx-slide-edit">
            {isBlankPresentation(deck) ? (
              <Button icon={ListTree} tone="soft" onClick={() => setTool('outline')}>
                用现有大纲或示例开始
              </Button>
            ) : (
              audit[active].length > 0 && (
                <button className="lyx-deck-notice lyx-check-row" onClick={() => setTool('arrange')}>
                  <strong>
                    <TriangleAlert size={15} /> 本页投影提示
                  </strong>
                  <span>{audit[active].map((i) => i.message).join(' ')}</span>
                </button>
              )
            )}
            <label className="lyx-field">
              第 {active + 1} 页 · 标题
              <input
                value={current.title}
                placeholder="给这一页一个标题"
                onChange={(e) => patch({ title: e.target.value }, 'title')}
              />
            </label>
            {current.subtitle !== undefined && (
              <label className="lyx-field">
                副标题
                <input
                  aria-label="本页副标题"
                  value={current.subtitle}
                  onChange={(e) => patch({ subtitle: e.target.value }, 'subtitle')}
                />
              </label>
            )}
            <div className="lyx-fields">
              <label className="lyx-field">
                {hint[current.layout] || '内容 · 每行一个要点'}
                <textarea
                  aria-label="本页内容"
                  value={current.body}
                  rows={5}
                  onChange={(e) => patch({ body: e.target.value }, 'body')}
                  placeholder={
                    current.layout === 'bars' ? '第一组：23\n第二组：42' : '输入这一页的正文或要点'
                  }
                />
              </label>
              <label className="lyx-field">
                演讲备注
                <textarea
                  value={current.notes}
                  rows={5}
                  onChange={(e) => patch({ notes: e.target.value }, 'notes')}
                  placeholder="放映时可按需查看，导出后保留在备注页。"
                />
              </label>
            </div>
            {(current.image || current.layout === 'image' || current.layout === 'cover') && (
              <div className="lyx-wrap">
                {current.layout === 'cover' && current.image && (
                  <select
                    aria-label="封面配图方式"
                    value={current.coverArt || 'fit'}
                    onChange={(e) => patch({ coverArt: e.target.value as Slide['coverArt'] })}
                  >
                    <option value="fit">保留全图</option>
                    <option value="split">右侧铺满</option>
                    <option value="backdrop">全幅背景</option>
                  </select>
                )}
                <Button icon={ImagePlus} tone="outline" onClick={() => file.current?.click()}>
                  {current.image ? '替换配图' : '上传本机配图'}
                </Button>
                {current.image && (
                  <Button
                    icon={Trash2}
                    onClick={() =>
                      patch({
                        image: undefined,
                        layout: current.layout === 'image' ? 'bullets' : current.layout,
                      })
                    }
                  >
                    移除配图
                  </Button>
                )}
                {current.image && current.layout !== 'image' && (
                  <Button onClick={() => patch({ layout: 'image' })}>切至图文版式</Button>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
      <div className="lyx-foot">
        <span>
          第 {active + 1} / {slides.length} 页
        </span>
        <span>16 ∶ 9</span>
        <button className="lyx-deck-review" onClick={() => setTool('arrange')}>
          投影检查{totalIssues ? ' · ' + totalIssues : ''}
        </button>
      </div>
      {tool === 'arrange' && (
        <Arrange deck={deck} close={close} save={save} goto={(i) => save({ ...deck, active: i })} />
      )}
      {tool === 'design' && <Design deck={deck} close={close} save={save} />}
      {tool === 'gallery' && <Gallery deck={deck} close={close} apply={save} />}
      {tool === 'outline' && <OutlineImport deck={deck} title={title} save={save} close={close} />}
      {tool === 'data' && (
        <DataEditor
          deck={deck}
          slide={dataPage ? current : undefined}
          close={close}
          save={(pages) => {
            if (dataPage)
              save({ ...deck, slides: [...slides.slice(0, active), ...pages, ...slides.slice(active + 1)] })
            else {
              insert(pages)
              close()
            }
          }}
        />
      )}
      {(tool === 'play' || tool === 'rehearse') && (
        <Presenter deck={deck} goalSeconds={tool === 'rehearse' ? goal : 0} finish={finish} />
      )}
      {tool === 'timing' && (
        <RehearsalDialog
          deck={deck}
          close={close}
          goal={goal}
          begin={(seconds) => {
            setGoal(seconds)
            setTool('rehearse')
          }}
        />
      )}
      {tool === 'remove' && (
        <Dialog
          title="删除演示页"
          onClose={close}
          footer={
            <>
              <Button onClick={close}>取消</Button>
              <Button
                tone="danger"
                onClick={() => {
                  change({
                    ...deck,
                    active: Math.min(active, slides.length - 2),
                    slides: slides.filter((_, i) => i !== active),
                  })
                  close()
                }}
              >
                删除
              </Button>
            </>
          }
        >
          确定删除第 {active + 1} 页「{current.title}」和演讲备注？
        </Dialog>
      )}
      {tool === 'ai' && (
        <Assistant
          title="演示助手"
          excerpt={[current.title, current.subtitle, current.body].filter(Boolean).join('\n')}
          choices={[
            '根据本页撰写一段 60 秒演讲备注',
            '把内容精炼成不超过五条要点',
            '补充三页后续提纲，每页以 ## 标题开头',
          ]}
          applyLabel="写入备注或追加提纲"
          onClose={close}
          onApply={(text) => {
            if (/^##\s+/m.test(text)) insert(deckFromText(text).slides)
            else patch({ notes: text })
          }}
        />
      )}
    </div>
  )
}
