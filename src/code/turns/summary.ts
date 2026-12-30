import { diffLines } from 'diff'
import type { FilePatch, WriteStats } from '../contracts'

/** This optional summary stays with the local checkpoint. Receipt rendering never
 * needs to open the folder or decrypt old files merely to show the file list. */
export function changedLines(files: FilePatch[]): WriteStats[] {
  const stop = Date.now() + 90
  return files.map((file) => {
    const created = file.before === null
    if (created)
      return {
        created,
        added: file.text ? file.text.split('\n').length - Number(file.text.endsWith('\n')) : 0,
        removed: 0,
      }
    if (!file.before && !file.text) return { created, added: 0, removed: 0 }
    if (Date.now() >= stop || file.text.length + (file.before?.length ?? 0) > 220000) return { created }
    try {
      const diff = diffLines(file.before ?? '', file.text, {
        timeout: Math.max(1, Math.min(stop - Date.now(), 30)),
        maxEditLength: 2500,
      })
      if (!diff) return { created }
      let added = 0,
        removed = 0
      for (const step of diff) {
        if (step.added) added += step.count ?? 0
        if (step.removed) removed += step.count ?? 0
      }
      return { created, added, removed }
    } catch {
      return { created }
    }
  })
}
