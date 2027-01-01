import type { Choice, FormPreview } from '../../src/computer/batch'
import type { Request, Response } from '../../src/computer/contracts'

type Sheet = {
  runId: string
  callId: string
  ticket: string
  form: FormPreview
  selected: Set<string>
}

function rendered(node: Element | null) {
  return (
    !!node &&
    node.isConnected &&
    node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    node.getBoundingClientRect().height > 0 &&
    node.getBoundingClientRect().width > 0
  )
}
function exact(scope: Element, selector: string, text: string) {
  const matches = scope.querySelectorAll(selector)
  return matches.length === 1 && rendered(matches[0]) && matches[0].textContent === text
}

// The isolated preload retains the proposed order and text. The only
// permitted edits to this approval are trusted changes to its checkboxes.
export function formApproval() {
  let live: Sheet | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  function clear() {
    live = undefined
    clearTimeout(timer)
  }
  function forget(request: Request) {
    if (request.op === 'execute' || request.op === 'drop') {
      if (request.ticket === live?.ticket) clear()
    } else if (request.op !== 'inspect') clear()
  }
  function remember(request: Request, response: Response) {
    if (
      request.op !== 'prepare' ||
      request.intent.action !== 'fill_form' ||
      !response.ticket ||
      !response.form
    )
      return
    clear()
    const { form, ticket } = response
    const left = form.expiresAt - Date.now()
    if (!Number.isFinite(left) || left <= 0 || form.rows.length < 2 || form.rows.length > 4) return
    live = {
      form,
      ticket,
      runId: request.runId,
      callId: request.callId,
      selected: new Set(form.rows.map((row) => row.control)),
    }
    timer = setTimeout(clear, Math.min(75000, left))
  }
  function choose(input: HTMLInputElement) {
    const id = input.dataset.lyFormControl
    if (
      !live ||
      !id ||
      !live.form.rows.some((row) => row.control === id) ||
      input.disabled ||
      input.closest<HTMLElement>('section.approval[data-ly-form]')?.dataset.lyForm !== live.form.nonce
    )
      return
    if (input.checked) live.selected.add(id)
    else live.selected.delete(id)
  }
  function selection(button: HTMLButtonElement, runId: string, callId: string): Choice | false | undefined {
    const card = button.closest<HTMLElement>('section.approval[data-ly-form]')
    if (!live) return card ? false : undefined
    const { form, selected } = live
    if (
      !card ||
      runId !== live.runId ||
      callId !== live.callId ||
      Date.now() >= form.expiresAt ||
      card.dataset.lyForm !== form.nonce ||
      !selected.size ||
      !exact(card, '[data-ly-form-window]', form.window) ||
      button.textContent !== '批准填写 ' + selected.size + ' 项'
    )
      return false
    const rows = card.querySelectorAll('[data-ly-form-row]')
    if (rows.length !== form.rows.length) return false
    const controls: string[] = []
    for (const [index, expected] of form.rows.entries()) {
      const row = rows[index]
      const input = row.querySelector<HTMLInputElement>('input[type="checkbox"][data-ly-form-control]')
      if (
        !input ||
        !rendered(input) ||
        input.disabled ||
        input.indeterminate ||
        input.dataset.lyFormControl !== expected.control ||
        input.checked !== selected.has(expected.control) ||
        !exact(row, '[data-ly-form-target]', expected.target) ||
        !exact(row, '[data-ly-form-position]', expected.position) ||
        !exact(row, '[data-ly-form-change]', expected.change)
      )
        return false
      if (input.checked) controls.push(expected.control)
    }
    return { nonce: form.nonce, controls }
  }
  return { clear, forget, remember, choose, selection }
}
