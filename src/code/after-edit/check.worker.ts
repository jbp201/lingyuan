import { syntaxIssues } from '../syntax'
import type { SourceFile } from '../contracts'

// No workspace bridge, config, imports or evaluation. Only a fixed set of
// the editor's bundled parsers. Never return parser exception strings.
self.onmessage = async (event: MessageEvent<SourceFile>) => {
  try {
    const list = await syntaxIssues(event.data)
    self.postMessage({
      ok: true,
      positions: list.map(({ line, column }) => ({ line, column })),
      limited: list.length >= 30,
    })
  } catch {
    self.postMessage({ ok: false })
  }
}
