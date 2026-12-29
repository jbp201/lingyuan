import { useRef } from 'react'
import {
  BookOpen,
  Check,
  ClipboardList,
  FileText,
  FlaskConical,
  GraduationCap,
  Megaphone,
  RotateCcw,
  Upload,
} from 'lucide-react'
import type { Paper } from '../../studio/model'
import { PageSetup } from '../../studio/documents/PaperOptions'
import { layoutOf } from '../../studio/documents/layout'
import { anchorFor, findAnchor, outlineOf } from '../../studio/documents/thesis/plan'
import { describeFormat } from '../../studio/documents/thesis/format-file'
import type { Profile } from '../../studio/documents/thesis/profiles'
import { formatFor, layouts, type LayoutId } from './presets'
import { description, type Choice } from './review'

type Props = {
  value: Paper
  choice: Choice
  profiles: Profile[]
  issue: string
  suggested: LayoutId
  comments: boolean
  discuss: (v: boolean) => void
  set: (value: Paper) => void
  choose: (style: LayoutId) => void
  select: (profile: Profile) => void
  importFile: (file: File) => void
  reset: () => void
}
const glyphs = {
  meeting: ClipboardList,
  notice: Megaphone,
  lesson: BookOpen,
  research: FlaskConical,
  report: FileText,
}

function Boundaries({ value, set }: Pick<Props, 'value' | 'set'>) {
  const layout = layoutOf(value),
    thesis = layout.thesis
  if (!thesis) return null
  const headings = outlineOf(value.text).filter((h) => h.level === 2)
  if (!headings.length && !thesis.start && !thesis.end) return null
  return (
    <details className="lyd-word-details">
      <summary>正文范围与章节编号</summary>
      <div className="lyd-word-page">
        <p>只使用本稿已有的章节位置。若摘要或致谢不参与编号，请选择实际起止标题。</p>
        {(['start', 'end'] as const).map((field) => {
          const old = thesis[field]
          const line = old ? findAnchor(headings, old)?.line : 0
          const label = field === 'start' ? '正文起点' : '章节编号截止'
          return (
            <label className="lyx-field" key={field}>
              {label}
              <select
                aria-label={label}
                value={line ?? 'stale'}
                onChange={(e) =>
                  set({
                    ...value,
                    layout: {
                      ...layout,
                      thesis: { ...thesis, [field]: anchorFor(headings, Number(e.target.value)) },
                    },
                  })
                }
              >
                {line === undefined && (
                  <option value="stale" disabled>
                    原位置已失效，请重选
                  </option>
                )}
                <option value="0">{field === 'start' ? '从文首开始' : '至文末'}</option>
                {headings.map((h) => (
                  <option key={h.at} value={h.line}>
                    第 {h.line} 行 · {h.title.slice(0, 96)}
                    {field === 'end' ? '之前' : ''}
                  </option>
                ))}
              </select>
            </label>
          )
        })}
        <label className="lyx-field">
          章节编号
          <select
            aria-label="章节编号"
            value={thesis.rules.numbering}
            onChange={(e) =>
              set({
                ...value,
                layout: {
                  ...layout,
                  thesis: {
                    ...thesis,
                    rules: { ...thesis.rules, numbering: e.target.value as typeof thesis.rules.numbering },
                  },
                },
              })
            }
          >
            <option value="keep">保留原有编号</option>
            <option value="decimal">1、1.1、1.1.1</option>
            <option value="chapter">第 1 章、1.1</option>
          </select>
        </label>
      </div>
    </details>
  )
}

function PageFields({ value, set }: Pick<Props, 'value' | 'set'>) {
  const layout = layoutOf(value)
  const thesis = layout.thesis
  const rules = thesis?.rules
  const spacing = [1, 1.25, 1.4, 1.5, 1.75, 2]
  return (
    <details className="lyd-word-details">
      <summary>页面、封面与署名</summary>
      <div className="lyd-word-page">
        <PageSetup paper={value} update={(layout) => set({ ...value, layout })} />
        {layout.cover && thesis && (
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={thesis.rules.omitCoverTitle}
              onChange={(e) =>
                set({
                  ...value,
                  layout: {
                    ...layout,
                    thesis: { ...thesis, rules: { ...thesis.rules, omitCoverTitle: e.target.checked } },
                  },
                })
              }
            />
            有封面时省略文首一级题名
          </label>
        )}
        <label className="lyx-field">
          作者或单位
          <input
            aria-label="作者或单位"
            value={value.author}
            maxLength={160}
            placeholder="需要署名时填写"
            onChange={(e) => set({ ...value, author: e.target.value })}
          />
        </label>
        {thesis && (
          <label className="lyx-field">
            正文页眉
            <select
              aria-label="正文页眉"
              value={thesis.rules.header}
              onChange={(e) => {
                const header = e.target.value as typeof thesis.rules.header
                set({
                  ...value,
                  layout: {
                    ...layout,
                    thesis: {
                      ...thesis,
                      rules: {
                        ...thesis.rules,
                        header,
                        newChapter: header === 'chapter' || thesis.rules.newChapter,
                      },
                    },
                  },
                })
              }}
            >
              <option value="none">无页眉</option>
              <option value="title">文稿题名</option>
              <option value="authorTitle">署名与题名</option>
              <option value="chapter">章标题 · 分章</option>
            </select>
          </label>
        )}
        {value.author && thesis && !layout.cover && rules?.header !== 'authorTitle' && (
          <p>当前署名仅写入 Word 文件属性。如需显示，请启用封面或署名页眉。</p>
        )}
        <label className="lyx-field">
          正文行距
          <select
            aria-label="正文行距"
            value={rules?.fixedLine ? 'fixed' : value.lineSpacing}
            onChange={(e) => {
              const next = { ...value, lineSpacing: Number(e.target.value) }
              if (thesis && rules?.fixedLine) {
                const settings = { ...rules }
                delete settings.fixedLine
                next.layout = { ...layout, thesis: { ...thesis, rules: settings } }
              }
              set(next)
            }}
          >
            {rules?.fixedLine && (
              <option value="fixed" disabled>
                固定 {rules.fixedLine} 磅
              </option>
            )}
            {!spacing.includes(value.lineSpacing) && (
              <option value={value.lineSpacing}>{value.lineSpacing} 倍</option>
            )}
            {spacing.map((n) => (
              <option key={n} value={n}>
                {n} 倍
              </option>
            ))}
          </select>
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={value.indent}
            onChange={(e) => set({ ...value, indent: e.target.checked })}
          />
          正文首行缩进两字符
        </label>
        <label className="lyx-check">
          <input
            type="checkbox"
            checked={value.pageNumbers}
            onChange={(e) => set({ ...value, pageNumbers: e.target.checked })}
          />
          页脚显示页码
        </label>
        {thesis && (
          <>
            <label className="lyx-check">
              <input
                type="checkbox"
                checked={thesis.rules.newChapter}
                disabled={thesis.rules.header === 'chapter'}
                onChange={(e) =>
                  set({
                    ...value,
                    layout: {
                      ...layout,
                      thesis: { ...thesis, rules: { ...thesis.rules, newChapter: e.target.checked } },
                    },
                  })
                }
              />
              新章节另起一页
            </label>
            {(thesis.start || thesis.end) && <p>沿用本稿分节位置。需调整时请在文稿工作台选择章节。</p>}
          </>
        )}
      </div>
    </details>
  )
}

export function Settings(props: Props) {
  const { value, profiles, choice, suggested, issue } = props
  const file = useRef<HTMLInputElement>(null)
  const chosen = layouts.find((l) => l.id === choice.preset)
  const count = value.review?.threads.length ?? 0
  return (
    <>
      <section className="lyd-word-preset">
        <div className="lyd-word-caption">
          <b>选择版式</b>
          <button className="text-btn" type="button" title="重置本次版式和封面修改" onClick={props.reset}>
            <RotateCcw size={13} />
            还原本稿设置
          </button>
        </div>
        <div className="lyd-word-options" role="group" aria-label="文稿版式">
          {layouts.map((layout) => {
            const Icon = glyphs[layout.id]
            const active = choice.preset === layout.id
            return (
              <button
                type="button"
                aria-pressed={active}
                data-word-style={layout.id}
                key={layout.id}
                onClick={() => props.choose(layout.id)}
              >
                <Icon size={16} />
                <span>{layout.label}</span>
                {active ? <Check size={14} /> : layout.id === suggested ? <small>推荐</small> : null}
              </button>
            )
          })}
        </div>
        <p>{chosen?.description ?? '按本稿现有内容排版，不补写正文或个人信息。'}</p>
      </section>
      <section className="lyd-word-school">
        <div className="lyd-word-caption">
          <b>
            <GraduationCap size={17} />
            学校和自定义方案
          </b>
        </div>
        {profiles.length > 0 && (
          <select
            aria-label="选择本机排版方案"
            value={choice.key.startsWith('saved-') ? choice.key.slice(6) : ''}
            onChange={(e) => {
              const profile = profiles.find((p) => p.id === e.target.value)
              if (profile) props.select(profile)
            }}
          >
            <option value="" disabled>
              选择本机保存的排版方案
            </option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="btn sm" onClick={() => file.current?.click()}>
          <Upload size={15} />
          读取 Word 范例或排版方案
        </button>
        <input
          ref={file}
          type="file"
          hidden
          aria-label="选择 Word 范例或排版 JSON"
          accept=".docx,.dotx,.json,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.wordprocessingml.template,application/json"
          onChange={(e) => {
            const chosen = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (chosen) props.importFile(chosen)
          }}
        />
        <p>支持 DOCX、DOTX 和灵元排版 JSON。只采用识别出的格式，不复制范例的正文、图片、署名或页眉文字。</p>
        {issue && <p className="lyd-word-alert">{issue}</p>}
        {(choice.fields || choice.warnings?.length) && (
          <details className="lyd-word-details" open>
            <summary>识别结果 · {choice.fields?.length ?? 0} 项</summary>
            {choice.fields?.map((field, i) => (
              <p key={i}>{field}</p>
            ))}
            {choice.warnings?.map((warning, i) => (
              <p key={i} className="lyd-word-alert">
                {warning}
              </p>
            ))}
          </details>
        )}
      </section>
      <section>
        <div className="lyd-word-caption">
          <b>{choice.label}</b>
        </div>
        <p>{description(value)}</p>
        <PageFields value={value} set={props.set} />
        {value.layout?.thesis &&
          (value.style === 'paper' || value.layout.thesis.start || value.layout.thesis.end) && (
            <Boundaries value={value} set={props.set} />
          )}
        {value.layout?.thesis && (
          <details className="lyd-word-details">
            <summary>核对版式明细</summary>
            {describeFormat(formatFor(value)).map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </details>
        )}
      </section>
      {!!count && (
        <section>
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={props.comments}
              onChange={(e) => props.discuss(e.target.checked)}
            />
            Word 中包含 {count} 条批注及其回复
          </label>
          <p>默认导出无批注稿。本机可编辑副本保留原有批注和版本记录。</p>
        </section>
      )}
    </>
  )
}
