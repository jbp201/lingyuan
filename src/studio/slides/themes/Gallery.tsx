import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, Download } from 'lucide-react'
import { Button, Dialog, Tabs } from '../../shared'
import { ExampleHelp } from '../../ExampleHelp'
import { errorText, type Deck, type SlideTheme } from '../../model'
import { Canvas } from '../Canvas'
import { themes, layouts } from '../format'
import { inspectSlide } from '../arrange'
import { defense } from '../samples'
import { collections, designIds, hasDesign } from './catalog'
import { firstExample, keyPages, previewWith, restyle } from './selection'
import './gallery.css'

type Save = (next: Deck, theme: SlideTheme) => void | Promise<void>
type Props = {
  deck: Deck
  mode?: 'editor' | 'draft' | 'copy'
  close: () => void
  apply: Save
  download?: Save
}
const old = (Object.keys(themes) as SlideTheme[]).filter((id) => !hasDesign(id))

function Swatches({
  deck,
  index,
  ids,
  selected,
  choose,
}: {
  deck: Deck
  index: number
  ids: SlideTheme[]
  selected: SlideTheme
  choose: (id: SlideTheme) => void
}) {
  const keyboard = (event: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const shift =
      event.key === 'ArrowLeft'
        ? -1
        : event.key === 'ArrowRight'
          ? 1
          : event.key === 'ArrowDown'
            ? 2
            : event.key === 'ArrowUp'
              ? -2
              : 0
    const move =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? ids.length - 1
          : shift
            ? Math.max(0, Math.min(ids.length - 1, i + shift))
            : -1
    if (move < 0) return
    event.preventDefault()
    const sibling = event.currentTarget.parentElement?.children[move] as HTMLButtonElement | undefined
    sibling?.focus()
    choose(ids[move])
  }
  return (
    <div className="ly-themed-swatches" role="group" aria-label={ids === old ? '经典配色' : '设计主题'}>
      {ids.map((id, i) => {
        const active = selected === id
        const title = themes[id].label
        const hint = hasDesign(id) ? collections[id].use : ''
        return (
          <button
            key={id}
            type="button"
            aria-label={title}
            aria-pressed={active}
            title={hint || title}
            onClick={() => choose(id)}
            onKeyDown={(e) => keyboard(e, i)}
          >
            <span className="ly-themed-thumb" aria-hidden="true">
              <Canvas deck={previewWith(deck, index, id)} page={index} />
            </span>
            <span className="ly-themed-name">
              {title}
              {active && <Check aria-hidden size={16} />}
            </span>
            {hint && <small>{hint}</small>}
          </button>
        )
      })}
    </div>
  )
}

export function Gallery({ deck, mode = 'editor', apply, close, download }: Props) {
  const start = firstExample(deck)
  const sample = start < 0
  const [lesson, tryLesson] = useState(false)
  // These labels live only in the preview. restyle below always receives
  // the original deck, including a completely empty new presentation.
  const example = useMemo<Deck>(
    () =>
      !sample
        ? deck
        : lesson
          ? defense()
          : {
              kind: 'slides',
              active: 0,
              theme: deck.theme,
              slides: [{ layout: 'cover', title: '演示标题', subtitle: '副标题', body: '', notes: '' }],
            },
    [deck, sample, lesson],
  )
  const jumps = useMemo(() => keyPages(example), [example])
  const overrides = useMemo(() => deck.slides.filter((s) => s.theme).length, [deck])
  const [index, turn] = useState(Math.max(0, start))
  const [scope, range] = useState<'deck' | 'page'>('deck')
  const [preserve, keep] = useState(overrides > 0 && overrides < deck.slides.length)
  const [selected, pick] = useState<SlideTheme>(sample && deck.theme === 'iris' ? 'journal' : deck.theme)
  const [busy, lock] = useState(false)
  const [error, fail] = useState('')
  const [classic, expand] = useState(false)
  const running = useRef(false)
  const current = Math.min(index, example.slides.length - 1)
  const view = example.slides[current]
  const single = scope === 'page' && !sample
  const choice = { theme: selected, preserve, page: single ? current : undefined }
  const next = restyle(deck, choice)
  const stage = sample ? previewWith(example, current, selected) : next
  const actual = stage.slides[current].theme || stage.theme
  const unchanged = next === deck
  const pinned = actual !== selected
  // An image-filling cover is intentionally kept intact by every theme.
  // Compare the first text, data or process page rather than four identical photos.
  const candidate =
    view.image || view.layout === 'equation'
      ? example.slides.findIndex((s) => !s.image && s.layout !== 'equation' && s.title.trim())
      : -1
  const thumbnail = candidate < 0 ? current : candidate
  const title = mode === 'copy' ? '换风格并另存' : '选择演示风格'
  const label =
    mode === 'copy'
      ? '新建副本'
      : mode === 'draft'
        ? '应用到大纲'
        : single
          ? '应用到第 ' + (current + 1) + ' 页'
          : '应用到整套'
  const warn = inspectSlide(stage.slides[current], stage.theme).find(
    (x) => x.blocking || /超出|字号|截断/.test(x.message),
  )
  const use = async (save: Save) => {
    if (running.current) return
    running.current = true
    fail('')
    lock(true)
    try {
      await save(next, selected)
    } catch (e) {
      fail(errorText(e))
    } finally {
      running.current = false
      lock(false)
    }
  }
  const choose = (id: SlideTheme) => {
    if (!running.current) {
      pick(id)
      fail('')
    }
  }
  return (
    <div className="ly-themed-host">
      <Dialog
        title={title}
        wide
        onClose={() => {
          if (!running.current) close()
        }}
        footer={
          <>
            <span className="ly-themed-info" aria-live="polite">
              {themes[selected].label} · {single ? 1 : deck.slides.length} 页
            </span>
            <Button disabled={busy} onClick={close}>
              取消
            </Button>
            {download && (
              <Button icon={Download} tone="outline" disabled={busy} onClick={() => void use(download)}>
                保存 PPTX
              </Button>
            )}
            <Button
              icon={Check}
              tone="primary"
              disabled={busy || (mode !== 'copy' && unchanged)}
              onClick={() => void use(apply)}
            >
              {busy ? '处理中…' : label}
            </Button>
          </>
        }
      >
        <div className="ly-themed-grid" aria-busy={busy}>
          <section className="ly-themed-look" aria-label="所选风格预览">
            <div className="ly-themed-stage">
              <Canvas deck={stage} page={current} />
            </div>
            {jumps.length > 0 && (
              <div className="ly-themed-jumps" role="group" aria-label="跳到代表页">
                {jumps.map((target) => (
                  <button
                    type="button"
                    key={target.index}
                    disabled={busy}
                    aria-current={target.index === current ? 'page' : undefined}
                    aria-label={'预览' + target.name + '，第 ' + (target.index + 1) + ' 页'}
                    onClick={() => turn(target.index)}
                  >
                    {target.name}
                  </button>
                ))}
              </div>
            )}
            {(!sample || lesson) && (
              <div className="ly-themed-nav">
                <Button
                  label="预览上一页"
                  icon={ArrowLeft}
                  disabled={!current || busy}
                  onClick={() => turn(current - 1)}
                />
                <select
                  aria-label="预览页面"
                  value={current}
                  disabled={busy}
                  onChange={(event) => turn(Number(event.target.value))}
                >
                  {example.slides.map((s, i) => (
                    <option key={i} value={i}>
                      {i + 1} / {example.slides.length}　{layouts[s.layout]}　{s.title.slice(0, 35)}
                    </option>
                  ))}
                </select>
                <Button
                  label="预览下一页"
                  icon={ArrowRight}
                  disabled={busy || current + 1 === example.slides.length}
                  onClick={() => turn(current + 1)}
                />
              </div>
            )}
            {mode === 'editor' && !sample && deck.slides.length > 1 && (
              <Tabs<'deck' | 'page'>
                label="风格应用范围"
                value={scope}
                onChange={(value) => {
                  if (running.current) return
                  if (unchanged) choose(value === 'page' ? view.theme || deck.theme : deck.theme)
                  range(value)
                }}
                options={[
                  ['deck', '整套演示'],
                  ['page', '仅此页'],
                ]}
              />
            )}
            {!single && overrides > 0 && (
              <label className="lyx-check">
                <input
                  type="checkbox"
                  checked={preserve}
                  disabled={busy}
                  onChange={(e) => keep(e.target.checked)}
                />
                保留 {overrides} 页已设的单页风格
              </label>
            )}
            {sample &&
              (lesson ? (
                <div className="lyx-line">
                  <small>课堂样例只用于预览。</small>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      turn(0)
                      tryLesson(false)
                    }}
                  >
                    退出示例
                  </Button>
                </div>
              ) : (
                <ExampleHelp>
                  <p>当前演示为空。应用风格只修改样式，预览文字不会写入演示。</p>
                  <Button
                    tone="outline"
                    disabled={busy}
                    onClick={() => {
                      turn(0)
                      tryLesson(true)
                    }}
                  >
                    用课堂样例预览
                  </Button>
                </ExampleHelp>
              ))}
            {pinned && (
              <p role="status">
                第 {current + 1} 页保留了「{themes[actual].label}」。取消保留即可一同更换。
              </p>
            )}
            {mode === 'copy' && <p>原作品保持不变。副本保留现有内容、配图和演讲备注。</p>}
            {warn && <p className="ly-themed-warning">{warn.message}</p>}
          </section>
          <aside className="ly-themed-options" aria-label="可用风格">
            {thumbnail !== current && <p>配图与公式按原布局显示。下方用第 {thumbnail + 1} 页比较风格。</p>}
            <Swatches
              deck={example}
              index={thumbnail}
              ids={designIds}
              selected={selected}
              choose={choose}
            />
            <details open={classic} onToggle={(e) => expand(e.currentTarget.open)}>
              <summary>
                经典配色{hasDesign(selected) ? ' · ' + old.length : ' · ' + themes[selected].label}
              </summary>
              {classic && (
                <Swatches deck={example} index={thumbnail} ids={old} selected={selected} choose={choose} />
              )}
            </details>
          </aside>
          {error && (
            <p role="alert" className="lyx-error">
              {error}
            </p>
          )}
        </div>
      </Dialog>
    </div>
  )
}
