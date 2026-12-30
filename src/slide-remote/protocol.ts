// These two reserved chat slots are latest-value only. The existing paired LAN
// transport supplies identity and confidentiality. No file or thread IDs belong here.
export const controlSlot = 'ly_live_slides_v1'
export const pulseSlot = 'ly_live_slides_ping_v1'
export const inviteMs = 45000
export const staleMs = 8500
export const noteLimit = 2400
export const moveMs = 3500
export type Movement = 'next' | 'previous' | 'blank' | 'restore'
export type Position = {
  page: number
  pages: number
  step: number
  steps: number
  black: boolean
  picking: boolean
}
export type View = Position & { canBlank: boolean; note?: string }
type Session = { type: 'slide-live'; session: string }
type Auth = { phone: string }
export type SlidePacket = Session &
  (
    | { op: 'invite' | 'end' }
    | (Auth & { op: 'accept' })
    | (Auth & { op: 'pulse'; lease: string })
    | (Auth & { op: 'move'; lease: string; sequence: number; revision: number; move: Movement })
    | (Auth & { op: 'state'; lease: string; sequence: number; revision: number; order: number; view: View })
  )
export const slideSlot = (frame: SlidePacket) => (frame.op === 'pulse' ? pulseSlot : controlSlot)
const identifier = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(v)
const integer = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max
const fields = (value: object, ...keys: string[]) => Object.keys(value).every((k) => keys.includes(k))
function isView(v: View) {
  return (
    !!v &&
    typeof v === 'object' &&
    fields(v, 'page', 'pages', 'step', 'steps', 'black', 'picking', 'canBlank', 'note') &&
    integer(v.pages, 1, 100000) &&
    integer(v.page, 1, v.pages) &&
    integer(v.steps, 1, 100000) &&
    integer(v.step, 1, v.steps) &&
    typeof v.black === 'boolean' &&
    typeof v.picking === 'boolean' &&
    typeof v.canBlank === 'boolean' &&
    (v.note === undefined ||
      (!v.black && !v.picking && typeof v.note === 'string' && v.note.length <= noteLimit))
  )
}

// Reject additional payload fields instead of inadvertently accepting slide data.
export function readSlide(raw: unknown): SlidePacket | undefined {
  if (!raw || typeof raw !== 'object') return
  const value = raw as SlidePacket
  if (value.type !== 'slide-live' || !identifier(value.session)) return
  const base = ['type', 'session', 'op']
  if (value.op === 'invite' || value.op === 'end') return fields(value, ...base) ? value : undefined
  if (!('phone' in value) || !identifier(value.phone)) return
  base.push('phone')
  if (value.op === 'accept') return fields(value, ...base) ? value : undefined
  if (!identifier(value.lease)) return
  base.push('lease')
  if (value.op === 'pulse') return fields(value, ...base) ? value : undefined
  if (!integer(value.revision, 1) || !integer(value.sequence)) return
  base.push('sequence', 'revision')
  if (
    value.op === 'move' &&
    fields(value, ...base, 'move') &&
    value.sequence > 0 &&
    (value.move === 'next' ||
      value.move === 'previous' ||
      value.move === 'blank' ||
      value.move === 'restore')
  )
    return value
  if (
    value.op === 'state' &&
    fields(value, ...base, 'order', 'view') &&
    integer(value.order, 1) &&
    isView(value.view)
  )
    return value
}

export function permitted(view: View, move: Movement) {
  if (view.picking) return false
  if (view.black) return move === 'restore' && view.canBlank
  if (move === 'blank') return view.canBlank
  if (move === 'next') return view.page < view.pages || view.step < view.steps
  return move === 'previous' && (view.page > 1 || view.step > 1)
}
