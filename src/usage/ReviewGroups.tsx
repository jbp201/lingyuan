import { useMemo, useState } from 'react'
import { ArrowUpRight, ArrowRightLeft, ListFilter } from 'lucide-react'
import type { StationSnapshot } from '../engine'
import { reviewLink } from './review-link'
import { cacheText, numberText as n, payment, timeText } from './review-format'
import {
  daily,
  otherPair,
  p90Minimum,
  type Cohort,
  type Group,
  type Pair,
  type Stats,
  type Alignment,
} from './review-stats'

export type Inspect = (view: { group: Group; subset?: Cohort; day?: string }) => void
type Shared = { model: string; site?: StationSnapshot; billed: boolean; inspect: Inspect }
const nOf = (known: number, total: number) => n(known) + ' / ' + n(total) + ' 条'
const both = (value: { median?: number; p90?: number }) => n(value.median) + ' / ' + n(value.p90)

/** Both bars use the same zero-based time scale. No estimated latency,
 * savings, ordering or winner is inferred from heterogeneous requests. */
export function ReviewReadout({
  groups,
  alignment,
  jump,
}: {
  groups: Group[]
  alignment?: Alignment
  jump: () => void
}) {
  const pair = alignment?.active
  const shown = pair ? [pair.left, pair.right] : groups.length === 1 ? groups : []
  const top = Math.max(1, ...shown.map((g) => g.stats.time.p90 ?? g.stats.time.median ?? 0))
  const width = (value: number | undefined) => ({ width: ((value ?? 0) / top) * 100 + '%' })
  return (
    <div className="ly-rv-readout">
      <div className="ly-rv-head">
        <strong>{pair ? '同类请求耗时' : shown.length ? '本组最终答复耗时' : '暂无同类对照'}</strong>
        <button className="text-btn" onClick={jump}>
          {groups.length > 1 ? '调整对照' : '查看分布'}
          <ArrowUpRight size={14} />
        </button>
      </div>
      {pair && (
        <small>
          {pair.task} · 输入 {pair.input} · 输出 {pair.output}
          {alignment?.datesOnly ? ' · 共同日期' : ''}
          {alignment?.chargedOnly ? ' · 实扣已核对' : ''}
        </small>
      )}
      {shown.map((group) => {
        const t = group.stats.time
        return (
          <div className="ly-rv-trace" key={group.name}>
            <div>
              <b>{group.name}</b>
              <small>{n(t.count)} 条</small>
              <strong>{timeText(t.median)}</strong>
              <small>P90 {t.p90 === undefined ? '—' : timeText(t.p90)}</small>
            </div>
            <div aria-hidden="true">
              <i style={width(t.p90)} />
              <i style={width(t.median)} />
            </div>
          </div>
        )
      })}
      {shown.length ? (
        <small>
          实色为中位耗时，淡色延伸至 P90。含网络和上游等待。
          {shown.some((g) => g.stats.time.count < p90Minimum) && '不足 10 条省略 P90。'}
        </small>
      ) : (
        <small>两组暂时没有符合当前限制的同类样本。可调整分组或查看各组分布。</small>
      )}
      {pair && alignment?.shared === 0 && <small className="ly-rv-caution">两组的样本日期没有重合。</small>}
    </div>
  )
}

function Metric({
  name,
  values,
  render,
  caption,
  emphasis = false,
}: {
  name: string
  values: Group[]
  render: (stats: Stats) => string
  caption?: (stats: Stats) => string
  emphasis?: boolean
}) {
  return (
    <tr data-emphasis={emphasis}>
      <th scope="row">{name}</th>
      {values.map((group) => (
        <td key={group.name}>
          <strong>{render(group.stats)}</strong>
          {caption && <small>{caption(group.stats)}</small>}
        </td>
      ))}
    </tr>
  )
}
function Daily({ cohort, inspect }: { cohort: Cohort; inspect: Inspect }) {
  const [limit, more] = useState(14)
  const days = useMemo(() => daily(cohort), [cohort])
  const groups = [cohort.left, cohort.right]
  return (
    <div>
      <p>按本机自然日显示中位耗时和样本数。点击数值可核对当天的最终答复。</p>
      <table className="ly-rv-pair-table ly-rv-days" aria-label="同档逐日耗时">
        <thead>
          <tr>
            <th scope="col">日期</th>
            {groups.map((g) => (
              <th key={g.name} scope="col">
                {g.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.slice(0, limit).map((item) => (
            <tr key={item.day}>
              <th scope="row">{item.day}</th>
              {item.values.map((s, i) => (
                <td key={groups[i].name}>
                  {s.count ? (
                    <button
                      type="button"
                      aria-label={'查看 ' + groups[i].name + ' ' + item.day + ' 样本'}
                      onClick={() => inspect({ group: groups[i], subset: cohort, day: item.day })}
                    >
                      <strong>{timeText(s.time.median)}</strong>
                      <small>{s.count} 条</small>
                    </button>
                  ) : (
                    <small>无样本</small>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {days.length > limit && (
        <button className="text-btn" onClick={() => more(limit + 30)}>
          显示更早日期
        </button>
      )}
    </div>
  )
}

function SideBySide({ cohort, site, billed, inspect }: { cohort: Cohort } & Shared) {
  const [expanded, toggle] = useState(false)
  const values = [cohort.left, cohort.right]
  const few = values.some((g) => g.stats.time.count < p90Minimum)
  const upstream = new Set(
    values.flatMap((g) => g.rows.flatMap((row) => (row.upstream ? [row.upstream] : []))),
  )
  return (
    <>
      <div className="ly-rv-conditions">
        <b>{cohort.task}</b>
        <span>输入 {cohort.input}</span>
        <span>输出 {cohort.output}</span>
        <span>{cohort.cache}</span>
        <span>回执标识 {cohort.receiptModel}</span>
      </div>
      <table className="ly-rv-pair-table" aria-label="同档分组对照">
        <thead>
          <tr>
            <th scope="col">同档实测</th>
            {values.map((group) => (
              <th scope="col" key={group.name}>
                {group.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">最终答复</th>
            {values.map((group) => (
              <td key={group.name}>
                <button
                  className="text-btn"
                  onClick={() => inspect({ group, subset: cohort })}
                  aria-label={'核对 ' + group.name + ' 同档样本'}
                >
                  <ListFilter size={14} />
                  {n(group.rows.length)} 条
                </button>
              </td>
            ))}
          </tr>
          <Metric name="中位耗时" values={values} render={(s) => timeText(s.time.median)} emphasis />
          <Metric
            name="P90 耗时"
            values={values}
            render={(s) => (s.time.p90 === undefined ? '不足 10 条' : timeText(s.time.p90))}
          />
          <Metric
            name="输入中位"
            values={values}
            render={(s) => n(s.input.median)}
            caption={(s) => 'P90　' + n(s.input.p90)}
          />
          <Metric
            name="输出中位"
            values={values}
            render={(s) => n(s.output.median)}
            caption={(s) => 'P90　' + n(s.output.p90)}
          />
          <Metric
            name="缓存占比"
            values={values}
            render={(s) => cacheText(s.cache)}
            caption={(s) => (s.cache.hits ? n(s.cache.hits) + ' 条有正值' : '0 或未报')}
          />
          {billed && (
            <Metric
              name="实扣中位"
              values={values}
              render={(s) => payment(site, s.charge.median)}
              caption={(s) => '已核对 ' + nOf(s.charge.count, s.count)}
            />
          )}
        </tbody>
      </table>
      {upstream.size > 1 && (
        <p className="ly-rv-warn">
          站点记录包含 {upstream.size} 种实际模型。同一回执标识可能对应不同上游，请逐条核对。
        </p>
      )}
      <p className="ly-rv-caption">
        {few && '至少一侧不足 10 条，个别请求容易影响结果。'}
        输入、输出均为 tokens，中位数下方标出
        P90。耗时含网络和上游处理，不能推算纯生成速度。相同量级的请求内容和网络仍可能不同。
      </p>
      <details className="ly-rv-explain" onToggle={(e) => toggle(e.currentTarget.open)}>
        <summary>逐日核对这两组</summary>
        {expanded && <Daily cohort={cohort} inspect={inspect} />}
      </details>
    </>
  )
}

export function CompareGroups({
  pair,
  alignment,
  refine,
  groups,
  set,
  select,
  ...shared
}: Shared & {
  pair: Pair
  alignment?: Alignment
  refine: (dates: boolean, paid: boolean) => void
  groups: Group[]
  set: (a: string, b: string) => void
  select: (key: string) => void
}) {
  const { left, right, cohorts } = pair
  const cohort = alignment?.source
  const alternative = useMemo(
    () => (!cohorts.length && groups.length > 2 ? otherPair(groups, left.name) : undefined),
    [groups, left.name, cohorts.length],
  )
  return (
    <section className="ly-rv-section">
      <div className="ly-rv-head">
        <h2>
          <ArrowRightLeft size={17} />
          同模型分组对照
        </h2>
        <small>{n(cohorts.length)} 个共同档位</small>
      </div>
      <div className="ly-rv-choose">
        {[left, right].map((group, i) => (
          <label key={i}>
            <span>{i ? '分组乙' : '分组甲'}</span>
            <select
              value={group.name}
              aria-label={i ? '分组乙' : '分组甲'}
              onChange={(e) => {
                const name = e.target.value
                if (i) set(name === left.name ? right.name : left.name, name)
                else set(name, name === right.name ? left.name : right.name)
              }}
            >
              {groups.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name} · {item.rows.length} 条
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {cohort && alignment ? (
        <>
          <label className="ly-rv-tier">
            <span>共同档位</span>
            <select value={cohort.key} aria-label="选择共同档位" onChange={(e) => select(e.target.value)}>
              {cohorts.map((option, i) => (
                <option key={option.key} value={option.key}>
                  {i + 1}. {option.left.rows.length} / {option.right.rows.length} 条 · {option.task} · 输入{' '}
                  {option.input} · 输出 {option.output} · {option.cache} · {option.receiptModel}
                </option>
              ))}
            </select>
          </label>
          <div className="ly-rv-refine">
            <label>
              <input
                type="checkbox"
                checked={alignment.datesOnly}
                disabled={!alignment.shared && !alignment.datesOnly}
                onChange={(e) => refine(e.target.checked, alignment.chargedOnly)}
              />
              仅看共同日期 · {alignment.shared} 天
            </label>
            {shared.billed && (
              <label>
                <input
                  type="checkbox"
                  checked={alignment.chargedOnly}
                  onChange={(e) => refine(alignment.datesOnly, e.target.checked)}
                />
                仅看已核对实扣的样本
              </label>
            )}
          </div>
          {alignment.active ? (
            <>
              {!alignment.shared && (
                <p className="ly-rv-warn">两组样本日期没有重合，时段差异可能影响结果。</p>
              )}
              <SideBySide cohort={alignment.active} {...shared} />
            </>
          ) : (
            <p className="ly-rv-warn">限定后至少一组没有符合条件的样本，请取消上方限制或更换档位。</p>
          )}
        </>
      ) : (
        <>
          <p className="ly-rv-warn">
            两组暂时没有共同档位。可以放宽日期或项目筛选，也可查看各组自己的分布。
          </p>
          {alternative && (
            <div className="ly-rv-head">
              <small>
                「{alternative.left}」和「{alternative.right}」在同一档位各有至少 {n(alternative.count)}{' '}
                条答复。
              </small>
              <button className="btn sm" onClick={() => set(alternative.left, alternative.right)}>
                查看有共同档的两组
              </button>
            </div>
          )}
        </>
      )}
      <details className="ly-rv-explain">
        <summary>哪些样本能对照</summary>
        <p>
          只使用回执标识、任务模式、联网与工具情况、输入档、输出档及缓存记录情况相同的最终答复。时长与输入输出需有正值，冲突的缓存计数不参与。不同日期、项目和具体提示内容仍可能存在差异。
        </p>
        <p>
          {left.name}　{pair.leftEligible} 条可分档，{pair.leftShared} 条有共同档。{right.name}　
          {pair.rightEligible} 条可分档，{pair.rightShared} 条有共同档。
        </p>
        {alignment && (
          <p>
            当前档{alignment.chargedOnly ? '已核对实扣的样本' : '的样本'}中，甲覆盖 {alignment.daysA} 天，
            乙覆盖 {alignment.daysB} 天，重合 {alignment.shared} 天。
          </p>
        )}
        <p>
          默认优先选择具有更多共同样本的组合作为查看起点。各档独立展示，不跨档混算。共同日期按本机自然日求交集，只作用于该对照。回执模型名有时沿用请求名，无法保证相同上游。
        </p>
      </details>
    </section>
  )
}

export function GroupOverview({
  groups,
  site,
  model,
  billed,
  current,
  inspect,
  select,
}: Shared & {
  groups: Group[]
  current?: string
  select?: (name: string) => void
}) {
  const [limit, more] = useState(6)
  return (
    <section className="ly-rv-section">
      <div className="ly-rv-head">
        <h2>分组全貌</h2>
        <small>按名称排列 · 不限共同档位</small>
      </div>
      <p className="ly-rv-caption">各组任务规模可能不同。先看每项的有效条数，再选两组对照。</p>
      <div className="ly-rv-cards">
        {groups.slice(0, limit).map((group) => {
          const s = group.stats
          const labels = new Set(group.rows.map((r) => r.receiptModel).filter(Boolean))
          const listed =
            site &&
            (site.groups.some((g) => g.name === group.name) ||
              site.tokens.some((t) => t.group === group.name)) &&
            site.models.some((m) => m.name === model)
          return (
            <article key={group.name} data-active={current === group.name}>
              <header>
                <b>{group.name}</b>
                {current === group.name && <span>当前默认</span>}
                <small>{n(s.count)} 条</small>
              </header>
              <dl>
                <div>
                  <dt>中位 / P90 耗时</dt>
                  <dd>
                    {timeText(s.time.median)} / {timeText(s.time.p90)}
                    <small>{nOf(s.time.count, s.count)} 有时长</small>
                  </dd>
                </div>
                <div>
                  <dt>输入中位 / P90</dt>
                  <dd>
                    {both(s.input)}
                    <small>{nOf(s.input.count, s.count)} 有正值</small>
                  </dd>
                </div>
                <div>
                  <dt>输出中位 / P90</dt>
                  <dd>
                    {both(s.output)}
                    <small>{nOf(s.output.count, s.count)} 有正值</small>
                  </dd>
                </div>
                <div>
                  <dt>可确认缓存占比</dt>
                  <dd>
                    {cacheText(s.cache)}
                    <small>
                      {n(s.cache.hits)} 条有正值 · {n(s.cache.missing)} 条为 0 或未报
                      {s.cache.invalid ? ' · ' + s.cache.invalid + ' 条异常' : ''}
                    </small>
                  </dd>
                </div>
                {billed && (
                  <div>
                    <dt>实扣中位</dt>
                    <dd>
                      {payment(site, s.charge.median)}
                      <small>已核对 {nOf(s.charge.count, s.count)}</small>
                    </dd>
                  </div>
                )}
              </dl>
              {s.noUsage > 0 && <small className="ly-rv-gap">{s.noUsage} 条答复未返回用量</small>}
              {labels.size > 1 && <small>回执中有 {labels.size} 种模型标识</small>}
              {labels.size === 1 && !labels.has(model) && <small>回执标识　{Array.from(labels)[0]}</small>}
              <footer>
                <button
                  className="text-btn"
                  aria-label={'查看 ' + group.name + ' 样本'}
                  onClick={() => inspect({ group })}
                >
                  查看样本
                </button>
                {select && (
                  <button
                    className="text-btn"
                    aria-label={'将 ' + group.name + ' 设为对照甲'}
                    onClick={() => select(group.name)}
                  >
                    设为甲
                  </button>
                )}
                {listed ? (
                  <button
                    className="text-btn"
                    aria-label={'在模型目录查看 ' + group.name}
                    onClick={() => reviewLink('models', { model, group: group.name })}
                  >
                    查看目录
                    <ArrowUpRight size={14} />
                  </button>
                ) : (
                  <small>{site ? '当前目录未列出' : '目录未载入'}</small>
                )}
              </footer>
            </article>
          )
        })}
      </div>
      {groups.length > limit && (
        <button className="text-btn" onClick={() => more(limit + 6)}>
          显示更多分组
        </button>
      )}
    </section>
  )
}
