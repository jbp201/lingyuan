import { budget, isFigure, readFigure } from '../../media'
import type { Figure, Paper, Source } from '../../model'
import { prepareWord } from '../docx-export'
import { layoutOf } from '../layout'
import { validThesis } from '../thesis/schema'
import { check, type Options } from './checks'
import { cleanPackage } from './package'

export function fields(paper: Paper) {
  const layout = layoutOf(paper)
  return [
    ...new Set(
      [paper.author, layout.school, layout.student, layout.supervisor, layout.major]
        .flatMap((field) => field.split(/\r?\n/))
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ]
}

// Restrict the exporter to public bibliographic fields. Notes, tags, abstracts and links
// to the reader's own PDF collection never enter the generated document.
function citation(entry: Source): Source {
  const { key, type, title, authors, year, publication, volume, issue, pages, publisher, place, doi, url } =
    entry
  return {
    key,
    type,
    title,
    authors: [...authors],
    year,
    publication,
    volume,
    issue,
    pages,
    publisher,
    place,
    doi,
    url,
    provenance: 'local',
  }
}

async function imageCopy(input: Figure) {
  if (!isFigure(input)) throw new Error('有一张图片无法核对格式，请改用不含图片的副本。')
  // Decode only the in-document raster and re-encode its pixels. Do not carry over original
  // file bytes, EXIF fields, thumbnails, embedded comments, profiles or original filenames.
  const bytes = Uint8Array.from(atob(input.data.slice(input.data.indexOf(',') + 1)), (c) => c.charCodeAt(0))
  return readFigure(bytes, input.format === 'jpg' ? 'image/jpeg' : 'image/png')
}

async function freshPaper(original: Paper, pictures: boolean, signal: AbortSignal) {
  const layout = layoutOf(original)
  const { points, margins, contents } = layout
  const font = ['宋体', '仿宋', '楷体', '微软雅黑'].includes(layout.font) ? layout.font : '宋体'
  const figures: Record<string, Figure> = {}
  const lines: string[] = []
  let omitted = 0
  function omit(caption = '') {
    omitted++
    return '〔插图已移除〕' + caption
  }
  for (const line of original.text.split('\n')) {
    signal.throwIfAborted()
    const match = line.trim().match(/^!\[([^\]]*)\]\((lyfig-[\w-]+)\)$/)
    const key = match?.[2]
    const figure = key && original.figures?.[key]
    if (pictures && key && figure) {
      if (!figures[key]) {
        const copy = await imageCopy(figure)
        signal.throwIfAborted()
        budget(Object.values(figures), copy)
        figures[key] = copy
      }
      lines.push(line)
    } else {
      lines.push(
        line
          .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, caption: string) => omit(caption))
          .replace(/<img\b[^>]*>|data:image\/[\w.+-]+;base64,[a-zA-Z0-9+/=]+/gi, () => omit()),
      )
    }
  }
  const paper: Paper = {
    kind: 'document',
    text: lines.join('\n'),
    author: '',
    style: original.style,
    citationStyle: original.citationStyle,
    references: original.references.map(citation),
    lineSpacing: original.lineSpacing,
    indent: original.indent,
    pageNumbers: original.pageNumbers,
    figures,
    layout: {
      font,
      points,
      margins,
      contents,
      cover: false,
      school: '',
      category: '',
      major: '',
      student: '',
      supervisor: '',
      date: '',
      thesis: validThesis(layout.thesis)
        ? { ...layout.thesis, rules: { ...layout.thesis.rules, header: 'none' } }
        : undefined,
    },
  }
  return { paper, omitted }
}

export async function prepare(paper: Paper, options: Options, signal: AbortSignal) {
  if (!paper.text.trim()) throw new Error('请先补充正文，再检查送审副本。')
  const copy = await freshPaper(paper, options.pictures, signal)
  signal.throwIfAborted()
  const result = await prepareWord('', copy.paper, false)
  signal.throwIfAborted()
  const { files, rows, links } = cleanPackage(result.bytes)
  const report = check(rows, options)
  return {
    files,
    rows,
    links,
    options,
    report,
    omitted: copy.omitted,
    images: Object.keys(files).filter((name) => name.startsWith('word/media/')),
    converted: result.converted,
    footnotes: result.footnoteCount,
    warnings: result.warnings.map(({ line, reason }) => ({ line, reason })),
  }
}

export type Draft = Awaited<ReturnType<typeof prepare>>
