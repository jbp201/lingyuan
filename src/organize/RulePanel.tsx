import { useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  ChevronDown,
  FileText,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { safeError } from '../core/app'
import { Confirm, IconButton, Modal } from '../ui/primitives'
import type { FolderLayout, FolderRule, OrganizeProps, Preset, Profile, Rule } from './contracts'
import type { OrganizeDesk } from './session'
import { conditions, fields, guide, layouts, parseRule, preset, presets } from './rules'

const names = Object.keys(presets) as Preset[]
export function Presets({ desk, active }: { desk: OrganizeDesk; active: Rule }) {
  return (
    <div className="lyo-presets">
      {names.map((key) => (
        <button
          key={key}
          data-organize-preset={key}
          aria-pressed={JSON.stringify(active) === JSON.stringify(presets[key].rule)}
          title={presets[key].caption}
          onClick={() => desk.useRule(preset(key))}
        >
          {presets[key].name}
        </button>
      ))}
    </div>
  )
}
function FolderRules({ rows, set }: { rows: FolderRule[]; set: (items: FolderRule[]) => void }) {
  function move(index: number, offset: number) {
    const items = [...rows]
    const [item] = items.splice(index, 1)
    items.splice(index + offset, 0, item)
    set(items)
  }
  const patch = (index: number, change: Partial<FolderRule>) =>
    set(rows.map((item, i) => (i === index ? { ...item, ...change } : item)))
  return (
    <div className="lyo-conditions">
      <small>从上往下匹配第一条，多个关键词用逗号分隔。未匹配的文件进入“待归类”。</small>
      {rows.map((item, i) => (
        <div className="lyo-condition" key={i}>
          <div>
            <span>{i + 1}</span>
            <select
              aria-label={'条件 ' + (i + 1)}
              value={item.match}
              onChange={(e) => patch(i, { match: e.target.value as FolderRule['match'] })}
            >
              {Object.entries(conditions).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <IconButton
              label="上移条件"
              icon={ArrowUp}
              size={13}
              onClick={() => move(i, -1)}
              disabled={!i}
            />
            <IconButton
              label="下移条件"
              icon={ArrowDown}
              size={13}
              onClick={() => move(i, 1)}
              disabled={i === rows.length - 1}
            />
            <IconButton
              label="移除条件"
              icon={X}
              size={13}
              onClick={() => set(rows.filter((_, index) => index !== i))}
            />
          </div>
          <input
            aria-label={'关键词 ' + (i + 1)}
            placeholder="例如 飞机票,车票,出租车"
            maxLength={180}
            value={item.pattern}
            onChange={(e) => patch(i, { pattern: e.target.value })}
          />
          <label>
            归入
            <input
              aria-label={'目标目录 ' + (i + 1)}
              maxLength={50}
              placeholder="目录名称"
              value={item.folder}
              onChange={(e) => patch(i, { folder: e.target.value })}
            />
          </label>
        </div>
      ))}
      <button
        className="text-btn"
        disabled={rows.length >= 20}
        onClick={() => set([...rows, { match: 'contains', pattern: '', folder: '' }])}
      >
        <Plus size={13} />
        添加条件
      </button>
    </div>
  )
}

type Props = { desk: OrganizeDesk; rule: Rule; open: () => void }
export function RulePanel({ desk, rule, open }: Props) {
  const field = useRef<HTMLInputElement>(null)
  const [expanded, expand] = useState(false)
  const update = (value: Partial<Rule>) => desk.rule(value)
  function insert(value: string) {
    const target = field.current
    if (!target) return
    const start = target.selectionStart ?? rule.pattern.length
    const end = target.selectionEnd ?? start
    const next = rule.pattern.slice(0, start) + value + rule.pattern.slice(end)
    if (next.length > 100) return
    update({ pattern: next })
    requestAnimationFrame(() => {
      target.focus()
      target.setSelectionRange(start + value.length, start + value.length)
    })
  }
  return (
    <aside className="lyo-config" aria-label="整理规则">
      <header>
        <strong>整理规则</strong>
        <button className="text-btn" onClick={open}>
          <BookMarked size={14} />
          规则库
        </button>
      </header>
      <div className="lyo-config-body">
        <section>
          <Presets desk={desk} active={rule} />
          <label className="lyo-input">
            <span>目录结构</span>
            <select
              value={rule.layout}
              onChange={(e) => {
                expand(e.target.value === 'custom' && !rule.folders.length)
                update({ layout: e.target.value as FolderLayout })
              }}
            >
              {Object.entries(layouts).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {rule.layout === 'custom' && (
            <details
              className="lyo-controls"
              open={expanded}
              onToggle={(e) => expand(e.currentTarget.open)}
            >
              <summary>
                自定义条件 · {rule.folders.length}
                <ChevronDown size={13} />
              </summary>
              <FolderRules rows={rule.folders} set={(folders) => update({ folders })} />
            </details>
          )}
          <div className="lyo-pair">
            <label className="lyo-input">
              <span>日期来源</span>
              <select value={rule.date} onChange={(e) => update({ date: e.target.value as Rule['date'] })}>
                <option value="auto">文件名优先</option>
                <option value="name">只用文件名</option>
                <option value="modified">修改时间</option>
              </select>
            </label>
            <label className="lyo-input">
              <span>编号顺序</span>
              <select
                value={rule.order}
                onChange={(e) => update({ order: e.target.value as Rule['order'] })}
              >
                <option value="name">按名称</option>
                <option value="source">添加顺序</option>
                <option value="date">日期从早到晚</option>
                <option value="size">大小从大到小</option>
              </select>
            </label>
          </div>
          {rule.date === 'auto' && <small>先识别文件名中的年月日，再用原始修改日期。</small>}
        </section>
        <section>
          <div className="lyo-section-line">
            <strong>批量命名</strong>
            <button
              className="text-btn"
              onClick={() => update({ pattern: '{name}', prefix: '', suffix: '', find: '', replace: '' })}
            >
              恢复原名
            </button>
          </div>
          <label className="lyo-input">
            <span>模板 · 自动保留扩展名</span>
            <input
              ref={field}
              value={rule.pattern}
              className="lyo-code"
              maxLength={100}
              spellCheck={false}
              onChange={(e) => update({ pattern: e.target.value })}
            />
          </label>
          <div className="lyo-tags">
            {fields.map(([token, label]) => (
              <button key={token} title={'插入 ' + token} onClick={() => insert(token)}>
                {label}
              </button>
            ))}
          </div>
          {rule.pattern.includes('{n}') && (
            <>
              <div className="lyo-pair">
                <label className="lyo-input">
                  <span>起始编号</span>
                  <input
                    type="number"
                    min={0}
                    max={999999}
                    value={Number.isFinite(rule.start) ? rule.start : ''}
                    onChange={(e) => update({ start: e.target.valueAsNumber })}
                  />
                </label>
                <label className="lyo-input">
                  <span>最少位数</span>
                  <select value={rule.digits} onChange={(e) => update({ digits: Number(e.target.value) })}>
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {'1'.padStart(n, '0')}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="lyo-check">
                <input
                  type="checkbox"
                  checked={rule.perFolder}
                  onChange={(e) => update({ perFolder: e.target.checked })}
                />
                每个目录重新编号
              </label>
            </>
          )}
          <div className="lyo-pair">
            <label className="lyo-input">
              <span>前缀</span>
              <input
                maxLength={100}
                value={rule.prefix}
                placeholder="选填"
                onChange={(e) => update({ prefix: e.target.value })}
              />
            </label>
            <label className="lyo-input">
              <span>后缀</span>
              <input
                maxLength={100}
                value={rule.suffix}
                placeholder="选填"
                onChange={(e) => update({ suffix: e.target.value })}
              />
            </label>
          </div>
          <div className="lyo-pair">
            <label className="lyo-input">
              <span>原名查找</span>
              <input
                maxLength={100}
                value={rule.find}
                placeholder="区分大小写"
                onChange={(e) => update({ find: e.target.value })}
              />
            </label>
            <label className="lyo-input">
              <span>替换成</span>
              <input
                maxLength={100}
                value={rule.replace}
                placeholder="留空即移除"
                onChange={(e) => update({ replace: e.target.value })}
              />
            </label>
          </div>
          {rule.find && !rule.pattern.includes('{name}') && (
            <small>当前模板没有原名字段，查找替换不会改变输出。</small>
          )}
        </section>
        <section>
          <strong>重复与冲突</strong>
          <label className="lyo-input">
            <span>内容相同</span>
            <select
              value={rule.duplicates}
              onChange={(e) => update({ duplicates: e.target.value as Rule['duplicates'] })}
            >
              <option value="one">每组保留一份</option>
              <option value="all">保留全部副本</option>
            </select>
          </label>
          <label className="lyo-input">
            <span>输出路径同名</span>
            <select
              value={rule.collision}
              onChange={(e) => update({ collision: e.target.value as Rule['collision'] })}
            >
              <option value="number">自动追加 (2)、(3)…</option>
              <option value="skip">跳过后续同名项</option>
            </select>
          </label>
          <button className="btn sm" onClick={open}>
            <Save size={14} />
            保存当前规则
          </button>
        </section>
      </div>
    </aside>
  )
}

export function Library({
  desk,
  profiles,
  ask,
  close,
}: {
  desk: OrganizeDesk
  profiles: Profile[]
  ask: OrganizeProps['ask']
  close: () => void
}) {
  const [name, rename] = useState('')
  const [removing, remove] = useState<Profile>()
  const [mode, select] = useState<'local' | 'ai' | 'json'>('local')
  const [text, write] = useState('')
  const [json, change] = useState('')
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  async function save() {
    working(true)
    try {
      await desk.saveProfile(name)
      rename('')
      warn('')
    } catch (error) {
      warn(safeError(error))
    } finally {
      working(false)
    }
  }
  function load() {
    try {
      desk.useRule(parseRule(json))
      close()
    } catch (error) {
      warn(safeError(error))
    }
  }
  return (
    <Modal
      title="整理规则库"
      hint="在当前账号的本机保存分类和命名设置，不保存原件、路径或单项编辑。"
      extra="lyo-modal"
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="switch-tabs">
        <button data-active={mode === 'local'} onClick={() => select('local')}>
          本机规则
        </button>
        {ask && (
          <button data-active={mode === 'ai'} onClick={() => select('ai')}>
            灵元拟规则
          </button>
        )}
        <button data-active={mode === 'json'} onClick={() => select('json')}>
          粘贴规则
        </button>
      </div>
      {mode === 'local' ? (
        <>
          <div className="lyo-save-profile">
            <input
              className="input"
              placeholder="为当前规则命名"
              aria-label="规则名称"
              maxLength={36}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
            <button className="btn primary" disabled={!name.trim() || busy} onClick={() => void save()}>
              保存
            </button>
          </div>
          <div className="lyo-profiles">
            {profiles.map((item) => (
              <div key={item.id}>
                <button
                  onClick={() => {
                    desk.useRule(item.rule)
                    close()
                  }}
                >
                  <FileText size={16} />
                  <span>
                    {item.name}
                    <small>
                      {layouts[item.rule.layout]} · {item.rule.pattern}
                    </small>
                  </span>
                </button>
                <IconButton
                  label={'移除 ' + item.name}
                  icon={Trash2}
                  size={15}
                  onClick={() => remove(item)}
                />
              </div>
            ))}
            {!profiles.length && <p className="footnote">保存常用方案后，可在下一批资料中直接套用。</p>}
          </div>
        </>
      ) : mode === 'ai' ? (
        <div className="form-stack">
          <label className="field">
            <span>描述整理需求</span>
            <textarea
              rows={5}
              value={text}
              maxLength={3000}
              onChange={(e) => write(e.target.value)}
              placeholder="例如，按会议、住宿和交通归类，按月编号，保留原文件名。"
            />
            <small>
              只将你输入的描述与固定规则格式带入对话。不会添加当前文件名、路径或内容。拿到 JSON
              后回来粘贴即可。
            </small>
          </label>
          <button
            className="btn primary"
            disabled={!text.trim()}
            onClick={() => {
              close()
              ask?.(guide(text))
            }}
          >
            <Sparkles size={15} />
            带到对话草稿
          </button>
        </div>
      ) : (
        <div className="form-stack">
          <label className="field">
            <span>规则 JSON</span>
            <textarea
              rows={8}
              spellCheck={false}
              value={json}
              maxLength={20000}
              onChange={(e) => change(e.target.value)}
            />
            <small>未提供的字段使用默认设置。仅根据规则更新预览，不执行脚本。</small>
          </label>
          <button className="btn primary" disabled={!json.trim()} onClick={load}>
            应用到预览
          </button>
        </div>
      )}
      {error && (
        <p className="alert-panel" role="alert">
          {error}
        </p>
      )}
      {removing && (
        <Confirm
          title="移除已保存规则"
          action="移除"
          danger
          close={() => remove(undefined)}
          confirm={() => desk.forget(removing.id)}
        >
          将从当前账号的本机规则库中移除《{removing.name}》。
        </Confirm>
      )}
    </Modal>
  )
}
