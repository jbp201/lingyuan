import { readData, writeData } from '../core/storage'
import type { Work } from './model'

// A recovery belongs to an editing session, not just a work. Two conflicting
// sessions must never replace one another's unsaved changes.
export interface Recovery {
  ticket: string
  work: Work
  previous: number
  reason: string
  temporary?: boolean
}

const key = (scope: string) => 'studio/recovery/v1/' + encodeURIComponent(scope)
const volatile = new Map<string, Map<string, Recovery>>()
const writes = new Map<string, Promise<void>>()
const leaving = new Map<string, Set<Promise<void>>>()

function serialize<T>(scope: string, task: () => Promise<T>): Promise<T> {
  const job = (writes.get(scope) ?? Promise.resolve()).then(task)
  const done = job.then(
    () => {},
    () => {},
  )
  writes.set(scope, done)
  void done.then(() => {
    if (writes.get(scope) === done) writes.delete(scope)
  })
  return job
}

export function keepRecovery(scope: string, entry: Recovery) {
  return serialize(scope, async () => {
    try {
      const rows = await readData<Recovery[]>(key(scope), [])
      await writeData(key(scope), [entry, ...rows.filter((r) => r.ticket !== entry.ticket)])
      volatile.get(scope)?.delete(entry.ticket)
      return true
    } catch {
      // Quota failures can affect both databases. Keep a scoped in-process copy
      // so navigating away still allows the user to return and export it.
      const memory = volatile.get(scope) ?? new Map<string, Recovery>()
      memory.set(entry.ticket, { ...entry, temporary: true })
      volatile.set(scope, memory)
      return false
    }
  })
}

export function forgetRecovery(scope: string, ticket: string) {
  return serialize(scope, async () => {
    const rows = await readData<Recovery[]>(key(scope), [])
    const rest = rows.filter((r) => r.ticket !== ticket)
    if (rows.length !== rest.length) await writeData(key(scope), rest.length ? rest : null)
    volatile.get(scope)?.delete(ticket)
  })
}

// The next mount may be only one frame away. Wait for the outgoing editor's
// IndexedDB transaction or its fallback before listing or opening its works.
export function trackDeparture(scope: string, job: Promise<void>) {
  const jobs = leaving.get(scope) ?? new Set<Promise<void>>()
  leaving.set(scope, jobs)
  jobs.add(job)
  const remove = () => {
    jobs.delete(job)
    if (!jobs.size) leaving.delete(scope)
  }
  void job.then(remove, remove)
}

export async function waitForDeparture(scope: string) {
  const jobs = leaving.get(scope)
  if (jobs) await Promise.allSettled(jobs)
}

export async function recoveries(scope: string): Promise<Recovery[]> {
  await waitForDeparture(scope)
  return serialize(scope, async () => {
    const memory = volatile.get(scope)
    const rows = await readData<Recovery[]>(key(scope), []).catch((reason) => {
      if (!memory?.size) throw reason
      return []
    })
    return [...(memory?.values() ?? []), ...rows.filter((row) => !memory?.has(row.ticket))].sort(
      (a, b) => b.work.updatedAt - a.work.updatedAt,
    )
  })
}
