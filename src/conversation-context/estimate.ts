import type { ChatEntry, Thread } from '../core/types'
import type { Protocol, Route, Tool } from '../engine/contracts'
import { canReviewProjectImages, reviewSchema, reviewGuidance } from '../project-images/schema'
import { ordinaryPromptLength } from '../core/runner'
import { autoPalette } from '../core/task-mode'
import { questionTool } from '../core/questions'
import { progressTools } from '../task-progress/model'
import { workTools } from '../core/tools'
import { arithmeticTool } from '../calculation/tool'
import { plannerTools } from '../planner/tools'
import { createSceneTool } from '../creative/agent'
import { createBoardTool } from '../board/agent'
import { createCardsTool } from '../study/agent'
import { newFileTool } from '../delivery/files'
import { offerPageCheck, pageSchema } from '../code/page-check/schema'
import { drawingTool } from '../delivery/drawing'
import { layeredDrawing, separateCanvas } from '../delivery/file-intent'
import { focusOutput, deliverableTurn } from '../delivery/policy'
import { planTool } from '../plans/tools'
import { permittedTools } from '../engine/tools'
import { declareTools } from '../engine/wire'
import { canLookup, lookupSchema } from '../code/lookup/schema'
import { schema as layoutSchema } from '../code/layout-check/contract'
import { offerCheck, checkSchema } from '../office/verification/lane'
import { forGoal } from '../delivery-goal/model'
import { enableTeam, consultSchema } from '../team/consult/contract'
import { presentationSchema } from '../code/present/tool'
import { materialSchema, validSelection, readGuidance } from '../materials/segment-mode'
import { mayOfferTasks, taskSchema } from '../code/project-tasks/protocol'
import { caseOverhead, offerCases } from '../code/module-cases/schema'

function inert(): never {
  throw Error('仅核对上下文，不执行任务。')
}

/** For uncalibrated special turns, add these schemas to the dynamic estimate.
 * A recent fixed-size receipt already includes its tool declarations. */
export function dynamicOverhead(t: Thread, u: ChatEntry, route: Route) {
  const tools = progressTools(u)
  const canDraw = !!t.workspace && !t.origin && separateCanvas(u)
  const drawing = canDraw && (u.composerMode === 'auto' || !!u.goal)
  if (canDraw) tools.push(drawingTool(inert))
  if (!drawing && mayOfferTasks(t, u)) tools.push({ ...taskSchema, execute: inert })
  let guidance = 0
  if (!drawing && offerCases(t, u)) guidance += caseOverhead
  if (validSelection(u)) {
    tools.push({ ...materialSchema, execute: inert })
    guidance += readGuidance.length + 2
  }
  if (offerCheck(t, u)) tools.push({ ...checkSchema, execute: inert })
  if (deliverableTurn(u) && offerPageCheck(t, u)) tools.push({ ...pageSchema, execute: inert })
  if (enableTeam(t, u)) tools.push({ ...consultSchema, execute: inert })
  if (!drawing && canLookup(t, u)) {
    tools.push({ ...lookupSchema, execute: inert }, { ...layoutSchema, execute: inert })
    if (typeof window !== 'undefined' && window.lingyuan && canReviewProjectImages(route, u)) {
      tools.push({ ...reviewSchema, execute: inert })
      guidance += reviewGuidance.length + 2
    }
    if (u.mode === 'execute') tools.push({ ...presentationSchema, execute: inert })
  }
  return JSON.stringify(declareTools(tools, route.protocol)).length - 2 + guidance
}

/** Construct ordinary schemas locally, then discard them. No invocation,
 * attachment bytes, workspace access, native bridge or bound authorization.
 * Return a size only. Special tools use the prior-receipt estimate instead. */
export function ordinaryOverhead(t: Thread, u: ChatEntry, protocol: Protocol, textCount: number) {
  const n = ordinaryPromptLength(t, u)
  if (n === undefined || !u.mode) return
  let size = 2 // serialized empty tool declaration list
  if (u.mode !== 'chat') {
    const tools: Tool[] = [
      arithmeticTool,
      questionTool(inert),
      ...(validSelection(u) ? [{ ...materialSchema, execute: inert }] : []),
      ...progressTools(u),
      ...(offerCheck(t, u) ? [{ ...checkSchema, execute: inert }] : []),
      ...(enableTeam(t, u) ? [{ ...consultSchema, execute: inert }] : []),
      ...workTools(t.project, inert, true, u.text),
      ...plannerTools(''),
      createSceneTool(''),
      createBoardTool(''),
      createCardsTool({
        owner: '',
        entry: '',
        prompt: '',
        materials: Array.from({ length: textCount }, () => ({ text: '' })),
        lengths: inert,
      }),
    ]
    if (deliverableTurn(u)) {
      tools.push(newFileTool(inert))
      if (offerPageCheck(t, u)) tools.push({ ...pageSchema, execute: inert })
      if (!t.workspace && layeredDrawing(u)) tools.push(drawingTool(inert))
    }
    if (u.mode === 'plan') tools.push(planTool(false, inert))
    const allowed = permittedTools(u.mode, forGoal(focusOutput(autoPalette(tools, u, false), u), u))
    size = JSON.stringify(declareTools([...allowed.values()], protocol)).length
  }
  // buildPrompt joins the additional instruction slot with two line breaks.
  return size + n + 2
}
