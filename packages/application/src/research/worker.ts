import { randomUUID } from "node:crypto"
import { z } from "zod"
import type { Vectorize } from "@quietowl/intelligence"
import {
  querySchema,
  type ResearchLead,
  type ResearchReader,
  type SearchRequest,
  type ResearchPage,
} from "@quietowl/observation"
import {
  canResearch,
  documentKey,
  latestSources,
  pageKey,
  researchJob,
  reserveJob,
  saveResearchPage,
  spend,
  xProfiles,
  workspace,
  type Database,
  type ResearchReport,
  type SourceEdition,
  type SourceInfo,
  type Finding,
  type ResearchJob,
} from "@quietowl/knowledge"
import { analyze, identity, rank, claimKey, visible } from "./evidence.ts"
import { recordVersion, scoped, stamp } from "./control.ts"

export interface ResearchModel {
  name: string
  summarize: (
    name: string,
    passages: Pick<Finding, "attribution" | "passage">[],
    language?: string,
  ) => Promise<unknown>
}
const summary = z
  .object({
    items: z
      .array(
        z
          .object({
            index: z.number().int().min(0).max(7),
            text: z
              .string()
              .trim()
              .min(1)
              .max(180)
              .refine((s) => !/[<>\u0000]|https?:\/\//i.test(s)),
          })
          .strict(),
      )
      .max(8),
  })
  .strict()
export type ResearchDependencies = {
  reader: ResearchReader
  notes?: (id: string) => Promise<ResearchLead[]>
  embed?: Vectorize
  model?: ResearchModel
  clock?: () => Date
}
const day = 86400000
type Update = { page: ResearchPage; info: SourceInfo }
class Cancelled extends Error {}
class Exhausted extends Error {}

function searchPlan(job: ResearchJob, now: Date): SearchRequest[] {
  const { full, alternate } = identity(job.config)
  const exact = '"' + full + '"'
  const signal = job.signalAt && (!job.lastAt || +job.signalAt > +job.lastAt)
  const verify = !job.fullAt || +now - +job.fullAt >= 30 * day
  const plan: SearchRequest[] = [{ kind: "web", term: exact }]
  if (verify || signal)
    plan.push({
      kind: "web",
      term: [exact, job.config.context, signal ? "announcement role correction" : "official"]
        .filter(Boolean)
        .join(" "),
    })
  plan.push({ kind: "podcasts", term: full })
  if (plan.length < 3 && alternate !== full)
    plan.push({ kind: "web", term: '"' + alternate + '" ' + job.config.context })
  return plan
}

function planLeads(
  hits: ResearchLead[],
  notes: ResearchLead[],
  past: SourceEdition[],
  config: ResearchJob["config"],
  now: Date,
  recheck: boolean,
) {
  const map = new Map<string, ResearchLead>()
  const known = new Map(past.map((row) => [pageKey(row.lead), row]))
  const add = (lead: ResearchLead) => {
    const key = pageKey(lead)
    if (known.get(key)?.choice === "excluded" || map.has(key)) return
    if (!querySchema.safeParse({ provider: "page", target: lead.url }).success) return
    map.set(key, lead)
  }
  const { names } = identity(config)
  const byName = (lead: ResearchLead) =>
    names.some((n) => lead.title.toLowerCase().includes(n.toLowerCase()))
  const prior = scoped(past, config).sort((a, b) => a.checkedAt.localeCompare(b.checkedAt))
  const due = prior.filter((s) => recheck || +now - Date.parse(s.checkedAt) >= 30 * day)
  // Recheck aged evidence even when it disappears from the search index.
  for (const row of due.slice(0, recheck ? 6 : 2)) add(row.lead)
  for (const note of notes.slice(0, 4))
    if (!known.has(pageKey(note)) || known.get(pageKey(note))?.identity !== stamp(config)) add(note)
  const newHits = hits.filter(
    (h) => !known.has(pageKey(h)) || known.get(pageKey(h))?.identity !== stamp(config),
  )
  const podcasts = newHits.filter((h) => h.via === "podcasts" && byName(h))
  const web = newHits.filter((h) => h.via === "web")
  for (const hit of web.filter(byName).slice(0, 2)) add(hit)
  for (const hit of podcasts.slice(0, 2)) add(hit)
  for (const hit of web) add(hit)
  for (const hit of podcasts) add(hit)
  for (const row of due.slice(2)) add(row.lead)
  for (const hit of hits)
    if (
      known.has(pageKey(hit)) &&
      (recheck || !prior.some((s) => s.key === pageKey(hit) && +now - Date.parse(s.checkedAt) < 7 * day))
    )
      add(hit)
  if (recheck) for (const note of notes) add(note)
  return [...map.values()].slice(0, 8)
}

export async function runResearch(db: Database, deps: ResearchDependencies) {
  const clock = deps.clock ?? (() => new Date())
  const token = randomUUID()
  const job = await db.transaction((tx) => reserveJob(tx, clock(), token))
  if (!job) return
  const { id, config } = job
  const report: ResearchReport = {
    queries: 0,
    pages: 0,
    added: 0,
    changed: 0,
    unchanged: 0,
    modelCalls: 0,
    problems: [],
    failures: 0,
    budget: false,
    localRank: false,
  }
  const warn = (message: string) => {
    if (!report.problems.includes(message) && report.problems.length < 10) report.problems.push(message)
  }
  async function begin(progress: string, kind: "reads" | "calls" = "reads", key?: string) {
    const available = await db.transaction(async (tx) => {
      const active = await researchJob(tx, id, true)
      if (
        active?.lease !== token ||
        !active.enabled ||
        !active.until ||
        +active.until <= +clock() ||
        !(await canResearch(tx, id))
      )
        throw new Cancelled()
      if (
        key &&
        (
          await tx.rows(
            "SELECT 1 FROM qo_research_choice WHERE space='personal' AND entity_id=$1 AND source_key=$2 AND NOT approved",
            [id, key],
          )
        ).length
      )
        return null
      await tx.rows("UPDATE qo_research_job SET progress=$2 WHERE entity_id=$1 AND space='personal'", [
        id,
        progress,
      ])
      return spend(tx, clock(), kind)
    })
    if (available === null) return false
    if (!available) throw new Exhausted()
    return true
  }
  const updates = new Map<string, Update>()
  let emptySearch = true
  let successfulSearch = 0
  try {
    const past = await latestSources(db, id)
    const language = (await workspace(db, "personal")).settings.readingLanguage
    const model = config.allowModel && config.grantedModel === deps.model?.name ? deps.model : undefined
    const modelTag = model ? model.name + " / " + language : undefined
    // A syndicated passage can acquire another citation without another model call.
    const cache = new Map<string, string>()
    if (modelTag)
      for (const source of scoped(past, config)) {
        if (!visible(source) || source.model !== modelTag) continue
        for (const f of source.findings) if (f.summary) cache.set(claimKey(f), f.summary)
      }
    if (config.allowModel && !model) warn("模型配置已变化，请在调研设置中重新授权")
    const byKey = new Map(past.map((s) => [s.key, s]))
    const handles = (await xProfiles(db, "personal")).filter((p) => p.entityId === id).map((h) => h.handle)
    const notes = config.useNotes && deps.notes ? await deps.notes(id) : []
    const hits = new Map<string, ResearchLead>()
    const search = async (query: SearchRequest) => {
      await begin(query.kind === "web" ? "查找公开网页" : "查找发布者的访谈记录")
      report.queries++
      try {
        const items = await deps.reader.search(query)
        successfulSearch++
        for (const hit of items) hits.set(pageKey(hit), hit)
      } catch {
        report.failures++
        warn(query.kind === "web" ? "网页检索暂时不可用" : "播客目录暂时不可用")
      }
    }
    for (const query of searchPlan(job, clock())) await search(query)
    const { full, alternate, names } = identity(config)
    if (
      (!job.lastAt || job.idle >= 3) &&
      ![...hits.values()].some(
        (h) => h.via === "web" && names.some((n) => h.title.toLowerCase().includes(n.toLowerCase())),
      )
    ) {
      await search({ kind: "web", term: '"' + alternate + '" ' + config.context + " interview" })
    }
    emptySearch = hits.size === 0
    let ordered = [...hits.values()]
    let embed = deps.embed
    if (embed && ordered.length > 1) {
      try {
        ordered = await rank(ordered, full + " " + config.context, (h) => h.title, embed)
        report.localRank = true
      } catch {
        embed = undefined
        warn("本机排序不可用，已按检索结果顺序核对")
      }
    }
    const needsCheck = !job.fullAt || !!(job.signalAt && (!job.lastAt || job.signalAt > job.lastAt))
    const leads = planLeads(ordered, notes, past, config, clock(), needsCheck)
    for (const lead of leads) {
      const key = pageKey(lead)
      const old = byKey.get(key)
      if (!(await begin("核对原文 " + (report.pages + 1) + " / " + leads.length, "reads", key))) continue
      report.pages++
      let page: ResearchPage
      try {
        page = await deps.reader.read(lead)
      } catch {
        report.failures++
        warn(
          new URL(lead.episode?.feed ?? lead.url).hostname +
            (old ? " · 原文不可用，保留已有版本" : " · 未能核对原文"),
        )
        continue
      }
      const hash = documentKey(page)
      const reused =
        old &&
        !needsCheck &&
        old.doc === hash &&
        old.identity === stamp(config) &&
        old.url === page.url &&
        old.published === page.published
      let info: SourceInfo
      if (reused) {
        const { title, lead: original, url, reason, format, published, findings, identity, model } = old
        info = { title, lead: original, url, reason, format, published, findings, identity, model }
      } else {
        try {
          info = await analyze(config, page, lead, handles, embed)
        } catch {
          info = await analyze(config, page, lead, handles)
        }
      }
      if (!old && (info.reason === "missing" || !info.findings.length)) continue
      if (model && info.model !== modelTag && (info.reason === "handle" || info.reason === "context")) {
        const selected = info.findings.filter((f) => {
          if (f.kind === "mention") return false
          f.summary = cache.get(claimKey(f))
          if (f.summary) info.model = modelTag
          return !f.summary
        })
        if (selected.length)
          try {
            if (!(await begin("整理有原文依据的片段", "calls", key))) continue
            report.modelCalls++
            const result = summary.parse(
              await model.summarize(
                full,
                selected.map(({ passage, attribution }) => ({ passage, attribution })),
                language,
              ),
            )
            if (
              !result.items.length ||
              new Set(result.items.map((r) => r.index)).size !== result.items.length ||
              result.items.some((r) => !selected[r.index])
            )
              throw Error("无效的摘要引用")
            for (const { index, text } of result.items) {
              selected[index]!.summary = text
              cache.set(claimKey(selected[index]!), text)
            }
            info.model = modelTag
          } catch (error) {
            if (error instanceof Cancelled) throw error
            warn(
              error instanceof Exhausted
                ? "本月模型额度已用完，仅展示原文"
                : "模型未返回有效结果，仅展示原文",
            )
          }
      }
      updates.set(key, { info, page })
    }
  } catch (error) {
    if (error instanceof Cancelled) return
    if (error instanceof Exhausted) {
      report.budget = true
      warn("本月读取额度已用完，可调整额度或等待下月")
    } else {
      report.failures++
      warn("本轮未能完成，已保留上一版")
    }
  }
  const now = clock()
  return db.transaction(async (tx) => {
    const current = await researchJob(tx, id, true)
    if (
      current?.lease !== token ||
      !current.enabled ||
      !current.until ||
      +current.until <= +now ||
      !(await canResearch(tx, id))
    )
      return
    const all = await latestSources(tx, id)
    for (const [key, { info, page }] of updates) {
      const old = all.find((s) => s.key === key)
      if (old?.choice === "excluded") continue
      const result = await saveResearchPage(tx, id, key, old, page, info, now)
      report[result]++
    }
    const before = scoped(all, config),
      after = scoped(await latestSources(tx, id), config)
    await recordVersion(tx, current, before, after, now, "research")
    if (!after.length && !report.budget && successfulSearch)
      warn(emptySearch ? "暂时没有检索结果" : "目前没有能核对到本人的正文")
    const idle = report.added || report.changed ? 0 : job.idle + 1
    const failed = successfulSearch === 0 && !updates.size && report.failures > 0
    let next = new Date(+now + (failed && idle <= 2 ? 6 * 3600000 : idle >= 3 ? 7 * day : day))
    if (!job.fullAt || +now - +job.fullAt >= 30 * day) {
      if (successfulSearch) job.fullAt = now
    }
    if (current.signalAt && +current.signalAt > +(job.signalAt ?? 0)) next = new Date(+now + 300000)
    if (report.budget) next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
    await tx.rows(
      `UPDATE qo_research_job SET lease=NULL,lease_until=NULL,progress=NULL,due=$2,last_at=$3,
      last_full_at=$4,report=$5,idle=$6 WHERE space='personal' AND entity_id=$1`,
      [id, next, now, job.fullAt, JSON.stringify(report), idle],
    )
    return { id, report }
  })
}
