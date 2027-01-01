import { ipcRenderer } from 'electron'
import { validLevel } from '../../src/computer/limits'
import { formApproval } from './form-approval'
import {
  windowApproval,
  windowChannel,
  windowUpdates,
  type ComputerBridge,
  type Pulse,
  type Request,
} from '../../src/computer/contracts'

type Gesture = { event: MouseEvent; button: HTMLButtonElement; dialog: HTMLDialogElement }
const selector = 'dialog.ly-window-panel[open]'
function visible(element: Element) {
  if (!element.isConnected || !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
    return false
  const r = element.getBoundingClientRect()
  return (
    r.width >= 1 &&
    r.height >= 1 &&
    element.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  )
}
const foreground = () => document.visibilityState === 'visible' && document.hasFocus()
const top = (dialog: HTMLDialogElement) =>
  foreground() &&
  dialog.matches(selector) &&
  dialog.matches(':modal') &&
  Array.from(document.querySelectorAll('dialog[open]')).at(-1) === dialog
/** The renderer can ask to prepare a preview, never to approve it.
 * Approvals originate here, synchronously with a real click or a keyboard
 * button activation. The generic request bridge has no equivalent channel. */
export function computerBridge(): ComputerBridge {
  const form = formApproval()
  let gesture: Gesture | undefined
  const agreed = new WeakMap<HTMLInputElement, { choice: string; level: string }>()
  const selected = new WeakMap<HTMLInputElement, string>()
  window.addEventListener(
    'click',
    (event) => {
      const input = event.target
      if (
        input instanceof HTMLInputElement &&
        input.matches('input[type="checkbox"][data-ly-form-control]')
      ) {
        if (
          event.isTrusted &&
          event.button === 0 &&
          navigator.userActivation.isActive &&
          foreground() &&
          !document.querySelector('dialog[open]') &&
          visible(input)
        )
          form.choose(input)
        return
      }
      if (input instanceof HTMLInputElement && input.matches('[data-ly-window],[data-ly-window-consent]')) {
        const container = input.closest<HTMLDialogElement>(selector)
        agreed.delete(input)
        selected.delete(input)
        if (
          !event.isTrusted ||
          event.button !== 0 ||
          !navigator.userActivation.isActive ||
          !input.checked ||
          !container ||
          !top(container) ||
          !visible(input)
        )
          return
        if (input.matches('input[type=radio][data-ly-window]')) selected.set(input, input.value)
        else if (input.matches('input[type=checkbox][data-ly-window-consent]')) {
          const choice = container.querySelector<HTMLInputElement>(
            'input[type=radio][data-ly-window]:checked',
          )
          const level = container.querySelector<HTMLInputElement>(
            'input[type=radio][data-ly-window-level]:checked',
          )
          if (
            choice &&
            selected.get(choice) === choice.value &&
            level &&
            visible(level) &&
            validLevel(level.value)
          )
            agreed.set(input, { choice: choice.value, level: level.value })
        }
        return
      }
      if (
        !event.isTrusted ||
        event.button !== 0 ||
        !(event.target instanceof Element) ||
        !foreground() ||
        !navigator.userActivation.isActive
      )
        return
      const button = event.target.closest<HTMLButtonElement>('button')
      if (!button || button.disabled || !visible(button)) return
      if (event.detail === 0 && document.activeElement !== button) return
      const { lyComputerApprove: callId, lyComputerRun: runId, lyWindowAction: op } = button.dataset
      if (callId && runId && button.closest('.approval') && !document.querySelector('dialog[open]')) {
        const selection = form.selection(button, runId, callId)
        if (selection !== false)
          ipcRenderer.send(windowApproval, { runId, callId, ...(selection && { selection }) })
        return
      }
      const dialog = button.closest<HTMLDialogElement>(selector)
      if (!op || !dialog || !top(dialog)) return
      const click = (gesture = { event, button, dialog })
      setTimeout(() => {
        if (gesture === click) gesture = undefined
      }, 0)
    },
    true,
  )
  function trusted(command: Request) {
    const click = gesture
    gesture = undefined
    if (
      !click ||
      click.event.eventPhase === Event.NONE ||
      !click.event.isTrusted ||
      !navigator.userActivation.isActive ||
      command.op !== click.button.dataset.lyWindowAction ||
      click.button.disabled ||
      !visible(click.button) ||
      !top(click.dialog)
    )
      return false
    if (command.op === 'windows')
      return (command.minimized === true) === (click.button.dataset.lyWindowMinimized === 'true')
    if (command.op === 'restrict')
      return validLevel(command.level) && click.button.dataset.lyWindowLevel === command.level
    if (command.op !== 'grant' && command.op !== 'restore') return true
    const choice = click.dialog.querySelector<HTMLInputElement>('input[type=radio][data-ly-window]:checked')
    if (
      !choice ||
      selected.get(choice) !== command.choice ||
      choice.value !== command.choice ||
      click.button.dataset.lyWindowChoice !== command.choice
    )
      return false
    if (command.op === 'restore') return choice.dataset.lyWindowMinimized === 'true'
    const consent = click.dialog.querySelector<HTMLInputElement>(
      'input[type=checkbox][data-ly-window-consent]:checked',
    )
    const level = click.dialog.querySelector<HTMLInputElement>(
      'input[type=radio][data-ly-window-level]:checked',
    )
    const approval = consent && agreed.get(consent)
    return (
      choice.dataset.lyWindowMinimized !== 'true' &&
      !!approval &&
      approval.choice === command.choice &&
      validLevel(command.level) &&
      approval.level === command.level &&
      level?.value === command.level &&
      click.button.dataset.lyWindowLevel === command.level
    )
  }
  const cancel = () => {
    gesture = undefined
    form.clear()
    void ipcRenderer.invoke(windowChannel, { op: 'stop' }).catch(() => {})
  }
  for (const name of ['pagehide', 'beforeunload', 'lingyuan:scope-leave', 'lingyuan:sign-out'])
    window.addEventListener(name, cancel, true)
  return {
    async request(command) {
      if (!command || typeof command !== 'object') throw Error('无效的本机请求。')
      if (
        ['windows', 'restore', 'grant', 'restrict', 'resume', 'inspect'].includes(command.op) &&
        !trusted(command)
      )
        throw Error('请在电脑操作面板中手动选择。')
      form.forget(command)
      const response = await ipcRenderer.invoke(windowChannel, command)
      form.remember(command, response)
      return response
    },
    listen(listener) {
      const received = (_event: Electron.IpcRendererEvent, state: Pulse) => listener(state)
      ipcRenderer.on(windowUpdates, received)
      return () => ipcRenderer.removeListener(windowUpdates, received)
    },
  }
}
