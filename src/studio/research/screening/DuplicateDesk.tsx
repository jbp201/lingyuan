import { useDeferredValue, useMemo, useState } from 'react'
import { ArrowRight, Check, Files, RotateCcw, Search } from 'lucide-react'
import { Button, Dialog, Tabs } from '../../shared'
import { errorText } from '../../model'
import type { Session } from './archive'
import { active, fixed, heading, type Project } from './model'
import { acknowledge, clusters, markCopies, restoreCopy, roots, type Cluster } from './duplicates'
import { Citation, Notice, searchable } from './pieces'

type Filter = 'todo' | 'kept' | 'copies'
type Props = { p: Project; session: Session; next: () => void }
function Manual({
  p,
  close,
  confirm,
}: {
  p: Project
  close: () => void
  confirm: (keep: string, copy: string) => void
}) {
  const all = useMemo(() => active(p), [p])
  const parents = useMemo(() => roots(p), [p])
  const [keep, preserve] = useState('')
  const [copy, remove] = useState('')
  const [query, search] = useState('')
  const [limit, more] = useState(40)
  const term = useDeferredValue(query.trim().toLowerCase())
  const visible = all.filter((r) => searchable(r).includes(term))
  const first = all.find((r) => r.code === keep),
    second = all.find((r) => r.code === copy)
  return (
    <Dialog
      title="手动指定重复记录"
      wide
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button disabled={!first || !second} tone="primary" onClick={() => confirm(keep, copy)}>
            确认标记
          </Button>
        </>
      }
    >
      <div className="lysc-stack">
        <Notice>先选保留项，再指定重复项。已有判断会暂时移出计数，恢复记录后可继续使用。</Notice>
        <div className="lysc-split">
          <div>
            <strong>保留项</strong>
            {first ? <Citation p={p} row={first} compact /> : <p>尚未选择</p>}
          </div>
          <div>
            <strong>重复项</strong>
            {second ? <Citation p={p} row={second} compact /> : <p>尚未选择</p>}
          </div>
        </div>
        <label className="lysc-search">
          <Search size={17} />
          <input
            type="search"
            aria-label="查找比对记录"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              more(40)
            }}
            placeholder="编号、题名或 DOI"
          />
        </label>
        <div className="lysc-rows">
          {visible.slice(0, limit).map((i) => (
            <section key={i.code} className="lysc-stack lysc-compact">
              <span>
                {i.code} · {heading(i)}
              </span>
              <div className="lysc-line">
                <Button
                  tone={keep === i.code ? 'soft' : 'outline'}
                  disabled={copy === i.code}
                  onClick={() => preserve(i.code)}
                >
                  保留 {i.code}
                </Button>
                <Button
                  tone={copy === i.code ? 'soft' : 'outline'}
                  disabled={keep === i.code || parents.has(i.code)}
                  onClick={() => remove(i.code)}
                >
                  重复 {i.code}
                </Button>
              </div>
            </section>
          ))}
        </div>
        {visible.length > limit && <Button onClick={() => more(limit + 40)}>继续显示</Button>}
      </div>
    </Dialog>
  )
}
function Group({ p, session, item }: { p: Project; session: Session; item: Cluster }) {
  const [keep, set] = useState('')
  const [copies, select] = useState(new Set<string>())
  const [limit, more] = useState(12)
  const [error, fail] = useState('')
  const [confirm, ask] = useState(false)
  const parents = useMemo(() => roots(p), [p])
  const choices = item.items.filter((r) => r.code !== keep && !parents.has(r.code))
  const disabled = fixed(p)
  const label = item.doi && item.title ? 'DOI 及规范化题名相同' : item.doi ? 'DOI 相同' : '规范化题名相同'
  return (
    <div className="lysc-stack">
      <div className="lysc-between">
        <strong>
          {label} · {item.items.length} 条
        </strong>
        <Button
          icon={item.kept ? RotateCcw : Check}
          tone="outline"
          disabled={disabled}
          onClick={() => session.edit(acknowledge(p, item), item.kept ? '重新核对候选' : '整组保留')}
        >
          {item.kept ? '重新核对' : '已核对，均保留'}
        </Button>
      </div>
      {item.different && (
        <p className="lysc-warn">
          题名、年份或 DOI 有不一致之处。请核对是否属于不同版本、更正或同一研究的不同报告。
        </p>
      )}
      {error && (
        <p className="lysc-alert" role="alert">
          {error}
        </p>
      )}
      <div className="lysc-dup-list">
        {item.items.slice(0, limit).map((r) => {
          const kept = keep === r.code,
            has = parents.has(r.code)
          return (
            <section key={r.code} data-keep={kept} data-copy={copies.has(r.code)}>
              <Citation row={r} p={p} compact />
              <div className="lysc-line">
                <label className="lyx-check">
                  <input
                    type="radio"
                    name="screening-primary"
                    aria-label={'保留 ' + r.code}
                    checked={kept}
                    disabled={disabled}
                    onChange={() => {
                      const next = new Set(copies)
                      next.delete(r.code)
                      select(next)
                      set(r.code)
                    }}
                  />
                  保留此条
                </label>
                <label className="lyx-check">
                  <input
                    type="checkbox"
                    aria-label={'重复 ' + r.code}
                    disabled={disabled || kept || !keep || has}
                    checked={copies.has(r.code)}
                    onChange={(e) => {
                      const next = new Set(copies)
                      if (e.target.checked) next.add(r.code)
                      else next.delete(r.code)
                      select(next)
                    }}
                  />
                  标为重复
                </label>
                {has && <small>此条下已有重复记录。</small>}
                {p.work.rows[r.code]?.title && <small>已有初筛判断</small>}
              </div>
            </section>
          )
        })}
      </div>
      {item.items.length > limit && <Button onClick={() => more(limit + 12)}>继续显示</Button>}
      {!item.kept && (
        <div className="lysc-between">
          <small>
            {keep
              ? '保留 ' + keep + ' · 勾选重复 ' + copies.size + ' 条'
              : '选择保留项后，勾选确认为重复的记录。'}
          </small>
          <div className="lysc-line">
            {keep && !!choices.length && limit >= item.items.length && (
              <Button disabled={disabled} onClick={() => select(new Set(choices.map((c) => c.code)))}>
                勾选其余可选项
              </Button>
            )}
            <Button tone="primary" disabled={!copies.size || !keep || disabled} onClick={() => ask(true)}>
              标记重复
            </Button>
          </div>
        </div>
      )}
      {confirm && (
        <Dialog
          title="确认这些重复记录"
          onClose={() => ask(false)}
          footer={
            <>
              <Button onClick={() => ask(false)}>取消</Button>
              <Button
                tone="primary"
                onClick={() => {
                  try {
                    session.edit(markCopies(p, [...copies], keep), '标记重复记录')
                    ask(false)
                  } catch (e) {
                    fail(errorText(e))
                    ask(false)
                  }
                }}
              >
                确认标记
              </Button>
            </>
          }
        >
          <p>
            保留 {keep}，将 {[...copies].join('、')}{' '}
            记为重复。原题录不变，已有判断随记录暂存。可在「重复项」中恢复。
          </p>
        </Dialog>
      )}
    </div>
  )
}
export function DuplicateDesk({ p, session, next }: Props) {
  const all = useMemo(() => clusters(p), [p])
  const [filter, view] = useState<Filter>('todo')
  const [target, show] = useState('')
  const [limit, more] = useState(40)
  const [manual, toggle] = useState(false)
  const [error, fail] = useState('')
  const [query, type] = useState('')
  const term = useDeferredValue(query.trim().toLowerCase())
  const open = all.filter((g) => !g.kept)
  const retained = all.filter((g) => g.kept)
  const removed = p.pool.records.filter((i) => p.work.rows[i.code]?.duplicate)
  const matches = removed.filter(
    (r) =>
      !term ||
      searchable(r).includes(term) ||
      p.work.rows[r.code].duplicate?.keep.toLowerCase().includes(term),
  )
  const groups = filter === 'todo' ? open : retained
  const item = groups.find((g) => g.key === target) ?? groups[0]
  const index = new Map(p.pool.records.map((r) => [r.code, r]))
  return (
    <div className="lysc-content">
      <div className="lysc-stack lysc-max">
        <div className="lysc-between">
          <Tabs<Filter>
            label="重复核对"
            value={filter}
            onChange={(value) => {
              view(value)
              more(40)
              show('')
            }}
            options={[
              ['todo', '候选 ' + open.length],
              ['kept', '已保留 ' + retained.length],
              ['copies', '重复项 ' + removed.length],
            ]}
          />
          <Button
            tone="outline"
            icon={Files}
            disabled={fixed(p) || p.pool.records.length - removed.length < 2}
            onClick={() => toggle(true)}
          >
            手动比对
          </Button>
        </div>
        <small>
          按相同 DOI 或规范化后至少 5
          个字符的相同题名提示候选。未核对项继续参与统计。题名相似、同一研究的多份报告仍需人工区分。
        </small>
        {fixed(p) && <Notice>已有独立复核结果，当前范围已固定。</Notice>}
        {error && (
          <p role="alert" className="lysc-alert">
            {error}
          </p>
        )}
        {filter === 'copies' ? (
          <>
            <input
              type="search"
              value={query}
              aria-label="检索重复记录"
              placeholder="按重复项、保留编号或题名查找"
              onChange={(e) => {
                type(e.target.value)
                more(40)
              }}
            />
            {matches.slice(0, limit).map((r) => {
              const keep = p.work.rows[r.code].duplicate!.keep
              return (
                <div className="lysc-batch" key={r.code}>
                  <strong>
                    {r.code}　{heading(r)}
                  </strong>
                  <small>
                    保留 {keep}　{heading(index.get(keep)!)}
                  </small>
                  <Button
                    tone="outline"
                    icon={RotateCcw}
                    disabled={fixed(p)}
                    onClick={() => session.edit(restoreCopy(p, r.code), '恢复 ' + r.code)}
                  >
                    恢复 {r.code}
                  </Button>
                </div>
              )
            })}
            {!matches.length && <small>没有匹配的重复记录。</small>}
            {matches.length > limit && <Button onClick={() => more(limit + 40)}>继续显示</Button>}
          </>
        ) : item ? (
          <>
            <select aria-label="选择候选组" value={item.key} onChange={(e) => show(e.target.value)}>
              {groups.map((g, i) => (
                <option value={g.key} key={g.key}>
                  第 {i + 1} 组 · {g.items[0].code} · {heading(g.items[0]).slice(0, 70)} · {g.items.length}{' '}
                  条
                </option>
              ))}
            </select>
            <Group key={item.key + filter} p={p} session={session} item={item} />
          </>
        ) : (
          <div className="lysc-empty">
            <Check size={32} />
            <h3>{filter === 'todo' ? '当前没有未核对的候选组' : '尚未标记整组保留'}</h3>
            <p>
              本轮共 {p.pool.records.length} 条，确认重复 {removed.length} 条，保留{' '}
              {p.pool.records.length - removed.length} 条。
            </p>
            <Button icon={ArrowRight} tone="primary" onClick={next}>
              题摘初筛
            </Button>
          </div>
        )}
      </div>
      {manual && (
        <Manual
          p={p}
          close={() => toggle(false)}
          confirm={(keep, copy) => {
            try {
              session.edit(markCopies(p, [copy], keep), '手动标记重复')
              fail('')
            } catch (e) {
              fail(errorText(e))
            }
            toggle(false)
          }}
        />
      )}
    </div>
  )
}
