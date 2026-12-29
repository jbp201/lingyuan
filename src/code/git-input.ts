import type { GitMessage } from './contracts'

const unsafe = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u

/** The renderer previews exactly the values that the project service accepts.
 * The service validates independently and never writes identity to Git config. */
export function gitMessage(value: GitMessage | undefined): GitMessage {
  if (
    !value ||
    typeof value.name !== 'string' ||
    typeof value.email !== 'string' ||
    typeof value.subject !== 'string' ||
    typeof value.body !== 'string'
  )
    throw new Error('请填写本次提交的作者和说明。')
  const name = value.name.trim(),
    email = value.email.trim(),
    subject = value.subject.trim()
  const body = value.body.replace(/\r\n?/g, '\n').trim()
  if (!name || name.length > 120 || unsafe.test(name) || /[<>]/.test(name))
    throw new Error('请填写有效的作者姓名，最多 120 个字符。')
  if (!email || email.length > 254 || unsafe.test(email) || !/^[^\s<>@]+@[^\s<>@]+$/.test(email))
    throw new Error('请填写用于本次提交的邮箱。')
  if (!subject || subject.length > 160 || unsafe.test(subject))
    throw new Error('提交标题应为一行文字，最多 160 个字符。')
  if (body.length > 6000 || unsafe.test(body.replace(/[\n\t]/g, '')))
    throw new Error('提交正文最多 6,000 个字符，不支持不可见控制符。')
  return { name, email, subject, body }
}
