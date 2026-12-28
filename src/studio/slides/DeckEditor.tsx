import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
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
import { emptySlide, layouts, themes, barSeries, bodyLines, deckFromText } from './outline'
import { budget, readFigure } from '../media'
import './deck.css'

import { Canvas, Presenter, RehearsalDialog } from './Presenter'

export default function DeckEditor({ value: deck, change }: EditorProps<Deck>) {
  const { run, notify } = useStudio()
  const file = useRef<HTMLInputElement>(null)
  const [tool, setTool] = useState<'play' | 'ai' | 'remove' | 'rehearse' | 'timing'>()
  const [goal, setGoal] = useState(deck.goalSeconds ?? 600)
  const { active, slides } = deck
  const current = slides[active]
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
  function move(to: number) {
    const next = slides.slice()
    next.splice(active, 1)
    next.splice(to, 0, current)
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
  const chartProblem =
    current.layout === 'bars' &&
    (!current.body.trim() || barSeries(current.body).length !== bodyLines(current.body).length)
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
            patch({ image, layout: 'image' })
          })
        }}
      />
      <Toolstrip>
        <Button icon={Presentation} tone="primary" onClick={() => setTool('play')}>
          放映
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
          <div className="lyx-stage">
            <Canvas deck={deck} page={active} />
          </div>
          <div className="lyx-slide-edit">
            <label className="lyx-field">
              第 {active + 1} 页 · 标题
              <input
                value={current.title}
                placeholder="给这一页一个标题"
                onChange={(e) => patch({ title: e.target.value }, 'title')}
              />
            </label>
            <div className="lyx-fields">
              <label className="lyx-field">
                {current.layout === 'bars'
                  ? '数据 · 每行一组「名称：数值」'
                  : current.layout === 'compare'
                    ? '左右两栏 · 按行数平分'
                    : '内容 · 每行一个要点'}
                <textarea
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
            {(current.image || current.layout === 'image') && (
              <div className="lyx-wrap">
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
            {chartProblem && (
              <p className="lyx-error">部分数据无法识别，暂按要点展示。请每行保留一个名称和一个数值。</p>
            )}
            {(current.body.length > 450 || bodyLines(current.body).length > 9) && (
              <p className="lyx-muted">这一页文字较多，建议拆成多页后再放映。</p>
            )}
          </div>
        </section>
      </div>
      <div className="lyx-foot">
        <span>
          第 {active + 1} / {slides.length} 页
        </span>
        <span>
          16 ∶ 9　{themes[deck.theme].label} · {layouts[current.layout]}
        </span>
      </div>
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
          excerpt={current.title + '\n' + current.body}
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
