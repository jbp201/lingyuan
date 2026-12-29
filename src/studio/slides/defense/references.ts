import type { Paper } from '../../model'
import type { Excerpt } from './model'
import { citationTokens, compileCitations } from '../../research/citations'

const protectedCode = /`+[^`\n]*`+/g
export function omittedMarkers(part: Excerpt) {
  if (!part.start && part.end === part.item.text.length) return false
  const outside = part.item.text.slice(0, part.start) + '\n' + part.item.text.slice(part.end)
  return /\[(?:@|\^)[^\]\n]+\]/.test(outside.replace(protectedCode, ''))
}

/** Compile citations from visible source fragments in presentation order. Manually
 * authored conclusions, free notes and spreadsheet strings never enter this collector. */
export class Catalog {
  private markers = new Set<string>()
  private labels = new Map<string, string>()
  private noteKeys = new Set<string>()
  readonly notes: string[] = []
  readonly warnings: string[] = []
  references: string[] = []
  add(value: string) {
    if (value.includes('[@'))
      for (const hit of value.matchAll(citationTokens())) if (hit[1]) this.markers.add(hit[0])
    if (value.includes('[^'))
      for (const hit of value.replace(protectedCode, '').matchAll(/(?<!\\)\[\^([^\]\s]{1,80})\]/g))
        this.noteKeys.add(hit[1])
  }
  finish(paper: Paper, notes: Map<string, string | null>) {
    for (const key of this.noteKeys) {
      const body = notes.get(key)
      if (body) {
        this.notes.push('[^' + key + '] ' + body)
        this.add(body)
      } else this.warnings.push('脚注 [^' + key + '] 缺失或定义重复，未补写说明。')
    }
    const markers = [...this.markers]
    if (!markers.length) return
    const eligible = paper.references.filter((s) => s.flag !== 'withdrawn' && s.title.trim())
    const compiled = compileCitations(markers.join('\n'), eligible, paper.citationStyle)
    const labels = compiled.body.split('\n')
    if (labels.length !== markers.length) throw new Error('部分引文含异常换行，请核对原稿题录。')
    markers.forEach((marker, i) => this.labels.set(marker, labels[i]))
    this.references = compiled.references
    if (compiled.unresolved.length)
      this.warnings.push(
        `有 ${compiled.unresolved.length} 个引用键缺失、无题名或带撤稿标记。仅保留原标记，未生成相应题录。`,
      )
    if (compiled.ordered.some((s) => !s.year || !s.authors.length || s.flag === 'correction'))
      this.warnings.push('引文有更正提示或缺少年份、作者，请复核原始出版信息。')
    if (compiled.ordered.some((s) => s.provenance === 'local'))
      this.warnings.push('引用了本地录入的题录，请与原件核对。')
  }
  render(value: string) {
    return value.includes('[@')
      ? value.replace(citationTokens(), (marker) => this.labels.get(marker) ?? marker)
      : value
  }
}

export function readable(value: string) {
  return value
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/\[([^\]\n]+)\]\(https?:\/\/[^)\n]+\)/gi, '$1')
    .replace(/\*\*([^*\n]+)\*\*|`([^`\n]+)`/g, (_m, strong, code) => strong || code)
    .trim()
}
