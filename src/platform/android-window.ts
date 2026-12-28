import type { PluginListenerHandle } from '@capacitor/core'
import './android-window.css'

export type AndroidWindowState = { keyboard: boolean; split: boolean }

function revealInput() {
  const input = document.activeElement
  if (
    !(input instanceof HTMLElement) ||
    !input.matches('input:not([type="hidden"]), textarea, [contenteditable="true"]')
  )
    return
  const viewport = window.visualViewport
  // Preserve an intentional pinch zoom or a large editor's own caret scrolling.
  if (viewport && Math.abs(viewport.scale - 1) > 0.025) return
  const rect = input.getBoundingClientRect()
  const top = viewport?.offsetTop ?? 0
  const bottom = top + (viewport?.height ?? window.innerHeight)
  if (!rect.width || !rect.height || rect.height > bottom - top - 20) return
  const panel = input.closest('.modal-scroll')?.getBoundingClientRect()
  const high = Math.max(top, panel?.top ?? top)
  const low = Math.min(bottom, panel?.bottom ?? bottom)
  if (rect.height > low - high - 16) return
  if (rect.bottom > low - 8 || rect.top < high + 8) {
    input.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }
}

/** Install once for this WebView. Native adjustResize already changes the available CSS height. */
export function watchAndroidWindow(
  listen: (fn: (state: AndroidWindowState) => void) => Promise<PluginListenerHandle>,
) {
  const root = document.documentElement
  root.toggleAttribute('data-ly-android', true)
  let settle: number | undefined
  const adjusted = () => {
    window.clearTimeout(settle)
    // Layout, IME and orientation events can arrive in separate animation frames.
    settle = window.setTimeout(revealInput, 105)
  }
  const listener = listen(({ keyboard, split }) => {
    root.toggleAttribute('data-ly-ime', keyboard)
    root.toggleAttribute('data-ly-split', split)
    adjusted()
  }).catch(() => undefined)
  window.addEventListener('resize', adjusted)
  window.visualViewport?.addEventListener('resize', adjusted)
  document.addEventListener('focusin', adjusted)
  if (import.meta.hot)
    import.meta.hot.dispose(() => {
      window.clearTimeout(settle)
      window.removeEventListener('resize', adjusted)
      window.visualViewport?.removeEventListener('resize', adjusted)
      document.removeEventListener('focusin', adjusted)
      void listener.then((handle) => handle?.remove())
    })
}
