import { zipSync } from 'fflate'
import { compileCitations } from '../research/citations'
import { splitTableRow } from '../sheets/delimited'
import type { Paper } from '../model'
import { coverOf, layoutOf } from './layout'
import { referencesForTex, texText, webAddress } from './latex-bib'
import { texFormula } from './latex-math'
import { typeset, type ExportNotice } from './typesetting'

const encode = (text: string) => new TextEncoder().encode(text)
const styleNames = { gb: 'gb7714-2015', apa: 'apa', ieee: 'ieee' }
const command = (name: string, text: string) => '\\' + name + '{' + text + '}'
const literal = (text: string) => command('texttt', texText(text))
const inlinePattern =
  /`([^`]+)`|\[@([\w:.-]+)(?:,\s*([^\]\n]+))?\]|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~]+)~~/gi

function margins(paper: Paper) {
  const mode = layoutOf(paper).margins
  return mode === 'compact'
    ? 'margin=1.69cm'
    : mode === 'binding'
      ? 'margin=2.5cm,left=3cm'
      : 'margin=2.5cm'
}

function prologue(paper: Paper, hasReferences: boolean) {
  const layout = layoutOf(paper)
  const style = styleNames[paper.citationStyle]
  return [
    '% !TeX program = xelatex',
    '\\documentclass[UTF8,a4paper,zihao=-4]{ctexart}',
    '\\usepackage[' + margins(paper) + ']{geometry}',
    '\\usepackage{amsmath,amssymb,graphicx,booktabs,tabularx,array,setspace}',
    '\\usepackage[normalem]{ulem}',
    '\\usepackage{indentfirst}',
    ...(hasReferences
      ? ['\\usepackage[backend=biber,style=' + style + ']{biblatex}', '\\addbibresource{references.bib}']
      : []),
    '\\usepackage[hidelinks,unicode]{hyperref}',
    '\\setcounter{secnumdepth}{0}',
    '\\setcounter{tocdepth}{3}',
    '\\setlength{\\parindent}{' + (paper.indent ? '2em' : '0pt') + '}',
    '\\setstretch{' + paper.lineSpacing + '}',
    '\\begin{document}',
    '\\fontsize{' + layout.points + 'pt}{' + Math.round(layout.points * 1.25 * 10) / 10 + 'pt}\\selectfont',
    paper.pageNumbers ? '\\pagestyle{plain}' : '\\pagestyle{empty}',
  ]
}

function cover(title: string, paper: Paper) {
  const layout = layoutOf(paper)
  const fields = coverOf(title, paper)
  const metadata = [
    command('title', texText(fields.title)),
    command('author', texText(paper.author)),
    command('date', texText(fields.date)),
  ]
  if (!layout.cover)
    return [...metadata, '\\maketitle', ...(!paper.pageNumbers ? ['\\thispagestyle{empty}'] : [])]
  return [
    ...metadata,
    '\\begin{titlepage}',
    '\\begin{center}',
    '{\\Large ' + texText(fields.school) + '\\par}',
    '\\vspace{1.5cm}',
    '{\\LARGE ' + texText(fields.category) + '\\par}',
    '\\vfill',
    '{\\Huge\\bfseries ' + texText(fields.title) + '\\par}',
    '\\vfill',
    ...fields.fields.map(([name, value]) => texText(name) + '\\quad ' + texText(value) + '\\par\\medskip'),
    '\\vfill',
    texText(fields.date),
    '\\end{center}',
    '\\end{titlepage}',
  ]
}
const referenceHeading = /^#{1,6}\s*(?:参考文献|references)\s*$/i

export function prepareLatex(title: string, paper: Paper) {
  const files: Record<string, Uint8Array> = {}
  const parsed = typeset(paper.text)
  const compiled = compileCitations(paper.text, paper.references, paper.citationStyle)
  const { aliases, bib } = referencesForTex(compiled.ordered)
  const warnings: ExportNotice[] = [...parsed.warnings]
  const math = new Map<string, string>()
  for (const [key, item] of parsed.equations) {
    const formula = texFormula(item)
    if (!formula.tex)
      warnings.push({ line: item.line, source: item.raw, reason: formula.reason || '公式需要人工确认。' })
    math.set(key, formula.tex || literal(item.raw))
  }
  const usedNotes = new Set<string>()
  function tokens(text: string): string {
    return parsed
      .split(text)
      .map((piece) => {
        if (math.has(piece)) return math.get(piece)!
        const call = parsed.calls.get(piece)
        if (!call) return texText(piece)
        const id = 'lyfn:' + call.number
        if (usedNotes.has(call.key)) return command('textsuperscript', command('ref', id))
        usedNotes.add(call.key)
        return command('footnote', command('label', id) + inline(parsed.notes.get(call.key)!.body))
      })
      .join('')
  }
  let row = 0
  function inline(text: string): string {
    let at = 0,
      result = ''
    for (const part of text.matchAll(inlinePattern)) {
      result += tokens(text.slice(at, part.index))
      const [raw, code, key, locator, label, address, strong, emphasis, strike] = part
      if (code) result += literal(code)
      else if (key) {
        const alias = aliases.get(key)
        if (alias) result += '\\cite' + (locator ? '[' + texText(locator) + ']' : '') + '{' + alias + '}'
        else {
          warnings.push({ line: row, source: raw, reason: '缺少引文来源，保留标记。' })
          result += literal(raw)
        }
      } else if (label) {
        const safe = webAddress(address)
        result += safe
          ? '\\href{' + safe.replace(/[&#%]/g, '\\$&') + '}{' + tokens(label) + '}'
          : tokens(label)
      } else if (strong) result += command('textbf', tokens(strong))
      else if (emphasis) result += command('emph', tokens(emphasis))
      else if (strike) result += command('sout', tokens(strike))
      at = part.index! + raw.length
    }
    return result + tokens(text.slice(at))
  }

  const hasRefs = aliases.size > 0
  const out = [...prologue(paper, hasRefs), ...cover(title, paper)]
  if (layoutOf(paper).contents) out.push('\\tableofcontents', '\\clearpage')
  const images = new Map<string, string>()
  const lines = parsed.text.split('\n')
  let fenced = false,
    firstTitle = true,
    group: 'itemize' | 'enumerate' | undefined
  const closeGroup = () => {
    if (group) {
      out.push('\\end{' + group + '}')
      group = undefined
    }
  }
  for (let i = 0; i < lines.length; i++) {
    row = parsed.sourceLines[i]
    const line = lines[i],
      body = line.trim()
    if (/^```|^~~~/.test(body)) {
      closeGroup()
      fenced = !fenced
      continue
    }
    if (fenced) {
      out.push('\\noindent ' + literal(line.replace(/\t/g, '    ')) + '\\par')
      continue
    }
    const bullet = body.match(/^(?:([-*+])|\d+[.)、])\s+(.+)$/)
    if (bullet) {
      const kind = bullet[1] ? 'itemize' : 'enumerate'
      if (group !== kind) {
        closeGroup()
        group = kind
        out.push('\\begin{' + group + '}')
      }
      out.push('\\item ' + inline(bullet[2]))
      continue
    }
    closeGroup()
    if (!body) {
      out.push('')
      continue
    }
    if (body === '<!-- page -->') {
      out.push('\\clearpage')
      continue
    }
    if (body === '---') {
      out.push('\\par\\medskip\\hrule\\medskip')
      continue
    }
    const heading = body.match(/^(#{1,6})\s+(.+)/)
    if (heading) {
      if (firstTitle && heading[1] === '#') {
        firstTitle = false
        continue
      }
      if (hasRefs && referenceHeading.test(body)) continue
      const commands = ['section', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph']
      out.push(command(commands[heading[1].length - 1], inline(heading[2])))
      continue
    }
    const figure = body.match(/^!\[([^\]]*)\]\(([^)]+)\)$/)
    if (figure) {
      const [, caption, id] = figure
      const image = paper.figures?.[id]
      if (!image || !/^lyfig-[\w-]+$/.test(id)) {
        warnings.push({ line: row, source: caption, reason: '没有可用的本机图片，保留图题。' })
        out.push(texText('〔插图：' + caption + '〕'))
        continue
      }
      if (!images.has(id)) {
        const file = 'figures/figure-' + String(images.size + 1).padStart(3, '0') + '.' + image.format
        files[file] = Uint8Array.from(atob(image.data.split(',')[1]), (c) => c.charCodeAt(0))
        images.set(id, file)
      }
      out.push(
        '\\begin{figure}[htbp]',
        '\\centering',
        '\\includegraphics[width=.94\\linewidth,height=.75\\textheight,keepaspectratio]{' +
          images.get(id) +
          '}',
        caption ? command('caption', inline(caption)) : '',
        '\\end{figure}',
      )
      continue
    }
    if (
      body.includes('|') &&
      lines[i + 1]?.includes('|') &&
      splitTableRow(lines[i + 1]).every((p) => /^:?-{3,}:?$/.test(p))
    ) {
      const rows = [splitTableRow(body)]
      i++
      while (lines[i + 1]?.includes('|')) rows.push(splitTableRow(lines[++i]))
      const count = Math.max(...rows.map((c) => c.length))
      out.push(
        '\\par\\medskip',
        '\\noindent\\begin{tabularx}{\\linewidth}{*{' + count + '}{>{\\raggedright\\arraybackslash}X}}',
        '\\toprule',
      )
      rows.forEach((cells, n) => {
        const values = Array.from({ length: count }, (_, k) => inline((cells[k] || '').replace(/\n/g, ' ')))
        out.push(values.join(' & ') + ' \\\\')
        if (!n) out.push('\\midrule')
      })
      out.push('\\bottomrule', '\\end{tabularx}', '\\par\\medskip')
      continue
    }
    if (/^>\s*/.test(body)) out.push('\\begin{quote}', inline(body.replace(/^>\s*/, '')), '\\end{quote}')
    else out.push(inline(body))
  }
  closeGroup()
  if (hasRefs) out.push('\\printbibliography[heading=bibintoc,title={参考文献}]')
  out.push('\\end{document}', '')
  const source = out.join('\n')
  files['main.tex'] = encode(source)
  files['references.bib'] = encode(bib)
  files['manuscript.md'] = encode(paper.text)
  files['README.md'] = encode(
    [
      '# 灵元 LaTeX 源项目',
      '',
      '入口为 main.tex，采用 UTF-8 与 ctexart。manuscript.md 保留原始 Markdown，figures 目录只在有插图时生成。',
      '请使用具备中文字体与 ctex 的 TeX 发行版。' +
        (hasRefs ? '需要 biblatex、Biber 和 ' + styleNames[paper.citationStyle] + ' 样式。' : ''),
      '建议在可信环境中检查文件后按顺序编译。',
      '',
      '```sh',
      'xelatex -no-shell-escape main.tex',
      ...(hasRefs ? ['biber main'] : []),
      'xelatex -no-shell-escape main.tex',
      'xelatex -no-shell-escape main.tex',
      '```',
      '',
      '引用仅包含文中引用的书目信息。导师批注、版本快照和私人阅读笔记未写入项目。请复核字体、目录、长表格与引用格式。',
      ...(warnings.length
        ? ['', '## 需复核的内容', '', ...warnings.map((w) => '- 第 ' + w.line + ' 行　' + w.reason)]
        : []),
    ].join('\n'),
  )
  return {
    bytes: zipSync(files, { level: 4 }),
    warnings,
    figures: images.size,
    references: aliases.size,
    source,
  }
}
