import type { Route, WebMode, WebSource } from './contracts'
import { object, rows, str, type JsonObject } from './common'

export function webCapability(route?: Route) {
  if (!route) return null
  if (route.kind === 'deepseek' && route.protocol === 'chat') return 'deepseek'
  if (route.protocol === 'responses' && /^gpt-(?:4|5|6)/i.test(route.model)) return 'responses'
  return null
}
export function hostedTools(route: Route, mode: WebMode = 'off'): JsonObject[] {
  if (mode === 'off') return []
  const kind = webCapability(route)
  if (kind === 'deepseek') {
    const tools = [{ type: 'deepseek_read_url' }]
    if (mode === 'search') tools.push({ type: 'deepseek_web_search' })
    return tools
  }
  return kind === 'responses' && mode === 'search' ? [{ type: 'web_search' }] : []
}

export class WebSources {
  private sources = new Map<string, WebSource>()
  private counters = new Set<string>()
  private add(raw: unknown, cited = false) {
    const src = object(raw)
    const hit = src.url_citation ? object(src.url_citation) : src
    const href = str(hit.url)
    if (!href || href.length > 3072 || (this.sources.size >= 90 && !this.sources.has(href))) return
    let url: URL
    try {
      url = new URL(href)
    } catch {
      return
    }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return
    const old = this.sources.get(url.href)
    const start = Number(hit.start_index),
      end = Number(hit.end_index)
    const record: WebSource = {
      url: url.href,
      cited: cited || !!old?.cited,
      title: (str(hit.title).trim() || old?.title || url.hostname).slice(0, 270),
      snippet: (str(hit.snippet) || old?.snippet || '').slice(0, 520),
      date: (str(hit.published_at) || old?.date || '').slice(0, 30),
      at: old?.at || [],
    }
    if (
      cited &&
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      end > start &&
      end <= 2000000 &&
      record.at.length < 12 &&
      !record.at.some((p) => p.from === start && p.to === end)
    )
      record.at.push({ from: start, to: end })
    this.sources.set(url.href, record)
  }
  chat(chunk: JsonObject) {
    for (const entry of rows(chunk.annotations)) this.add(entry, true)
    for (const batch of rows(chunk.server_tool_calls)) {
      for (const c of rows(batch.calls)) {
        this.counters.add(str(c.id) || String(batch.index) + '.' + String(c.index))
        for (const hit of rows(c.sources)) this.add(hit)
      }
    }
  }
  response(item: JsonObject) {
    if (item.type === 'web_search_call') {
      this.counters.add(str(item.id) || 'web')
      for (const hit of rows(object(item.action).sources)) this.add(hit)
    }
    if (item.type === 'message') {
      for (const part of rows(item.content)) {
        for (const a of rows(part.annotations)) this.add(a, true)
      }
    }
    if (item.type === 'response.output_text.annotation.added') this.add(item.annotation, true)
  }
  report() {
    if (!this.counters.size && !this.sources.size) return undefined
    return {
      calls: this.counters.size,
      sources: [...this.sources.values()].sort((a, b) => Number(b.cited) - Number(a.cited)),
    }
  }
}
