import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Bookmark, FolderOpen, Plus, Trash2, X } from 'lucide-react'
import { Button, Dialog, useStudio } from '../shared'
import { errorText } from '../model'
import { keyNames, reader } from './match-values'
import {
  actions,
  colLabel,
  emptyField,
  emptyKey,
  maxFields,
  maxKeys,
  modes,
  spaces,
  suggested,
  uniqueColumn,
  type Action,
  type Field,
  type Key,
  type Layout,
  type MatchInput,
  type Plan,
  type Side,
} from './match-model'
import {
  applyLayout,
  captureLayout,
  presets,
  removePreset,
  savePreset,
  type MatchPreset,
} from './match-presets'

function Presets({
  save,
  plan,
  layout,
  close,
  apply,
}: {
  save: boolean
  plan: Plan
  layout: Layout
  close: () => void
  apply: (plan: Plan, missing: string[]) => void
}) {
  const { scope, notify } = useStudio()
  const [name, edit] = useState('')
  const [items, store] = useState<MatchPreset[]>()
  const [problem, warn] = useState('')
  const [busy, wait] = useState(false)
  const [removing, remove] = useState('')
  useEffect(() => {
    if (save) return
    let live = true
    void presets(scope).then(
      (items) => {
        if (live) store(items)
      },
      (reason) => {
        if (live) warn(errorText(reason))
      },
    )
    return () => {
      live = false
    }
  }, [scope, save])
  async function commit() {
    if (busy) return
    wait(true)
    warn('')
    try {
      if (save) {
        await savePreset(scope, name, captureLayout(plan, layout))
        notify('映射已保存在本机。')
        close()
      } else if (removing) {
        store(await removePreset(scope, removing))
        remove('')
      }
    } catch (reason) {
      warn(errorText(reason))
    } finally {
      wait(false)
    }
  }
  return (
    <Dialog
      title={save ? '保存核对映射' : '复用核对映射'}
      onClose={() => {
        if (!busy) close()
      }}
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            返回
          </Button>
          {save && (
            <Button tone="primary" disabled={busy || !name.trim()} onClick={() => void commit()}>
              保存到本机
            </Button>
          )}
        </>
      }
    >
      <div className="lym-dialog">
        <p>
          只保存映射名称、字段名和核对规则。请确认首行是真实表头。复用时按唯一的表头名称重新选列，不保存文件路径或核对结果。
        </p>
        {problem && (
          <p className="lyx-error" role="alert">
            {problem}
          </p>
        )}
        {save ? (
          <label>
            映射名称
            <input
              aria-label="映射名称"
              maxLength={60}
              value={name}
              onChange={(e) => edit(e.target.value)}
              placeholder="如「签到表与报名名单」"
            />
          </label>
        ) : !items ? (
          !problem && <small>正在查找映射…</small>
        ) : !items.length ? (
          <small>尚未保存映射。设置好字段后可在「保存映射」中留存。</small>
        ) : (
          items.map((item) => (
            <div className="lym-library" key={item.id}>
              <span>
                <b>{item.title}</b>
                <small>
                  {item.plan.keys.map((k) => k.left + ' → ' + k.right).join('、')} ·{' '}
                  {item.plan.fields.length} 组字段
                </small>
              </span>
              {removing === item.id ? (
                <>
                  <Button disabled={busy} onClick={() => remove('')}>
                    取消
                  </Button>
                  <Button disabled={busy} tone="danger" onClick={() => void commit()}>
                    确认删除
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    tone="soft"
                    disabled={busy}
                    onClick={() => {
                      try {
                        const next = applyLayout(item.plan, layout)
                        apply(next.plan, next.missing)
                      } catch (reason) {
                        warn(errorText(reason))
                      }
                    }}
                  >
                    使用
                  </Button>
                  <Button
                    icon={Trash2}
                    label={'删除映射 ' + item.title}
                    disabled={busy}
                    onClick={() => remove(item.id)}
                  />
                </>
              )}
            </div>
          ))
        )}
      </div>
    </Dialog>
  )
}

export function MatchRules({
  input,
  layout,
  change,
  problem,
}: {
  input: MatchInput
  layout: Layout
  change: (plan: Plan) => void
  problem: string
}) {
  const { plan, left, right } = input
  const [preset, choose] = useState<'save' | 'load'>()
  const [missing, notice] = useState<string[]>([])
  const views = useMemo(
    () => ({
      left: reader(left.book, left.index, left.widths),
      right: reader(right.book, right.index, right.widths),
    }),
    [left.book, left.index, left.widths, right.book, right.index, right.widths],
  )
  function updateKey(index: number, patch: Partial<Key>) {
    change({ ...plan, keys: plan.keys.map((k, i) => (i === index ? { ...k, ...patch } : k)) })
  }
  function updateField(index: number, patch: Partial<Field>) {
    change({ ...plan, fields: plan.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)) })
  }
  function column(side: Side, value: number, label: string, apply: (column: number) => void) {
    const list = layout[side]
    const range = input[side].range
    const sample = value < 0 || range.top === range.bottom ? '' : views[side](range.top + 1, value).text
    return (
      <div className="lym-column">
        <select
          value={value}
          data-missing={value < 0}
          aria-label={label}
          onChange={(e) => apply(Number(e.target.value))}
        >
          <option value={-1}>选择{side === 'left' ? '主表' : '对照'}列</option>
          {list.map((h) => (
            <option key={h.field.column} value={h.field.column}>
              {h.label}
            </option>
          ))}
        </select>
        {value >= 0 && (
          <small title="首行示例">
            {range.top === range.bottom
              ? '（仅表头）'
              : sample.trim()
                ? sample.slice(0, 120)
                : '（首行空白）'}
          </small>
        )}
      </div>
    )
  }
  function addKey() {
    const used = new Set([...plan.keys, ...plan.fields].map((k) => k.left))
    const pair = layout.left.find(
      (h) =>
        !used.has(h.field.column) &&
        uniqueColumn(layout.right, h.field.header) >= 0 &&
        !plan.keys.some((k) => k.right === uniqueColumn(layout.right, h.field.header)),
    )
    const next = emptyKey()
    if (pair) {
      next.left = pair.field.column
      next.right = uniqueColumn(layout.right, pair.field.header)
    }
    change({ ...plan, keys: [...plan.keys, next] })
  }
  function addField() {
    const used = new Set([...plan.keys, ...plan.fields].map((k) => k.right))
    const next = emptyField()
    const other = layout.right.find((h) => !used.has(h.field.column))
    if (other) {
      next.right = other.field.column
      const candidate = uniqueColumn(layout.left, other.field.header)
      if (candidate >= 0 && ![...plan.keys, ...plan.fields].some((p) => p.left === candidate))
        next.left = candidate
      else {
        next.action = 'append'
        next.title = other.caption
      }
    }
    change({ ...plan, fields: [...plan.fields, next] })
  }
  return (
    <>
      <div className="lym-row lym-tools">
        <Button tone="outline" icon={FolderOpen} onClick={() => choose('load')}>
          复用映射
        </Button>
        <Button tone="outline" icon={Bookmark} disabled={!!problem} onClick={() => choose('save')}>
          保存映射
        </Button>
        <Button
          onClick={() => {
            notice([])
            change(suggested(layout))
          }}
        >
          按表头重配
        </Button>
      </div>
      {!!missing.length && problem && (
        <p role="alert" className="lym-tip">
          缺失或同名的字段需手动选择。{missing.join('、')}
        </p>
      )}
      <section>
        <div className="lym-heading">
          <h4>匹配键 · 全部相同才匹配</h4>
          <Button tone="soft" icon={Plus} disabled={plan.keys.length >= maxKeys} onClick={addKey}>
            加匹配键
          </Button>
        </div>
        <div className="lym-keyhead">
          <small>主表</small>
          <small>对照表</small>
          <small>匹配方式</small>
        </div>
        {plan.keys.map((key, i) => (
          <div className="lym-key" key={i}>
            {column('left', key.left, '主表匹配键 ' + (i + 1), (left) => updateKey(i, { left }))}
            {column('right', key.right, '对照匹配键 ' + (i + 1), (right) => updateKey(i, { right }))}
            <select
              aria-label={'匹配方式 ' + (i + 1)}
              value={key.mode}
              onChange={(e) => updateKey(i, { mode: e.target.value as Key['mode'] })}
            >
              {Object.entries(keyNames).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
            <Button
              icon={X}
              label={'删除匹配键 ' + (i + 1)}
              disabled={plan.keys.length === 1}
              onClick={() => change({ ...plan, keys: plan.keys.filter((_, n) => n !== i) })}
            />
          </div>
        ))}
        <div className="lym-row lym-rules">
          <span>文本处理</span>
          <select
            aria-label="空格口径"
            value={plan.spaces}
            onChange={(e) => change({ ...plan, spaces: e.target.value as Plan['spaces'] })}
          >
            {Object.entries(spaces).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={plan.ignoreCase}
              onChange={(e) => change({ ...plan, ignoreCase: e.target.checked })}
            />
            忽略大小写
          </label>
        </div>
        <small>
          列下方显示首行示例。默认区分 007 和 7。按日只取原日期，按月保留年份。重号和缺键始终单列。
        </small>
      </section>
      <section>
        <div className="lym-heading">
          <h4>核对与回填字段</h4>
          <Button tone="soft" icon={Plus} disabled={plan.fields.length >= maxFields} onClick={addField}>
            增加字段
          </Button>
        </div>
        <small>从对照表取值，写入主表副本。删去全部字段即可只核对名单。</small>
        {plan.fields.map((field, i) => {
          const num = i + 1
          const append = field.action === 'append'
          return (
            <div className="lym-field" key={i}>
              <div className="lym-heading">
                <strong>字段 {num}</strong>
                {plan.keys.length < maxKeys &&
                  !append &&
                  field.left >= 0 &&
                  field.right >= 0 &&
                  !plan.keys.some((k) => k.left === field.left || k.right === field.right) && (
                    <Button
                      label={'将字段 ' + num + ' 转为匹配键'}
                      onClick={() => {
                        change({
                          ...plan,
                          keys: [
                            ...plan.keys,
                            {
                              left: field.left,
                              right: field.right,
                              mode: field.mode === 'number' ? 'text' : field.mode,
                            },
                          ],
                          fields: plan.fields.filter((_, n) => n !== i),
                        })
                      }}
                    >
                      转为键
                    </Button>
                  )}
                <select
                  value={field.action}
                  aria-label={'处理方式 ' + num}
                  data-replace={field.action === 'replace'}
                  onChange={(e) => {
                    const action = e.target.value as Action
                    updateField(i, {
                      action,
                      title:
                        action === 'append'
                          ? field.title || colLabel(layout.right, field.right)
                          : field.title,
                      left: action === 'append' ? -1 : field.left,
                    })
                  }}
                >
                  {Object.entries(actions).map(([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ))}
                </select>
                <Button
                  icon={X}
                  label={'删除核对字段 ' + num}
                  onClick={() => change({ ...plan, fields: plan.fields.filter((_, n) => n !== i) })}
                />
              </div>
              <div className="lym-mapping">
                <div>
                  <small>对照表取值</small>
                  {column('right', field.right, '对照字段 ' + num, (right) =>
                    updateField(i, {
                      right,
                      title:
                        append && (field.title === colLabel(layout.right, field.right) || !field.title)
                          ? colLabel(layout.right, right)
                          : field.title,
                    }),
                  )}
                </div>
                <ArrowRight size={15} />
                <div>
                  <small>{append ? '副本新列名' : '主表目标列'}</small>
                  {append ? (
                    <input
                      aria-label={'新增列名 ' + num}
                      value={field.title}
                      maxLength={100}
                      onChange={(e) => updateField(i, { title: e.target.value })}
                    />
                  ) : (
                    column('left', field.left, '主表字段 ' + num, (left) => updateField(i, { left }))
                  )}
                </div>
                <div>
                  <small>比较方式</small>
                  <select
                    aria-label={'字段比较 ' + num}
                    value={field.mode}
                    onChange={(e) => updateField(i, { mode: e.target.value as Field['mode'] })}
                  >
                    {Object.entries(modes).map(([value, name]) => (
                      <option key={value} value={value}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                {field.mode === 'number' && (
                  <div>
                    <small>绝对容差</small>
                    <input
                      aria-label={'允许相差 ' + num}
                      value={field.tolerance}
                      inputMode="decimal"
                      maxLength={40}
                      onChange={(e) => updateField(i, { tolerance: e.target.value })}
                    />
                  </div>
                )}
              </div>
            </div>
          )
        })}
        {plan.fields.some((f) => f.mode === 'number') && (
          <small>
            相差不超过容差视为一致。金额按元计时可填 0.01，表示允许相差一分。百分比填 1%
            表示允许相差一个百分点。
          </small>
        )}
        <p className="lym-note">
          「更新差异」会在副本中改写已有值。对照表空值不清除原内容，主表公式不回填，异常行整行暂缓。
        </p>
      </section>
      {preset && (
        <Presets
          save={preset === 'save'}
          plan={plan}
          layout={layout}
          close={() => choose(undefined)}
          apply={(plan, missing) => {
            choose(undefined)
            notice(missing)
            change(plan)
          }}
        />
      )}
    </>
  )
}
