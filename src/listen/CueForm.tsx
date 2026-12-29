import { useRef, useState } from 'react'
import { Check, ChevronDown, Pin, Headphones, Scissors } from 'lucide-react'
import { safeError } from '../core/app'
import { Field, Modal, Toggle, errorCaption } from '../ui/primitives'
import { transcriptLimits as max, type Cue, type Transcript } from './exports/model'
import { timecode } from './exports/time'
import { clockValue, replaceCue, splitCue } from './edit'

export const markers = { decision: '决定', action: '待办', question: '待确认' }
type Props = {
  record: Transcript
  item: Cue
  isNew: boolean
  current?: number
  playing: boolean
  play: (cue: Cue) => void
  close: () => void
  done: (next: Transcript, pick: string) => void
}
export default function CueForm({ item, record, isNew, current, play, done, close, playing }: Props) {
  const [form, set] = useState(item)
  const [error, fail] = useState('')
  const [from, first] = useState(timecode(item.start))
  const [to, last] = useState(timecode(item.end))
  const [cursor, move] = useState<number>()
  const area = useRef<HTMLTextAreaElement>(null)
  const voices = [...new Set(record.cues.map((x) => x.speaker).filter((x): x is string => !!x))]
  const patch = (edit: Partial<Cue>) => {
    set({ ...form, ...edit })
    fail('')
  }
  const time = () => ({ ...form, start: clockValue(from), end: clockValue(to) })
  function commit(method?: 'cursor' | 'current') {
    try {
      const next = time()
      next.speaker = next.speaker?.trim() || undefined
      if (next.mark !== 'action') {
        delete next.owner
        delete next.due
      }
      const changed = replaceCue(record, isNew ? null : item, next)
      if (method) {
        const at = cursor ?? area.current?.selectionStart ?? 0
        if (method === 'current' && current === undefined) throw Error('请先关联录音并定位。')
        done(splitCue(changed, next, at, method === 'current' ? current : undefined), item.id)
      } else done(changed, item.id)
    } catch (e) {
      fail(safeError(e))
    }
  }
  const preview = () => {
    try {
      play(time())
    } catch (e) {
      fail(safeError(e))
    }
  }
  const here = current !== undefined
  return (
    <Modal
      title={isNew ? '添加片段' : '校对片段'}
      hint="只修改本机文字稿，原始音频保持不变。"
      extra="lya-form"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!form.text.trim()} onClick={() => commit()}>
            <Check size={16} />
            保存片段
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="lya-times">
          <Field label="开始时间">
            <input value={from} onChange={(e) => first(e.target.value)} aria-label="片段开始时间" />
          </Field>
          <Field label="结束时间">
            <input value={to} onChange={(e) => last(e.target.value)} aria-label="片段结束时间" />
          </Field>
          {here && (
            <>
              <button className="text-btn" onClick={() => first(timecode(current))}>
                从当前时间开始
              </button>
              <button className="text-btn" onClick={() => last(timecode(current))}>
                到当前时间结束
              </button>
            </>
          )}
        </div>
        {here && (
          <div className="row spread">
            <button className="text-btn" onClick={preview}>
              <Headphones size={15} />
              {playing ? '暂停回听' : '回听此段'}
            </button>
            <time>{timecode(current)}</time>
          </div>
        )}
        <Field label="发言人（选填）">
          <input
            aria-label="发言人"
            list="ly-voice-names"
            value={form.speaker || ''}
            maxLength={max.speaker}
            placeholder="可用代号，如访谈员、甲"
            onChange={(e) => patch({ speaker: e.target.value })}
          />
        </Field>
        <datalist id="ly-voice-names">
          {voices.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Field label="文字">
          <textarea
            ref={area}
            aria-label="片段文字"
            rows={4}
            value={form.text}
            maxLength={max.text}
            onSelect={(e) => move(e.currentTarget.selectionStart)}
            onChange={(e) => {
              move(e.currentTarget.selectionStart)
              patch({ text: e.target.value })
            }}
          />
        </Field>
        {!isNew && (
          <details className="lya-split">
            <summary>
              拆分这段文字
              <ChevronDown size={14} />
            </summary>
            <p>
              在上方文字中点一个分段位置。可按字数比例分配时间，也可先暂停在录音中的断句处。标记与备注留在前半段。
            </p>
            <div className="row wrap">
              <button className="btn sm" onClick={() => commit('cursor')}>
                <Scissors size={14} />
                按字数拆分
              </button>
              {here && (
                <button className="btn sm" disabled={playing} onClick={() => commit('current')}>
                  按播放位置拆分
                </button>
              )}
            </div>
          </details>
        )}
        <div role="group" aria-label="段落标记" className="lya-tags">
          {Object.entries(markers).map(([kind, text]) => (
            <button
              key={kind}
              aria-pressed={form.mark === kind}
              onClick={() => patch({ mark: form.mark === kind ? undefined : (kind as Cue['mark']) })}
            >
              {text}
            </button>
          ))}
          <button aria-pressed={!!form.pinned} onClick={() => patch({ pinned: !form.pinned })}>
            <Pin size={14} />
            重点
          </button>
        </div>
        {form.mark === 'action' ? (
          <div className="lya-times">
            <Field label="负责人">
              <input
                maxLength={max.owner}
                value={form.owner || ''}
                onChange={(e) => patch({ owner: e.target.value })}
              />
            </Field>
            <Field label="期限">
              <input
                maxLength={max.due}
                value={form.due || ''}
                placeholder="例如 6 月 5 日"
                onChange={(e) => patch({ due: e.target.value })}
              />
            </Field>
          </div>
        ) : item.mark === 'action' && (item.owner || item.due) ? (
          <small>取消待办标记并保存后，将同时移除本段的负责人和期限。</small>
        ) : null}
        <Field label="私人备注">
          <textarea
            rows={2}
            value={form.note || ''}
            maxLength={max.note}
            placeholder="不会随选段问题自动发送"
            onChange={(e) => patch({ note: e.target.value })}
          />
        </Field>
        <div className="row spread">
          <b>已核对原音或原文</b>
          <Toggle
            label="已核对原音或原文"
            value={!!form.verified}
            onChange={(verified) => patch({ verified })}
          />
        </div>
        {errorCaption(error)}
      </div>
    </Modal>
  )
}
