import { useMemo, useState } from 'react'
import { Check, Library, Search } from 'lucide-react'
import { Button, Dialog } from '../../shared'
import { errorText } from '../../model'
import type { Session } from './archive'
import { groupsOf, heading, detail, limits, type Project } from './model'
import { assign, groupActions, type GroupAction } from './studies'
import type { Totals } from './counts'
import { Field, Notice, searchable } from './pieces'

interface Props {
  p: Project
  session: Session
  totals: Totals
  close: () => void
}
export function StudyGroups({ p, session, totals: t, close }: Props) {
  const [scope, filter] = useState('all')
  const [query, search] = useState('')
  const [selection, pick] = useState(new Set<string>())
  const [action, mode] = useState<GroupAction>('add')
  const [value, set] = useState('')
  const [limit, more] = useState(36)
  const [message, notice] = useState('')
  const [error, fail] = useState('')
  const [confirm, ask] = useState(false)
  const rows = t.b.pass
  const shown = useMemo(
    () =>
      rows.filter((r) => {
        const ids = groupsOf(p.work.rows[r.code]?.study)
        const match = scope === 'all' || (scope === 'empty' ? !ids.length : ids.includes(scope.slice(3)))
        return (
          match && (searchable(r) + ' ' + ids.join(' ').toLowerCase()).includes(query.trim().toLowerCase())
        )
      }),
    [p, rows, scope, query],
  )
  const hidden = selection.size - shown.filter((r) => selection.has(r.code)).length
  const selected = rows.filter((r) => selection.has(r.code))
  function toggle(codes: string[], on: boolean) {
    const next = new Set(selection)
    for (const code of codes)
      if (on) next.add(code)
      else next.delete(code)
    pick(next)
    fail('')
    notice('')
  }
  function apply() {
    try {
      const { project, changed } = assign(p, selection, action, value)
      session.edit(project, '调整研究归组')
      notice(`已更新 ${changed} 份报告的归组。筛选结论保持不变。`)
      pick(new Set())
      fail('')
      set('')
      filter('all')
      search('')
    } catch (e) {
      fail(errorText(e))
    }
    ask(false)
  }
  function verify() {
    try {
      if ([...selection].some((code) => session.drafts.has('full/' + code)))
        throw new Error('所选报告还有未确认的全文卡片。请先提交或放弃卡片编辑。')
      assign(p, selection, action, value)
      ask(true)
      fail('')
    } catch (e) {
      fail(errorText(e))
    }
  }
  return (
    <Dialog
      wide
      title="研究归组"
      onClose={close}
      footer={
        <>
          {error && (
            <p className="lysc-alert" role="alert">
              {error}
            </p>
          )}
          <small className="lyx-flex">已选 {selection.size} 份</small>
          <Button onClick={close}>完成</Button>
          <Button tone="primary" icon={Library} disabled={!selection.size} onClick={verify}>
            核对归组
          </Button>
        </>
      }
    >
      <div className="lysc-stack">
        <div className="lysc-numbers">
          <div>
            <strong>{rows.length}</strong>纳入报告
          </div>
          <div>
            <strong>{t.groups.size}</strong>已用标识
          </div>
          <div>
            <strong>{t.unmapped}</strong>未归组报告
          </div>
        </div>
        {message && <Notice>{message}</Notice>}
        <small>
          请对照研究登记号、样本、时间等信息，人工判断多份报告是否属于同一研究。每个标识只计一次，区分大小写。单份报告可以关联多项研究。
        </small>
        <label className="lysc-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="检索归组报告"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              more(36)
            }}
            placeholder="报告编号、题名、作者、DOI、研究标识"
          />
        </label>
        <div className="lysc-line">
          <select
            aria-label="研究分组"
            className="lyx-flex"
            value={scope}
            onChange={(e) => {
              filter(e.target.value)
              more(36)
            }}
          >
            <option value="all">全部报告 · {rows.length}</option>
            <option value="empty">未归组 · {t.unmapped}</option>
            {[...t.groups.entries()].map(([id, items]) => (
              <option key={id} value={'id:' + id}>
                {id} · {items.length} 份
              </option>
            ))}
          </select>
          <Button
            disabled={!shown.length}
            onClick={() =>
              toggle(
                shown.slice(0, limit).map((r) => r.code),
                true,
              )
            }
          >
            勾选已显示
          </Button>
          <Button disabled={!selection.size} onClick={() => pick(new Set())}>
            清空选择
          </Button>
        </div>
        {!!hidden && <p className="lysc-warn">{hidden} 份已选报告被筛选隐藏，也会一起调整。</p>}
        <div className="lysc-choose lysc-study-items">
          {shown.slice(0, limit).map((r) => (
            <label key={r.code}>
              <input
                type="checkbox"
                aria-label={'归组 ' + r.code}
                checked={selection.has(r.code)}
                onChange={(e) => toggle([r.code], e.target.checked)}
              />
              <span>
                {r.code} · {heading(r)}
                <small>{[detail(r.source), r.source.doi].filter(Boolean).join(' · ')}</small>
                <b>{groupsOf(p.work.rows[r.code]?.study).join('、') || '未归组'}</b>
              </span>
            </label>
          ))}
          {!shown.length && <small>没有匹配的纳入报告。</small>}
        </div>
        {shown.length > limit && <Button onClick={() => more(limit + 36)}>继续显示</Button>}
        <div className="lysc-split">
          <label className="lyx-field">
            调整方式
            <select
              aria-label="调整方式"
              value={action}
              onChange={(e) => {
                mode(e.target.value as GroupAction)
                fail('')
              }}
            >
              {Object.entries(groupActions).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {action !== 'clear' && (
            <label className="lyx-field">
              从已有标识选取
              <select
                aria-label="从已有标识选取"
                value=""
                onChange={(e) => {
                  if (e.target.value) set([...new Set([...groupsOf(value), e.target.value])].join('、'))
                }}
              >
                <option value="">选择后加入下方标识</option>
                {[...t.groups.keys()].map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {action !== 'clear' && (
          <Field
            label="指定研究标识"
            value={value}
            change={set}
            max={limits.study}
            help="输入新标识，多个标识用顿号分隔"
          />
        )}
      </div>
      {confirm && (
        <Dialog
          title="核对研究归组"
          onClose={() => ask(false)}
          footer={
            <>
              <Button onClick={() => ask(false)}>返回调整</Button>
              <Button tone="primary" icon={Check} onClick={apply}>
                确认归组
              </Button>
            </>
          }
        >
          <div className="lysc-stack">
            <strong>
              {groupActions[action]} · {selection.size} 份报告
            </strong>
            {action !== 'clear' && <p>{groupsOf(value).join('、')}</p>}
            {action !== 'add' && <p className="lysc-warn">这会改动所选报告的既有标识，请逐条核对。</p>}
            <div className="lysc-choose">
              {selected.map((r) => (
                <p key={r.code}>
                  {r.code} · {heading(r)} · 原有 {groupsOf(p.work.rows[r.code]?.study).join('、') || '无'}
                </p>
              ))}
            </div>
          </div>
        </Dialog>
      )}
    </Dialog>
  )
}
