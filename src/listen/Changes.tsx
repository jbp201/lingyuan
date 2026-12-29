import { useMemo, useState } from 'react'
import { Check, ChevronDown, PenLine } from 'lucide-react'
import { safeError } from '../core/app'
import { Field, Modal, Toggle, errorCaption } from '../ui/primitives'
import { transcriptLimits as max, type Transcript } from './exports/model'
import { changeRows, duration } from './edit'

type Props = {
  record: Transcript
  keys: string[]
  initial: string
  close: () => void
  done: (t: Transcript) => void
}
export default function Changes({ record, keys, initial, close, done }: Props) {
  const [mode, pick] = useState<'words' | 'person' | 'verify'>('words')
  const [find, search] = useState(initial)
  const [value, write] = useState('')
  const [name, rename] = useState('')
  const [include, allow] = useState(false)
  const [verified, confirm] = useState(true)
  const [skipped, omit] = useState(new Set<string>())
  const [limit, more] = useState(24)
  const [issue, fail] = useState('')
  const list = useMemo(() => {
    const only = new Set(keys)
    return record.cues.filter(
      (cue) =>
        (!only.size || only.has(cue.id)) &&
        (mode === 'words'
          ? find && value !== find && cue.text.includes(find) && (include || !cue.verified)
          : mode === 'verify'
            ? !!cue.verified !== verified
            : (cue.speaker || '') !== name.trim()),
    )
  }, [record, keys, mode, verified, include, find, value, name])
  const count = list.filter((v) => !skipped.has(v.id)).length
  const placeholder = mode === 'person' ? '录入人名或约定代号' : mode === 'words' ? '批量改词' : '核对状态'
  const submit = () => {
    try {
      const chosen = new Set(list.filter((row) => !skipped.has(row.id)).map((row) => row.id))
      if (!chosen.size) return
      const next = record.cues.map((cue) => {
        if (!chosen.has(cue.id)) return cue
        if (mode === 'verify') return { ...cue, verified }
        if (mode === 'person') return { ...cue, speaker: name.trim() || undefined }
        const text = cue.text.split(find).join(value)
        if (!text.trim() || text.length > max.text) throw Error('替换后有片段为空或过长，请检查预览。')
        return { ...cue, text, verified: false }
      })
      done(changeRows(record, next))
      close()
    } catch (e) {
      fail(safeError(e))
    }
  }
  const reset = () => {
    more(24)
    omit(new Set())
    fail('')
  }
  return (
    <Modal
      title="批量校对"
      hint={
        (keys.length ? '已选 ' + keys.length + ' 段' : '全部 ' + record.cues.length + ' 段') +
        ' · 只修改勾选的文字稿，可以撤销。'
      }
      close={close}
      extra="lya-form"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!count} onClick={submit}>
            <Check size={15} />
            应用到 {count} 段
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="lya-tags" role="group" aria-label="批量操作">
          {(['words', 'person', 'verify'] as const).map((m, i) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                pick(m)
                reset()
              }}
            >
              {['改词', '发言人', '核对状态'][i]}
            </button>
          ))}
        </div>
        {mode === 'words' ? (
          <>
            <div className="lya-times">
              <Field label="原词">
                <input
                  value={find}
                  maxLength={128}
                  onChange={(e) => {
                    search(e.target.value)
                    reset()
                  }}
                />
              </Field>
              <Field label="替换为">
                <input
                  value={value}
                  placeholder="留空会删除原词"
                  maxLength={200}
                  onChange={(e) => {
                    write(e.target.value)
                    fail('')
                  }}
                />
              </Field>
            </div>
            <div className="row spread">
              <span>也修改已核对片段</span>
              <Toggle
                label="也修改已核对片段"
                value={include}
                onChange={(v) => {
                  allow(v)
                  reset()
                }}
              />
            </div>
            <small>区分大小写，逐字匹配。每个勾选片段内的全部相同文字都会替换并再次标为待核对。</small>
          </>
        ) : mode === 'person' ? (
          <Field label="发言人" hint="留空将清除勾选片段的发言人。">
            <input
              value={name}
              maxLength={max.speaker}
              onChange={(e) => {
                rename(e.target.value)
                fail('')
              }}
              placeholder={placeholder}
            />
          </Field>
        ) : (
          <div className="row spread">
            <span>标为已核对</span>
            <Toggle
              label="批量标为已核对"
              value={verified}
              onChange={(v) => {
                confirm(v)
                reset()
              }}
            />
          </div>
        )}
        <div className="row spread">
          <b>
            <PenLine size={15} /> 核对修改
          </b>
          {!!list.length && (
            <button
              className="text-btn"
              onClick={() => omit(count === list.length ? new Set(list.map((c) => c.id)) : new Set())}
            >
              {count === list.length ? '取消全选' : '全部选中'}
            </button>
          )}
        </div>
        <div className="lya-review-batch">
          {!list.length && (
            <p className="footnote">
              {mode === 'words' && !find ? '先输入要替换的原词。' : '没有需要改动的片段。'}
            </p>
          )}
          {list.slice(0, limit).map((cue) => (
            <label key={cue.id}>
              <input
                type="checkbox"
                checked={!skipped.has(cue.id)}
                onChange={(e) => {
                  const next = new Set(skipped)
                  if (e.target.checked) next.delete(cue.id)
                  else next.add(cue.id)
                  omit(next)
                }}
              />
              <span>
                <small>
                  {duration(cue.start)} · {cue.speaker || '未指定发言人'} ·{' '}
                  {cue.verified ? '已核对' : '待核对'}
                </small>
                <span>{cue.text}</span>
                <b>
                  {mode === 'words'
                    ? cue.text.split(find).join(value) || '（替换后为空）'
                    : mode === 'person'
                      ? name.trim() || '（清除发言人）'
                      : verified
                        ? '标为已核对'
                        : '改为待核对'}
                </b>
              </span>
            </label>
          ))}
          {limit < list.length && (
            <button className="text-btn" onClick={() => more((v) => v + 36)}>
              继续核对 · 剩余 {list.length - limit} 段<ChevronDown size={15} />
            </button>
          )}
        </div>
        {errorCaption(issue)}
      </div>
    </Modal>
  )
}
