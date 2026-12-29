import { closesFence, fenceAt } from '../../studio/documents/thesis/plan'

const wrapper = /^ {0,3}(`{3,}|~{3,})[ \t]*(markdown|md|text|plaintext)?[ \t]*$/i
const lead =
  /^(?:(?:好的|可以|当然可以)[，,。!！\s]*)?(?:以下(?:是|为)|下面(?:是|为)|这是)(?:按[您你]的要求|根据[您你]提供的材料)?(?:为[你您])?(?:(?:整理|生成|起草|撰写|排版|编写)(?:好|后)?的?)?(?:一份)?(?:完整|正式|可编辑)?\s*(?:Word|Markdown)?\s*(?:文稿|文档|正文|成稿|草稿|课程讲义|讲义|会议纪要|纪要|行政通知|通知|研究计划|开题报告|Markdown)(?:内容|全文)?[：:]$/iu
const speaker =
  /^(?:>\s*)?(?:\*\*)?(?:讲者备注|演讲者备注|讲解备注|演讲备注|演示者备注|讲者脚本|speaker\s*notes?)\s*[：:]/iu
const slide = /^(?:#{1,4}\s*)?(?:\*\*)?(?:第\s*\d+\s*页|幻灯片\s*\d+|Slide\s*\d+)(?:\s|[：:｜·、.])/iu
const roleTitle =
  /(?:会议纪要|会议记录|通知|讲义|研究计划(?:书)?|开题报告|项目计划书|工作报告|调研报告|课程大纲|实验报告|申请书|议程|教学设计|教案|说明书)$/u

export function headingTitle(raw: string) {
  const value = raw
    .trim()
    .replace(/^#{1,6}[ \t]+/, '')
    .replace(/[ \t]+#+$/, '')
    .trim()
  const bold = value.match(/^(\*\*|__)(.+?)\1$/u)
  return bold && !bold[2].includes(bold[1]) ? bold[2].trim() : value
}

/** Return one whole manuscript. An inner text example must never replace
 * the surrounding paragraphs. Ignore only an unambiguous outer envelope. */
export function envelope(raw: string) {
  let rows = raw
    .replace(/\r\n?/g, '\n')
    .replace(/^\uFEFF/, '')
    .split('\n')
  let first = rows.findIndex((line) => !!line.trim())
  if (first < 0) return { text: '', wrapped: false, preamble: false }
  let last = rows.length - 1
  while (last > first && !rows[last].trim()) last--
  let preamble = false
  if (lead.test(rows[first].trim())) {
    let next = first + 1
    while (next < last && !rows[next].trim()) next++
    if (next < last && (/^ {0,3}#{1,3}\s/.test(rows[next]) || wrapper.test(rows[next]))) {
      first = next
      preamble = true
    }
  }
  rows = rows.slice(first, last + 1)
  const outer = rows[0].match(wrapper)
  if (outer && rows.length >= 3 && closesFence(rows.at(-1)!, outer[1])) {
    let nested = '',
      ambiguous = false
    for (const line of rows.slice(1, -1)) {
      if (nested) {
        if (closesFence(line, nested)) nested = ''
        continue
      }
      if (closesFence(line, outer[1])) {
        ambiguous = true
        break
      }
      nested = fenceAt(line)
    }
    if (!nested && !ambiguous && (outer[2] || /^ {0,3}#{1,3}\s/.test(rows[1]))) {
      const text = rows.slice(1, -1).join('\n')
      return { text, wrapped: true, preamble }
    }
  }
  return { text: rows.join('\n'), wrapped: false, preamble }
}

/** Structural decisions do not inspect code examples, fenced content, or
 * standalone display-math bodies. The original lines stay in the draft. */
export function bodyLines(text: string) {
  const lines = text.split('\n')
  let code = '',
    math = '',
    display = false
  const plain = lines.map((raw) => {
    const line = raw.trim()
    if (code) {
      if (closesFence(raw, code)) code = ''
      return ''
    }
    if (math) {
      if (raw.includes(math)) math = ''
      return ''
    }
    code = fenceAt(raw)
    if (code) return ''
    const start = line.match(/^(?:\$\$|\\\[|\\begin\{(equation\*?|align\*?|gather\*?)\})/)
    if (start) {
      display = true
      const end = start[1] ? '\\end{' + start[1] + '}' : start[0] === '$$' ? '$$' : '\\]'
      if (!line.slice(start[0].length).includes(end)) math = end
      return ''
    }
    return line
  })
  const visible = plain.filter(Boolean)
  return {
    lines,
    plain,
    visible,
    display,
    openFence: !!code,
    hasSpeakerNotes:
      visible.some((line) => speaker.test(line)) || visible.filter((line) => slide.test(line)).length >= 2,
  }
}

export function isFormTitle(line: string) {
  const s = headingTitle(line)
  return s.length > 0 && s.length <= 88 && !/[。！？?：:|]/u.test(s) && roleTitle.test(s)
}

/** Conservative fallback for an explicitly requested Word draft. This is
 * shared by model routes without tool calls and the user's retry action. */
export function wordReply(text: string, request = '') {
  const { text: body, wrapped } = envelope(text)
  const parsed = bodyLines(body)
  const words = parsed.visible
  if (!words.length || parsed.hasSpeakerNotes || parsed.openFence) return
  if (words.some((line) => /^<(?:!doctype|html|svg|script)\b/iu.test(line))) return
  if (
    words.some((line) =>
      /^(?:from\s+docx(?:\.\w+)?\s+import|import\s+(?:docx|python_docx)\b|(?:const|let|var)\s+.+require\(['"]docx['"]\))/i.test(
        line,
      ),
    )
  )
    return
  const lead = words[0]
  const heading = words.find((line) => /^#{1,3}\s+\S/.test(line))
  const prose = words.some((line) => !/^#{1,6}(?:\s|$)/.test(line))
  const outline = /大纲|提纲|标题清单|仅标题|只要标题|空白模板|outline\b/iu.test(request)
  const example = body.includes('```') || body.includes('~~~') || parsed.display
  if (!prose && !wrapped && !example && !outline) return
  const likelyTitle = isFormTitle(lead)
  if (!wrapped && !heading && !(likelyTitle && words.length >= 2)) return
  if (!wrapped && words.length === 1 && !example && !outline) return
  if (
    !wrapped &&
    !likelyTitle &&
    body.length < 60 &&
    !outline &&
    !words.some((line) => /^#\s+\S/.test(line))
  )
    return
  if (
    !wrapped &&
    /(?:请(?:您|你)?(?:补充|提供|确认|上传)|是否需要我|还需要你|还需要您).{0,60}[？?]$/u.test(words.at(-1)!)
  )
    return
  const topic = request.match(/会议纪要|会议记录|行政通知|课程讲义|教学讲义|研究计划书?|开题报告/u)?.[0]
  const title = headingTitle(
    likelyTitle ? lead : heading?.startsWith('# ') ? heading : topic || heading || '',
  )
  return { text: body, title }
}
