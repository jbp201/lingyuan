import { useState } from 'react'
import { Magnet } from 'lucide-react'
import { Modal } from '../ui/primitives'
import type { Part, Transform, Vec3 } from './scene'
import { Quantity } from './Inputs'

export const normalSnap: Vec3 = [0.25, 15, 0.1]
const presets: { name: string; steps: Vec3 }[] = [
  { name: '精细', steps: [0.01, 1, 0.01] },
  { name: '常规', steps: normalSnap },
  { name: '模块', steps: [1, 45, 0.25] },
]

export function SnapDialog({
  item,
  steps,
  choose,
  apply,
  close,
}: {
  item: Part
  steps: Vec3
  choose: (steps: Vec3) => void
  apply: (change: Partial<Transform>) => void
  close: () => void
}) {
  const [values, edit] = useState(steps)
  const [selected, check] = useState({ position: true, rotation: false, scale: false })
  const snap = (a: Vec3, step: number, positive = false): Vec3 => {
    const round = (n: number) =>
      Number((Math.max(positive ? 1 : -Infinity, Math.round(n / step)) * step).toFixed(6))
    return [round(a[0]), round(a[1]), round(a[2])]
  }
  const next = {
    position: snap(item.position, values[0]),
    rotation: snap(item.rotation, values[1]),
    scale: snap(item.scale, values[2], true),
  }
  const keys = ['position', 'rotation', 'scale'] as const
  function confirm(applyNow: boolean) {
    choose(values)
    if (applyNow) apply(Object.fromEntries(keys.filter((k) => selected[k]).map((k) => [k, next[k]])))
    close()
  }
  return (
    <Modal
      title="吸附步长"
      extra="lyg-modal"
      close={close}
      hint="设置移动、旋转和缩放的操作间隔，也可立即对齐当前对象。"
      foot={
        <>
          <button className="btn" onClick={() => confirm(false)}>
            仅设步长
          </button>
          <button
            className="btn primary"
            disabled={!keys.some((k) => selected[k])}
            onClick={() => confirm(true)}
          >
            <Magnet size={16} />
            对齐所选
          </button>
        </>
      }
    >
      <div className="lyg-model-stack">
        <div className="lyg-quick-row">
          {presets.map((item) => (
            <button key={item.name} className="btn sm" onClick={() => edit(item.steps)}>
              {item.name}
            </button>
          ))}
        </div>
        <div className="lyg-form-row">
          {['移动', '旋转 °', '缩放'].map((label, i) => (
            <Quantity
              key={label}
              label={label + '步长'}
              min={0.001}
              max={[1000, 180, 10][i]}
              step={[0.01, 1, 0.01][i]}
              value={values[i]}
              change={(n) => {
                const next: Vec3 = [...values]
                next[i] = n
                edit(next)
              }}
            />
          ))}
        </div>
        {keys.map((key, i) => (
          <label key={key} className="lyg-toggle">
            <span>
              {['位置', '角度', '缩放'][i]}　{next[key].join(' / ')}
            </span>
            <input
              type="checkbox"
              checked={selected[key]}
              onChange={(e) => check({ ...selected, [key]: e.target.checked })}
            />
          </label>
        ))}
        <p className="lyg-note">
          数值对齐以父级坐标为准。勾选需要对齐的属性，未勾选的属性保持原值。步长只在这次编辑中使用。
        </p>
      </div>
    </Modal>
  )
}
