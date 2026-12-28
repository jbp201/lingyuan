import { typeset } from '../studio/documents/typesetting'
import { splitTableRow } from '../studio/sheets/delimited'
import type { PdfBlock, PdfInput, Job } from './contracts'

export function blocksFor(input: Extract<PdfInput, { kind: 'markdown' }>, job: Job): PdfBlock[] {
  const prepared = typeset(input.text)
  const lines = prepared.text.split('\n')
  const output: PdfBlock[] = []
  const restore = (line: string) =>
    prepared
      .split(line)
      .map((value) => {
        const mark = prepared.calls.get(value)
        return mark ? '<sup>〔注' + mark.number + '〕</sup>' : (prepared.equations.get(value)?.raw ?? value)
      })
      .join('')
  for (const warning of prepared.warnings) job.warn('第 ' + warning.line + ' 行 · ' + warning.reason)
  function picture(data: string | undefined, caption: string) {
    if (data && /^data:image\/(?:png|jpeg|jpg);base64,/i.test(data))
      output.push({ kind: 'image', data, caption })
    else {
      output.push({ kind: 'paragraph', text: '〔' + (caption || '外部图片') + '〕' })
      job.warn('为保持离线，仅导出本机 PNG 和 JPEG 插图。未获取的图片已用说明替代。')
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i],
      text = line.trim()
    if (!text) continue
    const fence = text.match(/^(`{3,}|~{3,})/)
    if (fence) {
      const body: string[] = []
      const end = new RegExp('^\\s*' + fence[1][0] + '{' + fence[1].length + ',}\\s*$')
      while (++i < lines.length && !end.test(lines[i])) body.push(lines[i])
      output.push({ kind: 'code', text: body.join('\n') })
      continue
    }
    if (/^(?:<!--\s*page(?:break)?\s*-->|\\(?:newpage|pagebreak))$/i.test(text)) {
      output.push({ kind: 'pageBreak' })
      continue
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(text)) {
      output.push({ kind: 'rule' })
      continue
    }
    const eq = prepared.equations.get(text)
    if (eq?.display && !eq.problem) {
      output.push({ kind: 'math', tex: eq.source })
      continue
    }
    const heading = text.match(/^(#{1,6})\s+(.+?)(?:\s+#+)?$/)
    if (heading) {
      output.push({ kind: 'heading', level: heading[1].length, text: restore(heading[2]) })
      continue
    }
    if (
      text.includes('|') &&
      lines[i + 1]?.includes('|') &&
      splitTableRow(lines[i + 1]).every((col) => /^:?-{3,}:?$/.test(col.trim()))
    ) {
      const rows = [splitTableRow(text).map(restore)]
      i++
      while (i + 1 < lines.length && lines[i + 1].trim() && lines[i + 1].includes('|'))
        rows.push(splitTableRow(lines[++i]).map(restore))
      output.push({ kind: 'table', rows, repeatHeader: true })
      continue
    }
    if (/^>\s?/.test(text)) {
      output.push({ kind: 'quote', text: restore(text.replace(/^>\s?/, '')) })
      continue
    }
    const bullet = text.match(/^([-*+]|\d+[.)、])\s+(.+)$/)
    if (bullet) {
      const label = /^\d/.test(bullet[1]) ? bullet[1] : '•'
      output.push({ kind: 'paragraph', text: label + ' ' + restore(bullet[2]) })
      continue
    }
    const images = [...line.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)]
    if (images.length) {
      let offset = 0
      for (const hit of images) {
        const before = line.slice(offset, hit.index).trim()
        if (before) output.push({ kind: 'paragraph', text: restore(before) })
        const url = hit[2]
        picture(url.startsWith('lyfig-') ? input.figures?.[url]?.data : url, restore(hit[1]))
        offset = hit.index! + hit[0].length
      }
      if (line.slice(offset).trim())
        output.push({ kind: 'paragraph', text: restore(line.slice(offset).trim()) })
    } else output.push({ kind: 'paragraph', text: restore(text) })
  }
  if (prepared.notes.size) {
    output.push({ kind: 'heading', text: '注释', level: 2 })
    for (const item of prepared.notes.values())
      output.push({ kind: 'paragraph', text: '〔注' + item.number + '〕 ' + restore(item.body) })
  }
  return output
}
