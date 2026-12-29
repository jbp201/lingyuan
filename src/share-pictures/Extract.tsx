import { useDeferredValue, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ListChecks,
  MessageCirclePlus,
  Scissors,
  Shield,
  Undo2,
} from 'lucide-react'
import { Modal, IconButton } from '../ui/primitives'
import { initialStyle, mask, maxEditable, maxItems, maxWords, type Item, type Style } from './model'
import { editable, prepare } from './privacy'

export type Draft = { text: string; initial: string; previous?: string; clipped: boolean }
export function draftOf(item: Item): Draft {
  const text = editable(item.text.slice(0, maxEditable))
  return { text, initial: text, clipped: item.text.length > maxEditable }
}
function short(item: Item) {
  try {
    return prepare(
      [{ text: item.text.slice(0, 390), role: item.role, partial: item.partial, edited: false }],
      initialStyle,
    )
      .rows[0].text.replace(/\s+/g, ' ')
      .slice(0, 130)
  } catch {
    return '未找到可显示的摘录'
  }
}
function label(item: Item) {
  return item.role === 'user' ? '提问' : '回复'
}

export function ChooseMessages({
  items,
  initial,
  selected,
  apply,
  close,
}: {
  items: Item[]
  initial: string
  selected: Set<string>
  apply: (ids: Set<string>) => void
  close: () => void
}) {
  const [ids, pick] = useState(() => new Set(selected))
  const [query, search] = useState('')
  const [limit, more] = useState(28)
  const [pickedOnly, filter] = useState(false)
  const term = useDeferredValue(query.trim().toLowerCase())
  const options = useMemo(
    () =>
      items
        .filter(
          (item) => (!pickedOnly || ids.has(item.id)) && (!term || item.text.toLowerCase().includes(term)),
        )
        .reverse(),
    [items, term, pickedOnly, ids],
  )
  return (
    <Modal
      title="选择问答"
      hint="按原对话顺序排版。这里只选消息正文，不带附件或模型记录。"
      close={close}
      extra="lypic-modal lypic-choose"
      foot={
        <>
          <button className="text-btn" onClick={() => pick(new Set([initial]))}>
            只选原回复
          </button>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!ids.size || ids.size > maxItems}
            onClick={() => apply(ids)}
          >
            选好 {ids.size} 条
          </button>
        </>
      }
    >
      <div className="lypic-filter">
        <input
          className="lypic-field"
          type="search"
          aria-label="在对话中搜索"
          placeholder="按正文查找"
          maxLength={80}
          value={query}
          onChange={(e) => {
            search(e.target.value)
            more(28)
          }}
        />
        <button
          className="btn sm"
          aria-pressed={pickedOnly}
          onClick={() => {
            filter(!pickedOnly)
            more(28)
          }}
        >
          {pickedOnly ? '显示全部' : '只看已选'}
        </button>
      </div>
      {ids.size >= maxItems && <p className="lypic-warn">一次最多选择 {maxItems} 条消息。</p>}
      <ul className="lypic-choices">
        {options.slice(0, limit).map((item) => (
          <li key={item.id}>
            <label data-picked={ids.has(item.id)}>
              <input
                type="checkbox"
                checked={ids.has(item.id)}
                disabled={ids.size >= maxItems && !ids.has(item.id)}
                onChange={() => {
                  const next = new Set(ids)
                  if (next.has(item.id)) next.delete(item.id)
                  else next.add(item.id)
                  pick(next)
                }}
              />
              <span>
                <b>
                  {label(item)}
                  {item.id === initial ? ' · 原回复' : ''}
                  {item.partial ? ' · 未完成' : ''}
                </b>
                <span>{short(item)}</span>
              </span>
            </label>
          </li>
        ))}
        {!options.length && <li className="lypic-help">当前条件下没有可选消息。</li>}
      </ul>
      {options.length > limit && (
        <button className="btn sm" onClick={() => more(limit + 28)}>
          查看更多消息
        </button>
      )}
    </Modal>
  )
}

export function Extract({
  items,
  active,
  select,
  draft,
  update,
  style,
  patch,
  addQuestion,
  choose,
  remove,
}: {
  items: Item[]
  active: string
  select: (id: string) => void
  draft: Draft
  update: (draft: Draft) => void
  style: Style
  patch: (value: Partial<Style>) => void
  addQuestion?: () => void
  choose: () => void
  remove: () => void
}) {
  const input = useRef<HTMLTextAreaElement>(null)
  const [selection, setSelection] = useState(0)
  const [notice, tell] = useState('')
  const index = items.findIndex((item) => item.id === active)
  const item = items[index]
  const edited = draft.text !== draft.initial
  function change(text: string) {
    update({ ...draft, text, previous: draft.text })
    setSelection(0)
    tell('')
  }
  function action(how: 'cover' | 'retain' | 'all') {
    const node = input.current
    if (!node) return
    const { selectionStart: start, selectionEnd: end } = node
    if (start === end) return
    const word = draft.text.slice(start, end)
    if (how === 'all') {
      const terms = style.words
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
      if (!word.trim() || word.length > 100 || /[\r\n]/.test(word) || word.includes(mask)) {
        tell('请只选取一行中 100 字以内的词。')
        return
      }
      const next = [...new Set([...terms, word.trim()])]
      if (next.length > maxWords) {
        tell('遮盖词数量已满，请先在版式与隐私中调整。')
        return
      }
      patch({ words: next.join('\n') })
      tell('已加到「版式与隐私」的遮盖词，对所有成图生效。')
      return
    }
    change(how === 'retain' ? word : draft.text.slice(0, start) + mask + draft.text.slice(end))
  }
  return (
    <div className="lypic-extract">
      <div className="lypic-actions">
        <button type="button" className="btn sm" onClick={choose}>
          <ListChecks size={16} />
          选择问答 · {items.length}
        </button>
        {addQuestion && (
          <button className="text-btn" onClick={addQuestion}>
            <MessageCirclePlus size={15} />
            加上这轮提问
          </button>
        )}
      </div>
      <label className="lypic-label">
        图片标题 <small>可选</small>
        <input
          className="lypic-field"
          value={style.title}
          maxLength={70}
          placeholder="留空时直接展示正文"
          onChange={(e) => patch({ title: e.target.value })}
        />
      </label>
      {items.length > 1 && (
        <div className="lypic-message-nav">
          <IconButton
            label="上一条摘录"
            icon={ChevronLeft}
            disabled={!index}
            onClick={() => select(items[index - 1].id)}
          />
          <select
            aria-label="当前编辑的摘录"
            className="lypic-field"
            value={active}
            onChange={(e) => select(e.target.value)}
          >
            {items.map((entry, i) => (
              <option key={entry.id} value={entry.id}>
                第 {i + 1} 条 · {label(entry)}
              </option>
            ))}
          </select>
          <IconButton
            label="下一条摘录"
            icon={ChevronRight}
            disabled={index === items.length - 1}
            onClick={() => select(items[index + 1].id)}
          />
          <button className="text-btn" onClick={remove}>
            移除
          </button>
        </div>
      )}
      <div className="lypic-between">
        <b>
          {label(item)}摘录{edited ? ' · 已编辑' : ''}
        </b>
        <span>
          {selection ? '选中 ' + selection + ' 字' : draft.text.length.toLocaleString('zh-CN') + ' 字符'}
        </span>
      </div>
      <textarea
        aria-label="编辑摘录"
        className="lypic-field lypic-draft"
        rows={9}
        ref={input}
        value={draft.text}
        autoComplete="off"
        spellCheck={false}
        maxLength={maxEditable}
        onChange={(e) => {
          update({ ...draft, text: e.target.value, previous: undefined })
          tell('')
        }}
        onSelect={(e) => setSelection(e.currentTarget.selectionEnd - e.currentTarget.selectionStart)}
      />
      {draft.clipped && (
        <p className="lypic-warn">本条超过 25 万字符，仅载入前一部分。请在编辑区选取要分享的段落。</p>
      )}
      <div className="lypic-actions lypic-cut">
        <button
          className="btn sm"
          disabled={!selection}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => action('cover')}
        >
          <Shield size={15} />
          遮盖选中
        </button>
        <button
          className="btn sm"
          disabled={!selection}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => action('retain')}
        >
          <Scissors size={15} />
          只留选中
        </button>
        <button
          className="text-btn"
          disabled={!selection}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => action('all')}
        >
          同词全遮
        </button>
      </div>
      {notice && (
        <p className="lypic-help" role="status">
          {notice}
        </p>
      )}
      <div className="lypic-actions">
        {draft.previous !== undefined && (
          <button
            className="text-btn"
            onClick={() => {
              update({ ...draft, text: draft.previous!, previous: undefined })
              setSelection(0)
              tell('')
            }}
          >
            <Undo2 size={14} />
            撤销上次选区操作
          </button>
        )}
        {edited && (
          <button className="text-btn" onClick={() => change(draft.initial)}>
            恢复本条摘录
          </button>
        )}
      </div>
      <p className="lypic-help">
        只改图片里的文字，原消息不动。常见账号、口令、号码和邮箱会自动遮盖。链接已去掉登录信息和查询参数，成图默认隐藏网址。
      </p>
      <p className="lypic-help">在文字框中选取一段可局部遮盖。姓名、单位和地址建议手动核对。</p>
    </div>
  )
}
