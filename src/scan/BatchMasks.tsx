import { useCallback, useState } from 'react'
import { Check } from 'lucide-react'
import { Modal } from '../ui/primitives'
import type { Mask, ScanMark, ScanPage } from './contract'
import { renderScan } from './images'
import { masks } from './marks'
import { PageChoices, type TileRenderer } from './PageChoices'
import { asRanges, parsePages } from './ranges'

/** Copy only opaque boxes. Never replicate a handwritten note/signature onto other pages. */
export function appendMasks(page: ScanPage, additions: Mask[]) {
  const existing = new Set(masks(page.marks).map((mask) => JSON.stringify(mask)))
  const next = additions.filter((mask) => !existing.has(JSON.stringify(mask)))
  return next.length ? [...(page.marks ?? []), ...next] : page.marks
}

type Props = {
  scope: string
  pages: ScanPage[]
  current: ScanPage
  marks: ScanMark[]
  selected: number[]
  close: () => void
  choose: (pages: number[]) => void
}

export function BatchMasks({ scope, pages, current, marks, selected, close, choose }: Props) {
  const [value, change] = useState(() => asRanges(selected))
  const index = pages.indexOf(current) + 1
  const { pages: input, error } = parsePages(value, pages.length)
  const others = input.filter((n) => n !== index)
  const render = useCallback<TileRenderer>(
    async (n, signal) => {
      const page = pages[n - 1]
      const patched = { ...page, marks: page === current ? marks : appendMasks(page, masks(marks)) }
      return (await renderScan(scope, patched, 'thumbnail', signal)).blob
    },
    [scope, pages, current, marks],
  )
  return (
    <Modal
      title="跨页遮挡"
      hint={`使用第 ${index} 页的 ${masks(marks).length} 个遮挡框`}
      extra="lys-chooser"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            data-scan-action="choose-masks"
            disabled={!!error}
            onClick={() => choose(others)}
          >
            <Check size={16} />
            {others.length ? `另选 ${others.length} 页` : '仅本页'}
          </button>
        </>
      }
    >
      <p className="lys-choice-note">
        下方预演所有页面的遮挡位置。只处理选中的页，保留已有标记，不复制手写内容。不同版式请逐页核对。
      </p>
      <PageChoices count={pages.length} fixed={index} render={render} value={value} change={change} />
    </Modal>
  )
}
