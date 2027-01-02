import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, CircleHelp, FilePenLine, Inbox, ShieldCheck } from 'lucide-react'
import {
  data,
  openThread,
  resumeDraft,
  threadById,
  toast,
  ui,
  useData,
  useStoreStatus,
  useUI,
  when,
} from '../../core/app'
import { useDeferredNotice } from '../../core/notifications'
import { useDraftList } from '../../core/drafts'
import { hub, useHub } from '../../sync/coordinator'
import { usePlanLinks } from '../../sync/plan-bridge'
import { DeviceActions } from '../../ui/DeviceActions'
import { DraftShelf } from '../../ui/DraftShelf'
import { openPendingTasks } from '../../ui/TaskCenter'
import { canResume, phoneNext, sameAction } from './next'
import { revealRequest } from './reveal'
import './home.css'
import './handheld.css'

function current() {
  const s = data()
  const plans = usePlanLinks.getState()
  const offer = s.layout?.showRecent !== false && canResume(ui(), s.defaultMode)
  const notice = useDeferredNotice.getState().target
  return phoneNext(
    s,
    hub(),
    plans.ready ? plans.links : [],
    offer ? useDraftList.getState().items : undefined,
    notice?.scope === useStoreStatus.getState().scope && notice.page === 'thread'
      ? notice.thread
      : undefined,
  )
}

export function usePhoneNext() {
  const session = useStoreStatus()
  const [left, leave] = useState<typeof session>()
  const live = useRef(true)
  useLayoutEffect(() => {
    live.current = true
    const retire = () => {
      live.current = false
      leave(session)
    }
    window.addEventListener('lingyuan:scope-leave', retire)
    window.addEventListener('lingyuan:sign-out', retire)
    return () => {
      live.current = false
      window.removeEventListener('lingyuan:scope-leave', retire)
      window.removeEventListener('lingyuan:sign-out', retire)
    }
  }, [session])
  const threads = useData((s) => s.threads)
  const sync = useData((s) => s.sync)
  const syncConversations = useData((s) => s.syncConversations)
  const allowDraft = useData((s) => s.layout?.showRecent !== false)
  const defaults = useData((s) => s.defaultMode)
  const resume = useUI((s) => allowDraft && canResume(s, defaults))
  const drafts = useDraftList((s) => (resume ? s.items : undefined))
  const loaded = useHub((s) => s.loaded)
  const peers = useHub((s) => s.peers)
  const reports = useHub((s) => s.reports)
  const requests = useHub((s) => s.requests)
  const plans = usePlanLinks((s) => (s.ready ? s.links : undefined))
  const notice = useDeferredNotice((s) =>
    s.target?.scope === session.scope && s.target.page === 'thread' ? s.target.thread : undefined,
  )
  const next = useMemo(
    () =>
      phoneNext(
        { threads, sync, syncConversations },
        { loaded, peers, reports, requests },
        plans || [],
        drafts,
        notice,
      ),
    [threads, sync, syncConversations, loaded, peers, reports, requests, plans, drafts, notice],
  )
  const active = left !== session && session.ready
  const here = () => active && live.current && useStoreStatus.getState() === session && ui().page === 'home'
  const open = () => {
    const action = next.first
    if (!action || !here()) return
    if (action.kind === 'saved') {
      const view = ui()
      const input = document.querySelector<HTMLTextAreaElement>('.ly-phone-dock [data-composer]')
      if (
        document.hidden ||
        view.activeDialog ||
        view.search ||
        view.sidebar ||
        document.querySelector('dialog[open]') ||
        !input ||
        input.disabled ||
        input.readOnly ||
        input.value
      )
        return
      // Android can reset the caret to 0 when focusing a pre-filled textarea.
      // Focus while empty so restoring the value leaves it at the end, without
      // a deferred selection write that could override the user's next tap.
      input.focus({ preventScroll: true })
      if (
        !here() ||
        ui() !== view ||
        document.activeElement !== input ||
        input.value ||
        drafts !== useDraftList.getState().items ||
        !sameAction(action, current().first)
      )
        return
      resumeDraft(action.key)
      const restored = ui()
      if (restored.draft)
        requestAnimationFrame(() => {
          // The collapsed editor now has its final height. Don't scroll away
          // from a fresh selection or a newer draft.
          if (
            here() &&
            ui() === restored &&
            document.activeElement === input &&
            input.selectionStart === input.value.length &&
            !input.scrollTop
          )
            input.scrollTop = input.scrollHeight
        })
      return
    }
    if (!sameAction(action, current().first)) return toast('待处理内容已变化，请重新查看。')
    if (action.kind === 'draft') {
      openThread(action.thread)
      requestAnimationFrame(() => {
        if (
          useStoreStatus.getState() === session &&
          ui().page === 'thread' &&
          ui().thread === action.thread &&
          !ui().activeDialog &&
          !ui().search &&
          !ui().sidebar &&
          !document.hidden &&
          !document.querySelector('dialog[open]')
        )
          document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus({ preventScroll: true })
      })
      return
    }
    const focus = threadById(action.thread)?.entries.at(-1)?.id === action.entry ? undefined : action.entry
    openThread(action.thread, focus)
    if (action.entry)
      revealRequest(
        action.entry,
        focus,
        () => useStoreStatus.getState() === session && sameAction(action, current().first),
      )
  }
  const all = () => {
    if (!here()) return
    const now = current()
    if (now.count) openPendingTasks(now.reviews > 0)
    else toast('待处理事项已更新。')
  }
  return { ...next, active, open, all, paired: loaded && peers.length > 0 }
}

export function PhoneNext({ state }: { state: ReturnType<typeof usePhoneNext> }) {
  const { active, first, count, handoffs, calendars, reviews, open, all, paired } = state
  if (!active || (!first && !count && !paired)) return null
  const draft = first?.kind === 'draft' || first?.kind === 'saved'
  const Icon = draft ? FilePenLine : first?.kind === 'question' ? CircleHelp : first ? ShieldCheck : Inbox
  const source = first?.from === 'desktop' ? '电脑' : first?.from === 'android' ? '另一台手机' : '本机'
  const label = draft
    ? first.kind === 'saved'
      ? '继续编辑'
      : '继续未发草稿'
    : first
      ? first.kind === 'question'
        ? source + (first.from === 'android' ? '等你回答' : '任务等你回答')
        : source + '任务待确认'
      : handoffs
        ? handoffs + ' 个接力请求'
        : calendars + ' 条日程待确认'
  const channel =
    first?.kind === 'saved'
      ? first.files
        ? first.files + ' 个附件'
        : '新对话'
      : first?.channel === 'lan'
        ? '局域网'
        : first?.channel === 'account'
          ? '账号接力'
          : '本机'
  const summary = [
    reviews && reviews + ' 项任务',
    handoffs && handoffs + ' 个接力请求',
    calendars && calendars + ' 条日程',
  ]
    .filter(Boolean)
    .join('、')
  return (
    <div className="ly-home-handoff">
      {(first || count > 0) && (
        <div className="ly-home-next" data-kind={first?.kind || 'inbox'}>
          <button
            type="button"
            key={first ? first.key + '/' + (first.thread ?? 'new') : 'inbox'}
            className="ly-home-open"
            onClick={first ? open : all}
          >
            <span className="ly-home-symbol">
              <Icon size={20} />
            </span>
            <span>
              <strong>{label}</strong>
              {first ? (
                <small>
                  {channel} · {when(first.at)}
                </small>
              ) : (
                !!(handoffs && calendars) && <small>另有 {calendars} 条日程待确认</small>
              )}
            </span>
            {!first && <span>全部待处理</span>}
            {first?.kind !== 'saved' && <ChevronRight size={16} />}
          </button>
          {first?.kind === 'saved' && <DraftShelf small />}
          {first && count > 0 && (
            <button
              className="ly-home-all"
              type="button"
              aria-label="全部待处理"
              aria-description={summary}
              onClick={all}
            >
              全部待处理{count > 1 && <span>{count > 99 ? '99+' : count}</span>}
            </button>
          )}
        </div>
      )}
      {paired && <DeviceActions home hideReview />}
    </div>
  )
}
