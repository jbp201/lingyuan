import { useMemo, useState } from 'react'
import { ArrowRight, Calculator, Check, KeyRound, Search, SlidersHorizontal } from 'lucide-react'
import type { StationSnapshot, Protocol, Token } from '../engine'
import { formatQuota, rateFor } from '../engine'
import { estimates, quoteError, type QuoteInput, type Quote } from '../engine/quotes'
import { Empty, Field, Modal } from './primitives'
import './compare-rates.css'

const sizes: [string, number, number, number][] = [
  ['短问答', 1500, 600, 1],
  ['阅读长文', 32000, 2400, 1],
  ['连续编程', 12000, 1500, 6],
  ['批量处理', 4800, 800, 100],
]
type ProtocolPick = Protocol | ''
const cost = (n: number | null) => (n === null ? '未标价' : '$' + Number(n.toFixed(6)))
const initial: QuoteInput = { input: 1500, output: 600, requests: 1, cached: 0, cacheWrite: 0 }
type Props = {
  snapshot: StationSnapshot
  initialModel?: string
  close: () => void
  choose: (q: Quote, token: Token | undefined, protocol: ProtocolPick) => void
}
function Estimate({ q, s, open }: { q: Quote; s: StationSnapshot; open: (token?: Token) => void }) {
  const { model, group, available } = q
  const [preferred, select] = useState<number>()
  const token = available.find((t) => t.id === preferred) || available[0]
  return (
    <div className="ly-quote-use">
      {s.profile && token && (
        <select aria-label="选用令牌" value={token.id} onChange={(e) => select(Number(e.target.value))}>
          {available.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} · {t.suffix} · {t.remaining === null ? '不限额' : formatQuota(s, t.remaining)}
            </option>
          ))}
        </select>
      )}
      {s.profile && q.quota !== null && q.quota > s.profile.quota && (
        <small>本批次估算高于当前账号余额。</small>
      )}
      {token && token.remaining !== null && q.quota !== null && token.remaining < q.quota && (
        <small>本批次估算超过当前令牌余额，请调整方案。</small>
      )}
      <button
        className="btn primary sm"
        title={model.name + ' · ' + group.name}
        onClick={() => open(token)}
      >
        {token ? <Check size={14} /> : <KeyRound size={14} />}
        {s.profile ? (token ? '使用这组配置' : '在该分组建令牌') : '查看这个分组'}
      </button>
    </div>
  )
}
export default function CompareRates({ snapshot: s, initialModel, close, choose }: Props) {
  const [a, write] = useState(initial)
  const [term, query] = useState(initialModel || '')
  const [group, pickGroup] = useState('')
  const [protocol, pick] = useState<ProtocolPick>('')
  const [ready, available] = useState(false)
  const [selected, expand] = useState('')
  const [size, limit] = useState(30)
  const [cached, adjust] = useState(false)
  const problem = quoteError(a)
  const rows = useMemo(() => estimates(s, a, protocol || undefined), [s, a, protocol])
  const list = useMemo(() => {
    const q = term.trim().toLowerCase()
    return rows
      .filter(
        (row) =>
          (!q ||
            [row.model.name, row.model.vendor, row.group.name, row.group.description]
              .join(' ')
              .toLowerCase()
              .includes(q)) &&
          (!group || row.group.name === group) &&
          (!ready || !!row.available.length),
      )
      .sort(
        (x, y) =>
          (x.quota ?? Infinity) - (y.quota ?? Infinity) ||
          Number(x.belowUnit) - Number(y.belowUnit) ||
          x.model.name.localeCompare(y.model.name) ||
          x.group.name.localeCompare(y.group.name),
      )
  }, [term, rows, ready, group])
  const field = (label: string, key: keyof QuoteInput) => (
    <Field label={label}>
      <input
        aria-label={label}
        inputMode="numeric"
        type="number"
        min={key === 'requests' ? 1 : 0}
        max={key === 'requests' ? 100000 : 100000000}
        step="1"
        value={Number.isFinite(a[key]) ? a[key] : ''}
        onChange={(e) => write({ ...a, [key]: e.target.valueAsNumber })}
      />
    </Field>
  )
  return (
    <Modal
      title="分组比价"
      hint="按当前账号可见目录估算，填写每次调用的 token 数。不会向模型发送消息。"
      close={close}
      extra="ly-rates"
      wide
    >
      <div className="ly-rate-presets">
        {sizes.map(([name, input, output, requests]) => (
          <button
            key={name}
            data-active={a.input === input && a.output === output && a.requests === requests}
            onClick={() => write({ ...initial, input, output, requests })}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="ly-rate-inputs">
        {field('单次输入', 'input')}
        {field('单次输出', 'output')}
        {field('调用次数', 'requests')}
      </div>
      <button
        className="text-btn ly-cache-setup"
        onClick={() => {
          if (cached) write({ ...a, cached: 0, cacheWrite: 0 })
          adjust(!cached)
        }}
      >
        <SlidersHorizontal size={13} />
        {cached ? '不计缓存优惠' : '设置输入中的缓存用量'}
      </button>
      {cached && (
        <div className="ly-rate-inputs cache">
          {field('单次缓存读取', 'cached')}
          {field('单次缓存写入', 'cacheWrite')}
        </div>
      )}
      {problem ? (
        <p className="alert-panel" role="alert">
          {problem}
        </p>
      ) : (
        <>
          <div className="ly-rate-filters">
            <label className="search-box">
              <Search size={15} />
              <input
                type="search"
                aria-label="比价搜索"
                value={term}
                onChange={(e) => query(e.target.value)}
                placeholder="模型、厂商或分组"
              />
            </label>
            <select
              className="input"
              aria-label="比价分组"
              value={group}
              onChange={(e) => pickGroup(e.target.value)}
            >
              <option value="">全部分组</option>
              {s.groups.map((g) => (
                <option key={g.name} value={g.name}>
                  {g.name}
                </option>
              ))}
            </select>
            <select
              className="input"
              aria-label="比价协议"
              value={protocol}
              onChange={(e) => pick(e.target.value as ProtocolPick)}
            >
              <option value="">全部协议</option>
              <option value="chat">Chat</option>
              <option value="responses">Responses</option>
              <option value="anthropic">Messages</option>
            </select>
          </div>
          <div className="ly-rate-info">
            <span>{list.length} 个组合 · 按估算总额排序</span>
            {s.profile && (
              <label>
                <input type="checkbox" checked={ready} onChange={(e) => available(e.target.checked)} />
                已有可用令牌
              </label>
            )}
          </div>
          <div className="ly-quote-head">
            <span>模型与分组</span>
            <span>单次</span>
            <span>{a.requests.toLocaleString()} 次估算</span>
          </div>
          <div className="ly-quote-list">
            {list.slice(0, size).map((q) => {
              const { model: m, group: g } = q
              const open = selected === q.key
              const rate = rateFor(m, g, a.input)
              const tier = m.tiers.findLast((t) => a.input > t.above)
              return (
                <section key={q.key}>
                  <button
                    className="ly-quote-row"
                    type="button"
                    aria-expanded={open}
                    onClick={() => expand(open ? '' : q.key)}
                  >
                    <span className="row-data">
                      <strong title={m.name}>{m.name}</strong>
                      <small>
                        {g.name}
                        {q.available.length > 0 ? ' · ' + q.available.length + ' 个令牌' : ''}
                        {tier ? ' · 阶梯价' : ''}
                      </small>
                    </span>
                    <span>{q.unit}</span>
                    <b>
                      {q.display}
                      <ArrowRight size={13} />
                    </b>
                  </button>
                  {open && (
                    <div className="ly-rate-detail">
                      <div>
                        <b>{m.name}</b>
                        <p>
                          {g.name} {g.ratio !== null && '· ' + g.ratio + '×'} {g.description}
                        </p>
                        <p>
                          {q.quota === null
                            ? '此组合可能是动态定价、自动分组或缺少所填用量的价格。'
                            : q.metered
                              ? '每百万 tokens 已含分组倍率，输入 ' +
                                cost(rate.input) +
                                '，输出 ' +
                                cost(rate.output) +
                                (cached
                                  ? '，缓存读取 ' + cost(rate.cached) + '，写入 ' + cost(rate.cacheWrite)
                                  : '')
                              : '每次请求 ' + cost(rate.perRequest)}
                        </p>
                        {tier && <p>已使用超过 {tier.above.toLocaleString()} tokens 的档位。</p>}
                      </div>
                      <Estimate q={q} s={s} open={(token) => choose(q, token, protocol)} />
                    </div>
                  )}
                </section>
              )
            })}
            {!list.length && (
              <Empty icon={Calculator} title="暂无这些条件的模型" hint="尝试更换分组、协议或清空搜索词。" />
            )}
          </div>
          {size < list.length && (
            <button className="text-btn" onClick={() => limit(size + 40)}>
              查看更多
            </button>
          )}
        </>
      )}
      <p className="footnote">
        这里只估算普通文本请求，按单次用量和站点计价单位取整后汇总。实际上下文、额外工具、图片、音频与请求规则可能影响费用，请以使用记录为准。
      </p>
    </Modal>
  )
}
