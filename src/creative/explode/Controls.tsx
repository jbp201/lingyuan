import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Crosshair,
  FileUp,
  GitFork,
  Link2,
  LockKeyhole,
  Play,
  Search,
  TriangleAlert,
} from 'lucide-react'
import { IconButton } from '../../ui/primitives'
import { units, type Unit as LengthUnit } from '../asset-package'
import {
  detailOf,
  digits,
  dimensions,
  kindOf,
  type Catalogue,
  type Depth,
  type Item,
  type Selection,
} from './catalogue'
import { defaults, directions, layouts, type Arrangement, type Travel, type Tuning } from './layout'
import { editArrangement, formatTime, moveStep, paces, stepText, type Plan } from './plan'
import type { Recipe, Stock } from './recipe'
import type { View } from './Viewer'
import { unlink } from './links'

export type Edit = (value: Recipe, merge?: string) => void
interface Props {
  plan: Plan
  recipe: Recipe
  edit: Edit
}
type Select = (id: string, piece?: string) => void
interface DetailProps extends Props {
  view: () => View | null
  selected?: string
  piece?: string
  select: Select
  open: (id: string, piece?: string) => void
}
export const clean = (value: string) => value.replace(/[\p{Cc}]/gu, ' ')

export function Measurement({ recipe, edit }: { recipe: Recipe; edit: Edit }) {
  return (
    <label>
      每个场景单位
      <select
        value={recipe.notes.unit}
        onChange={(e) =>
          edit({ ...recipe, notes: { ...recipe.notes, unit: e.target.value as LengthUnit } })
        }
      >
        {Object.keys(units).map((unit) => (
          <option key={unit} value={unit}>
            1 {{ m: '米', cm: '厘米', mm: '毫米' }[unit]} · {unit}
          </option>
        ))}
      </select>
    </label>
  )
}
interface SetupProps extends Props {
  data: Catalogue
  chooseFile: () => void
  steps: () => void
}
export function Setup({ data, plan, recipe, edit, chooseFile, steps }: SetupProps) {
  const { selection, settings } = recipe
  const { inventory: inv } = plan
  const update = (patch: Partial<Arrangement>, merge?: string) =>
    edit({ ...recipe, settings: { ...settings, ...patch } }, merge)
  const change = (patch: Partial<Selection>) =>
    edit({
      ...recipe,
      selection: { ...selection, ...patch, expanded: [], links: [] },
      settings: { ...settings, anchor: undefined, order: [], tuning: new Map() },
    })
  const active = inv.scene.parts.length
  const excluded = data.scene.parts.filter((p) => p.kind !== 'group').length - inv.pieces.length
  return (
    <div className="lyex-body">
      <div className="lyex-heading">
        <h3>选取组件</h3>
        <button className="lyex-line" onClick={chooseFile}>
          <FileUp size={14} />
          导入编排
        </button>
      </div>
      <div className="lyex-fields">
        <label className="lyex-wide">
          处理范围
          <select
            value={selection.scope ?? ''}
            onChange={(e) => change({ scope: e.target.value || undefined })}
          >
            <option value="">全部可见图层</option>
            {data.groups.map((g) => (
              <option value={g.part.id} key={g.part.id}>
                {g.path} · {g.pieces.length} 件
              </option>
            ))}
          </select>
        </label>
        <label>
          拆到哪一层
          <select value={selection.depth} onChange={(e) => change({ depth: e.target.value as Depth })}>
            <option value="groups">按顶层分组</option>
            <option value="next">多拆一层</option>
            <option value="pieces">逐件拆开</option>
          </select>
        </label>
        <label>
          固定基准
          <select
            value={plan.anchor?.id ?? ''}
            onChange={(e) => update({ anchor: e.target.value })}
            disabled={!active}
          >
            {inv.units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.code} · {u.part.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="lyex-hint">
        {data.omitted || excluded
          ? '已略过 ' + data.omitted + ' 个隐藏网格、' + excluded + ' 个范围外网格。'
          : ''}
        {selection.expanded.length ? '已手动拆分 ' + selection.expanded.length + ' 组。' : ''}
        {!!selection.links?.length && '已设 ' + selection.links.length + ' 个联动组。'}
        切换范围或层级会解除联动并重新排步，可撤销。
      </p>
      <div className="lyex-heading">
        <h3>展开方式</h3>
        <button
          className="lyex-line"
          onClick={() =>
            edit({ ...recipe, selection: { ...selection, expanded: [], links: [] }, settings: defaults() })
          }
        >
          重排为默认
        </button>
      </div>
      <div className="lyex-fields">
        <label>
          布局
          <select
            value={settings.layout}
            onChange={(e) => update({ layout: e.target.value as Arrangement['layout'] })}
          >
            {Object.entries(layouts).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          动作分步
          <select
            value={settings.sequence}
            onChange={(e) => update({ sequence: e.target.value as Arrangement['sequence'] })}
          >
            <option value="smart">自动分批</option>
            <option value="single">逐组进行</option>
            <option value="together">同步展开</option>
          </select>
        </label>
        <label className="lyex-wide">
          <span className="lyex-range">
            自动间隙{' '}
            <b>
              {settings.gap}% · {digits(plan.gap)} {recipe.notes.unit}
            </b>
          </span>
          <input
            aria-label="自动间隙百分比"
            type="range"
            min="1"
            max="25"
            step="1"
            value={settings.gap}
            onChange={(e) => update({ gap: Number(e.target.value) }, 'gap')}
          />
        </label>
        <label>
          节奏
          <select
            value={settings.pace}
            onChange={(e) => update({ pace: e.target.value as Arrangement['pace'] })}
          >
            {Object.entries(paces).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <Measurement recipe={recipe} edit={edit} />
      </div>
      <p className="lyex-hint">
        间隙按合拢外廓对角线计算。基准和含锁定件的组保留原位，单独指定的方向、行程与并步设置优先。
      </p>
      <button className="lyex-primary" onClick={steps}>
        调整拆解步骤{' '}
        <span>
          {plan.steps} 步 · {formatTime(plan.total)}
        </span>
        <ChevronRight size={17} />
      </button>
      {plan.shortened && (
        <p className="lyex-warn">
          步骤较多，已按 60 秒上限压缩为每次移动 {plan.duration} 帧。可改用自动分批。
        </p>
      )}
      <Review plan={plan} />
    </div>
  )
}

export function Review({ plan }: { plan: Plan }) {
  const { review } = plan
  if (plan.problem || !plan.moving.length)
    return (
      <p className="lyex-warn">
        {plan.problem ||
          (plan.inventory.pieces.length < 2
            ? '至少要有两个可见网格才能演示拆解。可扩大范围，单件仍可核对清单。'
            : '暂无可移动组件。请展开含锁定件的分组、调整固定基准，或回工坊检查锁定状态。')}
      </p>
    )
  const flagged = review.endPairs + review.pathPairs
  return (
    <details className="lyex-review" data-flag={!!flagged}>
      <summary>
        {flagged ? <TriangleAlert size={15} /> : <Check size={15} />}外廓核对 · 终点 {review.endPairs}{' '}
        对，途中 {review.pathPairs} 对<ChevronDown size={14} />
      </summary>
      <p>
        只查组件包围盒。终点重叠优先，途中只记新进入重叠且终点已分开的组件。固定件之间不计，镂空和原有嵌套请人工核对。
      </p>
      {!!flagged && (
        <p>
          {flagged > review.examples.length ? '部分示例 · ' : ''}
          {review.examples.map((r) => r.kind + ' ' + r.a + ' / ' + r.b).join('，')}
          。在步骤中调整方向、行程或顺序后重放。
        </p>
      )}
    </details>
  )
}
function Find({ query, set, label }: { query: string; set: (s: string) => void; label: string }) {
  return (
    <label className="lyex-find">
      <Search size={15} />
      <input
        type="search"
        value={query}
        aria-label={label}
        placeholder={label}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
function Distance({ travel, unit, tune }: { travel: Travel; unit: string; tune: (patch: Tuning) => void }) {
  const [value, set] = useState(travel.tuning.distance?.toString() ?? '')
  const [error, warn] = useState(false)
  const old = travel.tuning.distance?.toString() ?? ''
  useEffect(() => {
    set(old)
    warn(false)
  }, [old])
  function commit() {
    const input = value.trim()
    const n = Number(input)
    if (input && (!Number.isFinite(n) || n < 0.000001 || n > 1000000)) {
      set(old)
      warn(true)
      return
    }
    if (input !== old) tune({ distance: input ? n : undefined })
    set(input ? n.toString() : '')
    warn(false)
  }
  return (
    <label>
      行程 ({unit})
      <input
        aria-label="手动行程，留空为自动"
        value={value}
        inputMode="decimal"
        maxLength={22}
        placeholder={'自动 ' + digits(travel.delta.length())}
        onChange={(e) => set(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      {error && (
        <small className="lyex-warn" role="alert">
          行程须为 0.000001 至 1000000，已保留原值。
        </small>
      )}
    </label>
  )
}
function reveal(button: HTMLButtonElement | null) {
  const body = button?.closest('.lyex-scroll')
  if (!button || !body) return
  const y = button.getBoundingClientRect().top - body.getBoundingClientRect().top
  if (y < 0 || y > body.clientHeight * 0.38) body.scrollTop += y - 6
}

export function Steps({
  view,
  plan,
  recipe,
  edit,
  selected,
  piece,
  select,
  open,
  begin,
}: DetailProps & { begin: () => void }) {
  const { settings, notes, selection } = recipe
  const [query, set] = useState('')
  const active = plan.byUnit.get(selected ?? '')
  const selectedButton = useRef<HTMLButtonElement>(null)
  const q = query.toLocaleLowerCase().trim()
  const rows = q
    ? plan.all.filter((row) =>
        (row.unit.code + ' ' + row.unit.path + ' ' + stepText(row)).toLocaleLowerCase().includes(q),
      )
    : plan.all
  useEffect(() => {
    if (active && q && !rows.includes(active)) set('')
    const frame = requestAnimationFrame(() => reveal(selectedButton.current))
    return () => cancelAnimationFrame(frame)
  }, [selected])
  function controls(row: Travel) {
    const { unit, step, tuning } = row
    const update = (patch: Partial<Arrangement>) => edit({ ...recipe, settings: { ...settings, ...patch } })
    const tune = (patch: Tuning) => edit({ ...recipe, settings: editArrangement(settings, unit, patch) })
    const index = plan.moving.indexOf(row)
    const joined = index > 0 && plan.moving[index - 1].step === step
    const shift = (by: number) => update({ order: moveStep(plan, row, by) })
    const review = plan.review.byUnit.get(unit.id)
    const canFix = unit !== plan.anchor && !unit.blocked
    function only() {
      const tuning = new Map(settings.tuning)
      for (const current of plan.inventory.units) {
        if (current.blocked || current === plan.anchor) continue
        tuning.set(current.id, { ...tuning.get(current.id), fixed: current !== unit })
      }
      update({ tuning })
    }
    const mesh = piece && unit.pieces.some((p) => p.part.id === piece) ? piece : unit.pieces[0].part.id
    function split() {
      const first = unit.children.find((child) => child.blocked) ?? unit.children[0]
      edit({
        ...recipe,
        selection: { ...selection, expanded: [...selection.expanded, unit.id] },
        settings: { ...settings, anchor: unit === plan.anchor ? first.part.id : settings.anchor },
      })
      select(unit.children[0].part.id)
    }
    return (
      <div className="lyex-detail">
        <div className="lyex-actions">
          {!!step && (
            <button onClick={() => view()?.seek(row.start, row.end)}>
              <Play size={13} />
              单步
            </button>
          )}
          {!!step && (
            <button onClick={() => view()?.seek(plan.total - row.end, plan.total - row.start)}>
              复装本步
            </button>
          )}
          <button onClick={() => view()?.focus(unit.id)}>
            <Crosshair size={13} />
            聚焦
          </button>
          {!!unit.children.length && (
            <button onClick={split}>
              <GitFork size={13} />
              拆为子件
            </button>
          )}
          {unit.actors.length > 1 && (
            <button
              onClick={() => {
                edit(unlink(recipe, plan, unit))
                select(unit.actors[0].part.id)
              }}
            >
              解除联动
            </button>
          )}
          <button onClick={() => open(unit.id, mesh)}>查料项</button>
        </div>
        {unit.actors.length > 1 && (
          <details className="lyex-members">
            <summary>{unit.actors.length} 个联动节点 · 查看原图层</summary>
            {unit.actors.map((actor) => (
              <button
                key={actor.part.id}
                className="lyex-occurrence"
                onClick={() => view()?.focus(actor.part.id)}
              >
                <Crosshair size={14} />
                <span>{actor.path}</span>
              </button>
            ))}
          </details>
        )}
        {unit.blocked && (
          <p className="lyex-hint">
            本组或上下级含锁定件，保持原位。{unit.children.length > 0 && '请拆成子件后再移动未锁定部分。'}
          </p>
        )}
        {step > 0 && (
          <>
            <div className="lyex-sequence">
              <label>
                次序
                <select
                  aria-label="组件次序"
                  value={index}
                  onChange={(e) => shift(Number(e.target.value) - index)}
                >
                  {plan.moving.map((r, i) => (
                    <option value={i} key={r.unit.id}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </label>
              <IconButton
                label="前移"
                icon={ArrowUp}
                size={15}
                disabled={index <= 0}
                onClick={() => shift(-1)}
              />
              <IconButton
                label="后移"
                icon={ArrowDown}
                size={15}
                disabled={index >= plan.moving.length - 1}
                onClick={() => shift(1)}
              />
              <label>
                <input
                  type="checkbox"
                  disabled={index <= 0}
                  checked={joined}
                  onChange={(e) => tune({ together: e.target.checked })}
                />
                与前项同步
              </label>
            </div>
            <div className="lyex-fields">
              <label>
                世界方向
                <select
                  value={tuning.direction ?? ''}
                  onChange={(e) =>
                    tune({ direction: (e.target.value as Tuning['direction']) || undefined })
                  }
                >
                  <option value="">跟随布局 · {row.direction}</option>
                  {Object.keys(directions).map((dir) => (
                    <option key={dir} value={dir}>
                      {dir}
                    </option>
                  ))}
                </select>
              </label>
              <Distance travel={row} unit={notes.unit} tune={tune} />
            </div>
            <p className="lyex-hint">
              位移 ({notes.unit}) · X {digits(row.delta.x)}　Y {digits(row.delta.y)}　Z{' '}
              {digits(row.delta.z)} · 第 {row.start} 至 {row.end} 帧
            </p>
          </>
        )}
        <label>
          {step ? '拆解提示' : '固定说明'}
          <input
            aria-label="操作说明"
            maxLength={160}
            value={notes.guides.get(unit.id) ?? ''}
            placeholder={step ? '可选，在播放时提示' : '可选，写入工序表'}
            onChange={(e) =>
              edit(
                {
                  ...recipe,
                  notes: { ...notes, guides: new Map(notes.guides).set(unit.id, clean(e.target.value)) },
                },
                'tip' + unit.id,
              )
            }
          />
        </label>
        <div className="lyex-actions">
          {canFix && (
            <label>
              <input
                type="checkbox"
                checked={!!tuning.fixed}
                onChange={(e) => tune({ fixed: e.target.checked })}
              />
              留在原位
            </label>
          )}
          {unit !== plan.anchor && <button onClick={() => update({ anchor: unit.id })}>设为基准</button>}
          {canFix && (plan.moving.length > 1 || row.fixed) && <button onClick={only}>只移动此项</button>}
          {(tuning.together !== undefined || tuning.direction || tuning.distance) && (
            <button
              onClick={() => tune({ distance: undefined, direction: undefined, together: undefined })}
            >
              跟随布局
            </button>
          )}
        </div>
        {review && (
          <p className="lyex-warn">
            外廓核对 ·{' '}
            {[
              review.firstEnd && '终点与 ' + review.firstEnd + ' 等 ' + review.end + ' 对重叠',
              review.firstPath && '途中与 ' + review.firstPath + ' 等 ' + review.path + ' 对交叉',
            ]
              .filter(Boolean)
              .join('，')}
            。
          </p>
        )}
      </div>
    )
  }
  return (
    <div className="lyex-body lyex-list">
      {plan.all.length > 2 && plan.all.filter((r) => r.unit.actors.length === 1).length >= 2 && (
        <button className="lyex-line" onClick={begin}>
          <Link2 size={15} />
          多选联动
        </button>
      )}
      {plan.all.length > 7 && <Find label="查组件、路径或步骤" query={query} set={set} />}
      <p className="lyex-hint">选中一项可单步播放或改次序。复装时按相反顺序回到原位。</p>
      {rows.map((row) => (
        <div className="lyex-entry" key={row.unit.id} data-active={active === row}>
          <button
            className="lyex-row"
            aria-expanded={active === row}
            ref={active === row ? selectedButton : undefined}
            onClick={() => {
              view()?.pause()
              select(active === row ? '' : row.unit.id)
            }}
          >
            <b>{row.unit.code}</b>
            <span>
              <strong>{row.unit.part.name}</strong>
              <small>
                {row.unit.actors.length > 1 ? '联动 · ' : ''}
                {row.unit.pieces.length} 件 · {stepText(row)}
                {row.step ? ' · ' + row.direction : ''}
              </small>
            </span>
            {plan.review.byUnit.has(row.unit.id) && (
              <TriangleAlert className="lyex-flag" aria-label="需核对" size={15} />
            )}
            {row.unit.blocked && <LockKeyhole size={14} />}
            <ChevronDown size={16} />
          </button>
          {active === row && controls(row)}
        </div>
      ))}
      {!rows.length && <p className="lyex-hint">未找到匹配的组件。</p>}
      <Review plan={plan} />
    </div>
  )
}

export function Parts({ view, plan, recipe, edit, selected, piece, select, open }: DetailProps) {
  const { inventory: inv } = plan
  const { notes } = recipe
  const [query, set] = useState('')
  const active = piece ? inv.byPiece.get(piece) : undefined
  const q = query.toLocaleLowerCase().trim()
  const items = q
    ? inv.items.filter(({ sample, pieces, code }) => {
        const stock = notes.stock.get(sample.signature)
        return [
          sample.part.name,
          kindOf(sample.part),
          code,
          stock?.code,
          stock?.memo,
          ...pieces.map((p) => inv.owner.get(p.part.id)?.code),
        ]
          .join(' ')
          .toLocaleLowerCase()
          .includes(q)
      })
    : inv.items
  const selectedButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (active && q && !items.includes(active)) set('')
    const frame = requestAnimationFrame(() => reveal(selectedButton.current))
    return () => cancelAnimationFrame(frame)
  }, [piece])
  function detail(item: Item) {
    const { sample, pieces } = item
    const stock = notes.stock.get(sample.signature) ?? { code: '', memo: '' }
    const change = (patch: Partial<Stock>) =>
      edit(
        {
          ...recipe,
          notes: { ...notes, stock: new Map(notes.stock).set(sample.signature, { ...stock, ...patch }) },
        },
        'stock' + sample.part.id,
      )
    const owner = inv.owner.get(piece ?? '')
    return (
      <div className="lyex-detail">
        <p>
          {dimensions(sample.size)} {notes.unit} ·{' '}
          {sample.part.originalMaterial ? '原材质' : sample.part.color}
        </p>
        <p className="lyex-hint">
          {[kindOf(sample.part), detailOf(sample.part)].filter(Boolean).join(' · ')}
        </p>
        {sample.skew && <p className="lyex-warn">存在斜切，局部三轴不正交。</p>}
        <div className="lyex-fields">
          <label>
            自填料号
            <input
              placeholder="可选"
              maxLength={40}
              value={stock.code}
              onChange={(e) => change({ code: clean(e.target.value) })}
            />
          </label>
          <label>
            规格或备料备注
            <input
              placeholder="可选"
              maxLength={160}
              value={stock.memo}
              onChange={(e) => change({ memo: clean(e.target.value) })}
            />
          </label>
        </div>
        <div className="lyex-actions">
          {piece && (
            <button onClick={() => view()?.focus(piece)}>
              <Crosshair size={13} />
              聚焦本件
            </button>
          )}
          {owner && <button onClick={() => open(owner.id)}>查 {owner.code} 步骤</button>}
        </div>
        {pieces.map((p, i) => {
          const u = inv.owner.get(p.part.id)!
          return (
            <button
              key={p.part.id}
              className="lyex-occurrence"
              aria-pressed={piece === p.part.id}
              onClick={() => select(u.id, p.part.id)}
            >
              <b>
                {u.code} · {i + 1}
              </b>
              <span>{p.path}</span>
            </button>
          )
        })}
      </div>
    )
  }
  return (
    <div className="lyex-body lyex-list">
      <Find label="查名称、料号或 A / P 编号" query={query} set={set} />
      <p className="lyex-hint">
        每个可见网格计一件，同名同形、外观及有效缩放相同的实例合计。尺寸是缩放后的局部包围盒边长，请核对实物用量。
      </p>
      {items.map((item) => {
        const { code, sample, pieces } = item
        const id = pieces.find((p) => inv.owner.get(p.part.id)?.id === selected)?.part.id ?? sample.part.id
        const stock = notes.stock.get(sample.signature)
        return (
          <div className="lyex-entry" key={code} data-active={item === active}>
            <button
              className="lyex-row"
              aria-expanded={item === active}
              ref={item === active ? selectedButton : undefined}
              onClick={() => {
                view()?.pause()
                select(inv.owner.get(id)!.id, item === active ? undefined : id)
              }}
            >
              <b>{code}</b>
              <span>
                <strong>{sample.part.name}</strong>
                <small>
                  <i
                    style={{ background: sample.part.originalMaterial ? 'transparent' : sample.part.color }}
                  />
                  {stock?.code || kindOf(sample.part)} · {dimensions(sample.size)} {notes.unit}
                </small>
              </span>
              <strong>× {pieces.length}</strong>
              <ChevronDown size={16} />
            </button>
            {active === item && detail(item)}
          </div>
        )
      })}
      {!items.length && <p className="lyex-hint">未找到匹配的料项。</p>}
    </div>
  )
}
