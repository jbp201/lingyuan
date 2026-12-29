import { useEffect, useState, useSyncExternalStore } from 'react'
import { Check } from 'lucide-react'
import Assemble from '../assemble'
import { AssembleDesk } from '../assemble/session'
import { assertOwner } from './work'
import { platform } from '../platform'
import { openStudio } from '../core/app'
import { Modal, Spinner, Confirm } from '../ui/primitives'
import { partDeck } from './plan'
import type { Proposal } from './retain'
import { revised } from './revise'
import type { Room } from './files'
import type { StudioRequest } from '../studio/contract'

type Props = {
  owner: string
  proposal: Proposal
  index: number
  room: Room
  update: (proposal: Proposal) => void
  close: () => void
}

export default function Refine(props: Props) {
  const [desk, setDesk] = useState<AssembleDesk>()
  useEffect(() => {
    const fresh = new AssembleDesk(props.owner)
    fresh.edit(partDeck(props.proposal.plan.parts[props.index], props.proposal.sources))
    setDesk(fresh)
    return () => fresh.dispose()
  }, [props.owner, props.proposal, props.index])
  return desk ? <Editor {...props} desk={desk} /> : <Spinner />
}
function Editor({ owner, proposal, index, room, update, close, desk }: Props & { desk: AssembleDesk }) {
  const { deck, progress } = useSyncExternalStore(desk.subscribe, desk.get)
  const [discard, ask] = useState(false)
  const [handoff, forward] = useState<Omit<StudioRequest, 'id'>>()
  const [problem, fail] = useState('')
  function dismiss() {
    if (progress) return desk.cancel()
    if (desk.canUndo || !deck.pages.length) ask(true)
    else close()
  }
  function apply() {
    try {
      assertOwner(owner)
      update(revised(proposal, index, deck, room))
    } catch (e) {
      fail(e instanceof Error ? e.message : '请检查当前副本。')
    }
  }
  return (
    <Modal
      wide
      title={proposal.plan.parts.length > 1 ? '精修第 ' + (index + 1) + ' 份' : '精修副本'}
      hint="独立组卷台，调整后返回排页预览。不会改变原来的组卷台。"
      extra="pdpl-refine"
      close={dismiss}
      foot={
        <>
          {problem && (
            <p className="pdpl-feedback" role="alert">
              {problem}
            </p>
          )}
          <button className="btn" disabled={!!progress} onClick={dismiss}>
            返回
          </button>
          <button className="btn primary" disabled={!!progress || !deck.pages.length} onClick={apply}>
            <Check size={16} />
            更新预览
          </button>
        </>
      }
    >
      <Assemble
        desk={desk}
        scope={owner}
        openStudio={(request) => {
          assertOwner(owner)
          forward(request)
        }}
        saveFile={async (name, mime, bytes) => {
          assertOwner(owner)
          await platform.saveFile(name, mime, bytes)
        }}
      />
      {discard && (
        <Confirm
          title="放弃副本里的调整？"
          action="放弃调整"
          danger
          close={() => ask(false)}
          confirm={close}
        >
          返回先前的排页方案。副本内未导出的调整不会保留。
        </Confirm>
      )}
      {handoff && (
        <Confirm
          title="转到科研办公？"
          action="导入并打开"
          close={() => forward(undefined)}
          confirm={() => {
            assertOwner(owner)
            openStudio(handoff)
          }}
        >
          将以独立作品打开这份 PDF，并关闭临时面板。要保留全部分卷的排页计划，请先返回更新预览。
        </Confirm>
      )}
    </Modal>
  )
}
