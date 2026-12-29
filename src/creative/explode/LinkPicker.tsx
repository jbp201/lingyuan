import { useState } from 'react'
import { Check, Crosshair, Link2, Search, X } from 'lucide-react'
import { IconButton } from '../../ui/primitives'
import { clean } from './Controls'
import type { Picks } from './links'
import type { Plan } from './plan'

export function LinkPicker({
  picks,
  plan,
  change,
  toggle,
  focus,
  commit,
  cancel,
}: {
  picks: Picks
  plan: Plan
  change: (picked: Picks) => void
  toggle: (id: string) => void
  focus: (id: string) => void
  commit: (title: string) => void
  cancel: () => void
}) {
  const [query, set] = useState('')
  const [title, name] = useState('')
  const [only, filter] = useState(false)
  const { ids, previous } = picks
  const text = query.trim().toLocaleLowerCase()
  const eligible = plan.inventory.units.filter((u) => u.actors.length === 1)
  const rows = eligible.filter(
    (u) =>
      (!text || (u.code + ' ' + u.path).toLocaleLowerCase().includes(text)) && (!only || ids.has(u.id)),
  )
  const selected = eligible.filter((u) => ids.has(u.id))
  const total = selected.reduce((n, u) => n + u.pieces.length, 0)
  const stationary = selected.some((u) => plan.byUnit.get(u.id)?.fixed)
  const full = ids.size >= plan.all.length
  function replace(ids: Set<string>) {
    change({ ids, previous: picks.ids })
    if (!ids.size) filter(false)
  }
  return (
    <section className="lyex-link-picker" aria-label="多选联动">
      <header>
        <div>
          <IconButton label="取消多选" icon={X} onClick={cancel} size={16} />
          <input
            aria-label="联动组名称"
            value={title}
            maxLength={48}
            placeholder="联动组名称（选填）"
            onChange={(e) => name(clean(e.target.value))}
          />
          <button className="lyex-primary" disabled={ids.size < 2 || full} onClick={() => commit(title)}>
            <Link2 size={15} />
            联动 {ids.size} 项
          </button>
        </div>
        <div>
          <label className="lyex-find">
            <Search size={15} />
            <input
              aria-label="查找可联动的组件"
              placeholder="查组件或路径"
              type="search"
              value={query}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <button className="lyex-line" aria-pressed={only} onClick={() => filter(!only)}>
            仅看已选
          </button>
        </div>
        <div className="lyex-actions">
          <button
            disabled={!rows.some((u) => !ids.has(u.id))}
            onClick={() => replace(new Set([...ids, ...rows.map((u) => u.id)]))}
          >
            选中结果
          </button>
          <button disabled={!ids.size} onClick={() => replace(new Set())}>
            清空
          </button>
          <button disabled={!previous} onClick={() => previous && replace(previous)}>
            恢复
          </button>
          <small>{total} 件</small>
        </div>
        <p className={stationary || full ? 'lyex-warn' : 'lyex-hint'} aria-live="polite">
          {full
            ? '请留一个组件在组外。'
            : stationary
              ? '含基准、锁定或固定项，整组将留在原位。'
              : '点画布或列表多选。同组沿同一方向、同一距离移动。'}
          {ids.size >= 2 && '仅导出组设置与组提示。'}
        </p>
      </header>
      <div className="lyex-scroll">
        {rows.map((unit) => {
          const chosen = ids.has(unit.id)
          const row = plan.byUnit.get(unit.id)!
          return (
            <div className="lyex-link-row" key={unit.id}>
              <button className="lyex-row" aria-pressed={chosen} onClick={() => toggle(unit.id)}>
                <b>{unit.code}</b>
                <span>
                  <strong>{unit.part.name}</strong>
                  <small>
                    {row.fixed ? row.fixed + ' · ' : ''}
                    {unit.pieces.length} 件 · {unit.path}
                  </small>
                </span>
                {chosen && <Check size={16} />}
              </button>
              <IconButton
                icon={Crosshair}
                label={'聚焦 ' + unit.code}
                onClick={() => focus(unit.id)}
                size={16}
              />
            </div>
          )
        })}
        {!rows.length && <p className="lyex-hint">未找到可选组件。已有联动组需先在步骤中解除。</p>}
      </div>
    </section>
  )
}
