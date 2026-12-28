import { useMemo, useRef, useState } from 'react'
import { diffChars } from 'diff'
import { ArrowDownUp, Check, FileUp, History, LoaderCircle, Plus, Trash2 } from 'lucide-react'
import { fileContent, readLocalFile } from '../../ingest'
import { errorText, uid, type Paper, type ReviewThread } from '../../model'
import { Button, Empty, Tabs } from '../../shared'
import { applyChanges, compareText, type Change } from './compare'
import { locateQuote, maxThreads, reviewOf, saveVersion } from './notes'
import type { ReviewActions } from './ThreadList'

interface Comparison {
  base: string
  name: string
  changes: Change[]
  file?: Paper
}
function Diff({ change }: { change: Change }) {
  const chunks = useMemo(
    () => diffChars(change.before, change.after, { timeout: 60, maxEditLength: 800 }),
    [change],
  )
  return (
    <div className="lyx-diff">
      <section>
        <small>当前文字</small>
        <p>
          {!change.before ? (
            '〔插入点〕'
          ) : chunks ? (
            chunks.map((part, i) =>
              part.added ? null : part.removed ? <del key={i}>{part.value}</del> : part.value,
            )
          ) : (
            <del>{change.before}</del>
          )}
        </p>
      </section>
      <section>
        <small>采用后</small>
        <p>
          {!change.after ? (
            '〔删除此处〕'
          ) : chunks ? (
            chunks.map((part, i) =>
              part.removed ? null : part.added ? <ins key={i}>{part.value}</ins> : part.value,
            )
          ) : (
            <ins>{change.after}</ins>
          )}
        </p>
      </section>
    </div>
  )
}
function identify(thread: ReviewThread) {
  return JSON.stringify([thread.original, thread.author, thread.created, thread.message, thread.suggestion])
}
function mergeThreads(paper: Paper, imported: Paper) {
  const review = reviewOf(paper)
  const known = new Set(review.threads.map(identify))
  const incoming: ReviewThread[] = []
  for (const thread of reviewOf(imported).threads) {
    const key = identify(thread)
    if (known.has(key)) continue
    known.add(key)
    const a = thread.anchor
    const anchor = paper.text === imported.text ? a : locateQuote(paper.text, a.quote, a.before, a.after)
    incoming.push({ ...thread, id: uid(), anchor })
  }
  if (!incoming.length) throw new Error('当前文稿已有这些批注。')
  if (review.threads.length + incoming.length > maxThreads) throw new Error('批注数量过多，请按章节导入。')
  return { ...paper, review: { ...review, threads: [...incoming, ...review.threads] } }
}

export function Versions({
  paper,
  apply,
  openComments,
}: Pick<ReviewActions, 'paper' | 'apply'> & { openComments: () => void }) {
  const review = reviewOf(paper)
  const [name, title] = useState('')
  const [mode, source] = useState<'history' | 'file' | 'paste'>('history')
  const [paste, type] = useState('')
  const [error, fail] = useState('')
  const [confirm, ask] = useState('')
  const [pending, wait] = useState(false)
  const [comparison, compare] = useState<Comparison>()
  const [selected, select] = useState(new Set<number>())
  const [limit, more] = useState(35)
  const input = useRef<HTMLInputElement>(null)
  const reset = () => {
    compare(undefined)
    fail('')
    select(new Set())
    more(35)
  }
  const compareTo = (label: string, text: string, file?: Paper) => {
    reset()
    try {
      compare({ base: paper.text, name: label, file, changes: compareText(paper.text, text) })
    } catch (e) {
      fail(errorText(e))
    }
  }
  const load = async (file?: File) => {
    if (!file) return
    wait(true)
    fail('')
    try {
      if (!/\.(?:docx|txt|md|markdown)$/i.test(file.name))
        throw new Error('请选择 DOCX、Markdown 或 TXT 文件。')
      const result = await fileContent(await readLocalFile(file))
      if (result.kind !== 'document') throw new Error('文件需要是文稿。')
      compareTo(file.name, result.text, result)
    } catch (e) {
      fail(errorText(e))
    } finally {
      wait(false)
    }
  }
  const adopt = () => {
    if (!comparison) return
    const edits = comparison.changes.filter((_, i) => selected.has(i))
    if (
      apply(
        () => applyChanges(paper, comparison.base, edits, comparison.file),
        '已应用 ' + edits.length + ' 处修订。修改前正文可在版本列表中找到。',
      )
    ) {
      reset()
      source('history')
    }
  }
  const count = comparison?.changes.length || 0
  const file = comparison?.file
  return (
    <section className="lyx-stack">
      {error && (
        <p className="lyx-error" role="alert">
          {error}
        </p>
      )}
      {comparison ? (
        <div className="lyx-stack">
          <div className="lyx-line">
            <strong className="lyx-flex lyx-truncate">{comparison.name}</strong>
            <Button tone="outline" onClick={reset}>
              更换对照稿
            </Button>
          </div>
          {file?.review && !!file.review.threads.length && (
            <section className="lyx-review-quote">
              <p>
                对照文件含 {file.review.threads.length} 条 Word
                批注或修订。文字对照使用修订前的版本，导入建议后可逐条决定是否采纳。
              </p>
              <Button
                tone="soft"
                onClick={() => {
                  if (apply(() => mergeThreads(paper, file), '已合入审阅意见，请核对对应位置。')) {
                    reset()
                    openComments()
                  }
                }}
              >
                合入批注与修订建议
              </Button>
            </section>
          )}
          <p className="lyx-muted">
            仅修改勾选的正文片段，保留本稿排版和文献库。导入文件中的复杂格式可能已转换，图片、公式和引文请结合原件复核。
          </p>
          {count === 0 ? (
            <Empty icon={Check} title="正文内容一致" />
          ) : (
            <>
              <div className="lyx-wrap lyx-diff-tools">
                <span className="lyx-muted lyx-flex">
                  已选 {selected.size} / {count}
                </span>
                <Button
                  onClick={() =>
                    select(
                      selected.size === count ? new Set() : new Set(comparison.changes.map((_, i) => i)),
                    )
                  }
                >
                  {selected.size === count ? '清空' : '全选'}
                </Button>
                <Button tone="primary" disabled={!selected.size} onClick={adopt}>
                  应用勾选修订
                </Button>
              </div>
              {comparison.changes.slice(0, limit).map((change, i) => (
                <label className="lyx-change-item" key={i} data-active={selected.has(i)}>
                  <span className="lyx-inline">
                    <input
                      type="checkbox"
                      checked={selected.has(i)}
                      onChange={() => {
                        const next = new Set(selected)
                        if (next.has(i)) next.delete(i)
                        else next.add(i)
                        select(next)
                      }}
                    />
                    第 {change.line} 行 · {change.before ? (change.after ? '替换' : '删除') : '插入'}
                  </span>
                  <Diff change={change} />
                </label>
              ))}
              {count > limit && <Button onClick={() => more((n) => n + 35)}>显示后续修订</Button>}
            </>
          )}
        </div>
      ) : (
        <>
          <div className="lyx-wrap">
            <input
              className="lyx-flex"
              value={name}
              aria-label="版本名称"
              maxLength={80}
              onChange={(e) => title(e.target.value)}
              placeholder="版本名，例如，送审初稿"
            />
            <Button
              tone="primary"
              icon={Plus}
              onClick={() => {
                if (
                  apply(
                    () => saveVersion(paper, name || '第 ' + (review.versions.length + 1) + ' 稿'),
                    '已保存当前正文版本。',
                  )
                ) {
                  title('')
                  source('history')
                }
              }}
            >
              保存版本
            </Button>
          </div>
          <p className="lyx-muted">
            版本只记录正文，批注和回复独立保留。可将当前版本与旧稿、返回的 Word 或粘贴内容逐项对照。
          </p>
          <Tabs
            label="对照稿来源"
            value={mode}
            onChange={(v) => {
              source(v)
              fail('')
            }}
            options={[
              ['history', '历史版本'],
              ['file', '本机文件'],
              ['paste', '粘贴对照稿'],
            ]}
          />
          {mode === 'history' ? (
            <>
              {!review.versions.length && (
                <Empty icon={History} title="暂无版本">
                  <p>先保存当前正文，或选择本机文件与现稿比较。</p>
                </Empty>
              )}
              {review.versions.map((item, i) => (
                <section className="lyx-version" key={item.id}>
                  <div className="lyx-line">
                    <div className="lyx-flex">
                      <strong>{item.name}</strong>
                      <p className="lyx-muted">
                        {new Date(item.created).toLocaleString('zh-CN')} · {item.text.length} 字符
                      </p>
                    </div>
                    <Button icon={ArrowDownUp} onClick={() => compareTo(item.name, item.text)}>
                      对照
                    </Button>
                    <Button icon={Trash2} label={'删除版本 ' + (i + 1)} onClick={() => ask(item.id)} />
                  </div>
                  {confirm === item.id && (
                    <div className="lyx-wrap">
                      <span className="lyx-muted">删除此版本会保留当前正文和全部批注。</span>
                      <Button onClick={() => ask('')}>取消</Button>
                      <Button
                        tone="danger"
                        onClick={() => {
                          apply(() => ({
                            ...paper,
                            review: {
                              ...review,
                              versions: review.versions.filter((v) => v.id !== item.id),
                            },
                          }))
                          ask('')
                        }}
                      >
                        确认移除版本
                      </Button>
                    </div>
                  )}
                </section>
              ))}
            </>
          ) : mode === 'file' ? (
            <>
              <input
                type="file"
                ref={input}
                hidden
                accept=".docx,.md,.markdown,.txt"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  void load(file)
                }}
              />
              <Button
                icon={pending ? LoaderCircle : FileUp}
                tone="outline"
                disabled={pending}
                onClick={() => input.current?.click()}
              >
                {pending ? '正在读取对照稿' : '选择 Word、Markdown 或纯文本'}
              </Button>
              <p className="lyx-muted">文稿只在本机读取。带审阅痕迹的 Word 可单独合入批注与修订意见。</p>
            </>
          ) : (
            <>
              <label className="lyx-field">
                粘贴完整的对照正文
                <textarea
                  rows={7}
                  placeholder="请只粘贴用来比较的稿件，未选中的差异不会写入现稿。"
                  value={paste}
                  onChange={(e) => type(e.target.value)}
                />
              </label>
              <Button
                icon={ArrowDownUp}
                tone="soft"
                disabled={!paste.trim()}
                onClick={() => compareTo('粘贴的对照稿', paste)}
              >
                比较差异
              </Button>
            </>
          )}
        </>
      )}
    </section>
  )
}
