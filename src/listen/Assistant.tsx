import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Headphones, Send, Square } from 'lucide-react'
import { data, scope, show, useData, safeError, toast } from '../core/app'
import { bindingProblem, engine, getBinding, useAccount } from '../core/models'
import { routeOption } from '../plans/actors'
import { Field, Modal, Spinner, Toggle, errorCaption } from '../ui/primitives'
import { markers } from './CueForm'
import {
  adopt,
  directions,
  draftGroups,
  modelInput,
  readNotes,
  reviewInstruction,
  type Notes,
  type MarkChoice,
  type Style,
  type Hint,
} from './review'
import { duration } from './edit'
import type { Cue, Transcript } from './exports/model'
import { flush, useSession } from './session'
import './assistant.css'

type Props = {
  record: Transcript
  rows: Cue[]
  play?: (cue: Cue) => void
  close: () => void
  done: (next: Transcript) => void
}
type Batch = Notes & { model: string; tokens?: number; request: string }
const styles: Style[] = ['meeting', 'punctuation', 'labels']
const hasMark = (entry: Hint) => !!(entry.mark || entry.owner || entry.due)
const options = ['句读和标记', '只补标点', '只找会议事项']
export default function Assistant({ record, rows, play, close, done }: Props) {
  const [checked, include] = useState(false)
  const [mode, style] = useState<Style>('meeting')
  const [pages, mark] = useState<Map<number, Batch>>(() => new Map())
  const [index, page] = useState(0)
  const [selected, choose] = useState(new Map<string, MarkChoice>())
  const [issue, fail] = useState('')
  const [busy, wait] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const [owner] = useState(scope)
  const all = useData((s) => s.bindings)
  const [source, point] = useState(() => data().activeBinding || all[0]?.id || '')
  const account = useAccount((s) => s.snapshot)
  const binding = all.find((it) => it.id === source)
  const problem = binding ? bindingProblem(binding, account) : '请先选择模型方案。'
  const { groups, skipped } = useMemo(() => draftGroups(rows, checked), [rows, checked])
  const part = groups[index]
  const result = pages.get(index)
  const hints = Array.from(pages.values()).flatMap((r) => r.items)
  const applied = hints.filter((h) => {
    const choice = selected.get(h.id)
    return choice && ((choice.body && h.text) || (choice.tag && hasMark(h)))
  })
  const elsewhere = applied.filter((a) => !result?.items.includes(a)).length
  const move = (n: number) => {
    page(n)
    fail('')
  }
  const check = (id: string, key: keyof MarkChoice, active: boolean) =>
    choose((old) => {
      const values = new Map(old)
      values.set(id, { ...old.get(id), [key]: active })
      return values
    })
  const apply = () => {
    if (!applied.length || busy) return
    try {
      if (record !== useSession.getState().record) throw Error('文字稿已更改，请关闭后重新核对。')
      done(adopt(record, applied, selected))
      close()
      toast('已更新 ' + applied.length + ' 段。请回听并核实标记、期限和人名。')
    } catch (e) {
      fail(safeError(e))
    }
  }
  const submit = async () => {
    if (!binding || problem || busy || !part || result) return
    fail('')
    wait(true)
    const control = new AbortController()
    controller.current = control
    try {
      await flush()
      if (scope() !== owner || record !== useSession.getState().record)
        throw Error('当前账号或文字稿已切换。')
      const route = getBinding(binding.id)
      if (!route || JSON.stringify(route.route) !== JSON.stringify(binding.route))
        throw Error('模型方案有变，请重新核对。')
      const request = modelInput(part, mode)
      const reply = await engine.run(
        {
          route: binding.route,
          mode: 'chat',
          web: 'off',
          thinking: data().thinking,
          instructions: reviewInstruction,
          messages: [{ role: 'user', content: request }],
          maxRounds: 1,
          maxToolCalls: 0,
        },
        { signal: control.signal, tools: [] },
      )
      if (control.signal.aborted || scope() !== owner) return
      if (reply.status !== 'completed') throw Error(reply.error || '建议没有完整生成。')
      const notes = readNotes(reply.text, part, mode)
      mark((old) =>
        new Map(old).set(index, {
          ...notes,
          model: routeOption(binding, account),
          request: directions[mode],
          tokens: reply.rounds.some((row) => row.usage) ? reply.usage.total : undefined,
        }),
      )
    } catch (e) {
      if (scope() === owner)
        fail(control.signal.aborted ? '已停止。本组未更改，已处理的请求可能产生费用。' : safeError(e))
    } finally {
      controller.current = null
      wait(false)
    }
  }
  useEffect(() => {
    const cancel = () => controller.current?.abort()
    window.addEventListener('lingyuan:scope-leave', cancel)
    return () => {
      window.removeEventListener('lingyuan:scope-leave', cancel)
      cancel()
    }
  }, [])
  const exit = () => {
    if (busy) controller.current?.abort()
    else close()
  }
  const preferred = () => {
    close()
    show({ activeDialog: account?.profile || all.length ? 'route' : 'login' })
  }
  return (
    <Modal
      title="智能校对"
      extra="lya-form lya-review"
      wide
      close={exit}
      hint="模型只读本组文字和编号，无法听到原音。不会附上录音、标题、发言人字段、备注、历史任务和其他资料。"
      foot={
        <>
          {busy ? (
            <button className="btn" onClick={() => controller.current?.abort()}>
              <Square size={14} />
              停止
            </button>
          ) : (
            <button className="btn" onClick={close}>
              关闭
            </button>
          )}
          {part &&
            !result &&
            (!binding || problem ? (
              <button className="btn" onClick={preferred}>
                选择模型
              </button>
            ) : (
              <button className="btn primary" disabled={busy} onClick={() => void submit()}>
                {busy ? <Spinner /> : <Send size={15} />}发送本组
              </button>
            ))}
          {(result || !!applied.length) && (
            <button className="btn primary" disabled={!applied.length || busy} onClick={apply}>
              <Check size={15} />
              采用 {applied.length} 段
            </button>
          )}
        </>
      }
    >
      <div className="lya-ai-controls">
        <div className="lya-tags">
          {styles.map((v, i) => (
            <button
              key={v}
              aria-pressed={mode === v}
              disabled={busy || !!pages.size}
              onClick={() => style(v)}
            >
              {options[i]}
            </button>
          ))}
        </div>
        {!pages.size && (
          <div className="row">
            <small>包含已核对片段</small>
            <Toggle
              label="提交时包含已核对片段"
              disabled={busy}
              value={checked}
              onChange={(v) => {
                include(v)
                move(0)
              }}
            />
          </div>
        )}
      </div>
      {part && (
        <header className="lya-ai-pages">
          <button className="text-btn" disabled={busy || index === 0} onClick={() => move(index - 1)}>
            <ArrowLeft size={15} />
            上一组
          </button>
          <select
            aria-label="核对组"
            className="input"
            disabled={busy}
            value={index}
            onChange={(e) => move(Number(e.target.value))}
          >
            {groups.map((g, i) => (
              <option key={i} value={i}>
                第 {i + 1} / {groups.length} 组 · {g.rows.length} 段{pages.has(i) ? ' · 已返回' : ''}
              </option>
            ))}
          </select>
          <button
            className="text-btn"
            disabled={busy || index >= groups.length - 1}
            onClick={() => move(index + 1)}
          >
            下一组
            <ArrowRight size={15} />
          </button>
        </header>
      )}
      {!part && (
        <p className="lya-ai-tip">
          没有符合本次选择的片段。可以调整筛选条件、勾选包含已核对片段，或把过长的段落先拆开。
        </p>
      )}
      {!result && part && (
        <>
          <Field label="本次方案" hint="点击发送只请求一组。按所选方案计费，本机转写与编辑不调用模型。">
            <select
              aria-label="本次校对模型"
              value={binding?.id || ''}
              disabled={busy}
              onChange={(e) => point(e.target.value)}
            >
              {!binding && <option value="">请选择</option>}
              {all.map((s) => (
                <option key={s.id} value={s.id}>
                  {routeOption(s, account)}
                </option>
              ))}
            </select>
          </Field>
          {problem && <p className="lya-ai-tip">{problem}</p>}
          <p className="lya-ai-tip">
            {directions[mode]} 已选范围共 {rows.length} 段，本组 {part.size}{' '}
            字符。正文中可能包含人名和敏感信息，请先核对实际内容。
          </p>
          <section aria-label="本组将发送的文字" className="lya-ai-data">
            {part.rows.map(({ n, cue }) => (
              <div key={cue.id}>
                <small>{n}</small>
                <p>{cue.text}</p>
              </div>
            ))}
          </section>
        </>
      )}
      {(!!skipped.tooLong || !!skipped.verified) && (
        <small>
          已跳过 {skipped.verified} 段已核内容和 {skipped.tooLong} 段超过 3,600 字符的文字。
        </small>
      )}
      {result && (
        <>
          <div className="lya-ai-tip">
            <b>{result.model}</b>　
            {result.tokens === undefined ? '未返回用量' : result.tokens.toLocaleString() + ' tokens'}
            <p>{result.request} 只显示能回到原句的建议。已有标记会保留，人物身份和任务归属请手动核对。</p>
          </div>
          {result.notices.map((v, i) => (
            <p key={i} className="footnote">
              {v}
            </p>
          ))}
          {result.items.length ? (
            <div className="row spread wrap lya-ai-next">
              <b>本组 {result.items.length} 段有建议</b>
              <button
                className="text-btn"
                onClick={() => {
                  const ids = result.items.map((v) => v.id)
                  choose((old) => new Map([...old].filter(([key]) => !ids.includes(key))))
                }}
              >
                清空本组选择
              </button>
            </div>
          ) : (
            <p className="footnote">本组没有可采用的改动。</p>
          )}
          {result.items.map((h) => {
            const cue = part.rows.find((r) => r.cue.id === h.id)!.cue
            const choice = selected.get(h.id)
            return (
              <article className="lya-proposal" key={h.id}>
                <header>
                  <b>
                    第 {h.n} 段 · {duration(cue.start)}
                  </b>
                  {play && (
                    <button className="text-btn" onClick={() => play(cue)}>
                      <Headphones size={14} />
                      回听
                    </button>
                  )}
                </header>
                <p>{cue.text}</p>
                {h.text && (
                  <label>
                    <input
                      type="checkbox"
                      aria-label={'采用第 ' + h.n + ' 段标点'}
                      checked={!!choice?.body}
                      onChange={(e) => check(h.id, 'body', e.target.checked)}
                    />
                    <span>
                      <b>断句建议</b>
                      <span>{h.text}</span>
                    </span>
                  </label>
                )}
                {hasMark(h) && (
                  <label>
                    <input
                      type="checkbox"
                      aria-label={'采用第 ' + h.n + ' 段标记'}
                      checked={!!choice?.tag}
                      onChange={(e) => check(h.id, 'tag', e.target.checked)}
                    />
                    <span>
                      <b>{markers[h.mark || 'action']}</b>
                      {(h.owner || h.due) && (
                        <span>
                          {[h.owner && '负责人 ' + h.owner, h.due && '期限 ' + h.due]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                      <small>对应原句　{h.quote}</small>
                    </span>
                  </label>
                )}
                {h.warnings.map((w) => (
                  <small key={w}>{w}</small>
                ))}
              </article>
            )
          })}
        </>
      )}
      {!!elsewhere && <p className="lya-ai-tip">其他组已有 {elsewhere} 段勾选，点采用时会一起应用。</p>}
      {!!pages.size && <small>未采用的建议仅保留在本次窗口中，关闭后不保存。</small>}
      {errorCaption(issue)}
    </Modal>
  )
}
