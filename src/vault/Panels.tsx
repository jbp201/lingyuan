import type { ReactNode } from 'react'
import { Field } from '../ui/primitives'

export function SecretField({
  confirm = false,
  value,
  set,
}: {
  confirm?: boolean
  value: string
  set: (value: string) => void
}) {
  return (
    <Field label={confirm ? '再次输入口令' : '备份口令'}>
      <input
        aria-label={confirm ? '再次输入口令' : '备份口令'}
        type="password"
        minLength={8}
        maxLength={512}
        autoComplete="new-password"
        spellCheck={false}
        placeholder={confirm ? '请再输入一遍' : '至少 8 个字符，建议使用独立长口令'}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </Field>
  )
}

export function Panel({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="lyv-card">
      <h2>{title}</h2>
      {children}
    </section>
  )
}
