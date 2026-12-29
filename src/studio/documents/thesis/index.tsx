import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Copy, LoaderCircle } from 'lucide-react'
import { Button, Dialog, Tabs, useStudio } from '../../shared'
import type { Paper, ThesisAnchor } from '../../model'
import { captionsOf, planFor, type Heading } from './plan'
import { currentFormat, paperCopy, withFormat } from './format'
import { problemOf, type Format } from './schema'
import { HeadingFields, PageFields, TableFields, type Edit } from './Fields'
import { Sections, Order } from './Sections'
import { Library } from './Library'
import { Exchange, type Proposal } from './Exchange'
import './thesis.css'

type Tab = 'chapters' | 'page' | 'headings' | 'tables' | 'profiles'
interface Props {
  title: string
  paper: Paper
  headings: Heading[]
  apply: (paper: Paper) => void
  close: () => void
}
export default function ThesisDialog({ title, paper, headings, apply, close }: Props) {
  const { start, notify } = useStudio()
  const saved = paper.layout?.thesis
  const [format, edit] = useState(() => currentFormat(paper))
  const [first, from] = useState<ThesisAnchor | undefined>(saved?.start)
  const [end, until] = useState<ThesisAnchor | undefined>(saved?.end)
  const [tab, select] = useState<Tab>('chapters')
  const [busy, lock] = useState(false)
  const [proposal, stage] = useState<Proposal>()
  const [question, ask] = useState<'discard' | 'remove'>()
  const [hint, note] = useState('')
  const form = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    form.current?.closest('.lyx-dialog-content')?.scrollTo(0, 0)
  }, [tab])
  const plan = useMemo(
    () => planFor(headings, { version: 1, rules: format.rules, start: first, end }),
    [headings, format.rules, first, end],
  )
  const captions = useMemo(
    () => (tab === 'tables' ? [...captionsOf(paper.text, plan, format.rules, paper.figures).values()] : []),
    [plan, paper, tab, format.rules],
  )
  const problem = problemOf(format) || plan.error
  const dirty =
    first !== saved?.start ||
    end !== saved?.end ||
    JSON.stringify(format) !== JSON.stringify(currentFormat(paper))
  const patch: Edit['patch'] = (value) => {
    note('')
    edit({ ...format, ...value })
  }
  const controls: Edit = { format, patch, rule: (value) => patch({ rules: { ...format.rules, ...value } }) }
  function leave() {
    if (busy || proposal) return
    if (question) return ask(undefined)
    if (dirty) return ask('discard')
    close()
  }
  function confirm(copy: boolean) {
    if (problem || busy || proposal) return
    const next = withFormat(paper, format, first, end)
    if (copy) {
      close()
      start(title + ' · 排版副本', paperCopy(next))
    } else {
      apply(next)
      close()
      notify('已应用论文排版，可在预览中检查分节与标题。')
    }
  }
  function load(value: Format) {
    edit(value)
    note('格式已放入排版草稿。分节位置沿用本稿，请核对正文起点。')
    select('chapters')
  }
  function remove() {
    if (!paper.layout) return
    const layout = { ...paper.layout }
    delete layout.thesis
    apply({ ...paper, layout })
    close()
  }
  return (
    <>
      <Dialog
        title="论文排版方案"
        wide
        onClose={leave}
        footer={
          busy ? (
            <span className="lyx-inline" role="status">
              <LoaderCircle size={16} className="lyx-spin" />
              正在处理本机方案…
            </span>
          ) : question ? (
            <div className="lyth-actions">
              <p>
                {question === 'remove'
                  ? '移除本稿的专用分节、标题及图表规则，保留普通排版设置。'
                  : '本次排版修改还没有应用。'}
              </p>
              <Button onClick={() => ask(undefined)}>继续设置</Button>
              <Button tone="danger" onClick={question === 'remove' ? remove : close}>
                {question === 'remove' ? '确认移除' : '放弃修改'}
              </Button>
            </div>
          ) : (
            <div className="lyth-actions">
              {problem && (
                <p className="lyx-error" role="alert">
                  {problem}
                </p>
              )}
              <Button onClick={leave}>取消</Button>
              <Button tone="outline" onClick={() => confirm(false)} disabled={!!problem}>
                应用到本稿
              </Button>
              <Button tone="primary" icon={Copy} onClick={() => confirm(true)} disabled={!!problem}>
                另建排版副本
              </Button>
            </div>
          )
        }
      >
        <div className="lyth-form" data-tab={tab} ref={form} inert={busy || !!question}>
          <Tabs<Tab>
            label="论文排版选项"
            value={tab}
            onChange={select}
            options={[
              ['chapters', '分节'],
              ['page', '版式'],
              ['headings', '标题'],
              ['tables', '图表'],
              ['profiles', '方案'],
            ]}
          />
          <Order format={format} plan={plan} />
          {hint && (
            <p className="lyth-tip" role="status">
              {hint}
            </p>
          )}
          {tab === 'chapters' && (
            <Sections
              {...controls}
              outline={headings}
              plan={plan}
              start={first}
              end={end}
              from={from}
              until={until}
            />
          )}
          {tab === 'page' && <PageFields {...controls} />}
          {tab === 'headings' && <HeadingFields {...controls} rows={plan.headings} />}
          {tab === 'tables' && <TableFields {...controls} captions={captions} />}
          <div hidden={tab !== 'profiles'}>
            <Library format={format} load={load} lock={lock} stage={stage} />
          </div>
          <p className="lyth-foot">
            应用到本稿可撤销。排版副本保留本稿署名、封面字段、题录和插图，不带批注、回复与历史。匿名交稿请另用「论文送审检查」。
          </p>
          {saved && (
            <div>
              <Button tone="danger" onClick={() => ask('remove')}>
                移除本稿专用排版
              </Button>
            </div>
          )}
        </div>
      </Dialog>
      {proposal && (
        <Exchange
          proposal={proposal}
          close={() => stage(undefined)}
          load={(value) => {
            stage(undefined)
            load(value)
          }}
        />
      )}
    </>
  )
}
