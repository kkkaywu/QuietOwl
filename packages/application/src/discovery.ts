import { randomUUID } from "node:crypto"
import { z } from "zod"
import { createAssistant, defaultObjective, type Vectorize } from "@quietowl/intelligence"
import {
  catalog,
  feedLimit,
  isDirectory,
  isXReference,
  xHandle,
  xPersonName,
  querySchema,
  type Reader,
  type Capture,
} from "@quietowl/observation"
import { entityInput, idSchema, required, cleanText, goalInput, type GoalInput } from "@quietowl/ontology"
import {
  Conflict,
  compactItem,
  addWatch,
  digest,
  readData,
  requireEntity,
  saveCapture,
  saveEntity,
  saveGoal,
  saveXProfile,
  type Sql,
} from "@quietowl/knowledge"
import { collect, contentFingerprint, integrate } from "./collect.ts"
import { researchConfig, queueResearch } from "./research/control.ts"

const planning = z
  .object({ input: required(240), network: z.enum(["x", "x-name", "github"]).optional() })
  .strict()
const lookup = z
  .object({ query: querySchema, context: cleanText(240), allowPaidXRead: z.literal(true).optional() })
  .strict()
const selection = z
  .object({
    previewId: idSchema,
    watch: z.boolean(),
    indices: z
      .array(
        z
          .number()
          .int()
          .min(0)
          .max(feedLimit - 1),
      )
      .max(feedLimit),
  })
  .strict()
  .refine((value) => value.watch || value.indices.length > 0)
export const followSchema = z
  .object({
    action: z.literal("follow"),
    research: researchConfig.omit({ allowModel: true, useNotes: true }).optional(),
    subject: entityInput,
    existingId: idSchema.optional(),
    separate: z.boolean().optional(),
    goal: z.union([
      z.object({ name: required(60), objective: required(240) }).strict(),
      z.object({ id: idSchema, version: z.number().int().positive() }).strict(),
    ]),
    minutes: z.number().int().min(30).max(10080),
    selections: z
      .array(selection)
      .max(20)
      .refine((items) => new Set(items.map((i) => i.previewId)).size === items.length),
    withoutSources: z.boolean(),
    xProfiles: z
      .array(z.string().refine((value) => xHandle(value) === value, "请核对 X 用户名"))
      .max(20)
      .optional(),
    allowPaidXWatch: z.literal(true).optional(),
  })
  .strict()
  .refine((data) => data.withoutSources === (data.selections.length === 0), "请确认要保存的来源")
export type Follow = z.infer<typeof followSchema>
type Success = Extract<Capture, { status: "ok" }>
type Rank = Awaited<ReturnType<ReturnType<typeof createAssistant>["rank"]>>
export type Suggestion = Awaited<ReturnType<ReturnType<typeof createAssistant>["plan"]>> & {
  xHandle?: string
  xByName?: boolean
  chooseNetwork?: boolean
}
export type Preview =
  | { status: "error"; error: string }
  | ({
      status: "ok"
      id: string
      items: Success["snapshot"]["items"]
      coverage: string
      accountName?: string
    } & Rank)

export class ExpiredPreviews extends Conflict {
  readonly previewIds: string[]
  constructor(previewIds: string[]) {
    super("预览已经失效，请重新查询后再确认")
    this.previewIds = previewIds
  }
}

export function createDiscovery(reader: Reader, embed?: Vectorize, clock = () => new Date()) {
  const assistant = createAssistant(embed)
  // Preview bodies are short-lived and server-owned. Nothing enters a workspace before confirmation.
  const ttl = 30 * 60 * 1000
  const pending = new Map<
    string,
    { capture: Success; expires: number; timer: NodeJS.Timeout; bytes: number }
  >()
  const maxPreviewBytes = 32 * 1024 * 1024
  let usedBytes = 0
  function discard(id: string) {
    usedBytes -= pending.get(id)?.bytes ?? 0
    clearTimeout(pending.get(id)?.timer)
    pending.delete(id)
  }
  async function plan(raw: unknown): Promise<Suggestion> {
    const { input, network } = planning.parse(raw)
    const person = xPersonName(input, network)
    if (person || network === "x" || network === "x-name" || isXReference(input)) {
      const handle = person ? undefined : xHandle(input)
      if (!handle && !person) throw new Conflict("请输入 X 用户名、公开主页或帖子链接，例如 @XDevelopers")
      const name = person ?? "@" + handle
      return {
        name,
        kind: "person",
        mode: "rules",
        specific: false,
        uncertain: false,
        url: undefined,
        objective: defaultObjective(name, "person"),
        xHandle: handle,
        xByName: person ? true : undefined,
      }
    }
    if (
      input.normalize("NFKC").includes("://") &&
      (!/^https:\/\//i.test(input) || !querySchema.safeParse({ provider: "page", target: input }).success)
    )
      throw new Conflict("请单独填写无凭据的公开 HTTPS 地址")
    const suggestion = await assistant.plan(input)
    if (!network && input.trim().startsWith("@") && xHandle(input))
      return { ...suggestion, chooseNetwork: true }
    return suggestion
  }
  async function preview(raw: unknown): Promise<Preview> {
    const { query, context, allowPaidXRead } = lookup.parse(raw)
    if (query.provider === "x" && !allowPaidXRead) throw new Conflict("请先确认 X 官方 API 会按量计费")
    const capture = await collect(query, reader, clock)
    if (capture.status === "error") return { status: "error", error: capture.error }
    const { items, coverage } = capture.snapshot
    const ranking = await assistant.rank(query.target, context, items)
    for (const [id, value] of pending) if (value.expires <= +clock()) discard(id)
    const bytes = Buffer.byteLength(JSON.stringify(capture))
    if (bytes > maxPreviewBytes) return { status: "error", error: "本次预览内容过多，请缩小查询范围。" }
    while (pending.size && (pending.size >= 160 || usedBytes + bytes > maxPreviewBytes))
      discard(pending.keys().next().value!)
    usedBytes += bytes
    const id = capture.id
    const timer = setTimeout(() => discard(id), ttl).unref()
    pending.set(id, { capture, expires: +clock() + ttl, timer, bytes })
    return {
      id: capture.id,
      status: "ok",
      coverage,
      accountName: capture.snapshot.accountName,
      items: items.map((i) => compactItem(i, 280)),
      ...ranking,
    }
  }
  function resolve(selection: Follow["selections"][number]) {
    const capture = pending.get(selection.previewId)!.capture
    if (isDirectory(capture.query.provider)) throw new Conflict("资料目录只能用来核对身份，请选择具体来源")
    const indices = new Set(selection.indices)
    if ([...indices].some((i) => !capture.snapshot.items[i]))
      throw new Conflict("选择的条目已经变化，请重新查询")
    return { capture, indices, watch: selection.watch }
  }
  async function confirm(tx: Sql, c: Follow, now: Date) {
    const instant = +clock()
    const expired = c.selections
      .filter((s) => (pending.get(s.previewId)?.expires ?? 0) <= instant)
      .map((s) => s.previewId)
    if (expired.length) throw new ExpiredPreviews(expired)
    const choices = c.selections.map(resolve)
    const xReads = choices.filter((r) => r.capture.query.provider === "x")
    if (xReads.some((r) => r.watch) && !c.allowPaidXWatch)
      throw new Conflict("请确认持续读取 X 帖子会按量计费")
    const queries = new Set(
      choices.map((item) => digest([item.capture.query.provider, item.capture.query.target])),
    )
    if (queries.size !== choices.length) throw new Conflict("同一查询只需要选择一次")
    const { entities, goals } = await readData(tx, "personal")
    const entityId = c.existingId ?? randomUUID()
    if (c.existingId) {
      const old = await requireEntity(tx, "personal", entityId)
      if (old.kind !== c.subject.kind || old.name !== c.subject.name)
        throw new Conflict("对象与所选记录不一致，请重新确认")
    } else {
      const normal = (s: string) => s.normalize("NFKC").trim().toLowerCase()
      if (!c.separate && entities.some((e) => normal(e.name) === normal(c.subject.name)))
        throw new Conflict("已有同名对象，请确认是否使用已有对象")
      await saveEntity(tx, "personal", { ...c.subject, id: entityId })
    }
    const profileReads = choices.filter((r) => catalog[r.capture.query.provider].input === "xAccount")
    const handles = new Set([...(c.xProfiles ?? []), ...profileReads.map((r) => r.capture.query.target)])
    for (const handle of handles) {
      const accountId = xReads.find((r) => r.capture.query.target === handle)?.capture.snapshot.xProgress
        ?.accountId
      if (!(await saveXProfile(tx, "personal", entityId, handle, accountId)))
        throw new Conflict("该 X 用户名已关联其他对象或账号身份发生变化，请先核对已有记录")
    }
    const binding = { entityId, scope: "", role: "follows" as const, hours: 0 }
    const goal = c.goal
    let id: string
    if ("id" in goal) {
      const old = goals.find((g) => g.id === goal.id && g.active && g.version === goal.version)
      if (!old) throw new Conflict("目标已变化，请返回重新选择")
      if (old.bindings.some((b) => b.entityId === entityId)) id = old.id
      else {
        const data: GoalInput = goalInput.parse({
          name: old.name,
          objective: old.objective,
          active: true,
          considerations: old.considerations,
          bindings: [...old.bindings, binding],
        })
        id = await saveGoal(tx, "personal", data, goal)
      }
    } else {
      id = await saveGoal(tx, "personal", {
        ...goal,
        active: true,
        bindings: [binding],
        considerations: [],
      })
    }
    let watchCount = 0
    const changed = new Set<string>()
    for (const { capture, indices, watch } of choices) {
      const items = capture.snapshot.items
      if (watch) {
        const omitted = Object.fromEntries(
          items
            .filter((_, i) => !indices.has(i))
            .map((item) => [digest(item.key), contentFingerprint(item)]),
        )
        const watchId = await addWatch(tx, "personal", entityId, capture.query, c.minutes, now, {
          omitted,
          count: items.length,
          at: capture.observedAt,
          progress: capture.snapshot.xProgress,
          window: capture.snapshot.window,
        })
        if (!watchId) throw new Conflict("该对象已有相同监控，请取消重复选择")
        watchCount++
      }
      if (indices.size) {
        const selected = items.filter((_, i) => indices.has(i))
        const saved = {
          ...capture,
          id: randomUUID(),
          snapshot: {
            items: selected,
            window: capture.snapshot.window,
            coverage:
              capture.snapshot.coverage + " · 从 " + items.length + " 条预览中收录 " + indices.size + " 条",
          },
        }
        await saveCapture(tx, "personal", saved)
        for (const change of await integrate(tx, entityId, saved.id)) changed.add(change)
      }
    }
    if (c.research)
      await queueResearch(tx, entityId, { ...c.research, allowModel: false, useNotes: false }, now, true)
    return { id, entityId, watchCount, changed: [...changed] }
  }
  return { plan, preview, confirm, discard }
}
export type Discovery = ReturnType<typeof createDiscovery>
