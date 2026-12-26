import { z } from "zod"
import { idSchema } from "@quietowl/ontology"
import {
  canResearch,
  Conflict,
  digest,
  latestSources,
  researchJob,
  researchPrefs,
  researchHistory,
  workspace,
  directlyFollowed,
  researchExcerpt,
  type ResearchConfig,
  type ResearchJob,
  type ResearchHistory,
  type SourceEdition,
  type Sql,
  type Database,
} from "@quietowl/knowledge"
import { statements, visible } from "./evidence.ts"

const publicWords = (size: number) =>
  z
    .string()
    .trim()
    .max(size)
    .regex(/^[\p{L}\p{M}\p{N} ._\-@'’·&+()（）,，、]*$/u, "请只填公开姓名、机构或产品名")
    .refine((s) => !/\S@|https?:|www\.|[\w-]+\.(com|org|net|cn)\b/i.test(s), "请勿填写邮箱或网址")
export const researchConfig = z
  .object({
    name: publicWords(100).refine((s) => /[\p{L}\p{N}]{2}/u.test(s), "请填写要公开检索的姓名"),
    context: publicWords(80).default(""),
    useNotes: z.boolean().default(false),
    allowModel: z.boolean().default(false),
  })
  .strict()
const item = { id: idSchema }
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), ...item, config: researchConfig }).strict(),
  z.object({ action: z.enum(["pause", "resume", "refresh"]), ...item }).strict(),
  z.object({ action: z.literal("seen"), ...item, version: z.number().int().nonnegative() }).strict(),
  z
    .object({
      action: z.literal("review"),
      ...item,
      key: idSchema,
      revision: z.number().int().positive(),
      choice: z.enum(["exclude", "approve", "reset"]),
    })
    .strict(),
  z
    .object({
      action: z.literal("settings"),
      auto: z.boolean(),
      readLimit: z.number().int().min(0).max(50000),
      modelLimit: z.number().int().min(0).max(5000),
    })
    .strict(),
])
export type ResearchCommand = z.input<typeof command>
export type { ResearchConfig }
export type ResearchOptions = { engine: string; model?: string }
export const stamp = (c: ResearchConfig) => digest([c.name, c.context])
export function scoped(sources: SourceEdition[], c: ResearchConfig) {
  return sources.filter((s) => s.identity === stamp(c) && (c.useNotes || s.lead.via !== "notes"))
}

export async function recordVersion(
  tx: Sql,
  job: ResearchJob,
  before: SourceEdition[],
  after: SourceEdition[],
  now: Date,
  reason: ResearchHistory["delta"]["reason"],
) {
  const prev = statements(before),
    current = statements(after)
  const added = [...current.keys()].filter((k) => !prev.has(k))
  const removed = [...prev.keys()].filter((k) => !current.has(k))
  if (!added.length && !removed.length) return
  const keys = [...added, ...removed]
  const sources = [...new Set(keys.flatMap((k) => (current.get(k) ?? prev.get(k))!.refs.map((r) => r.key)))]
  const examples = [
    ...added.slice(0, 6).map((k) => ({ ...current.get(k)!.refs[0]!, added: true })),
    ...removed.slice(0, 6).map((k) => ({ ...prev.get(k)!.refs[0]!, added: false })),
  ]
  const delta = { added: added.length, removed: removed.length, reason, sources, keys, examples }
  const v = job.version + 1
  await tx.rows(
    "INSERT INTO qo_research_version(space,entity_id,version,created_at,delta) VALUES('personal',$1,$2,$3,$4)",
    [job.id, v, now, JSON.stringify(delta)],
  )
  await tx.rows("UPDATE qo_research_job SET version=$2 WHERE space='personal' AND entity_id=$1", [
    job.id,
    v,
  ])
}

// Called inside the follow transaction. No external reads may run until it commits.
export async function queueResearch(
  tx: Sql,
  id: string,
  c: ResearchJob["config"],
  now: Date,
  onlyNew = false,
) {
  if (!(await canResearch(tx, id))) throw new Conflict("仅可为主动关注的人物开启调研")
  const old = await researchJob(tx, id, true)
  if (old) {
    if (
      onlyNew ||
      (old.enabled &&
        old.config.grantedModel === c.grantedModel &&
        old.config.name === c.name &&
        old.config.context === c.context &&
        old.config.allowModel === c.allowModel &&
        old.config.useNotes === c.useNotes)
    )
      return
    const all = await latestSources(tx, id)
    await recordVersion(tx, old, scoped(all, old.config), scoped(all, c), now, "identity")
    await tx.rows(
      `UPDATE qo_research_job SET enabled=true,config=$2,due=$3,report=NULL,idle=0,lease=NULL,lease_until=NULL,
      last_full_at=NULL,last_at=NULL WHERE space='personal' AND entity_id=$1`,
      [id, JSON.stringify(c), now],
    )
  } else
    await tx.rows("INSERT INTO qo_research_job(space,entity_id,config,due) VALUES('personal',$1,$2,$3)", [
      id,
      JSON.stringify(c),
      now,
    ])
}

export async function changeResearch(db: Database, raw: unknown, options: ResearchOptions, now: Date) {
  const input = command.parse(raw)
  await db.transaction(async (tx) => {
    await workspace(tx, "personal", true)
    if (input.action === "settings") {
      if (input.modelLimit > 0 && !options.model) throw new Conflict("服务端没有配置分析模型")
      await tx.rows(
        `INSERT INTO qo_research_prefs(space,auto_start,read_limit,model_limit) VALUES('personal',$1,$2,$3)
        ON CONFLICT(space) DO UPDATE SET auto_start=$1,read_limit=$2,model_limit=$3`,
        [input.auto, input.readLimit, input.modelLimit],
      )
      return
    }
    const id = input.id
    if (input.action === "start") {
      if (input.config.allowModel && (!options.model || !(await researchPrefs(tx, now)).modelLimit))
        throw new Conflict("请先配置分析模型和每月调用上限")
      return queueResearch(
        tx,
        id,
        { ...input.config, grantedModel: input.config.allowModel ? options.model : undefined },
        now,
      )
    }
    const job = await researchJob(tx, id, true)
    if (!job) throw new Conflict("请先开启人物调研")
    if (input.action === "seen") {
      await tx.rows(
        "UPDATE qo_research_job SET seen=greatest(seen,$2) WHERE space='personal' AND entity_id=$1 AND version >= $2",
        [id, input.version],
      )
      return
    }
    if (input.action === "review") {
      const all = scoped(await latestSources(tx, id), job.config)
      const found = all.find((s) => s.key === input.key && s.revision === input.revision)
      if (!found || (input.choice === "approve" && (!found.findings.length || found.reason === "missing")))
        throw new Conflict("来源版本已变化或没有可归属的内容")
      if (input.choice === "reset")
        await tx.rows(
          "DELETE FROM qo_research_choice WHERE space='personal' AND entity_id=$1 AND source_key=$2",
          [id, input.key],
        )
      else
        await tx.rows(
          `INSERT INTO qo_research_choice(space,entity_id,source_key,revision,approved) VALUES('personal',$1,$2,$3,$4)
        ON CONFLICT(space,entity_id,source_key) DO UPDATE SET revision=$3,approved=$4`,
          [id, input.key, input.revision, input.choice === "approve"],
        )
      await recordVersion(tx, job, all, scoped(await latestSources(tx, id), job.config), now, "review")
      return
    }
    if (input.action === "pause") {
      await tx.rows(
        "UPDATE qo_research_job SET enabled=false,lease=NULL,lease_until=NULL WHERE space='personal' AND entity_id=$1",
        [id],
      )
      return
    }
    if (!(await canResearch(tx, id))) throw new Conflict("该人物目前没有有效的直接关注")
    if (!job.enabled && input.action !== "resume") throw new Conflict("调研已暂停")
    if (job.until && +job.until > +now) return
    if (input.action === "resume" && job.enabled) return
    await tx.rows(
      "UPDATE qo_research_job SET enabled=true,due=$2,lease=NULL,lease_until=NULL,last_full_at=NULL WHERE space='personal' AND entity_id=$1",
      [id, now],
    )
  })
}

export async function researchOverview(tx: Sql, now: Date, options: ResearchOptions) {
  const prefs = await researchPrefs(tx, now)
  const alerts = await tx.rows<{ id: string; version: number; added: number; removed: number }>(`
    SELECT j.entity_id AS id,j.version,(v.delta->>'added')::int AS added,(v.delta->>'removed')::int AS removed
    FROM qo_research_job j JOIN qo_research_version v USING(space,entity_id,version)
    WHERE j.space='personal' AND j.enabled AND j.version>j.seen AND v.delta->>'reason'='research' AND ${directlyFollowed}
    ORDER BY v.created_at DESC`)
  const configured = await tx.rows<{ id: string }>(
    "SELECT entity_id AS id FROM qo_research_job WHERE space='personal'",
  )
  return { ...prefs, ...options, alerts, configured: configured.map((row) => row.id) }
}
export type ResearchOverview = Awaited<ReturnType<typeof researchOverview>>

export async function readResearch(db: Database, id: string, now: Date, options: ResearchOptions) {
  return db.transaction(async (tx) => {
    await workspace(tx, "personal", true)
    const direct = await canResearch(tx, id)
    const job = await researchJob(tx, id)
    const prefs = await researchPrefs(tx, now)
    if (!job) return { direct, prefs, ...options, job: null }
    const rows = scoped(await latestSources(tx, id), job.config)
    const { grantedModel, ...config } = job.config
    const requiresConsent = config.allowModel && (!options.model || grantedModel !== options.model)
    for (const row of rows) {
      if (!config.allowModel || requiresConsent || !row.model?.startsWith(grantedModel + " / ")) {
        delete row.model
        for (const f of row.findings) delete f.summary
      }
    }
    const sources = rows
      .map(({ lead, doc, identity, ...s }) => ({ ...s, via: lead.via, included: visible(s) }))
      .sort(
        (a, b) =>
          (b.published || "").localeCompare(a.published || "") || b.observedAt.localeCompare(a.observedAt),
      )
    const statementsList = [
      ...statements(
        [...rows].sort((a, b) => (b.published || "").localeCompare(a.published || "")),
      ).entries(),
    ].map(([key, f]) => ({ ...f, key }))
    const status =
      !direct || !job.enabled
        ? "paused"
        : job.until && +job.until > +now
          ? "running"
          : +job.due <= +now
            ? "queued"
            : "idle"
    const history = await researchHistory(tx, id)
    const versions = history.versions.map((v) => ({
      ...v,
      comparisons: (v.delta.examples ?? []).flatMap((ref) => {
        const source = history.citations.find(
          (c) => c.key === ref.key && c.revision === ref.revision,
        )?.payload
        if (
          !source ||
          source.identity !== stamp(job.config) ||
          (!job.config.useNotes && source.lead.via === "notes") ||
          !rows.some((s) => s.key === ref.key && s.choice !== "excluded")
        )
          return []
        const f = source.findings[ref.index]
        return f
          ? [
              {
                ...ref,
                title: source.title,
                url: source.url,
                published: source.published,
                passage: f.passage,
                time: f.time,
                offset: f.offset,
              },
            ]
          : []
      }),
    }))
    return {
      direct,
      prefs,
      ...options,
      job: {
        version: job.version,
        seen: job.seen,
        config,
        requiresConsent,
        status,
        nextAt: job.due.toISOString(),
        lastAt: job.lastAt?.toISOString(),
        report: job.report,
        progress: status === "running" ? job.progress : null,
        sources,
        statements: statementsList,
        versions,
      },
    }
  })
}
export type ResearchView = Awaited<ReturnType<typeof readResearch>>
const locator = z.object({
  id: idSchema,
  key: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.coerce.number().int().positive().max(2147483647),
  index: z.coerce.number().int().min(0).max(7),
})
export async function readResearchExcerpt(db: Database, input: unknown) {
  const { id, key, revision, index } = locator.parse(input)
  return db.transaction(async (tx) => {
    const job = await researchJob(tx, id, true)
    if (!job || !(await canResearch(tx, id))) return
    return researchExcerpt(tx, id, key, revision, index, stamp(job.config), job.config.useNotes)
  })
}
export type ResearchExcerpt = NonNullable<Awaited<ReturnType<typeof readResearchExcerpt>>>
