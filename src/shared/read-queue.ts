export const readWidth = 4

/** A key orders aliases of the same file. The workspace still validates
 * every path and lease at execution time. The key never selects a file. */
export function fileReadKey(path: string) {
  return path.replaceAll('\\', '/').normalize('NFC').toLowerCase()
}

/** A small read group and every exclusive operation have one common tail.
 * An edit submitted during reads sees all those reads finish first. */
export class WorkspaceQueue {
  #tail = Promise.resolve()
  #batch?: { ready: Promise<void>; keys: Set<string> }
  schedule<T>(key: string | undefined, run: () => Promise<T>): Promise<T> {
    let ready = this.#tail
    if (key) {
      const group = this.#batch
      if (!group || group.keys.has(key) || group.keys.size >= readWidth) {
        this.#batch = { ready, keys: new Set([key]) }
      } else {
        ready = group.ready
        group.keys.add(key)
      }
    } else this.#batch = undefined
    const operation = ready.then(run)
    const done = operation.then(
      () => undefined,
      () => undefined,
    )
    this.#tail = ready === this.#tail ? done : Promise.all([this.#tail, done]).then(() => undefined)
    return operation
  }
}
