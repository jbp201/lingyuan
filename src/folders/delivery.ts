import { call } from '../platform/desktop'
import { isDesktop, platform } from '../platform'
import { scope } from '../core/app'
import { ensureFolderReady, getWorkspace } from '../core/workspace'
import { deliveryExtension } from '../code/delivery'
import { ensureOwner, type FolderRef } from './state'

/** Only call for a user-initiated save. Never infer the destination from the last open editor. */
export async function saveToFolder(
  selection: FolderRef | undefined,
  name: string,
  mime: string,
  bytes: Uint8Array,
): Promise<{ name: string; inFolder: boolean; receipt?: string } | undefined> {
  const owner = scope()
  ensureOwner(owner)
  try {
    if (isDesktop && selection) {
      deliveryExtension(name)
      if (
        !/^[0-9a-f]{64}$/i.test(selection.id) &&
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(selection.id)
      )
        throw new Error('文件夹记录无效，请重新选择。')
    }
    if (isDesktop && selection && /^[0-9a-f]{64}$/i.test(selection.id)) {
      await ensureFolderReady(selection)
      ensureOwner(owner)
      const workspace = await getWorkspace()
      ensureOwner(owner)
      const result = await workspace.saveDelivery(selection.id, name, bytes)
      return result ? { name: result.name, receipt: result.receipt, inFolder: true } : undefined
    }
    if (isDesktop) {
      const saved = await call('file.deliver', { name, bytes })
      return saved && scope() === owner ? { ...saved, inFolder: false } : undefined
    }
    await platform.saveFile(name, mime, bytes)
    return { name, inFolder: false }
  } catch (error) {
    if (
      (error as { code?: string })?.code === 'CANCELLED' ||
      (error instanceof Error && (error.name === 'AbortError' || /^已取消保存[。.]?$/.test(error.message)))
    )
      return
    throw error
  }
}
