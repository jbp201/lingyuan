import { Check, ChevronDown, Gauge } from 'lucide-react'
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

type ChoiceProps = { route?: Route; wanted: Thinking; open: () => void; active: boolean }
export function ThinkingButton({ route, wanted, open, active }: ChoiceProps) {
  const current = effectiveThinking(route, wanted)
  const label = current === 'auto' ? '思考' : current === 'off' ? '不思考' : effortNames[current]
  return (
    <button
      type="button"
      className="tool-btn effort-button"
      data-level={current}
      title={'思考强度 · ' + effortNames[current]}
      aria-label={'思考强度 · ' + effortNames[current]}
      aria-haspopup="dialog"
      aria-expanded={active}
      onClick={open}
    >
      <Gauge size={16} />
      <span>{label}</span>
      <ChevronDown size={13} />
    </button>
  )
}

export function ThinkingPicker({
  route,
  wanted,
  choose,
  close,
}: Omit<ChoiceProps, 'open' | 'active'> & { choose: (choice: Thinking) => void; close: () => void }) {
  const global = useData((s) => s.thinking)
  const current = effectiveThinking(route, wanted)
  return (
    <Modal
      small
      title="思考强度"
      close={close}
      hint={(route?.model || '未选模型') + ' · 只调整本对话后续发送的消息。'}
    >
      <div className="ly-effort" role="group" aria-label="选择思考强度">
        {supportedEffort(route).map((value) => (
          <button
            key={value}
            aria-pressed={value === current}
            onClick={() => {
              choose(value)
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
      {wanted !== current && (
        <p className="footnote">此模型的可选档位不同。本次使用「{effortNames[current]}」。</p>
      )}
      <div className="ly-effort-bottom">
        <small>可选强度和实际用量由模型服务决定。</small>
        <button
          className="text-btn"
          disabled={global === current}
          onClick={() => update({ thinking: current })}
        >
          {global === current ? '已是新对话默认值' : '设为新对话默认值'}
        </button>
      </div>
    </Modal>
  )
}
