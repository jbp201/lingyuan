import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, History, Plus, RotateCcw, Scissors, ShieldCheck, X } from 'lucide-react'
import { safeError, useData } from '../core/app'
import { skillById } from '../core/skills'
import { bindingProblem, useAccount } from '../core/models'
import { Badge, BindingPicker, SkillPicker } from '../team/inputs'
import { destination, routeTitle } from '../team/plans'
import { IconButton, Modal, errorCaption } from '../ui/primitives'
import { lenses, newReviewer, type Lens, type Reviewer } from './actions'
import { initialText, prepareText, type Excerpts, type Subject } from './source'

type Props = {
  source: Subject
  values: Excerpts
  people: Reviewer[]
  change: (fields: Excerpts) => void
  choose: (list: Reviewer[]) => void
  disabled: boolean
  close: () => void
  next: () => void
  problem: string
  history?: () => void
}

function TextField({
  value,
  change,
  label,
  restore,
  rows,
}: {
  value: string
  change: (v: string) => void
  label: string
  restore: string
  rows: number
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [selected, mark] = useState<{ start: number; end: number }>()
  useEffect(() => {
    const area = field.current
    if (!area) return
    // Android selection handles can move without a key or mouse event.
    const track = () => {
      if (document.activeElement !== area) return
      const start = area.selectionStart,
        end = area.selectionEnd
      mark((old) =>
        start === end ? undefined : old?.start === start && old.end === end ? old : { start, end },
      )
    }
    area.addEventListener('select', track)
    area.addEventListener('selectionchange', track)
    document.addEventListener('selectionchange', track)
    return () => {
      area.removeEventListener('select', track)
      area.removeEventListener('selectionchange', track)
      document.removeEventListener('selectionchange', track)
    }
  }, [])
  const cut = () => {
    const el = field.current
    if (!el || el.value !== value || !selected) return
    const text = value.slice(selected.start, selected.end).trim()
    if (text) {
      change(text)
      mark(undefined)
    }
  }
  return (
    <div className="lyar-field">
      <div className="lyar-line">
        <b>{label}</b>
        <small>{value.length.toLocaleString('zh-CN')} 字符</small>
        {selected && (
          <button
            type="button"
            className="text-btn"
            aria-label={'仅保留选中的' + label}
            onPointerDown={(e) => e.preventDefault()}
            onClick={cut}
          >
            <Scissors size={13} />
            仅保留选段
          </button>
        )}
        {value !== restore && (
          <button
            type="button"
            className="text-btn"
            aria-label={'恢复' + label}
            onClick={() => {
              change(restore)
              mark(undefined)
            }}
          >
            <RotateCcw size={13} />
            恢复
          </button>
        )}
      </div>
      <textarea
        className="input"
        ref={field}
        aria-label={label}
        value={value}
        rows={rows}
        placeholder={'可手动填写' + label + '中的待核对摘录'}
        onChange={(e) => {
          change(e.target.value)
          mark(undefined)
        }}
      />
    </div>
  )
}

function Person({
  value,
  index,
  update,
  remove,
  source,
}: {
  value: Reviewer
  index: number
  update: (v: Partial<Reviewer>) => void
  remove?: () => void
  source: Subject
}) {
  const bindings = useData((s) => s.bindings)
  const snapshot = useAccount((s) => s.snapshot)
  useData((s) => s.skills)
  const binding = bindings.find((b) => b.id === value.binding)
  const issue = binding
    ? bindingProblem(binding, snapshot)
    : value.binding
      ? '原方案已移除，请重新选择。'
      : '请选择已保存方案。'
  const skill = skillById(value.skill)
  const name = index ? '第二名' : '第一名'
  return (
    <section className="lyar-person">
      <div className="lyar-line">
        <Badge index={index} />
        <b>{name}评审</b>
        {binding && <small className="lyar-end">{destination(binding.route)}</small>}
        {remove && <IconButton icon={X} label="移除第二名评审" size={16} onClick={remove} />}
      </div>
      <div className="lyar-grid">
        <div className="lyar-wide">
          <span>已保存模型方案</span>
          {!bindings.length ? (
            <small>请先在工作台连接并保存模型方案。</small>
          ) : value.binding ? (
            <BindingPicker
              label={name + '模型方案'}
              value={value.binding}
              change={(binding) => update({ binding })}
            />
          ) : (
            <label className="lyt-select">
              <select
                aria-label={name + '模型方案'}
                value=""
                onChange={(e) => update({ binding: e.target.value })}
              >
                <option value="" disabled>
                  请选择已保存方案
                </option>
                {bindings.map((item) => (
                  <option key={item.id} value={item.id}>
                    {routeTitle(item)}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </label>
          )}
        </div>
        <div>
          <span>复核角度</span>
          <label className="lyt-select">
            <select
              aria-label={name + '复核角度'}
              value={value.lens}
              onChange={(e) => update({ lens: e.target.value as Lens })}
            >
              {Object.entries(lenses).map(([id, lens]) => (
                <option key={id} value={id}>
                  {lens.title}
                </option>
              ))}
            </select>
            <ChevronDown size={13} />
          </label>
        </div>
        <div>
          <span>附加技能</span>
          <SkillPicker
            label={name + '附加技能'}
            value={value.skill}
            change={(skill) => update({ skill })}
          />
        </div>
      </div>
      {issue ? (
        <p className="lyar-alert">{issue}</p>
      ) : (
        <small>
          {lenses[value.lens].hint}
          {binding?.route.model === source.model ? ' 与原回答的模型同名。' : ''}
        </small>
      )}
      {skill && (
        <details>
          <summary>查看技能指令 · {skill.name}</summary>
          <pre>{skill.system}</pre>
        </details>
      )}
    </section>
  )
}

export function Setup({
  source,
  values,
  people,
  change,
  choose,
  disabled,
  close,
  next,
  problem,
  history,
}: Props) {
  const { slice, error } = useMemo(() => {
    try {
      return { slice: prepareText(values) }
    } catch (e) {
      return { error: safeError(e) }
    }
  }, [values])
  const bindings = useData((s) => s.bindings)
  const snapshot = useAccount((s) => s.snapshot)
  const ready = people.every((person) => {
    const item = bindings.find((b) => b.id === person.binding)
    return item && !bindingProblem(item, snapshot)
  })
  const duplicate =
    people.length > 1 &&
    people[0].binding === people[1].binding &&
    people[0].skill === people[1].skill &&
    people[0].lens === people[1].lens
  const original = initialText(source)
  return (
    <Modal
      title="交叉复核"
      close={close}
      extra="lyar"
      wide
      foot={
        <>
          {history ? (
            <button className="btn" type="button" onClick={history}>
              <History size={15} />
              记录
            </button>
          ) : (
            <button type="button" className="btn" onClick={close}>
              取消
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={disabled || !slice || !ready || duplicate}
            onClick={next}
          >
            核对发送 · {people.length} 次<ArrowRight size={15} />
          </button>
        </>
      }
    >
      <div className="lyar-stack">
        <div className="lyar-line lyar-context">
          <ShieldCheck size={16} />
          <b>发送前可修改</b>
          <small>{source.model ? '原回答 · ' + source.model : '本机回答'}</small>
        </div>
        <p className="lyar-note">
          仅发送下方文字和评审提示。不带附件、其他对话、项目或思考记录，不执行工具或自动联网查证。
        </p>
        <div className="lyar-line">
          <label className="lyar-check">
            <input
              type="checkbox"
              checked={values.includeQuestion}
              onChange={(e) => change({ ...values, includeQuestion: e.target.checked })}
            />
            带上原问题
          </label>
          {slice && (
            <small className="lyar-end">
              问题 {slice.questions} 段 · 回答 {slice.answers} 段
            </small>
          )}
        </div>
        {values.includeQuestion && (
          <TextField
            label="原问题"
            rows={2}
            restore={original.question}
            value={values.question}
            change={(question) => change({ ...values, question })}
          />
        )}
        <TextField
          label="回答正文"
          rows={4}
          restore={original.answer}
          value={values.answer}
          change={(answer) => change({ ...values, answer })}
        />
        {error ? (
          <p role="alert" className="lyar-alert">
            {error}
          </p>
        ) : (
          <>
            {(source.changed || slice?.changed) && (
              <p className="lyar-alert">
                已清理识别到的私密信息、网址、代码块或特殊标记。请核对是否有遗漏或误删。
              </p>
            )}
            <small>选中文字可只保留该段。Q 对应问题，A 对应回答。下一步可核对实际发送的编号文字。</small>
          </>
        )}
        <div className="lyar-line">
          <h3>发送给谁</h3>
          {people.length === 1 ? (
            <button
              type="button"
              className="text-btn lyar-end"
              onClick={() =>
                choose([
                  ...people,
                  newReviewer(people[0].binding, people[0].lens === 'limits' ? 'evidence' : 'limits'),
                ])
              }
            >
              <Plus size={14} />
              增加第二名评审
            </button>
          ) : (
            <small className="lyar-end">将并行调用两次，分别计费</small>
          )}
        </div>
        <div className="lyar-people" data-count={people.length}>
          {people.map((person, i) => (
            <Person
              key={i}
              value={person}
              index={i}
              source={source}
              update={(fields) => choose(people.map((v, n) => (n === i ? { ...v, ...fields } : v)))}
              remove={i === 1 ? () => choose([people[0]]) : undefined}
            />
          ))}
        </div>
        <small>
          每名评审独立请求一次。确认后会在本机保存摘录与复核意见，可在原回答或「协作团队 → 记录」中删除。
        </small>
        {errorCaption(duplicate ? '两名评审设置完全相同，请调整角度、技能或方案。' : problem)}
      </div>
    </Modal>
  )
}
