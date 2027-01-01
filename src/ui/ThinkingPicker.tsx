import { Check, ChevronDown, Gauge } from 'lucide-react'
import { useId, useState } from 'react'
import { useData, update } from '../core/app'
import type { Route, Thinking } from '../engine'
import { effectiveThinking, effortNames, supportedEffort } from '../engine/effort'
import { Modal } from './primitives'
import './thinking-picker.css'

const notes: Record<Thinking, string> = {
  auto: '由当前模型决定是否思考及思考时长',
  off: '优先快速作答，部分模型无法关闭',
  low: '适合查找、润色、简短问题',
  medium: '适合日常分析与常规编程',
  high: '适合多步任务和深入分析',
  xhigh: '适合复杂推理，通常需要更长时间',
  max: '用于高难度任务，耗时与用量可能增加',
}

type ChoiceProps = {
  route?: Route
  wanted: Thinking
  temporary?: Thinking
  open: () => void
  active: boolean
}
export function ThinkingButton({ route, wanted, temporary, open, active }: ChoiceProps) {
  const current = effectiveThinking(route, temporary ?? wanted)
  const description = '思考强度 · ' + (temporary ? '仅下一条 · ' : '') + effortNames[current]
  const label = current === 'auto' ? '思考' : current === 'off' ? '不思考' : effortNames[current]
  return (
    <button
      type="button"
      className="tool-btn effort-button"
      data-level={current}
      data-once={temporary ? true : undefined}
      title={description}
      aria-label={description}
      aria-haspopup="dialog"
      aria-expanded={active}
      onClick={open}
    >
      <Gauge size={16} />
      <span>
        {temporary ? '单次·' : ''}
        {temporary && current === 'auto' ? '自动' : label}
      </span>
      <ChevronDown size={13} />
    </button>
  )
}

export function ThinkingPicker({
  route,
  wanted,
  temporary,
  once,
  choose,
  close,
}: Omit<ChoiceProps, 'open' | 'active'> & {
  choose: (choice: Thinking) => void
  once?: (choice?: Thinking) => void
  close: () => void
}) {
  const global = useData((s) => s.thinking)
  const [next, set] = useState(!!temporary)
  const one = !!once && next
  const preferred = one && temporary ? temporary : wanted
  const current = effectiveThinking(route, preferred)
  const group = useId()
  return (
    <Modal small title="思考强度" close={close} hint={route?.model || '未选模型'}>
      {!!once && (
        <div
          className="ly-effort-scope"
          role="radiogroup"
          aria-label="思考设置范围"
          aria-describedby={group + 'hint'}
        >
          {(['本对话', '仅下一条'] as const).map((label, index) => (
            <label key={label}>
              <input
                type="radio"
                name={group}
                value={index}
                checked={one === (index === 1)}
                onChange={() => set(index === 1)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      )}
      <p className="ly-effort-hint" role="status" id={group + 'hint'}>
        {one
          ? '选一个档位。发送或排队后，自动恢复「' + effortNames[effectiveThinking(route, wanted)] + '」。'
          : '调整本对话后续发送的消息。'}
      </p>
      <div className="ly-effort" role="group" aria-label="选择思考强度">
        {supportedEffort(route).map((value) => (
          <button
            key={value}
            aria-pressed={value === current}
            onClick={() => {
              if (one) once?.(value)
              else choose(value)
              close()
            }}
          >
            <span className="row-data">
              <strong>{effortNames[value]}</strong>
              <small>{notes[value]}</small>
            </span>
            {current === value && <Check size={17} />}
          </button>
        ))}
      </div>
      {preferred !== current && (
        <p className="footnote">此模型的可选档位不同。本次使用「{effortNames[current]}」。</p>
      )}
      <div className="ly-effort-bottom">
        <small>{one ? '换对话、项目或模型会清除临时选择。' : '可选强度和实际用量由模型服务决定。'}</small>
        {one ? (
          temporary && (
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                once?.()
                close()
              }}
            >
              取消单次设置
            </button>
          )
        ) : (
          <button
            className="text-btn"
            disabled={global === current}
            onClick={() => update({ thinking: current })}
          >
            {global === current ? '已是新对话默认值' : '设为新对话默认值'}
          </button>
        )}
      </div>
    </Modal>
  )
}
