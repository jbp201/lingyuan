import type { SourceFile } from './contracts'

export interface Issue {
  path?: string
  code?: number
  severity?: 'error' | 'dependency'
  line: number
  column: number
  message: string
}
export function languageName(path: string) {
  const ext = path.split('.').at(-1)?.toLowerCase() ?? ''
  if (['js', 'mjs', 'cjs', 'jsx'].includes(ext)) return 'JavaScript'
  if (['ts', 'tsx', 'cts', 'mts'].includes(ext)) return 'TypeScript'
  if (['html', 'htm'].includes(ext)) return 'HTML'
  if (['md', 'markdown'].includes(ext)) return 'Markdown'
  if (ext === 'py') return 'Python'
  if (ext === 'json') return 'JSON'
  if (ext === 'css') return 'CSS'
  return '纯文本'
}

export async function syntaxFor(path: string) {
  switch (languageName(path)) {
    case 'JavaScript':
    case 'TypeScript': {
      const { javascript } = await import('@codemirror/lang-javascript')
      return javascript({ typescript: /\.[cm]?tsx?$/i.test(path), jsx: /\.[jt]sx$/i.test(path) })
    }
    case 'JSON':
      return (await import('@codemirror/lang-json')).json()
    case 'HTML':
      return (await import('@codemirror/lang-html')).html()
    case 'CSS':
      return (await import('@codemirror/lang-css')).css()
    case 'Markdown':
      return (await import('@codemirror/lang-markdown')).markdown()
    case 'Python':
      return (await import('@codemirror/lang-python')).python()
    default:
      return null
  }
}

export async function syntaxIssues(file: SourceFile): Promise<Issue[]> {
  const support = await syntaxFor(file.path)
  if (!support) throw new Error('当前文件类型没有内置语法检查。')
  const tree = support.language.parser.parse(file.text)
  const issues: Issue[] = []
  let line = 1,
    from = 0
  tree.iterate({
    enter(node) {
      if (issues.length >= 30) return false
      if (!node.type.isError) return
      for (;;) {
        const next = file.text.indexOf('\n', from)
        if (next < 0 || next >= node.from) break
        line++
        from = next + 1
      }
      issues.push({ line, column: node.from - from + 1, message: '请检查此处的标点、括号及前后语句。' })
    },
  })
  if (!issues.length && languageName(file.path) === 'JSON') {
    try {
      JSON.parse(file.text)
    } catch {
      issues.push({ line: 1, column: 1, message: '请核对 JSON 结构和引号。' })
    }
  }
  return issues
}
