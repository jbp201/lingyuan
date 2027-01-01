import type { ChatEntry } from '../core/types'

// The prefix travels with the local draft. The stored question and wire
// message contain the user's text only. The flag belongs to one turn.
const directive = /^\/fresh(?:\s+|$)/iu
export function freshRequest(text: string) {
  return directive.test(text.trimStart())
}

export function withoutDirective(text: string) {
  return freshRequest(text) ? text.trimStart().replace(directive, '') : text
}

export function freshDraft(text: string) {
  return '/fresh ' + withoutDirective(text)
}

export function restoreQuestion(row: Pick<ChatEntry, 'text' | 'freshTurn'>, draft = '', joiner = '\n\n') {
  if (!row.freshTurn) return [draft, row.text].filter(Boolean).join(joiner)
  return freshDraft([withoutDirective(draft), row.text].filter(Boolean).join(joiner))
}
