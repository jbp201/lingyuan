import { scope, useUI } from '../core/app'
import type { Attachment } from '../core/types'

// Attachment objects are not serialized with the PDF. As soon as an
// attachment leaves the live draft its original is no longer reusable.
let originals = new WeakMap<Attachment, { file: File; owner: string }>()
window.addEventListener('lingyuan:scope-leave', () => {
  originals = new WeakMap()
})
useUI.subscribe((next, before) => {
  if (before.attachments === next.attachments) return
  for (const old of before.attachments) if (!next.attachments.includes(old)) originals.delete(old)
})

export function rememberOriginal(owner: string, file: Attachment, bytes: Uint8Array) {
  if (
    owner !== scope() ||
    file.kind !== 'file' ||
    !/\.pdf$/iu.test(file.name) ||
    file.size !== bytes.byteLength
  )
    return
  const data =
    bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : Uint8Array.from(bytes)
  originals.set(file, { file: new File([data], file.name, { type: 'application/pdf' }), owner })
}
export function draftDocuments(files: Attachment[]) {
  const owner = scope()
  const list: File[] = []
  for (const item of files) {
    const doc = originals.get(item)
    if (doc?.owner === owner && !item.excerpt && item.name === doc.file.name && item.size === doc.file.size)
      list.push(doc.file)
  }
  return list
}

export function pageInstruction(text: string) {
  const s = text.trim().normalize('NFKC')
  if (
    !s ||
    s.length > 420 ||
    /[?？]|(?:怎么|怎样|如何|为什么|解释|教程|代码|示范|比较|对比|总结|分析|写一|润色|不要|无需|只想|先别|不必|整理成|文稿|Word|演示|脚本|Python|PPT|Excel|模板|翻译)/iu.test(
      s,
    )
  )
    return false
  if (
    /文字|数字|图片|图像|摘录|摘要|人名|表格|链接|名单|提纲|数据|信息|内容|题目|合同|解读|参考文献|引用|建议|字体|标注|水印|页眉|页脚|页码格式|页码错误|排版|\bOCR\b/iu.test(
      s,
    )
  )
    return false
  const action =
    /(?:合并|合成|拼接|合订|拆分|分卷|拆成|排页|重新排页|倒序|换页|调换|移到|旋转|右转|左转|各取)/u.test(
      s,
    ) ||
    /(?:取出|提取|删除|去掉|只留|保留|删掉).{0,12}(?:首页|尾页|奇数页|偶数页|[0-9一二三四五六七八九十]页)/u.test(
      s,
    )
  const reference = /(?:PDF|文件|页[码数序]?|文档|原件|这[几两三四五六七八九十\d]+[份个本])/iu.test(s)
  return (
    (action &&
      (reference ||
        /^(?:(?:按(?:当前|原)顺序|全部|直接|请|帮我)*)(?:合并|合订|拆分|拆成单页)[。.!！]*$/u.test(s))) ||
    /^[a-z]:[0-9*,@! -]+(?:[;|]\s*[a-z]:[0-9*,@! -]+)*$/iu.test(s)
  )
}
