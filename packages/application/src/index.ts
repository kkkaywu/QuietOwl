import { z } from "zod"
import {
  changeInput,
  entityInput,
  feedbackSchema,
  goalInput,
  idSchema,
  settingsSchema,
  judgementInput,
  type Change,
  type Entity,
  type Space,
} from "@quietowl/ontology"
import { isDirectory, querySchema, feedLimit, type Reader } from "@quietowl/observation"
import { followSchema, type Discovery } from "./discovery.ts"
export {
  createDiscovery,
  ExpiredPreviews,
  type Discovery,
  type Preview,
  type Suggestion,
  type Follow,
} from "./discovery.ts"
import { buildBriefs, nextDigest, levels, routes } from "@quietowl/attention"
import {
  addWatch,
  Conflict,
  getCapture,
  readData,
  readMentions,
  decideMention,
  recordChange,
  requireEntity,
  linkEvidence,
  saveEntity,
  saveFeedback,
  saveGoal,
  timeline,
  toggleWatch,
  watches,
  xProfiles,
  isXWatch,
  workspace,
  type Database,
} from "@quietowl/knowledge"
import { integrate, monitor, queryOnce } from "./collect.ts"

export { bootstrap } from "./sample.ts"
export { portraitNotes, type PortraitNotes } from "./portrait.ts"
export { runResearch, type ResearchDependencies, type ResearchModel } from "./research/worker.ts"
export {
  changeResearch,
  readResearch,
  readResearchExcerpt,
  researchOverview,
  type ResearchOptions,
  type ResearchView,
  type ResearchConfig,
  type ResearchOverview,
  type ResearchCommand,
  type ResearchExcerpt,
} from "./research/control.ts"
export { type Vectorize } from "@quietowl/intelligence"
export { monitor } from "./collect.ts"
export { Conflict } from "@quietowl/knowledge"
export { objectHistory, feedbackHistory, type ObjectHistory } from "@quietowl/knowledge"

const editRef = z.object({ id: idSchema, version: z.number().int().positive() })
export const commandSchema = z.discriminatedUnion("action", [
  followSchema,
  z.object({
    action: z.literal("goal"),
    goal: goalInput,
    ref: editRef.optional(),
    created: z.array(entityInput.extend({ id: idSchema })).max(32),
  }),
  z.object({
    action: z.literal("record"),
    change: changeInput,
    ref: z.object({ id: idSchema, revision: z.number().int().positive() }).optional(),
  }),
  z.object({
    action: z.literal("feedback"),
    entry: feedbackSchema,
    stage: z.string().max(180),
    goalVersion: z.number().int().positive(),
  }),
  z.object({ action: z.literal("judgement"), entry: judgementInput }),
  z.object({ action: z.literal("settings"), settings: settingsSchema }),
  z.object({ action: z.literal("query"), query: querySchema }),
  z
    .object({
      action: z.literal("mention"),
      eventId: idSchema,
      revision: z.number().int().positive(),
      key: z.string().min(1).max(240),
      entityId: idSchema.nullable(),
    })
    .strict(),
  z.object({
    action: z.literal("include"),
    entityId: idSchema,
    captureId: idSchema,
    indices: z.array(z.number().int().nonnegative()).min(1).max(feedLimit),
  }),
  z.object({
    action: z.literal("watch"),
    entityId: idSchema,
    query: querySchema,
    minutes: z.number().int().min(15).max(10080),
  }),
  z.object({
    action: z.literal("toggle"),
    id: idSchema,
    active: z.boolean(),
    allowPaidXWatch: z.literal(true).optional(),
  }),
  z.object({ action: z.literal("refresh"), id: idSchema, allowPaidXRead: z.literal(true).optional() }),
])
export type Command = z.infer<typeof commandSchema>

export async function readState(db: Database, space: Space, clock: () => Date = () => new Date()) {
  return db.transaction(async (tx) => {
    const { settings, sampleTime } = await workspace(tx, space, true)
    const now = sampleTime ? new Date(sampleTime) : clock()
    const data = await readData(tx, space)
    const briefs = buildBriefs(data, { settings, now })
    return {
      space,
      now: now.toISOString(),
      digestAt: nextDigest(now, settings).toISOString(),
      settings,
      engine: db.engine,
      entities: data.entities,
      goals: data.goals,
      briefs,
      mentions: await readMentions(tx, space, data),
      events: data.events.length,
      watches: await watches(tx, space),
      xProfiles: await xProfiles(tx, space),
    }
  })
}
export type State = Awaited<ReturnType<typeof readState>>

export async function execute(
  db: Database,
  space: Space,
  raw: unknown,
  reader: Reader,
  clock: () => Date = () => new Date(),
  discovery?: Discovery,
) {
  const c = commandSchema.parse(raw)
  if (
    space !== "personal" &&
    ["follow", "query", "include", "watch", "toggle", "refresh", "mention"].includes(c.action)
  )
    throw new Conflict("示例空间离线，请切换到我的空间")
  if ((c.action === "query" || c.action === "watch") && isDirectory(c.query.provider))
    throw new Conflict("请在添加关注中核对资料，再选择具体来源")
  if ((c.action === "query" || c.action === "watch") && c.query.provider === "rsshub")
    throw new Conflict("请在添加关注中核对 X 账号和 RSSHub 订阅")
  if ((c.action === "query" || c.action === "watch") && c.query.provider === "x")
    throw new Conflict("请在添加关注中核对 X 账号和按量计费提示")
  if (c.action === "query") return { capture: await queryOnce(db, c.query, reader, clock) }
  if (c.action === "refresh") {
    if (!c.allowPaidXRead && (await isXWatch(db, space, c.id)))
      throw new Conflict("请确认立即检查会调用按量计费的 X 官方 API")
    const [result] = await monitor(db, reader, clock, c.id)
    if (!result) throw new Conflict("监控状态已更新，本次结果未写入")
    return { changed: result.changed, error: result.error }
  }
  const result = await db.transaction(async (tx) => {
    const { settings, sampleTime } = await workspace(tx, space, true)
    const now = sampleTime ? new Date(sampleTime) : clock()
    switch (c.action) {
      case "follow":
        if (!discovery) throw new Conflict("请重新打开添加关注")
        return discovery.confirm(tx, c, now)
      case "mention": {
        const data = await readData(tx, space)
        const { pending } = await readMentions(tx, space, data)
        const entry = pending.find(
          (m) => m.eventId === c.eventId && m.revision === c.revision && m.key === c.key,
        )
        const event = data.events.find((e) => e.id === c.eventId && e.revision === c.revision)
        if (
          !entry ||
          !event?.captureId ||
          !event.evidence ||
          (c.entityId !== null && !entry.ids.includes(c.entityId))
        )
          throw new Conflict("候选或来源已变化，请刷新后核对")
        await decideMention(tx, space, c, now)
        const changed = c.entityId
          ? await integrate(tx, c.entityId, event.captureId, [event.evidence.itemIndex])
          : []
        return { changed }
      }
      case "goal": {
        for (const e of c.created) {
          if (!c.goal.bindings.some((b) => b.entityId === e.id))
            throw new Conflict("请将新增对象绑定到本次目标")
          await saveEntity(tx, space, e)
        }
        const id = await saveGoal(tx, space, c.goal, c.ref)
        return { id }
      }
      case "settings": {
        // A client from before reading preferences were introduced can
        // update its schedule without resetting an existing preference.
        const submitted = (raw as { settings: Record<string, unknown> }).settings
        const next = Object.hasOwn(submitted, "readingLanguage")
          ? c.settings
          : { ...c.settings, readingLanguage: settings.readingLanguage }
        await tx.rows("UPDATE qo_workspace SET settings=$2 WHERE space=$1", [space, JSON.stringify(next)])
        return {}
      }
      case "record": {
        await requireEntity(tx, space, c.change.entityId)
        return await recordChange(tx, space, c.change, now.toISOString(), { kind: "manual", ref: c.ref })
      }
      case "judgement": {
        const data = await readData(tx, space)
        const entry = c.entry
        const goal = data.goals.find(
          (g) => g.active && g.id === entry.goalId && g.version === entry.goalVersion,
        )
        const consideration = goal?.considerations.find((c) => c.id === entry.considerationId)
        const event = data.events.find((e) => e.id === entry.eventId && e.revision === entry.revision)
        if (!goal || !consideration || !event || !goal.bindings.some((b) => b.entityId === event.entityId))
          throw new Conflict("目标或材料已变化，请重新核对")
        await linkEvidence(tx, space, { ...entry, consideration, at: now.toISOString() })
        return {}
      }
      case "feedback": {
        const data = await readData(tx, space)
        const view = buildBriefs(data, { settings, now }).find((b) => b.event.id === c.entry.eventId)
        const assessment = view?.assessments.find((a) => a.goalId === c.entry.goalId)
        if (
          !view ||
          !assessment ||
          view.event.revision !== c.entry.revision ||
          assessment.stage !== c.stage ||
          assessment.goalVersion !== c.goalVersion
        )
          throw new Conflict("这条信息已变化，请刷新后再次确认")
        const { goalVersion, goalName, level, route, reason, explanation, timing, binding } = assessment
        await saveFeedback(tx, space, {
          ...c.entry,
          stage: assessment.stage,
          at: now.toISOString(),
          until: c.entry.action === "later" ? nextDigest(now, settings).toISOString() : null,
          decision: {
            goalVersion,
            goalName,
            level: assessment.applicability === "no" ? "不适用" : levels[level],
            route: routes[route],
            reason,
            explanation,
            nowHours: timing.nowHours,
            laterHours: timing.laterHours,
            requiredHours: binding.hours,
          },
        })
        return {}
      }
      case "include":
        return { changed: await integrate(tx, c.entityId, c.captureId, c.indices) }
      case "watch": {
        await requireEntity(tx, space, c.entityId)
        const id = await addWatch(tx, space, c.entityId, c.query, c.minutes, now)
        if (!id) throw new Conflict("同一对象已保存这个查询，可在信源中管理")
        return { id }
      }
      case "toggle": {
        if (c.active && !c.allowPaidXWatch && (await isXWatch(tx, space, c.id)))
          throw new Conflict("请确认恢复监控会调用按量计费的 X 官方 API")
        if (!(await toggleWatch(tx, space, c.id, c.active, now))) throw new Conflict("找不到该监控")
        return {}
      }
    }
  })
  if (c.action === "follow") for (const selected of c.selections) discovery?.discard(selected.previewId)
  return result
}
export type Reply = {
  id?: string
  entityId?: string
  watchCount?: number
  changed?: string[] | boolean
  capture?: Awaited<ReturnType<typeof getCapture>>
  error?: string | null
}
export type Revision = Change
export type { DocumentComparison } from "@quietowl/knowledge"
export type Subject = Entity
export { timeline }

export { chatInput, type ModelSettings, type Turn, type Thread, type Reference, type Update } from "./chat.ts"
