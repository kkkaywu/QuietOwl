import type { ResearchLead, ResearchPage } from "@quietowl/observation"
import type { Sql } from "./database.ts"
import { digest, contentFingerprint } from "./evidence.ts"

export type ResearchConfig = {
  name: string
  context: string
  useNotes: boolean
  allowModel: boolean
}
export type Finding = {
  kind: "role" | "speech" | "work" | "mention"
  attribution: "speaker" | "publisher" | "show"
  passage: string
  offset: number
  time?: string
  topic: string
  summary?: string
}
export type SourceInfo = {
  identity: string
  lead: ResearchLead
  url: string
  title: string
  published: string | null
  format: ResearchPage["format"]
  reason: "handle" | "context" | "name" | "missing"
  findings: Finding[]
  model?: string
}
export type SourceEdition = SourceInfo & {
  key: string
  revision: number
  doc: string
  observedAt: string
  checkedAt: string
  choice: "approved" | "excluded" | null
}
export type ResearchReport = {
  queries: number
  pages: number
  added: number
  changed: number
  unchanged: number
  modelCalls: number
  problems: string[]
  failures: number
  budget: boolean
  localRank: boolean
}
export type ResearchJob = {
  id: string
  config: ResearchConfig & { grantedModel?: string }
  enabled: boolean
  due: Date
  lease: string | null
  until: Date | null
  lastAt: Date | null
  fullAt: Date | null
  version: number
  seen: number
  idle: number
  report: ResearchReport | null
  progress: string | null
  signalAt: Date | null
}
export type RevisionDelta = {
  added: number
  removed: number
  reason: "research" | "review" | "identity"
  sources: string[]
  keys: string[]
  examples: { added: boolean; key: string; revision: number; index: number }[]
}
export type ResearchHistory = { version: number; at: string; delta: RevisionDelta }
const jobColumns = `entity_id AS id, config, enabled, due, lease,lease_until AS until,
last_at AS "lastAt",last_full_at AS "fullAt", version,seen,idle,report,progress,signal_at AS "signalAt"`
export const directlyFollowed = `EXISTS (SELECT 1 FROM qo_binding b JOIN qo_goal g ON
  g.space=b.space AND g.id=b.goal_id JOIN qo_entity e ON e.space=b.space AND e.id=b.entity_id
  WHERE b.space='personal' AND b.entity_id=j.entity_id AND b.role='follows' AND g.active AND e.kind='person')`
export async function canResearch(tx: Sql, id: string) {
  const rows = await tx.rows("SELECT 1 FROM (SELECT $1::text AS entity_id) j WHERE " + directlyFollowed, [
    id,
  ])
  return !!rows.length
}
export async function researchJob(tx: Sql, id: string, lock = false) {
  return (
    await tx.rows<ResearchJob>(
      "SELECT " +
        jobColumns +
        " FROM qo_research_job WHERE space='personal' AND entity_id=$1" +
        (lock ? " FOR UPDATE" : ""),
      [id],
    )
  )[0]
}
export async function reserveJob(tx: Sql, now: Date, token: string) {
  const job = (
    await tx.rows<ResearchJob>(
      `SELECT ${jobColumns} FROM qo_research_job j
    WHERE space='personal' AND enabled AND due <= $1 AND (lease_until IS NULL OR lease_until <= $1)
    AND ${directlyFollowed} ORDER BY due,entity_id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [now],
    )
  )[0]
  if (!job) return
  await tx.rows(
    "UPDATE qo_research_job SET lease=$2,lease_until=$3,progress='核对已有资料' WHERE space='personal' AND entity_id=$1",
    [job.id, token, new Date(+now + 10 * 60000)],
  )
  return job
}
export async function researchPrefs(tx: Sql, now: Date) {
  const [row] = await tx.rows<{
    auto: boolean
    readLimit: number
    modelLimit: number
    reads: number
    calls: number
  }>(
    `
    SELECT COALESCE(auto_start,false) AS auto,COALESCE(read_limit,300) AS "readLimit",COALESCE(model_limit,0) AS "modelLimit",
      COALESCE(reads,0) AS reads, COALESCE(calls,0) AS calls
    FROM qo_workspace w LEFT JOIN qo_research_prefs p ON w.space=p.space
    LEFT JOIN qo_research_usage u ON w.space=u.space AND u.month=$1 WHERE w.space='personal'`,
    [now.toISOString().slice(0, 7)],
  )
  return row!
}
// Reserve before dispatch. A timeout or crash cannot refund an unknown charge.
export async function spend(tx: Sql, now: Date, kind: "reads" | "calls") {
  const prefs = await researchPrefs(tx, now)
  const cap = kind === "reads" ? prefs.readLimit : prefs.modelLimit
  if (cap <= 0) return false
  const rows = await tx.rows(
    `INSERT INTO qo_research_usage(space,month,${kind}) VALUES('personal',$1,1)
    ON CONFLICT(space,month) DO UPDATE SET ${kind}=qo_research_usage.${kind}+1
    WHERE qo_research_usage.${kind} < $2 RETURNING ${kind}`,
    [now.toISOString().slice(0, 7), cap],
  )
  return !!rows.length
}

export async function latestSources(tx: Sql, id: string) {
  const rows = await tx.rows<{
    key: string
    revision: number
    doc: string
    observedAt: Date
    checkedAt: Date
    payload: SourceInfo
    choice: SourceEdition["choice"]
  }>(
    `
    SELECT DISTINCT ON (s.source_key) s.source_key AS key,s.revision,s.document_id AS doc,
    s.observed_at AS "observedAt",s.checked_at AS "checkedAt",s.payload,
    CASE WHEN c.approved=false THEN 'excluded' WHEN c.revision=s.revision THEN 'approved' END AS choice
    FROM qo_research_source s LEFT JOIN qo_research_choice c USING(space,entity_id,source_key)
    WHERE s.space='personal' AND s.entity_id=$1 ORDER BY s.source_key,s.revision DESC`,
    [id],
  )
  return rows.map(({ payload, observedAt, checkedAt, ...r }): SourceEdition => ({
    ...payload,
    ...r,
    observedAt: observedAt.toISOString(),
    checkedAt: checkedAt.toISOString(),
  }))
}
export async function researchHistory(tx: Sql, id: string) {
  const versions = await tx.rows<ResearchHistory>(
    `SELECT version,created_at AS at,delta FROM qo_research_version
    WHERE space='personal' AND entity_id=$1 ORDER BY version DESC LIMIT 10`,
    [id],
  )
  const refs = versions.flatMap((v) => v.delta.examples ?? [])
  const citations = refs.length
    ? await tx.rows<{ key: string; revision: number; payload: SourceInfo }>(
        `
    SELECT s.source_key AS key,s.revision,s.payload FROM qo_research_source s
    WHERE s.space='personal' AND s.entity_id=$1 AND (s.source_key,s.revision) IN
    (SELECT key,revision FROM jsonb_to_recordset($2::jsonb) AS e(key text, revision int))`,
        [id, JSON.stringify(refs)],
      )
    : []
  return { versions, citations }
}
export function pageKey(lead: ResearchLead) {
  return digest(lead.episode ? [lead.episode.feed, lead.episode.guid] : lead.url)
}
// Source exclusions and the current identity scope also apply to past editions.
export async function researchExcerpt(
  tx: Sql,
  id: string,
  key: string,
  revision: number,
  index: number,
  identity: string,
  useNotes: boolean,
) {
  const [row] = await tx.rows<{ info: SourceInfo; body: string }>(
    `
    SELECT s.payload AS info,d.payload->>'body' AS body
    FROM qo_research_source s JOIN qo_document d ON d.space=s.space AND d.id=s.document_id
    LEFT JOIN qo_research_choice c ON c.space=s.space AND c.entity_id=s.entity_id AND c.source_key=s.source_key
    WHERE s.space='personal' AND s.entity_id=$1 AND s.source_key=$2 AND s.revision=$3
    AND c.approved IS NOT FALSE`,
    [id, key, revision],
  )
  if (!row || row.info.identity !== identity || (row.info.lead.via === "notes" && !useNotes)) return
  const evidence = row.info.findings[index]
  if (!evidence) return
  const { offset, passage } = evidence
  if (row.body.slice(offset, offset + passage.length) !== passage) return
  const end = offset + passage.length
  return {
    before: row.body.slice(Math.max(0, offset - 320), offset).toWellFormed(),
    passage,
    after: row.body.slice(end, end + 320).toWellFormed(),
  }
}
export function documentKey(page: ResearchPage) {
  return contentFingerprint({
    key: page.url,
    source: page.url,
    url: page.url,
    title: page.title,
    text: page.body,
    published: page.published,
  })
}
export async function saveResearchPage(
  tx: Sql,
  id: string,
  key: string,
  old: SourceEdition | undefined,
  page: ResearchPage,
  info: SourceInfo,
  now: Date,
) {
  const doc = documentKey(page)
  if (
    old &&
    old.identity === info.identity &&
    old.doc === doc &&
    old.published === info.published &&
    old.url === info.url &&
    old.model === info.model &&
    old.reason === info.reason &&
    old.lead.via === info.lead.via &&
    old.findings.length === info.findings.length &&
    old.findings.every((f, i) => {
      const next = info.findings[i]!
      return (
        f.kind === next.kind &&
        f.attribution === next.attribution &&
        f.passage === next.passage &&
        f.offset === next.offset &&
        f.topic === next.topic &&
        f.time === next.time &&
        f.summary === next.summary
      )
    })
  ) {
    await tx.rows(
      "UPDATE qo_research_source SET checked_at=$4 WHERE space='personal' AND entity_id=$1 AND source_key=$2 AND revision=$3",
      [id, key, old.revision, now],
    )
    return "unchanged"
  }
  await tx.rows(
    `INSERT INTO qo_document(space,id,payload) VALUES('personal',$1,$2)
    ON CONFLICT DO NOTHING`,
    [doc, JSON.stringify({ title: page.title, body: page.body, summary: "" })],
  )
  await tx.rows(
    `INSERT INTO qo_research_source(space,entity_id,source_key,revision,document_id,observed_at,checked_at,payload)
      VALUES ('personal',$1,$2,$3,$4,$5,$5,$6)`,
    [id, key, (old?.revision ?? 0) + 1, doc, now, JSON.stringify(info)],
  )
  return old ? "changed" : "added"
}
