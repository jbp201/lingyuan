import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Files, LoaderCircle } from 'lucide-react'
import { Button, Dialog, useStudio } from '../shared'
import { changeEvent, loadWork } from '../library'
import { errorText, type Workbook } from '../model'
import { rangeName, type Range } from './ranges'
import { widthOf } from './delimited'
import { cases, practiceCase, type Scenario } from './match-examples'
import {
  checkPlan,
  headings,
  sourceFor,
  suggested,
  type MatchInput,
  type Plan,
  type Side,
} from './match-model'
import type { Report } from './match-engine'
import { runMatch } from './match-job'
import { MatchSources, initialSources, type Settings } from './MatchSources'
import { MatchRules } from './MatchRules'
import { MatchReview, type ReviewCursor } from './MatchReview'
import { MatchDelivery } from './MatchDelivery'
import './match.css'

type Analysis = { input: MatchInput; report: Report }
export type MatchDraft = {
  scope: string
  id: string
  settings: Settings
  plan?: Plan
  signature: string
  review?: Analysis & { skip: Set<number>; cursor?: ReviewCursor }
}
type Props = {
  book: Workbook
  title: string
  id: string
  selection?: Range
  resume?: MatchDraft
  close: () => void
  locate: (index: number, row: number, column: number, draft: MatchDraft) => void
}
type Page = 'source' | 'rules' | 'review'
const steps = { source: '选择数据', rules: '匹配规则', review: '差异复核' }
export default function MatchTables(props: Props) {
  const { scope } = useStudio()
  const [scenario, practice] = useState<Scenario>()
  const sample = useMemo(() => (scenario ? practiceCase(scenario) : undefined), [scenario])
  const [stored, remember] = useState(() =>
    props.resume?.id === props.id && props.resume.scope === scope ? props.resume : undefined,
  )
  return (
    <Workspace
      key={scenario ?? 'real'}
      {...props}
      resume={sample ? undefined : stored}
      book={sample?.book ?? props.book}
      title={scenario ? cases[scenario] + '练习' : props.title}
      examplePlan={sample?.plan}
      scenario={scenario}
      intro={sample?.intro}
      changeCase={practice}
      swap={(draft) => {
        if (sample) practice(undefined)
        else {
          remember(draft)
          practice('attendance')
        }
      }}
    />
  )
}
function Workspace({
  book,
  title,
  id,
  close,
  selection,
  resume,
  locate,
  examplePlan,
  scenario,
  intro,
  changeCase,
  swap,
}: Props & {
  examplePlan?: Plan
  scenario?: Scenario
  intro?: string
  changeCase: (id: Scenario) => void
  swap: (draft: MatchDraft) => void
}) {
  const { scope } = useStudio()
  const [initial] = useState({ book, id, scope })
  const [settings, update] = useState(() => resume?.settings ?? initialSources(book))
  const previous = resume?.review?.input.left.book.sheets === book.sheets ? resume.review : undefined
  const [page, go] = useState<Page>(previous ? 'review' : 'source')
  const [loading, readFile] = useState(false)
  const [binding, bind] = useState<{ plan?: Plan; signature: string }>(() => ({
    plan: resume?.plan,
    signature: resume?.signature ?? '',
  }))
  const [answer, show] = useState<Analysis | undefined>(previous)
  const [skip, exclude] = useState(() => new Set(previous?.skip))
  const [open, deliver] = useState(false)
  const [running, wait] = useState(false)
  const [problem, warn] = useState('')
  const [note, hint] = useState('')
  const active = useRef<AbortController | null>(null)
  const current = useRef(true)
  const container = useRef<HTMLDivElement>(null)
  const stale = initial.book !== book || initial.id !== id || initial.scope !== scope
  const practice = !!examplePlan
  const left = useMemo(() => sourceFor(book, settings.left, settings.areas.left), [book, settings])
  const right = useMemo(
    () =>
      sourceFor(
        settings.other?.book ?? book,
        settings.right,
        settings.areas.right,
        settings.other?.widths?.get(settings.right),
      ),
    [book, settings],
  )
  const layout = useMemo(() => ({ left: headings(left), right: headings(right) }), [left, right])
  const signature = useMemo(
    () =>
      JSON.stringify([
        left && book.sheets[left.index].name,
        right && right.book.sheets[right.index].name,
        layout.left.map((h) => h.field),
        layout.right.map((h) => h.field),
      ]),
    [book, left, right, layout],
  )
  const draft = (): MatchDraft => ({ id, scope, settings, ...binding })
  const input = left && right && binding.plan ? { left, right, plan: binding.plan } : undefined
  const sourceIssue = !left
    ? '请选择有效的主表区域。'
    : !right
      ? '请选择对照表和明细区域。'
      : left.book === right.book &&
          left.index === right.index &&
          left.range.left <= right.range.right &&
          right.range.left <= left.range.right &&
          left.range.top <= right.range.bottom &&
          right.range.top <= left.range.bottom
        ? '两个区域重叠，请调整区域或选择另一张表。'
        : ''
  let ruleIssue = ''
  if (input && page === 'rules') {
    try {
      checkPlan(input, layout)
    } catch (reason) {
      ruleIssue = errorText(reason)
    }
  }
  useEffect(() => {
    current.current = true
    return () => {
      current.current = false
      active.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (stale) active.current?.abort()
  }, [stale])
  useEffect(() => {
    const saved = settings.other?.library
    if (!saved) return
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ scope: string; id: string }>).detail
      if (detail?.scope !== scope || detail.id !== saved.id) return
      active.current?.abort()
      warn('对照作品已有更新。请返回选择数据，重载作品后再核对。')
    }
    window.addEventListener(changeEvent, changed)
    return () => window.removeEventListener(changeEvent, changed)
  }, [settings.other, scope])
  useEffect(() => {
    container.current?.scrollTo(0, 0)
  }, [page])
  function toRules() {
    if (sourceIssue || !left || !right) return
    if (!binding.plan || binding.signature !== signature) {
      const preset =
        examplePlan &&
        settings.left === 0 &&
        settings.right === 1 &&
        left.range.top === 0 &&
        right.range.top === 0 &&
        left.range.left === 0 &&
        right.range.left === 0 &&
        left.range.right === widthOf(book.sheets[0].rows) - 1 &&
        right.range.right === widthOf(book.sheets[1].rows) - 1
      const next = preset && examplePlan ? examplePlan : suggested(layout)
      bind({ signature, plan: next })
      hint(
        next.keys[0].left < 0
          ? '没有识别到唯一的编号字段，请手动选择两侧匹配键。'
          : binding.plan
            ? '表头或工作表有变化，已按当前表头重新建议，请逐项确认。'
            : preset
              ? '练习已设好匹配键和字段。可直接开始核对。'
              : '已根据表头建议映射，请核对键和回填方向。',
      )
    } else hint('已保留当前映射。重新核对会重置已跳过的行。')
    warn('')
    go('rules')
  }
  async function verify(signal: AbortSignal) {
    signal.throwIfAborted()
    const saved = settings.other?.library
    if (saved) {
      const work = await loadWork(saved.id, scope)
      if (
        work.kind !== 'sheet' ||
        work.revision !== saved.revision ||
        work.updatedAt !== saved.updatedAt ||
        work.createdAt !== saved.createdAt
      )
        throw new Error('对照作品已有更新。请返回选择数据，重载作品后再核对。')
    }
    signal.throwIfAborted()
    if (!current.current || stale) throw new Error('当前工作簿已经变化，请重新核对。')
  }
  async function compare() {
    if (!input || active.current || ruleIssue) return
    const request = new AbortController()
    active.current = request
    wait(true)
    warn('')
    try {
      await verify(request.signal)
      const report = await runMatch({ kind: 'compare', input }, request.signal)
      request.signal.throwIfAborted()
      show({ input, report })
      exclude(new Set())
      go('review')
    } catch (reason) {
      if (!request.signal.aborted) warn(errorText(reason))
    } finally {
      if (active.current === request) {
        active.current = null
        wait(false)
      }
    }
  }
  function jump(side: Side, row: number, column: number, cursor?: ReviewCursor) {
    if (!answer || practice || answer.input[side].book.sheets !== book.sheets) return
    locate(answer.input[side].index, row, column, { ...draft(), review: { ...answer, skip, cursor } })
  }
  function back() {
    warn('')
    if (page === 'review') {
      show(undefined)
      go('rules')
    } else if (page === 'rules') go('source')
    else close()
  }
  if (stale)
    return (
      <Dialog title="双表核对" onClose={close}>
        <p>当前工作簿已变化，请关闭后重新核对。</p>
      </Dialog>
    )
  return (
    <Dialog
      title={practice ? '双表核对 · 练习' : '双表核对'}
      wide
      onClose={() => {
        active.current?.abort()
        close()
      }}
      footer={
        <>
          {running ? (
            <Button icon={LoaderCircle} onClick={() => active.current?.abort()}>
              停止核对
            </Button>
          ) : (
            <>
              <Button icon={page === 'source' ? undefined : ArrowLeft} onClick={back}>
                {page === 'source' ? '取消' : page === 'rules' ? '选择数据' : '调整规则'}
              </Button>
              {page === 'source' ? (
                <Button
                  icon={ArrowRight}
                  tone="primary"
                  disabled={!!sourceIssue || loading}
                  onClick={toRules}
                >
                  设置规则
                </Button>
              ) : page === 'rules' ? (
                <Button
                  icon={ArrowRight}
                  tone="primary"
                  disabled={!!ruleIssue}
                  onClick={() => void compare()}
                >
                  开始核对
                </Button>
              ) : (
                <Button icon={Files} tone="primary" onClick={() => deliver(true)}>
                  生成与导出
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      <div className="lym-editor">
        <div className="lym-steps">
          {Object.entries(steps).map(([key, name], i) => (
            <span key={key} data-active={page === key}>
              <b>{i + 1}</b>
              {name}
            </span>
          ))}
        </div>
        {scenario && (
          <div className="lym-return">
            <span>虚构样例</span>
            <select
              aria-label="选择核对练习"
              value={scenario}
              disabled={running || open}
              onChange={(event) => changeCase(event.target.value as Scenario)}
            >
              {Object.entries(cases).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
            <Button disabled={running} onClick={() => swap(draft())}>
              返回我的表
            </Button>
          </div>
        )}
        <div className="lym-content" ref={container} inert={running || loading}>
          {resume?.review && !previous && page === 'source' && (
            <p className="lym-tip">原表已有修改。请检查保留的设置并重新核对。</p>
          )}
          {page === 'source' ? (
            <MatchSources
              book={book}
              title={title}
              id={id}
              settings={settings}
              reading={readFile}
              change={(next) => {
                update(next)
                warn('')
              }}
              selection={selection}
              practice={practice}
              intro={intro}
              example={() => swap(draft())}
            />
          ) : (
            input && (
              <>
                {page === 'rules' ? (
                  <>
                    <div className="lym-route">
                      <span>
                        主表　{left!.book.sheets[left!.index].name} · {rangeName(left!.range)}
                      </span>
                      <span>
                        对照　{right!.book.sheets[right!.index].name} · {rangeName(right!.range)}
                      </span>
                    </div>
                    {note && <small>{note}</small>}
                    <MatchRules
                      input={input}
                      layout={layout}
                      problem={ruleIssue}
                      change={(plan) => {
                        bind({ plan, signature })
                        warn('')
                        hint('')
                      }}
                    />
                  </>
                ) : (
                  answer && (
                    <MatchReview
                      titles={{ left: title, right: settings.other?.title ?? title }}
                      input={answer.input}
                      cursor={answer === previous ? previous?.cursor : undefined}
                      report={answer.report}
                      layout={layout}
                      skip={skip}
                      toggle={(row) =>
                        exclude((previous) => {
                          const values = new Set(previous)
                          if (values.has(row)) values.delete(row)
                          else values.add(row)
                          return values
                        })
                      }
                      locate={practice ? undefined : jump}
                    />
                  )
                )}
              </>
            )
          )}
        </div>
        {running ? (
          <p className="lym-error" role="status">
            正在本机核对两份明细…
          </p>
        ) : (
          (problem || ruleIssue || (left && right && sourceIssue)) && (
            <p className="lym-error" role="alert">
              {problem || ruleIssue || sourceIssue}
            </p>
          )
        )}
        {open && answer && (
          <MatchDelivery
            title={title}
            input={answer.input}
            report={answer.report}
            skip={skip}
            verify={verify}
            close={() => deliver(false)}
            finish={close}
          />
        )}
      </div>
    </Dialog>
  )
}
