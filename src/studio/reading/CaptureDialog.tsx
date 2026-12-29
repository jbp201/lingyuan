import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, LoaderCircle, Minus, Plus, TextSelect } from 'lucide-react'
import { Button, Dialog, Tabs } from '../shared'
import { blank, defaultLayer, excerpt, textOf } from './capture'
import { useRoom, type NoteSeed } from './context'
import { check, stampOf } from './documents'
import { editClip, maxText, roles, type Layer, type Role } from './model'
import { offsets } from '../pdf/anchors'
import { ImageView, selectedText, TextView, type Span } from './PageView'
import { usePage } from './usePage'
import { useTask } from './useTask'

export function CaptureDialog({ from }: { from: NoteSeed }) {
  const { study, readers, store, status, show } = useRoom()
  const { existing, queue } = from
  const more = !!queue && queue.index + 1 < queue.ids.length
  const file = study.files.find((f) => f.id === from.file)
  const { reader, page, error } = usePage(readers, file?.missing ? '' : (file?.id ?? ''), from.page)
  const [mode, view] = useState<'image' | 'text'>(
    from.span || existing?.quote || existing?.region ? 'image' : 'text',
  )
  const [zoom, magnify] = useState(1)
  const [version, choose] = useState<Layer | undefined>(from.layer ?? existing?.quote?.layer)
  const [raw, type] = useState(from.span?.text ?? existing?.quote?.text ?? '')
  const [location, locate] = useState(from.span?.at ?? existing?.quote?.at ?? -1)
  const [personal, write] = useState(existing?.note ?? '')
  const [printed, print] = useState(existing?.printed ?? '')
  const [topic, group] = useState(existing?.topic ?? study.topic)
  const [role, classify] = useState<Role>(existing?.role ?? 'unassigned')
  const [confirmed, approve] = useState<string | false>()
  const [chosen, pick] = useState<Span>()
  const [pageProof, stamp] = useState<{ text: string; digest: string }>()
  const [dirty, touched] = useState(false)
  const [discard, ask] = useState<'close' | 'next'>()
  const panel = useRef<HTMLDivElement>(null)
  const task = useTask()
  const layer = page ? (version && textOf(page, version) ? version : defaultLayer(page)) : 'pdf'
  const text = page ? textOf(page, layer) : ''
  const pageStamp = pageProof?.text === text ? pageProof.digest : ''
  const quote = raw.trim()
  const places = useMemo(() => offsets(text, quote), [text, quote])
  const at = places.length === 1 ? places[0] : places.includes(location) ? location : -1
  const index = places.indexOf(at)
  const focus = at < 0 ? undefined : { text: quote, at }
  const sameFile = existing?.stamp === reader?.stamp
  const samePage =
    !!pageStamp && sameFile && existing?.quote?.layer === layer && existing.quote.pageStamp === pageStamp
  const approval =
    pageStamp && at >= 0 ? JSON.stringify([reader?.stamp, pageStamp, layer, at, quote, printed]) : ''
  const reviewed =
    confirmed === undefined
      ? samePage &&
        !!existing?.quote?.checked &&
        existing.quote.at === at &&
        existing.quote.text === quote &&
        existing.printed === printed
      : !!approval && approval === confirmed
  const replaced = !!existing && !!reader && !sameFile
  const unavailable = !file || !!file.missing || !!error || replaced
  const ready = unavailable
    ? !!existing && !!(personal.trim() || existing.quote || existing.unplaced || existing.region)
    : !!reader &&
      !!page &&
      (!quote
        ? !!(personal.trim() || existing?.unplaced || existing?.region)
        : !!pageStamp && at >= 0 && quote.length <= maxText)
  const awaiting = !unavailable && (!page || !reader)
  useEffect(() => {
    let live = true
    stamp(undefined)
    if (text)
      void stampOf(text)
        .then((digest) => {
          if (live) stamp({ text, digest })
        })
        .catch(() => {
          if (live) task.fail('暂时无法检查页面文字。')
        })
    return () => {
      live = false
    }
  }, [text, layer])
  useEffect(() => {
    pick(undefined)
    if (!text || !page) return
    const read = () => {
      if (!panel.current || (mode === 'image' && layer !== 'pdf')) return
      const span = selectedText(panel.current, text)
      if (span) pick(span)
    }
    document.addEventListener('selectionchange', read)
    return () => document.removeEventListener('selectionchange', read)
  }, [text, layer, page, mode])
  function change(value: string, start = -1) {
    type(value)
    locate(start)
    approve(false)
    touched(true)
    pick(undefined)
  }
  const close = () => {
    if (task.busy) return
    if (dirty) ask(discard ? undefined : 'close')
    else show()
  }
  function advance() {
    if (queue && more) {
      const index = queue.index + 1
      const next = store.read().study?.clips.find((c) => c.id === queue.ids[index])
      if (next) {
        show({
          kind: 'capture',
          from: { file: next.file, page: next.page, existing: next, queue: { ...queue, index } },
        })
        return
      }
    }
    show()
  }
  function save() {
    if (!ready || task.busy || discard) return
    void task.run('保存笔记', async (signal) => {
      const fields = { note: personal.trim(), topic, role }
      if (unavailable && existing) {
        store.update((s) => editClip(s, { ...existing, ...fields }))
      } else if (page && reader) {
        const captured = quote ? await excerpt(page, layer, at, quote, reviewed) : undefined
        check(signal)
        const item = {
          ...(existing ?? blank(reader, from.page, topic)),
          ...fields,
          printed: printed.trim(),
          stamp: reader.stamp,
          title: reader.title,
          quote: captured,
          region: sameFile ? existing?.region : undefined,
          unplaced: captured ? undefined : existing?.unplaced,
        }
        store.update((s) => editClip(s, item))
      }
      try {
        await store.flush()
      } catch {
        if (!signal.aborted) {
          status('笔记保留在当前窗口，请先处理保存提示。')
          show()
        }
        return
      }
      check(signal)
      status('已保存研读笔记')
      advance()
    })
  }

  return (
    <Dialog
      title={`${existing ? '核对笔记' : '摘录与观点'}${queue ? ' ' + (queue.index + 1) + ' / ' + queue.ids.length : ''} · PDF 第 ${from.page} 页`}
      wide
      onClose={close}
      footer={
        <>
          {task.error && (
            <p role="alert" className="lyrd-issue">
              {task.error}
            </p>
          )}
          {discard ? (
            <>
              <p className="lyrd-issue">尚未保存本次修改。</p>
              <Button onClick={() => ask(undefined)}>继续编辑</Button>
              <Button tone="danger" onClick={() => (discard === 'next' ? advance() : show())}>
                {discard === 'next' ? '放弃并跳过' : '放弃修改'}
              </Button>
            </>
          ) : (
            <>
              <Button disabled={task.busy} onClick={close}>
                {queue ? '结束' : '取消'}
              </Button>
              {more && (
                <Button disabled={task.busy} onClick={() => (dirty ? ask('next') : advance())}>
                  跳过本条
                </Button>
              )}
              <Button tone="primary" icon={Check} disabled={!ready || task.busy} onClick={save}>
                {more ? '保存并继续' : '保存笔记'}
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="lyrd-form lyx-stack" inert={task.busy || !!discard}>
        <strong>{replaced ? existing?.title : (reader?.title ?? file?.title ?? existing?.title)}</strong>
        {awaiting && (
          <p className="lyrd-progress">
            <LoaderCircle size={17} className="lyx-spin" />
            正在定位原页
          </p>
        )}
        {unavailable && (
          <p className="lyrd-warning">
            {replaced
              ? 'PDF 文件与摘录时不同，已保留旧位置。请在笔记中回查并找回原件。'
              : error || '原件已移出工作集。'}{' '}
            {existing && '本次只能编辑个人记录，不能核实引文。'}
          </p>
        )}
        {!unavailable && reader && page && (
          <>
            <div className="lyx-line lyrd-wrap">
              <Tabs
                value={mode}
                label="核对方式"
                onChange={view}
                options={[
                  ['image', '原页'],
                  ['text', '文字'],
                ]}
              />
              {mode === 'image' ? (
                <div className="lyx-inline">
                  <Button
                    icon={Minus}
                    label="缩小原页"
                    disabled={zoom <= 1}
                    onClick={() => magnify(zoom - 0.5)}
                  />
                  <small>{zoom * 100}%</small>
                  <Button
                    icon={Plus}
                    label="放大原页"
                    disabled={zoom >= 3}
                    onClick={() => magnify(zoom + 0.5)}
                  />
                </div>
              ) : page.ocr && page.original ? (
                <Tabs
                  value={layer}
                  label="选择文字来源"
                  options={[
                    ['pdf', '文字层'],
                    ['ocr', '已有识别'],
                  ]}
                  onChange={(v: Layer) => {
                    choose(v)
                    approve(false)
                    locate(-1)
                    touched(true)
                  }}
                />
              ) : null}
            </div>
            <div className="lyrd-proof" ref={panel}>
              {mode === 'image' ? (
                <ImageView
                  reader={reader}
                  page={page}
                  zoom={zoom}
                  focus={layer === 'pdf' ? focus : undefined}
                  region={sameFile ? existing?.region : undefined}
                />
              ) : text ? (
                <TextView body={text} focus={focus} />
              ) : (
                <p className="lyrd-empty">本页没有可定位的文字，可先记录个人观点。</p>
              )}
            </div>
            {layer === 'ocr' && (
              <p className="lyrd-warning">
                正在使用已有的 OCR 文字，无法在图像上精确标亮。请逐字对照原页，尤其留意数字、符号和表格。
              </p>
            )}
            {chosen && (
              <div>
                <Button
                  tone="soft"
                  icon={TextSelect}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => change(chosen.text, chosen.at)}
                >
                  使用选中的 {chosen.text.length} 字
                </Button>
              </div>
            )}
            {existing?.quote && pageStamp && !samePage && (
              <p className="lyrd-warning">
                文件或文字层与上次保存时不同。旧的核对标记已失效，请重新对照后再保存。
              </p>
            )}
            {existing?.unplaced && (
              <div className="lyrd-warning">
                <strong>旧摘录未能唯一定位，暂不作为原句</strong>
                <p>{existing.unplaced}</p>
                <Button onClick={() => change(existing.unplaced!)}>在本页尝试定位</Button>
              </div>
            )}
            <label className="lyx-field">
              原文摘录 · 可留空
              <textarea
                aria-label="原文摘录"
                rows={3}
                value={raw}
                spellCheck={false}
                placeholder="在上方选择原文，或填写本页可连续定位的原句"
                onChange={(e) => change(e.target.value)}
              />
            </label>
            {quote && (!places.length || quote.length > maxText) ? (
              <p className="lyrd-issue" role="alert">
                {quote.length > maxText
                  ? `每条摘录最多 ${maxText} 个字符。`
                  : '本页找不到完全一致的连续文字。请核对换行和标点，或清空摘录并在下方记录自己的观点。'}
              </p>
            ) : places.length > 1 ? (
              <div className="lyx-line lyrd-wrap">
                <span className="lyrd-warning">
                  {index < 0
                    ? `同句出现 ${places.length} 次，请指定位置。`
                    : `第 ${index + 1} 处 / ${places.length} 处`}
                </span>
                <div className="lyx-inline">
                  <Button
                    label="上一处"
                    disabled={index <= 0}
                    icon={ChevronLeft}
                    onClick={() => change(quote, places[index - 1])}
                  />
                  <Button
                    disabled={index + 1 >= places.length}
                    icon={ChevronRight}
                    onClick={() => change(quote, places[index + 1])}
                  >
                    {index < 0 ? '定位首处' : '下一处'}
                  </Button>
                </div>
              </div>
            ) : (
              !!quote && (
                <small>
                  已定位到{layer === 'ocr' ? '识别文字' : '本页文字层'}，从第 {at + 1} 个字符开始。
                </small>
              )
            )}
            <label className="lyx-field">
              印刷页码（可选）
              <input
                aria-label="印刷页码"
                value={printed}
                maxLength={36}
                placeholder="封面、前言可能使页序不同"
                onChange={(e) => {
                  print(e.target.value)
                  approve(false)
                  touched(true)
                }}
              />
            </label>
            {quote && (
              <label className="lyx-check">
                <input
                  type="checkbox"
                  checked={reviewed}
                  disabled={at < 0 || !pageStamp}
                  onChange={(e) => {
                    approve(e.target.checked ? approval : false)
                    touched(true)
                  }}
                />
                我已对照原页核对这段原文及位置
              </label>
            )}
          </>
        )}
        {unavailable && existing && (
          <p className="lyrd-extract">{existing.quote?.text || existing.unplaced}</p>
        )}
        <div className="lyrd-fields">
          <label className="lyx-field">
            所属主题
            <select
              value={topic}
              onChange={(e) => {
                group(e.target.value)
                touched(true)
              }}
            >
              {study.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
          <label className="lyx-field">
            写作用途
            <select
              value={role}
              onChange={(e) => {
                classify(e.target.value as Role)
                touched(true)
              }}
            >
              {Object.entries(roles).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="lyx-field">
          我的观点
          <textarea
            aria-label="我的观点"
            rows={4}
            maxLength={maxText}
            value={personal}
            onChange={(e) => {
              write(e.target.value)
              touched(true)
            }}
            placeholder="写下理解、反例或下一步问题。这里的内容始终属于个人记录。"
          />
        </label>
        <p className="lyx-muted">
          保存在当前工作集，不改变 PDF 或原有批注。{!file?.record && '需要正式引文时，请在阅读窗核对题录。'}
        </p>
      </div>
    </Dialog>
  )
}
