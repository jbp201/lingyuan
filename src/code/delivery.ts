import { safeSegment } from './files'

const supported = new Set(['docx', 'pptx', 'xlsx', 'pdf', 'zip', 'csv', 'md', 'txt'])
const unsafe = /(?:^|\.)(?:cmd|bat|ps1|vbs|vbe|js|mjs|cjs|hta|html?|exe|com|msi|msp|scr|dll|lnk|url|reg|jar|app|apk|sh|py|env|pem|key|jks|pfx|p12|crt|cer|kdbx|keystore|htpasswd|docm|xlsm|pptm)(?:\.|$)/i
const privateLabel = /(?:^|[._ -])(?:passwords?|tokens?|credentials?|secrets?|private[ _-]?key|api[ _-]?key|id_(?:rsa|ed25519|ecdsa)|signing|keystore|auth)(?:[._ -]|$)/i

export function deliveryExtension(name: string) {
  if (typeof name !== 'string') throw new Error('请提供文件名。')
  const dot = name.lastIndexOf('.')
  const stem = name.slice(0, dot)
  const extension = name.slice(dot + 1).toLowerCase()
  const simple = name.normalize('NFKC')
  if (dot < 1 || name.length > 210 || name !== name.trim() || name.startsWith('.') ||
      !safeSegment(stem) || !safeSegment(stem.normalize('NFKC')) ||
      /[\p{Cf}\p{Cs}\\/]/u.test(simple) || unsafe.test(simple) || privateLabel.test(simple))
    throw new Error('请用不含路径、可执行后缀或敏感名称的普通文件名。')
  if (!supported.has(extension))
    throw new Error('项目交付支持 Word、PPTX、Excel、PDF、ZIP、CSV、Markdown 和 TXT。')
  return extension
}
