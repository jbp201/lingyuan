import type { ChatEntry } from './types'

// The newest queued turn is not necessarily the last item in a conversation.
// Use the same boundary for text, images and text extracted from older attachments.
export function inputForTurn(log: ChatEntry[], user: ChatEntry, model: string) {
  const at = log.findIndex((m) => m.id === user.id)
  const prior = log
    .slice(0, Math.max(0, at))
    .filter(
      (m) =>
        m.text && (!m.state || m.state === 'done' || (m.role === 'assistant' && m.state === 'stopped')),
    )
  const files = user.attachments ?? []
  const messages = [...prior, user].map((m) => ({
    role: m.role,
    content: m.text,
    reasoning: m.role === 'assistant' && m.model === model ? m.thinking : undefined,
    images: m.id === user.id ? files.flatMap((f) => (f.image ? [f.image] : [])) : undefined,
  }))
  const materials = files.filter((f) => f.text).map((f) => ({ id: f.id, name: f.name, text: f.text! }))
  for (const message of prior.slice(-10).reverse())
    for (const f of message.attachments ?? [])
      if (f.text && materials.length < 10 && !materials.some((i) => i.id === f.id))
        materials.push({ id: f.id, name: f.name, text: f.text })
  return { messages, materials }
}
