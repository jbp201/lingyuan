import { Check } from 'lucide-react'
import { products } from '../plans/state'
import { Toggle } from '../ui/primitives'
import { formats, type Brief, type Format } from './brief'
import './guide.css'

export default function Deliverables({
  form,
  patch,
}: {
  form: Brief
  patch: (next: Partial<Brief>) => void
}) {
  const toggle = (product: Format) => {
    if (form.spec.includes(product)) {
      if (form.spec.length > 1) patch({ spec: form.spec.filter((p) => p !== product) })
      return
    }
    if (form.spec.length < 3) patch({ spec: [...form.spec, product] })
  }

  return (
    <>
      <div>
        <div className="row spread">
          <b>交付内容</b>
          <small>按选择顺序，最多 3 项</small>
        </div>
        <div className="ly-brief-formats" role="group" aria-label="选择交付内容">
          {formats.map((key) => {
            const at = form.spec.indexOf(key)
            return (
              <button
                key={key}
                aria-pressed={at >= 0}
                aria-label={products[key]}
                disabled={at < 0 && form.spec.length === 3}
                onClick={() => toggle(key)}
              >
                {at >= 0 && (form.spec.length > 1 ? <small>{at + 1}</small> : <Check size={14} />)}
                {products[key]}
              </button>
            )
          })}
        </div>
      </div>
      {!form.spec.includes('inspect') && (
        <div className="row spread ly-brief-review">
          <span>
            <b>先核对材料</b>
            <small>分步计划会在核对后暂停，等你确定再继续。</small>
          </span>
          <Toggle label="先核对材料" value={form.check} onChange={(check) => patch({ check })} />
        </div>
      )}
    </>
  )
}
