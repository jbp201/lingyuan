import { localCatalog, useMarket } from '../catalog/market'
import { builtin } from '../core/skills'
import { prepareMethods } from './tool'

export async function methods(text: string, extra: boolean, active: () => boolean) {
  // The cache and bundled list share the catalogue signature verifier. Never
  // look in personal skills, favorites, workspace instructions or attachments.
  await localCatalog().catch(() => undefined)
  if (!active()) return
  const publicItems = useMarket.getState().catalog?.skills ?? []
  return prepareMethods([...builtin, ...publicItems], text, extra, active)
}
