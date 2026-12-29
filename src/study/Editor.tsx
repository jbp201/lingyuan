import { useState } from 'react'
import { Check, Plus, Quote, Unlink } from 'lucide-react'
import { safeError } from '../core/app'
import { Confirm, Field, Modal, Spinner, errorCaption } from '../ui/primitives'
import { cleanDraft, limits } from './core'
import type { CardDraft } from './types'

export const emptyDraft = (): CardDraft => ({ front: '', back: '', tags: [] })
export function splitTags(value: string) {
  return value
    .split(/[，、,;；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

type Props = {
  initial: CardDraft
  close: () => void
  save: (next: CardDraft) => Promise<void>
  creating?: boolean
  title?: string
}
export default function Editor({ initial, close, save, creating, title }: Props) {
  const [form, edit] = useState<CardDraft>(initial)
  const [tags, tag] = useState(initial.tags.join('，'))
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const [ask, confirm] = useState(false)
  const [count, advance] = useState(0)
  const [dirty, changed] = useState(false)
  const patch = (next: Partial<CardDraft>) => {
    changed(true)
    edit({ ...form, ...next })
    fail('')
  }
  const exit = () => {
    if (!busy) {
      if (dirty) confirm(true)
      else close()
    }
  }
  const submit = async (more: boolean) => {
    if (busy) return
    wait(true)
    fail('')
    try {
      const row = cleanDraft({ ...form, tags: splitTags(tags) })
      await save(row)
      if (!more) {
        close()
        return
      }
      edit({ ...emptyDraft(), tags: row.tags })
      changed(false)
      advance(count + 1)
    } catch (error) {
      fail(safeError(error))
    } finally {
      wait(false)
    }
  }
  const complete = !!form.front.trim() && !!form.back.trim()
  return (
    <Modal
      title={title || (creating ? '添加卡片' : '编辑卡片')}
      close={exit}
      extra="ly-learn-modal"
      hint={
        count
          ? '已连续添加 ' + count + ' 张。保留上一次的标签。'
          : creating
            ? '每张卡片只问一个问题，答案越具体越方便自测。'
            : '只改卡片文字，保留已有评分和复习安排。'
      }
      foot={
        <>
          <button className="btn" onClick={exit} disabled={busy}>
            取消
          </button>
          {creating && (
            <button className="btn" disabled={busy || !complete} onClick={() => void submit(true)}>
              <Plus size={15} />
              保存再写
            </button>
          )}
          <button className="btn primary" onClick={() => void submit(false)} disabled={busy || !complete}>
            {busy ? <Spinner /> : <Check size={15} />}保存卡片
          </button>
        </>
      }
    >
      <div className="form-stack" key={count}>
        <Field label="正面 · 问题">
          <textarea
            rows={3}
            aria-label="卡片问题"
            value={form.front}
            autoFocus
            maxLength={limits.front}
            placeholder="例如，为什么要保留样本纳入标准？"
            onChange={(e) => patch({ front: e.target.value })}
          />
        </Field>
        <Field label="背面 · 答案">
          <textarea
            rows={4}
            aria-label="卡片答案"
            value={form.back}
            maxLength={limits.back}
            placeholder="用可以核实的文字作答"
            onChange={(e) => patch({ back: e.target.value })}
          />
        </Field>
        <Field label="提示">
          <input
            aria-label="回忆提示"
            value={form.hint || ''}
            placeholder="选填，想不起来时再看"
            maxLength={limits.hint}
            onChange={(e) => patch({ hint: e.target.value })}
          />
        </Field>
        <Field label="标签">
          <input
            aria-label="卡片标签"
            value={tags}
            maxLength={350}
            placeholder="用逗号分开，例如 统计、实验设计"
            onChange={(e) => {
              tag(e.target.value)
              changed(true)
            }}
          />
        </Field>
        <details className="lys-source" open={!!initial.quote}>
          <summary>
            <Quote size={15} /> 来源与原句
          </summary>
          {form.origin && (
            <button className="text-btn" onClick={() => patch({ origin: undefined })}>
              <Unlink size={15} />
              解除原资料关联后修改
            </button>
          )}
          <Field label="来源">
            <input
              value={form.source || ''}
              readOnly={!!form.origin}
              maxLength={limits.source}
              placeholder="如教材、讲义与页码"
              onChange={(e) => patch({ source: e.target.value })}
            />
          </Field>
          <Field label="原句">
            <textarea
              rows={3}
              value={form.quote || ''}
              readOnly={!!form.origin}
              maxLength={limits.quote}
              onChange={(e) => patch({ quote: e.target.value })}
            />
          </Field>
        </details>
        {errorCaption(issue)}
        {ask && (
          <Confirm
            title="放弃未保存的卡片内容？"
            danger
            close={() => confirm(false)}
            action="放弃"
            confirm={close}
          >
            已经保存的卡片保留。当前未保存的更改会丢失。
          </Confirm>
        )}
      </div>
    </Modal>
  )
}
