import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate } from 'fflate'

const documentPart = 'word/document.xml'
const missing = () => new Error('文字稿分段排版未完成，请缩小导出范围，原稿未修改。')

/** Only accepts this module's own freshly generated DOCX fragments. Source words
 * are already encoded by docx. Each body is just styled text or table cells:
 * no relationships, media, manually generated XML, or per-part formatting IDs. */
export class WordParts {
  private first?: Record<string, Uint8Array>
  private tail = ''
  private completed = false
  private joining = false
  private segments: Uint8Array[] = []
  private archive = new Zip((e, bytes, last) => {
    if (e) throw e
    this.segments.push(bytes)
    this.completed = last
  })
  private document = new ZipDeflate(documentPart, { level: 4 })
  add(bytes: Uint8Array, continuation: boolean, moreRows: boolean) {
    const files = unzipSync(bytes)
    const raw = strFromU8(files[documentPart])
    const start = raw.indexOf('<w:body>')
    const end = raw.lastIndexOf('<w:sectPr')
    if (start < 0 || end <= start || continuation !== this.joining) throw missing()
    const at = start + '<w:body>'.length
    if (!this.first) {
      this.first = files
      this.tail = raw.slice(end)
      this.archive.add(this.document)
      this.document.push(strToU8(raw.slice(0, at)))
    }
    let body = raw.slice(at, end)
    if (/<[^>]*\sr:(?:id|embed|link)=/.test(body)) throw missing()
    if (continuation) {
      // Leave the original column grid and one repeating header in place.
      const rowEnd = body.indexOf('</w:tr>')
      if (!body.startsWith('<w:tbl>') || rowEnd < 0) throw missing()
      body = body.slice(rowEnd + '</w:tr>'.length)
      if (!body.startsWith('<w:tr>')) throw missing()
    }
    if (moreRows) {
      const last = body.lastIndexOf('</w:tbl>')
      if (last < 0 || !body.slice(0, last).endsWith('</w:tr>')) throw missing()
      body = body.slice(0, last)
    }
    this.joining = moreRows
    this.document.push(strToU8(body))
  }
  finish() {
    if (!this.first || this.joining) throw missing()
    this.document.push(strToU8(this.tail), true)
    for (const [path, bytes] of Object.entries(this.first)) {
      if (path === documentPart || path.endsWith('/')) continue
      const part = new ZipDeflate(path, { level: 4 })
      this.archive.add(part)
      part.push(bytes, true)
    }
    this.archive.end()
    if (!this.completed) throw missing()
    const result = new Uint8Array(this.segments.reduce((n, part) => n + part.length, 0))
    let at = 0
    for (const part of this.segments) {
      result.set(part, at)
      at += part.length
    }
    return result
  }
  stop() {
    this.archive.terminate()
    this.first = undefined
    this.segments = []
  }
}
