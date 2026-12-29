import { lazy, Suspense, useMemo, useState } from 'react'
import { Calculator } from 'lucide-react'
import type { ChatEntry, Thread } from '../core/types'
import { priorRequest } from '../core/recovery'
import { IconButton, Spinner } from '../ui/primitives'
import { evidence, mathText, question, typedExpression } from './observe'
import type { Line } from './math'

export const MathDesk = lazy(() => import('./Desk'))
const Verification = lazy(() => import('./Verification'))
export function ReviewButton({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const [opened, open] = useState(false)
  if (entry.state !== 'done' || !/[0-9０-９]/.test(entry.text)) return null
  return (
    <>
      <IconButton icon={Calculator} size={15} label="核算回答中的数字" onClick={() => open(true)} />
      {opened && (
        <Suspense fallback={<Spinner />}>
          <MathDesk initial={evidence(priorRequest(thread, entry), entry)} close={() => open(false)} />
        </Suspense>
      )}
    </>
  )
}

export function ReplyCheck({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const user = entry.state === 'done' && !entry.writingResult ? priorRequest(thread, entry) : undefined
  const items = useMemo<Line[]>(() => {
    if (!user || user.attachments?.some((v) => v.analysis)) return []
    if (
      !entry.steps?.some((s) => s.name === 'calculate') &&
      !mathText.test(entry.text) &&
      !mathText.test(user.text) &&
      !question.test(user.text) &&
      !(user.text.length < 240 && typedExpression(user.text).length)
    )
      return []
    return evidence(user, entry)
  }, [user, entry])
  return !items.length ? null : (
    <Suspense fallback={null}>
      <Verification items={items} />
    </Suspense>
  )
}
