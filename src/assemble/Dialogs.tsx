import { useState } from 'react'
import { ArrowDownToLine, ArrowUpToLine } from 'lucide-react'
import { Modal } from '../ui/primitives'
import { asRanges } from '../scan/ranges'
import { MB, maxParts, maxSources, keys, move, resolveRange, type Deck, type Limits } from './pages'

type ChangeProps = {
  deck: Deck
  apply: (next: Deck, position: number) => void
  close: () => void
}

export function RangeDialog({ deck, apply, close }: ChangeProps) {
  const [origin, setOrigin] = useState('')
  const [text, setText] = useState('')
  const [reorder, setReorder] = useState(false)
  const source = deck.sources.find((s) => s.id === origin)
  const count = source?.count ?? deck.pages.length
  const { pages, error, missing } = resolveRange(deck, source, text)
  function choose(add: boolean) {
    if (!pages.length) return
    if (reorder) return apply(move(deck, pages, 0), 0)
    const picked = add ? new Set([...deck.picked, ...keys(pages)]) : keys(pages)
    apply({ ...deck, picked }, deck.pages.indexOf(pages[0]))
  }
  function parity(odd: boolean) {
    const sequence = Array.from({ length: count }, (_, i) => i + 1)
    setText(asRanges(sequence.filter((n) => !!(n % 2) === odd)))
  }
  return (
    <Modal
      title="按页码选择"
      extra="lyasm-modal"
      close={close}
      foot={
        <>
          {!reorder && (
            <button
              className="text-btn"
              disabled={!pages.length}
              onClick={() => apply(deck, deck.pages.indexOf(pages[0]))}
              title="定位输入的第一页，保留当前选择"
            >
              定位
            </button>
          )}
          {!!deck.picked.size && !reorder && (
            <button className="btn" onClick={() => choose(true)} disabled={!pages.length}>
              追加选中
            </button>
          )}
          <button className="btn primary" onClick={() => choose(false)} disabled={!pages.length}>
            {reorder ? '置顶' : '选中'} {pages.length} 页
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span>使用哪组页码</span>
          <select
            value={origin}
            onChange={(e) => {
              setOrigin(e.target.value)
              setText('')
              setReorder(false)
            }}
          >
            <option value="">卷内页码 · 共 {deck.pages.length} 页</option>
            {deck.sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} · 原件 {s.count} 页 · {s.file.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>
            {source ? '原件' : '卷内'}页码或范围 · 1 至 {count}
          </span>
          <input
            aria-label="页码或范围"
            placeholder="如 1, 3-5, 8"
            spellCheck={false}
            value={text}
            maxLength={14000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) choose(false)
            }}
          />
        </label>
        <div className="lyasm-quick">
          <button onClick={() => setText(`1-${count}`)}>全部</button>
          <button onClick={() => parity(true)}>奇数页</button>
          <button onClick={() => parity(false)} disabled={count < 2}>
            偶数页
          </button>
          <button
            onClick={() => {
              setText(`${count}-1`)
              setReorder(true)
            }}
            disabled={count < 2}
          >
            倒序置顶
          </button>
        </div>
        {error && (
          <p className="lyasm-problem" role="alert">
            {error}
          </p>
        )}
        {!!missing && <p className="lyasm-caution">已跳过 {missing} 页，这些原页已从卷内移除。</p>}
        <label className="lyasm-check">
          <input type="checkbox" checked={reorder} onChange={(e) => setReorder(e.target.checked)} />
          按输入顺序移到卷首
        </label>
        <p className="lyasm-hint">
          {reorder
            ? '支持倒序范围，例如 5-3。其余页面保留原来的相对顺序。'
            : '定位只跳转，不更改选择。选中后按卷内顺序提取，重复页码只计一次。'}
        </p>
      </div>
    </Modal>
  )
}

export function MoveDialog({ deck, apply, close }: ChangeProps) {
  const selected = deck.pages.filter((p) => deck.picked.has(p.id))
  const last = deck.pages.length - selected.length + 1
  const [value, setValue] = useState(String(deck.pages.indexOf(selected[0]) + 1))
  const n = Number(value)
  const valid = /^\d+$/.test(value) && n >= 1 && n <= last
  function submit() {
    if (valid) apply(move(deck, selected, n - 1), n - 1)
  }
  return (
    <Modal
      title={`移动 ${selected.length} 页`}
      small
      extra="lyasm-modal"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!valid} onClick={submit}>
            确认移动
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span>移动后从卷内第几页开始</span>
          <input
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value.normalize('NFKC'))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
            }}
          />
          <small>已选页将按卷内顺序连续放置，可填 1 至 {last}。</small>
        </label>
        <div className="lyasm-quick">
          <button onClick={() => setValue('1')}>
            <ArrowUpToLine size={15} />
            卷首
          </button>
          <button onClick={() => setValue(String(last))}>
            <ArrowDownToLine size={15} />
            卷尾
          </button>
        </div>
        {valid ? (
          <p className="lyasm-hint">
            移动后占第 {n}
            {selected.length > 1 ? ` 至 ${n + selected.length - 1}` : ''} 页。
          </p>
        ) : (
          <p role="alert" className="lyasm-problem">
            请填写范围内的整数。
          </p>
        )}
      </div>
    </Modal>
  )
}

export function Guide({
  capacity,
  close,
  example,
}: {
  capacity: Limits
  close: () => void
  example?: () => void
}) {
  return (
    <Modal title="组卷说明" extra="lyasm-modal" close={close}>
      <div className="stack lyasm-guide">
        <section>
          <h3>从原件开始</h3>
          <p>
            添加 PDF，或从科研办公的 PDF
            阅读页转入。可继续追加，顺序与传入时一致。点文件名选中该文件在卷内的全部页面。
          </p>
          {example && (
            <div className="lyasm-practice">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  close()
                  example()
                }}
              >
                试排示例
              </button>
              <p>在本机生成两份练习材料，试着选页和排序。</p>
            </div>
          )}
        </section>
        <section>
          <h3>检查页码与顺序</h3>
          <p>
            大号数字是卷内位置，字母和小号数字标识来源文件与原页。点缩略图选页，放大镜可核对内容。可用移动按钮或在电脑上拖放，按住
            Shift 点第二页可连选。
          </p>
          <p>
            调整文件顺序会按文件重新归组，各文件内的页序和旋转保留。最多可撤销 20
            步，原件占用达到容量上限时会缩短记录。
          </p>
        </section>
        <section>
          <h3>提取、合并与拆分</h3>
          <p>
            导出时选择整卷或已选页。单份 PDF 可直接导入科研办公，多份会打包为
            ZIP。只调整页面顺序和方向，不改正文或印刷页码。
          </p>
        </section>
        <section>
          <h3>核对批注与隐私</h3>
          <p>
            尽量保留页面的原有文字和图形。书签、链接、批注及科研办公的阅读笔记不随卷导出。加密、交互表单、数字签名和待涂销标记暂不支持。
          </p>
          <p>原页的隐藏内容可能仍在。涉及敏感信息时，请用随手扫描遮挡并核对导出结果。</p>
        </section>
        <section>
          <h3>只在本机处理</h3>
          <p>编排仅在当前账号的本次会话中暂存。清空、重载或切换账号后不会恢复，请及时导出。</p>
          <p>
            最多 {maxSources} 份原件，每份不超过 50 MB。原件共 {capacity.pages} 页以内，输入和输出各不超过{' '}
            {capacity.bytes / MB} MB。一次可拆分 {maxParts} 份。
          </p>
        </section>
      </div>
    </Modal>
  )
}
