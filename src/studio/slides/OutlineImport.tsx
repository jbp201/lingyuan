import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, FileText, WandSparkles } from 'lucide-react'
import { budget } from '../media'
import { errorText, type Deck, type SlideTheme } from '../model'
import { Button, Dialog } from '../shared'
import { Canvas } from './Canvas'
import { composePresentation } from './compose'
import { layouts, themes } from './format'
import { assertDeck } from './paginate'
import { Gallery } from './themes/Gallery'

const example = `# 两个小组的总到课率
> 主题：学院蓝
> 副标题：课堂模拟数据

## 两个小组各来了多少人？
> 版式：表格
小组 | 应到人数 | 到课人数
--- | ---: | ---:
甲组 | 10 | 8
乙组 | 30 | 9
> 来源：课堂模拟数据

## 甲组的到课率更高
> 版式：柱状图
小组 | 到课率
甲组 | 80%
乙组 | 30%
> 来源：课堂模拟数据

## 计算步骤
核对名单｜同一节课，每位学生只计一次
加总人数｜全班应到 40 人，实到 17 人
计算比例｜17 除以 40，结果为 42.5%
> 讲稿：请同学说明为什么不能直接把两个小组的到课率相加再除以二。`

export function isBlankPresentation(deck: Deck) {
  const [s] = deck.slides
  return (
    deck.slides.length === 1 &&
    !s.image &&
    ![s.title, s.body, s.notes, s.source, s.kicker, s.subtitle].some((x) => x?.trim())
  )
}

export function OutlineImport({
  deck,
  title,
  save,
  close,
}: {
  deck: Deck
  title: string
  save: (next: Deck) => void
  close: () => void
}) {
  const fill = isBlankPresentation(deck)
  const first = fill ? 0 : deck.active + 1
  const [text, type] = useState('')
  const [error, fail] = useState('')
  const [reading, read] = useState(false)
  const [theme, choose] = useState<SlideTheme | ''>(fill ? '' : deck.theme)
  const [draft, set] = useState<Deck>()
  const [gallery, browse] = useState(false)
  const [requested, request] = useState('')
  const [notices, inform] = useState<string[]>([])
  const [page, turn] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  function change(value: string) {
    fail('')
    type(value)
    set(undefined)
    turn(0)
  }
  async function open(input: File) {
    read(true)
    try {
      if (input.size > 2 * 1024 * 1024) throw new Error('大纲超过 2 MB，请按章节分开导入。')
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(await input.arrayBuffer())
      if (!decoded.trim()) throw new Error('文本为空，请另选一个大纲文件。')
      change(decoded)
    } catch (e) {
      fail(e instanceof TypeError ? '请使用 UTF-8 编码的纯文本、Markdown 或 JSON 文件。' : errorText(e))
    } finally {
      read(false)
    }
  }
  function prepare(raw: string, palette: SlideTheme | '', position = 0) {
    try {
      if (!raw.trim()) throw new Error('请粘贴大纲或选择文本文件。')
      const { deck: result, notices } = composePresentation(title, raw, {
        theme: palette || undefined,
        pageCount: requested.trim() ? Number(requested) : undefined,
      })
      assertDeck(result)
      if (!result.slides.some((s) => s.title || s.body || s.image || s.subtitle))
        throw new Error('未识别到演示内容，请检查每页的标题和正文。')
      if (result.slides.length + (fill ? 0 : deck.slides.length) > 300)
        throw new Error('合并后超过 300 页，请按章节分开制作。')
      if (!fill) {
        const images = deck.slides.map((s) => s.image)
        for (const { image } of result.slides)
          if (image) {
            budget(images, image)
            images.push(image)
          }
      }
      fail('')
      inform(notices)
      turn(Math.min(position, result.slides.length - 1))
      set(result)
    } catch (e) {
      fail(errorText(e))
      set(undefined)
    }
  }
  function apply() {
    if (!draft) return
    if (fill) {
      save({ ...deck, theme: draft.theme, slides: draft.slides, active: 0 })
      return
    }
    const additions = draft.slides.map((s) =>
      s.theme || deck.theme === draft.theme ? s : { ...s, theme: draft.theme },
    )
    save({
      ...deck,
      slides: [...deck.slides.slice(0, first), ...additions, ...deck.slides.slice(first)],
      active: first,
    })
  }
  const current = draft?.slides[page]
  const count = draft?.slides.length ?? 0
  return (
    <Dialog
      title="从大纲排版"
      wide
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          {draft ? (
            <Button tone="primary" icon={Check} onClick={apply}>
              {fill ? '填入演示' : '插入当前页后'} · {count} 页
            </Button>
          ) : (
            <Button
              tone="primary"
              icon={WandSparkles}
              disabled={!text.trim() || reading}
              onClick={() => prepare(text, theme)}
            >
              预览排版
            </Button>
          )}
        </>
      }
    >
      <div className="lyx-stack lyx-outline-import">
        {draft && current ? (
          <div className="lyx-convert-preview">
            <Canvas deck={draft} page={page} />
            <div className="lyx-line">
              <Button label="大纲上一页" icon={ArrowLeft} disabled={!page} onClick={() => turn(page - 1)} />
              <span aria-live="polite">
                {page + 1} / {count}　{layouts[current.layout]}
              </span>
              <Button
                label="大纲下一页"
                icon={ArrowRight}
                disabled={page >= count - 1}
                onClick={() => turn(page + 1)}
              />
            </div>
          </div>
        ) : null}
        <div className="lyx-wrap">
          {!text.trim() && (
            <>
              <Button
                icon={FileText}
                tone="outline"
                disabled={reading}
                onClick={() => file.current?.click()}
              >
                {reading ? '正在读取…' : '打开文本'}
              </Button>
              <input
                type="file"
                hidden
                ref={file}
                accept=".md,.txt,.json,.markdown,text/plain,text/markdown,application/json"
                onChange={(e) => {
                  const raw = e.currentTarget.files?.[0]
                  e.currentTarget.value = ''
                  if (raw) void open(raw)
                }}
              />
              <Button
                tone="soft"
                disabled={reading}
                onClick={() => {
                  change(example)
                  prepare(example, theme)
                }}
              >
                试用课堂示例
              </Button>
            </>
          )}
          <label className="lyx-inline">
            配色
            <select
              value={theme}
              onChange={(e) => {
                const value = e.target.value as SlideTheme | ''
                choose(value)
                if (draft) prepare(text, value, page)
              }}
            >
              <option value="">按大纲选择</option>
              {Object.entries(themes).map(([key, item]) => (
                <option key={key} value={key}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          {!draft && (
            <label className="lyx-inline">
              页数
              <input
                aria-label="指定大纲页数"
                value={requested}
                inputMode="numeric"
                placeholder="自动"
                style={{ width: '76px' }}
                onChange={(e) => request(e.target.value)}
              />
            </label>
          )}
          {draft && (
            <Button tone="outline" onClick={() => browse(true)}>
              挑选风格
            </Button>
          )}
          {draft && (
            <Button tone="outline" onClick={() => set(undefined)}>
              修改大纲
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="lyx-deck-notice">
            {error}
          </p>
        )}
        {draft && notices.length > 0 && (
          <p role="status" className="lyx-deck-notice">
            {notices.join('')}
          </p>
        )}
        {draft ? (
          <p className="lyx-muted">
            {fill ? '将填入这份空白演示。' : '将插入第 ' + first + ' 页后，原有页面保持不变。'}预览从第 1
            页开始，插入后自动更新页码。
          </p>
        ) : (
          <>
            <label className="lyx-field">
              逐页大纲
              <textarea
                aria-label="逐页大纲"
                disabled={reading}
                rows={10}
                value={text}
                onChange={(e) => change(e.target.value)}
                placeholder={
                  '# 汇报题目\n副标题或简要说明\n\n## 研究问题\n- 第一项\n- 第二项\n> 讲稿：本页的口头补充'
                }
              />
            </label>
            <p className="lyx-muted">
              用 # 或 ## 标题分隔页面，也可以单独一行写 ---。支持 UTF-8 文本和含 slides 的
              JSON。排版在本机完成。
            </p>
          </>
        )}
        <details>
          <summary>版式与备注的写法</summary>
          <p>
            在每页标题下另起一行写「&gt;
            版式：流程步骤」，再按每行「步骤名｜说明」列出内容。双栏对照用一个空行分开左右两栏。
          </p>
          <p>
            数据首行填列名，可从表格复制。数值带百分号时，整张图保持同一单位。可另起一行写「&gt;
            来源：……」。
          </p>
          <p>
            用「&gt; 讲稿：……」标记口头说明，放在该页最后。导出时可取消包含备注。配图请在排版后从本机添加。
          </p>
        </details>
      </div>
      {draft && gallery && (
        <Gallery
          mode="draft"
          deck={{ ...draft, active: page }}
          close={() => browse(false)}
          apply={(next, style) => {
            choose(style)
            set({ ...next, active: 0 })
            browse(false)
          }}
        />
      )}
    </Dialog>
  )
}
