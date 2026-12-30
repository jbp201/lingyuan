import { useMemo, useState } from 'react'
import { kinds } from '../compare'
import type { Entry } from './model'
import { edited, type Hunk } from './text'

function Context({ piece, old }: { piece: Hunk; old: boolean }) {
  const list = piece.parts.filter((v) => (old ? !v.added : !v.removed))
  return (
    <div data-old={old}>
      <b>
        {old ? '旧版' : '新版'} · 字符位置 {old ? piece.old : piece.next}
      </b>
      <p>
        {list.length
          ? list.map((v, i) =>
              v.removed ? <del key={i}>{v.value}</del> : v.added ? <ins key={i}>{v.value}</ins> : v.value,
            )
          : '无此段'}
      </p>
    </div>
  )
}

export default function Words({ entry }: { entry: Entry }) {
  const { a, b, tags } = entry
  const [all, setAll] = useState(false)
  const [page, setPage] = useState(0)
  const delta = useMemo(() => (a?.text && b?.text ? edited(a.text, b.text) : null), [a, b])
  const batch = 18
  const count = Math.ceil((delta?.hunks.length || 0) / batch)
  const full = all || !delta?.hunks.length
  return (
    <div className="lypc-words">
      <header>
        <b>
          {!a
            ? '旧版无配对页'
            : !b
              ? '新版无配对页'
              : !delta
                ? '文字不足，需核对画面'
                : !delta.exact
                  ? '差异较多，请核对两侧原文'
                  : !delta.hunks.length
                    ? '提取文字一致'
                    : delta.hunks.length + ' 组文字差异'}
        </b>
        {!!delta?.hunks.length && (
          <button className="text-btn" onClick={() => setAll(!all)}>
            {all ? '只看增删' : '查看提取全文'}
          </button>
        )}
      </header>
      <small>
        {tags.length ? tags.map((t) => kinds[t]).join('、') + '。' : ''}以 PDF
        文字层为准。分栏、换行、公式与隐藏识别层可能影响内容及顺序。未进行 OCR。
      </small>
      {full ? (
        <div className="lypc-excerpts">
          {[a, b].map((p, i) => (
            <div key={i} data-old={!i}>
              <b>
                {i ? '新版' : '旧版'}
                {p ? ' · 第 ' + p.n + ' 页' : ''}
              </b>
              <p>{p?.text || (p ? '本页没有可用的提取文字。' : '无配对页')}</p>
            </div>
          ))}
        </div>
      ) : (
        <>
          {delta!.hunks.slice(page * batch, page * batch + batch).map((piece, n) => (
            <article className="lypc-excerpts" key={n}>
              <Context old piece={piece} />
              <Context old={false} piece={piece} />
            </article>
          ))}
          {count > 1 && (
            <nav className="lypc-links">
              <button className="btn sm" onClick={() => setPage(page - 1)} disabled={!page}>
                上一组
              </button>
              <span>
                {page + 1} / {count}
              </span>
              <button className="btn sm" onClick={() => setPage(page + 1)} disabled={page + 1 === count}>
                下一组
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
