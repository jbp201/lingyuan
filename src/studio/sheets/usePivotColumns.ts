import { useLayoutEffect, type RefObject } from 'react'

/** Fit a whole number of metric columns beside the pinned labels. Otherwise
 * a clipped leading digit could turn "106.36%" into a misleading "6.36%". */
export function usePivotColumns(
  ref: RefObject<HTMLDivElement | null>,
  dimensions: number,
  columns: number,
  groupSize = 1,
) {
  useLayoutEffect(() => {
    const pane = ref.current
    if (!pane || !dimensions || !columns) return
    const row = pane.querySelector<HTMLTableRowElement>('thead tr')
    if (!row) return
    const headings = Array.from(row.cells).filter((cell) => cell.hasAttribute('data-pinned'))
    let previous = 0
    const measure = () => {
      if (!pane.clientWidth) return
      const frozen = headings.reduce((sum, node) => sum + node.getBoundingClientRect().width, 0)
      const room = pane.clientWidth - frozen
      if (room < 70) return
      const desired = pane.clientWidth < 650 ? 99 : 116
      const groups = groupSize > 1 ? Math.floor(room / (88 * groupSize)) : 0
      const visible = Math.min(
        columns,
        groups ? groups * groupSize : Math.max(1, Math.floor(room / desired)),
      )
      const width = Math.floor((room / visible) * 32) / 32
      pane.dataset.snap = groups ? 'group' : 'column'
      pane.style.setProperty('--pv-frozen', frozen + 'px')
      pane.style.setProperty('--pv-heading', row.getBoundingClientRect().height + 'px')
      pane.style.setProperty('--pv-cell', width + 'px')
      if (previous && previous !== width) pane.scrollLeft = Math.round(pane.scrollLeft / previous) * width
      previous = width
    }
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    for (const label of headings) observer.observe(label)
    measure()
    return () => {
      observer.disconnect()
      delete pane.dataset.snap
      for (const key of ['--pv-frozen', '--pv-heading', '--pv-cell']) pane.style.removeProperty(key)
    }
  }, [ref, dimensions, columns, groupSize])
}
