import { platform } from '../platform'
import { scope, useStoreStatus, warn } from '../core/app'
import { intake } from '../ui/Intake'

let taking = false

async function foreground() {
  if (!document.hidden) return
  await new Promise<void>((resolve) => {
    const end = () => {
      if (document.hidden) return
      document.removeEventListener('visibilitychange', end)
      window.removeEventListener('lingyuan:scope-leave', cancel)
      resolve()
    }
    const cancel = () => {
      document.removeEventListener('visibilitychange', end)
      window.removeEventListener('lingyuan:scope-leave', cancel)
      resolve()
    }
    document.addEventListener('visibilitychange', end)
    window.addEventListener('lingyuan:scope-leave', cancel)
  })
}

export async function photoShortcut() {
  if (taking || !platform.capturePage) return
  const owner = scope()
  taking = true
  try {
    await foreground()
    if (document.hidden || scope() !== owner || !useStoreStatus.getState().ready) return
    const image = await platform.capturePage()
    if (scope() !== owner || !useStoreStatus.getState().ready) return
    const file = new File([Uint8Array.from(image.bytes)], image.name || '相机照片.jpg', {
      type: 'image/jpeg',
    })
    intake([file])
  } catch (e) {
    if (
      scope() !== owner ||
      (e as { code?: string })?.code === 'CANCELLED' ||
      (e instanceof Error && e.message.includes('取消'))
    )
      return
    warn(e)
  } finally {
    taking = false
  }
}
