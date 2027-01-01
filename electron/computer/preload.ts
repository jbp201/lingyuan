import { ipcRenderer } from 'electron'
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
  let gesture: Gesture | undefined
  const agreed = new WeakMap<HTMLInputElement, string>()
  const selected = new WeakMap<HTMLInputElement, string>()
  window.addEventListener(
    'click',
    (event) => {
      const input = event.target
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
          if (choice && selected.get(choice) === choice.value) agreed.set(input, choice.value)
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
        ipcRenderer.send(windowApproval, { runId, callId })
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
    return (
      choice.dataset.lyWindowMinimized !== 'true' && !!consent && agreed.get(consent) === command.choice
    )
  }
  const cancel = () => {
    gesture = undefined
    void ipcRenderer.invoke(windowChannel, { op: 'stop' }).catch(() => {})
  }
  for (const name of ['pagehide', 'beforeunload', 'lingyuan:scope-leave', 'lingyuan:sign-out'])
    window.addEventListener(name, cancel, true)
  return {
    async request(command) {
      if (!command || typeof command !== 'object') throw Error('无效的本机请求。')
      if (['windows', 'restore', 'grant', 'resume', 'inspect'].includes(command.op) && !trusted(command))
        throw Error('请在电脑操作面板中手动选择。')
      return ipcRenderer.invoke(windowChannel, command)
    },
    listen(listener) {
      const received = (_event: Electron.IpcRendererEvent, state: Pulse) => listener(state)
      ipcRenderer.on(windowUpdates, received)
      return () => ipcRenderer.removeListener(windowUpdates, received)
    },
  }
}
