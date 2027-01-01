import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, Check, Copy, FileText, RotateCcw, Scissors, Search, ShieldCheck } from 'lucide-react'
import { copyText } from '../core/clipboard'
import { data, go, id, openStudio, safeError, scope, short, threadById, ui, update } from '../core/app'
import type { Attachment, Note } from '../core/types'
import { formatBytes } from '../shared/lan'
import { errorCaption, IconButton, Modal, Row, Toggle } from './primitives'
import { ReadButton } from '../text-reader'
import { supportsSegments } from '../materials/segment-mode'

export type QuoteRange = {
  file: Attachment
  changed: boolean
  busy: boolean
  replace: (next: Attachment) => void
  pending: (value: boolean) => void
}
type Props = {
  file: Attachment
  quote?: {
    source: string
    remote?: string
    inline: (value: Attachment) => void
    range?: (control: QuoteRange) => ReactNode
    check?: (view: Attachment, value: Attachment, inline: boolean) => Promise<Attachment>
  }
  snapshot?: boolean
  imageReview?: () => void
  close: () => void
  change?: (value: Attachment) => void
  position?: number
  lengths?: number[]
}
const range = { left: 0, right: 0 }
// Textarea selection offsets and the DOM value use LF even when the
// original file or delimited worksheet uses CRLF. Preserve untouched files.
const displayed = (text: string) => text.replace(/\r\n?/g, '\n')

function mask(text: string) {
  return text
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-zA-Z]{2,}\b/g, '[邮箱]')
    .replace(/(^|[^\d])(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?=$|[^\d])/g, '$1[手机号]')
    .replace(
      /(^|[^\d])\d{6}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:[012]\d|3[01])\d{3}[\dXx](?=$|[^\d])/g,
      '$1[证件号]',
    )
    .replace(/(?:Bearer\s+|sk-|nap_)[\w._~-]{8,}/gi, '[访问凭据]')
}

export default function MaterialPreview({
  file: initial,
  change,
  close,
  position,
  lengths,
  snapshot,
  imageReview,
  quote,
}: Props) {
  const [segment, load] = useState<Attachment>()
  const [pending, block] = useState(false)
  const including = useRef(false)
  const file = segment ?? initial
  const input = useRef<HTMLTextAreaElement>(null)
  const [name, rename] = useState(file.name)
  const [value, set] = useState(file.text || '')
  const [linked, link] = useState(!!file.evidence)
  const [verifying, wait] = useState(false)
  const originalLocation = async () => {
    const hit = file.evidence
    if (!hit || verifying) return
    wait(true)
    const owner = scope()
    const thread = hit.source.kind === 'pdf' && ui().page === 'thread' ? threadById(ui().thread) : undefined
    const field = input.current
    const range =
      field && value === hit.quote && displayed(hit.quote).startsWith(field.value)
        ? { start: field.selectionStart, end: field.selectionEnd }
        : undefined
    try {
      const { verifySelection, sourceLocator } = await import('../knowledge/evidence')
      await verifySelection(owner, data().notes, [hit])
      if (owner !== scope() || !input.current || (thread && ui().thread !== thread.id)) return
      close()
      if (hit.source.kind === 'note') go('library', { noteId: hit.source.originId })
      else
        openStudio({
          kind: hit.source.kind,
          itemId: hit.source.originId,
          locator: sourceLocator(hit, undefined, { owner, thread, range }),
        })
    } catch (e) {
      fail(
        safeError(e).includes('原件')
          ? '原件或索引已变动，无法核对当时的位置。当前摘录仍可查看。'
          : safeError(e),
      )
    } finally {
      wait(false)
    }
  }
  const [needle, find] = useState('')
  const [selection, select] = useState(range)
  // Android selection handles and programmatic search can change a selection
  // without the pointerup/keyup events used by React's synthetic onSelect.
  useLayoutEffect(() => {
    const field = input.current
    if (!imageReview || !field) return
    const sync = () => {
      const left = field.selectionStart,
        right = field.selectionEnd
      select((old) => (old.left === left && old.right === right ? old : { left, right }))
    }
    field.addEventListener('select', sync)
    document.addEventListener('selectionchange', sync)
    return () => {
      field.removeEventListener('select', sync)
      document.removeEventListener('selectionchange', sync)
    }
  }, [!!imageReview])
  const [status, note] = useState('')
  const [error, fail] = useState('')
  const [reuse, later] = useState(file.reuse !== false)
  const [bySection, section] = useState(!!file.onDemand)
  const canLookup = !!change && !snapshot && !quote && !imageReview && supportsSegments(file, value)
  const segmented = bySection && canLookup
  const [summary, share] = useState(!!file.analysis?.shareSummary)
  const [allowEdit, permission] = useState(true)
  const [step, choose] = useState(Math.max(0, (lengths?.length ?? 0) - 1))
  const [full, expand] = useState(false)
  const read = lengths?.[step] ?? value.length
  const cut = read < value.length
  const text = displayed(cut && !full ? value.slice(0, read) : value)
  const changed = !!file.text && value !== file.text
  const excerpt = changed || name.trim() !== file.name
  const selected = selection.right - selection.left
  const original = !!(file.work || file.sourceVersion)
  const chosen = imageReview && selected ? text.slice(selection.left, selection.right) : value
  const valid = !!name.trim() && (!file.text || !!chosen.trim())
  const table = file.analysis
  const editable = !!change
  const preview = quote
    ? '引用' + quote.source
    : position
      ? '资料 D' + position
      : snapshot
        ? editable
          ? '编辑文字副本'
          : '查看文字副本'
        : editable
          ? '发送前检查'
          : '消息附件'
  function replace(next: string) {
    set(next)
    select(range)
    note('')
    fail('')
    const field = input.current
    if (field) {
      field.selectionStart = 0
      field.selectionEnd = 0
      field.scrollTop = 0
    }
  }
  const search = () => {
    const field = input.current
    if (!field || !needle) return
    let n = text.indexOf(needle, field.selectionEnd)
    if (n < 0) n = text.indexOf(needle)
    if (n < 0) {
      note('没有匹配文字')
      return
    }
    field.focus()
    field.setSelectionRange(n, n + needle.length)
    select({ left: n, right: n + needle.length })
    if (text.length)
      field.scrollTop = Math.max(0, (field.scrollHeight * n) / text.length - field.clientHeight / 2)
    note('')
  }
  const apply = () => {
    if (!change || !valid) return
    if (imageReview) {
      const field = input.current
      if (!field || field.value !== text) return fail('文字已经变化，请重新核对。')
      const left = field.selectionStart,
        right = field.selectionEnd
      if ((selected || left !== right) && (selection.left !== left || selection.right !== right)) {
        select({ left, right })
        return fail('选取范围已经变化，请核对后再替换。')
      }
      if (chosen.length > 64_000) return fail('文字超过 64,000 个字符，请选取需要的部分或删减后再试。')
      change({
        id: file.id,
        kind: 'file',
        name: name.trim(),
        text: chosen,
        size: new Blob([chosen]).size,
        reuse: false,
      })
    } else if (table) change({ ...file, analysis: { ...table, shareSummary: summary } })
    else if (file.image) change({ ...file, name: name.trim() })
    else
      change({
        ...file,
        name: name.trim(),
        text: value,
        reuse: segmented ? false : reuse,
        onDemand: segmented ? true : undefined,
        excerpt: changed || file.excerpt,
        size: changed ? new Blob([value]).size : file.size,
        work: !excerpt && allowEdit ? file.work : undefined,
        sourceVersion: !excerpt && allowEdit ? file.sourceVersion : undefined,
        evidence: !excerpt && linked ? file.evidence : undefined,
        kind: excerpt ? 'file' : file.kind,
        source: excerpt && !file.id.startsWith('lyc_') ? undefined : file.source,
      })
    close()
  }
  const include = async (inline: boolean) => {
    if (!valid || !quote || pending || including.current) return
    const content = selected ? text.slice(selection.left, selection.right) : value
    if (!content.trim()) return fail('请先选择包含文字的内容。')
    const request: Attachment = {
      id: file.id,
      kind: file.kind,
      name: name.trim(),
      text: content,
      size: new Blob([content]).size,
      reuse: inline ? false : reuse,
      excerpt: !!selected || changed || file.excerpt,
    }
    try {
      including.current = true
      if (quote.check) wait(true)
      const approved = quote.check ? await quote.check(file, request, inline) : request
      if (quote.check && (!input.current || input.current.value !== displayed(value))) return
      if (inline) quote.inline(approved)
      else change?.(approved)
      close()
    } catch (reason) {
      fail(safeError(reason))
    } finally {
      including.current = false
      if (quote.check) wait(false)
    }
  }
  const saveNote = () => {
    const content = selected ? text.slice(selection.left, selection.right) : text
    if (!content.trim()) return
    const item: Note = {
      id: id(),
      title: short(name, 96),
      source: name,
      created: Date.now(),
      updated: Date.now(),
      tags: ['摘录'],
      content,
    }
    update((s) => ({ notes: [item, ...s.notes] }))
    close()
    go('library', { noteId: item.id })
  }
  const scopeHint = table
    ? '原始表格只在本机分析。'
    : file.image
      ? '图片只随当前问题提交。'
      : snapshot
        ? '这里是提取的文字副本。原始材料不变。'
        : editable
          ? '这里只调整本次提交的副本，原始材料不变。'
          : position
            ? file.onDemand
              ? '这里核对随提问提供的开头。另行查到的片段见回复下方的「查阅原文」。'
              : '这里显示的是该轮模型请求包含的材料范围。'
            : '这里显示加入对话时的本机副本。'
  return (
    <Modal
      extra={'ly-material-view' + (imageReview ? ' ly-draft-text' : quote?.range ? ' ly-at-code-view' : '')}
      title={imageReview ? '核对图片文字' : preview}
      hint={
        imageReview
          ? '确认后仅保留本轮文字附件，这张图片会从草稿移除。'
          : quote?.remote
            ? '将摘录放入发给「' + quote.remote + '」的文字草稿。请核对后再发送。'
            : quote
              ? '默认只作本次的文字附件。也可以将摘录直接写进提问。'
              : scopeHint
      }
      close={close}
      foot={
        <>
          {quote ? (
            <>
              {quote.remote && (
                <button className="btn" onClick={close}>
                  取消
                </button>
              )}
              <button
                className={'btn' + (quote.remote ? ' primary' : '')}
                disabled={!valid || pending || verifying}
                onClick={() => include(true)}
              >
                {quote.remote ? (selected ? '选段放入回复' : '放入回复草稿') : '写进提问'}
              </button>
              {!quote.remote && (
                <button
                  className="btn primary"
                  disabled={!valid || pending || verifying}
                  onClick={() => include(false)}
                >
                  <Check size={15} />
                  {selected ? '选段作附件' : '作为文字附件'}
                </button>
              )}
            </>
          ) : editable ? (
            <>
              <button className="btn" onClick={close}>
                {imageReview ? '返回图片' : '取消'}
              </button>
              <button className="btn primary" disabled={!valid} onClick={apply}>
                <Check size={16} />
                {imageReview
                  ? selected
                    ? '用选段替换图片'
                    : '用文字替换图片'
                  : snapshot
                    ? '保存文字副本'
                    : '应用到草稿'}
              </button>
            </>
          ) : (
            <>
              {text.trim() && (
                <>
                  <button
                    className="btn"
                    onClick={() =>
                      void copyText(selected ? text.slice(selection.left, selection.right) : text)
                        .then(() => note('已复制'))
                        .catch(() => fail('无法写入剪贴板，请手动复制。'))
                    }
                  >
                    <Copy size={15} />
                    {selected ? '复制选段' : '复制'}
                  </button>
                  {!snapshot && (
                    <button className="btn" onClick={saveNote}>
                      <FileText size={15} />
                      存为笔记
                    </button>
                  )}
                </>
              )}
              <button className="btn primary" onClick={close}>
                完成
              </button>
            </>
          )}
        </>
      }
    >
      <div className="ly-material-head">
        {editable && !table && !file.image ? (
          <input
            className="input"
            aria-label="提交时使用的材料名"
            value={name}
            disabled={verifying}
            maxLength={180}
            onChange={(e) => rename(e.target.value)}
          />
        ) : (
          <strong>{file.name}</strong>
        )}
        <small>{formatBytes(file.size)}</small>
      </div>
      {quote?.range?.({
        file,
        changed: excerpt,
        busy: verifying,
        pending: block,
        replace: (next) => {
          if (including.current) return
          load(next)
          rename(next.name)
          replace(next.text ?? '')
          find('')
          block(false)
        },
      })}
      {file.evidence && (
        <div className="ly-material-round">
          <span>
            {file.evidence.label} · {!excerpt && linked ? '与知识库关联' : '按独立文字使用'}
          </span>
          {editable && !excerpt && (
            <button className="text-btn" onClick={() => link(!linked)}>
              {linked ? '解除原文关联' : '重新关联'}
            </button>
          )}
          <button className="text-btn" disabled={verifying} onClick={() => void originalLocation()}>
            {verifying ? '正在对照' : '回到原文'}
          </button>
        </div>
      )}
      {lengths && (
        <div className="ly-material-round">
          {lengths.length > 1 ? (
            <select
              aria-label="查看模型轮次"
              value={step}
              onChange={(e) => {
                choose(Number(e.target.value))
                expand(false)
                select(range)
              }}
            >
              {lengths.map((n, i) => (
                <option key={i} value={i}>
                  第 {i + 1} 轮 · {n} 字符
                </option>
              ))}
            </select>
          ) : null}
          <span>
            {cut ? '取前 ' + read + ' / ' + value.length + ' 字符' : '完整带入 · ' + value.length + ' 字符'}
          </span>
          {cut && (
            <button
              className="text-btn"
              onClick={() => {
                expand(!full)
                select(range)
              }}
            >
              {full ? '只看带入部分' : '查看本机全文'}
            </button>
          )}
        </div>
      )}
      {table ? (
        <div className="ly-material-table">
          <h3>
            本机分析 · {table.rows} 行，{table.columns.length} 列
          </h3>
          <div>
            {table.columns.map((s, i) => (
              <span key={i} className="chip">
                {s}
              </span>
            ))}
          </div>
          <p>
            请求会包含列名、行数、分析权限和示例标记，以及对话中的问题和上下文。列名如有人名，请返回表格选择器改名。
          </p>
          <Row
            title="允许返回汇总"
            note={
              summary
                ? '获批后，可将统计结果和分组名称交给模型。'
                : '只返回操作状态，模型无法读取结果数值。'
            }
          >
            <Toggle label="允许向模型返回汇总" value={summary} disabled={!editable} onChange={share} />
          </Row>
        </div>
      ) : file.image ? (
        <img className="ly-material-image" src={file.image} alt={file.name} />
      ) : (
        <>
          <div className="ly-material-find">
            <Search size={15} />
            <input
              type="search"
              placeholder="在这份材料里查找"
              value={needle}
              aria-label="查找材料中的文字"
              onChange={(e) => find(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                  e.preventDefault()
                  search()
                }
              }}
            />
            <IconButton icon={ArrowDown} label="查找下一处" size={16} disabled={!needle} onClick={search} />
          </div>
          <textarea
            className="input ly-material-source"
            ref={input}
            aria-label="材料文字"
            spellCheck={false}
            value={text}
            onChange={(e) => {
              set(e.target.value)
              if (imageReview) fail('')
              note('')
            }}
            readOnly={!editable || verifying}
            onSelect={(e) =>
              select({ left: e.currentTarget.selectionStart, right: e.currentTarget.selectionEnd })
            }
            placeholder={position ? '该轮没有带入这份材料' : ''}
          />
          <div className="ly-material-actions">
            <span>
              {selected ? '选中 ' + selected + ' / ' : ''}
              {text.length.toLocaleString()} 字符
            </span>
            {imageReview ? (
              <button
                type="button"
                className="text-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={imageReview}
              >
                对照图片
              </button>
            ) : (
              <ReadButton
                name={name.trim() || file.name}
                text={text}
                origin={position ? preview + ' · 第 ' + (step + 1) + ' 轮' : preview}
                note={
                  cut
                    ? full
                      ? '已展开本机副本，超过本轮带入范围。'
                      : file.onDemand
                        ? '这里只含随提问带入的开头，另行查阅的位置见回复下方。'
                        : '仅查找本轮带入的文字。'
                    : file.excerpt || excerpt
                      ? '仅查找当前副本中的文字，行号相对副本。'
                      : '仅查找已显示的附件文字。'
                }
                initial={selected ? { from: selection.left, to: selection.right } : undefined}
              />
            )}
            {editable && (
              <>
                <button
                  className="text-btn"
                  disabled={!selected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => replace(text.slice(selection.left, selection.right))}
                >
                  <Scissors size={14} />
                  仅保留选段
                </button>
                <button
                  className="text-btn"
                  onClick={() => {
                    const redacted = mask(value)
                    if (redacted === value) note('未匹配常见手机号、邮箱、证件号或凭据，请人工检查。')
                    else {
                      replace(redacted)
                      note('已替换部分常见标识。请检查姓名、编号、文件名和其他敏感内容。')
                    }
                  }}
                >
                  <ShieldCheck size={14} />
                  遮去常见标识
                </button>
                <IconButton
                  label="还原本次编辑"
                  icon={RotateCcw}
                  size={15}
                  disabled={!excerpt}
                  onClick={() => {
                    replace(file.text || '')
                    rename(file.name)
                  }}
                />
              </>
            )}
          </div>
          {editable && !snapshot && !quote?.remote && (
            <div className="ly-material-options">
              {canLookup && (
                <Row
                  title="按需查阅"
                  note="本轮先给开头约 2,000 字符。模型可查这份副本的任意段落，可能多次调用。旧附件不会因此开放。"
                >
                  <Toggle
                    label="按需查阅"
                    value={segmented}
                    onChange={(v) => {
                      section(v)
                      if (v) later(false)
                    }}
                  />
                </Row>
              )}
              <Row title="追问时继续带入" note="关闭后不会再次自动附上这份文字。对话正文仍可包含相关内容。">
                <Toggle
                  label="追问时继续带入"
                  value={!segmented && reuse}
                  disabled={segmented}
                  onChange={later}
                />
              </Row>
              {original && (
                <Row
                  title="允许提出修订副本"
                  note={
                    excerpt
                      ? '材料内容或名称已改动，仅作阅读参考。'
                      : '可在智能或执行模式提出修订。每次写入需另行确认。'
                  }
                >
                  <Toggle
                    label="允许提出修订副本"
                    disabled={excerpt}
                    value={allowEdit && !excerpt}
                    onChange={permission}
                  />
                </Row>
              )}
            </div>
          )}
        </>
      )}
      {status && (
        <p className="ly-material-status" role="status">
          {status}
        </p>
      )}
      {imageReview && error ? (
        <p className="alert-panel" role="alert">
          {error}
        </p>
      ) : (
        errorCaption(error)
      )}
      {editable && !table && (
        <small className="footnote">
          {imageReview
            ? '请核对识别结果。选择文字后，只会用选中的部分替换图片。'
            : quote
              ? quote.remote
                ? '发送后，另一台设备及其模型可能看到材料名和摘录。原文件不会随回复传送。'
                : '选中文字即可只引用选段。写进提问的内容会成为消息正文，能在后续对话和已授权的接力设备中出现。'
              : file.image
                ? '请选用支持图片输入的模型，照片可能含有个人信息。'
                : segmented
                  ? '仅在本机智能、规划或执行中可用。请在发送前移除不想交给模型的内容。'
                  : '材料名称和文字会随问题提交。超出模型容量时将缩短内容，回复下方可核对。'}
        </small>
      )}
    </Modal>
  )
}
