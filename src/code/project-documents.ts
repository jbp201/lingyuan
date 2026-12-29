import { safeSegment } from './files'

export const DOCUMENT_BYTES = 50 * 1024 * 1024
const supported = /\.(?:docx|xlsx|pptx|pdf)$/iu
const privateFile =
  /^(?:[.~]|(?:passwords?|passwd|tokens?|private[-_]?key|api[-_]?key|credentials?|secrets?)(?:\..*)?$)/iu

/** Only the document picker can request a binary Office/PDF snapshot.
 * These paths must never enter the editor's text read/write namespace. */
export function projectDocument(value: string) {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 600 ||
    !supported.test(value) ||
    /[\p{Cf}\p{Cs}]/u.test(value)
  )
    return false
  const parts = value.split('/')
  const file = parts.pop()!
  return (
    parts.length < 32 &&
    parts.every((part) => safeSegment(part) && !privateFile.test(part)) &&
    file.length <= 240 &&
    !privateFile.test(file) &&
    safeSegment(file.replace(supported, '.txt'))
  )
}
export function documentGroup(value: string) {
  if (/\.xlsx$/iu.test(value)) return '行'
  if (/\.docx$/iu.test(value)) return '段'
  return '页'
}
export function documentKind(value: string) {
  if (/\.xlsx$/iu.test(value)) return 'Excel 工作簿'
  if (/\.docx$/iu.test(value)) return 'Word 文稿'
  if (/\.pptx$/iu.test(value)) return 'PPT 演示'
  return 'PDF 文档'
}
