import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Binding } from '../core/types'
import { data, update, scope, saveLocal, toast, safeError } from '../core/app'
import { parseLimits, selectedLimits } from '../core/model-limits'
import { deepSeekOutput, outputBudget } from '../engine/output-budget'
import { sensitiveParts } from '../shared/credential-preview'
import { Modal, Spinner, errorCaption } from './primitives'
import './model-settings.css'

export default function ModelSettings({
  model,
  close,
  suggestion,
}: {
  model: Binding
  close: () => void
  suggestion?: number
}) {
  const [owner] = useState(scope)
  const initial = selectedLimits(model.limits, model.route)
  const [name, rename] = useState(model.name)
  const [context, changeContext] = useState(initial?.contextChars?.toString() ?? '')
  const [output, changeOutput] = useState(initial?.maxOutputTokens?.toString() ?? '')
  const [busy, working] = useState(false)
  const [error, fail] = useState('')
  const route = model.route
  const isDeepSeek = outputBudget(route) === deepSeekOutput
  const site =
    route.kind === 'deepseek' ? 'DeepSeek API' : route.kind === 'station' ? route.group : '自定义 API'
  const apply = async () => {
    if (busy) return
    fail('')
    try {
      const title = name.trim()
      if (!title) throw Error('请填写显示名称。')
      if (title !== model.name && sensitiveParts(title).length)
        throw Error('名称里可能有密钥，请换个名称。')
      const limits = parseLimits(context, output, route)
      if (scope() !== owner || !data().bindings.includes(model)) throw Error('模型已变化，请重新打开设置。')
      working(true)
      const next = { ...model, name: title, limits }
      update((s) => ({ bindings: s.bindings.map((row) => (row === model ? next : row)) }))
      try {
        await saveLocal()
      } catch (e) {
        if (scope() === owner)
          update((s) => ({ bindings: s.bindings.map((row) => (row === next ? model : row)) }))
        throw e
      }
      if (scope() === owner) {
        close()
        toast('已保存模型设置')
      }
    } catch (e) {
      fail(safeError(e))
    } finally {
      working(false)
    }
  }
  return createPortal(
    <Modal
      title="模型设置"
      small
      extra="ly-settings-model"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button
            type="button"
            className="text-btn"
            disabled={busy || (!context && !output)}
            onClick={() => {
              changeContext('')
              changeOutput('')
              fail('')
            }}
          >
            恢复自动
          </button>
          <div className="ly-limit-buttons">
            <button type="button" className="btn" disabled={busy} onClick={close}>
              取消
            </button>
            <button className="btn primary" form="ly-save-model" type="submit" disabled={busy}>
              {busy && <Spinner />}保存
            </button>
          </div>
        </>
      }
    >
      <form
        id="ly-save-model"
        className="ly-limit-form"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          void apply()
        }}
      >
        <div className="ly-limit-source">
          <strong>{route.model}</strong>
          <small>{site}</small>
        </div>
        <label>
          显示名称
          <input
            className="input"
            maxLength={120}
            disabled={busy}
            value={name}
            spellCheck={false}
            onChange={(e) => {
              rename(e.target.value)
              fail('')
            }}
          />
        </label>
        <div>
          <label>
            上下文预算（字符）
            <input
              className="input"
              type="text"
              inputMode="numeric"
              value={context}
              placeholder="自动 · 96,000"
              maxLength={14}
              disabled={busy}
              onChange={(e) => {
                changeContext(e.target.value)
                fail('')
              }}
            />
          </label>
          <p>包括提问、历史、材料及工具说明，按字符估算。</p>
        </div>
        <div>
          <label>
            每次输出上限（Token）
            <input
              className="input"
              type="text"
              inputMode="numeric"
              value={output}
              placeholder={isDeepSeek ? '自动 · 执行 128K，普通回复 64K' : '自动 · 按任务分配'}
              maxLength={14}
              disabled={busy}
              onChange={(e) => {
                changeOutput(e.target.value)
                fail('')
              }}
            />
          </label>
          {isDeepSeek && (
            <div className="ly-output-sizes" role="group" aria-label="快速设置输出上限">
              {[0, deepSeekOutput.reply, deepSeekOutput.execute, 262144, deepSeekOutput.maximum].map(
                (size) => (
                  <button
                    key={size}
                    type="button"
                    disabled={busy}
                    aria-pressed={
                      size ? Number(output.normalize('NFKC').replaceAll(',', '')) === size : !output.trim()
                    }
                    title={size ? size.toLocaleString('zh-CN') + ' Token' : '按任务分配'}
                    onClick={() => {
                      changeOutput(size ? String(size) : '')
                      fail('')
                    }}
                  >
                    {size ? size / 1024 + 'K' : '自动'}
                  </button>
                ),
              )}
            </div>
          )}
          {suggestion && Number(output.replaceAll(',', '')) !== suggestion && (
            <button
              type="button"
              className="text-btn ly-limit-fill"
              disabled={busy}
              onClick={() => {
                changeOutput(String(suggestion))
                fail('')
              }}
            >
              填入服务返回的上限 {suggestion.toLocaleString('zh-CN')}
            </button>
          )}
          <p>
            {isDeepSeek
              ? '思考和生成内容共用上限。自动模式下，执行任务或最高思考用 128K，其他请求用 64K。按实际用量计费。'
              : '一次任务可能请求多次。调高上限可能增加用量。'}
          </p>
        </div>
        {errorCaption(error)}
        <p className="ly-limit-scope">下次提问生效，已排队的消息不变。</p>
      </form>
    </Modal>,
    document.body,
  )
}
