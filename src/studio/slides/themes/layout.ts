import type { Slide } from '../../model'
import { bodyLines } from '../format'
import { isData, parseData, type ChartData } from '../data'
import { em, typography, wrapText, type Piece } from '../typography'
import { hasDesign } from './catalog'
import { Scene, box } from './scene'
import { opening } from './opening'
import { closing } from './closing'
import { shortStatement } from './short'
import { frame } from './frame'
import { comparison, rows, sequence, statement } from './prose'
import { metrics } from './metrics'
import { signedAxis } from './readability'

function shortSeries(c: ChartData) {
  if (c.series.length > 2 || c.labels.length > 6) return false
  return c.series.every((s) => em(s.name) < 14) && c.labels.every((l) => em(l) < 4)
}

/** Preserve the original data objects, local pictures, equations and OOXML
 * roles. Dense pages deliberately use the existing adaptive typesetter when
 * a specialised reading order cannot offer the necessary room. */
export function themedPage(slide: Slide, theme: string, page: number): Piece[] | undefined {
  if (!hasDesign(theme)) return
  const { layout, body } = slide
  if (slide.image || layout === 'image' || layout === 'equation') return
  const scene = new Scene(slide, theme, page)
  if (isData(layout)) {
    const data = parseData(body, layout)
    if (!data.grid || data.grid.rows.length > 24 || data.grid.header.length > 10) return
    const area = frame(scene, !!data.chart && shortSeries(data.chart))
    if (data.chart) {
      if (area.h < 330) return
      scene.pieces.push({
        ...area,
        shape: 'chart',
        color: scene.c.ink,
        chart: signedAxis(data.chart, area.w, area.h),
      })
    } else {
      const table = typography(data.grid, area.w, area.h)
      if (table.size < 18) return
      const cells = [data.grid.header, ...data.grid.rows]
      if (
        cells.some((row) =>
          row.some(
            (v, i) =>
              wrapText(v, (table.widths[i] - 28) / table.size).length * table.size * 1.3 >
              table.rowHeight - 8,
          ),
        )
      )
        return
      const h = cells.length * table.rowHeight
      const where = box(area.x, area.y + (area.h - h) * 0.38, area.w, h)
      scene.pieces.push({ ...where, shape: 'table', color: scene.c.ink, table })
    }
    return scene.finish()
  }
  const lines = bodyLines(body)
  if (layout === 'cover' || layout === 'section' || (layout === 'closing' && lines.length <= 1)) {
    opening(scene)
    return scene.finish()
  }
  if (!lines.length || lines.length > (layout === 'compare' ? 8 : layout === 'bullets' ? 5 : 4)) return
  if (layout === 'closing') {
    closing(scene, lines)
    return scene.finish()
  }
  if (layout === 'bullets' && shortStatement(scene, lines)) return scene.finish()
  const area = frame(scene, layout !== 'compare')
  switch (layout) {
    case 'metrics':
      metrics(scene, area, lines)
      break
    case 'steps':
      sequence(scene, area, lines)
      break
    case 'compare':
      if (lines.length < 2) return
      comparison(scene, area, lines)
      break
    case 'quote':
      statement(scene, area, body)
      break
    default:
      if (lines.length === 1) statement(scene, area, lines[0])
      else rows(scene, area, lines, false)
  }
  return scene.finish()
}
