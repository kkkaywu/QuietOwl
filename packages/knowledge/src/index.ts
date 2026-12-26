import { randomUUID } from "node:crypto"
import { evidenceDelta } from "./evidence.ts"
import type {
  Change,
  ChangeInput,
  Evidence,
  Entity,
  Feedback,
  Goal,
  GoalInput,
  Judgement,
  Settings,
  Space,
} from "@quietowl/ontology"
import type { Sql } from "./database.ts"
export { connect, type Database, type Sql } from "./database.ts"
export * from "./watches.ts"
export * from "./evidence.ts"
export * from "./comparison.ts"
export * from "./mentions.ts"
export * from "./research.ts"
export { objectHistory, type ObjectHistory } from "./objects.ts"

export class Conflict extends Error {}
export async function initialize(
  tx: Sql,
  space: Space,
  settings: Settings,
  sampleTime: string | null = null,
) {
  const rows = await tx.rows(
    "INSERT INTO qo_workspace(space,settings,sample_time) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING space",
    [space, JSON.stringify(settings), sampleTime],
  )
  return rows.length > 0
}

export async function workspace(tx: Sql, space: Space, lock = false) {
  const [state] = await tx.rows<{ settings: Settings; sampleTime: string | null }>(
    'SELECT settings,sample_time AS "sampleTime" FROM qo_workspace WHERE space=$1' +
      (lock ? " FOR UPDATE" : ""),
    [space],
  )
  if (!state) throw new Conflict("空间不存在")
  return {
    ...state,
    settings: { ...state.settings, readingLanguage: state.settings.readingLanguage ?? "auto" },
  }
}

export async function saveEntity(tx: Sql, space: Space, entity: Entity) {
  const rows = await tx.rows(
    "INSERT INTO qo_entity(space,id,name,kind) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id",
    [space, entity.id, entity.name, entity.kind],
  )
  if (!rows.length) throw new Conflict("对象已存在，请从列表中选择")
}
export async function requireEntity(tx: Sql, space: Space, id: string) {
  const [row] = await tx.rows<Entity>("SELECT id,name,kind FROM qo_entity WHERE space=$1 AND id=$2", [
    space,
    id,
  ])
  if (!row) throw new Conflict("请选择当前空间的对象")
  return row
}

export async function saveGoal(
  tx: Sql,
  space: Space,
  goal: GoalInput,
  ref?: { id: string; version: number },
) {
  const id = ref?.id ?? randomUUID()
  const args = [space, id, goal.name, goal.objective, goal.active, JSON.stringify(goal.considerations)]
  if (ref) {
    const saved = await tx.rows(
      "UPDATE qo_goal SET name=$3,objective=$4,active=$5,considerations=$6,version=version+1 WHERE space=$1 AND id=$2 AND version=$7 RETURNING id",
      [...args, ref.version],
    )
    if (!saved.length) throw new Conflict("目标已改变，请刷新后重试")
    await tx.rows("DELETE FROM qo_binding WHERE space=$1 AND goal_id=$2", [space, id])
  } else {
    await tx.rows(
      "INSERT INTO qo_goal(space,id,name,objective,active,considerations,version) VALUES ($1,$2,$3,$4,$5,$6,1)",
      args,
    )
  }
  for (const [i, b] of goal.bindings.entries()) {
    await requireEntity(tx, space, b.entityId)
    await tx.rows(
      "INSERT INTO qo_binding(space,goal_id,entity_id,role,scope,hours,position) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [space, id, b.entityId, b.role, b.scope, b.hours, i],
    )
  }
  return id
}

type EventRef = { id: string; head: number; last_ingest: string | null; last_source_at: Date | null }
type Write =
  | { kind: "manual"; ref?: { id: string; revision: number } }
  | {
      kind: "capture"
      origin: string
      captureId: string
      fingerprint: string
      legacy: string
      evidence?: Evidence
    }
export async function recordChange(
  tx: Sql,
  space: Space,
  input: ChangeInput,
  observedAt: string,
  mode: Write,
) {
  const ref = mode.kind === "manual" ? mode.ref : undefined
  const observed = mode.kind === "capture" ? mode : null
  const origin = observed?.origin ?? randomUUID()
  if (!ref)
    await tx.rows(
      "INSERT INTO qo_event(space,id,entity_id,origin) VALUES ($1,$2,$3,$4) ON CONFLICT (space,entity_id,origin) DO NOTHING",
      [space, randomUUID(), input.entityId, origin],
    )
  const [event] = await tx.rows<EventRef>(
    "SELECT id,head,last_ingest,last_source_at FROM qo_event WHERE space=$1 AND entity_id=$2 AND " +
      (ref ? "id" : "origin") +
      "=$3 FOR UPDATE",
    [space, input.entityId, ref?.id ?? origin],
  )
  if (!event || (ref && ref.revision !== event.head)) throw new Conflict("原信息已更新，请刷新后检查修订")
  if (observed) {
    if (event.last_source_at && +event.last_source_at > +new Date(observedAt))
      return { id: event.id, changed: false }
    await tx.rows("UPDATE qo_event SET last_source_at=$3 WHERE space=$1 AND id=$2", [
      space,
      event.id,
      observedAt,
    ])
    if (event.last_ingest === observed.fingerprint) return { id: event.id, changed: false }
    // Old snapshots only retained an excerpt. A newly visible tail is not
    // evidence of an edit. Upgrade the baseline without touching history.
    if (observed.evidence && event.last_ingest === observed.legacy) {
      await tx.rows("UPDATE qo_event SET last_ingest=$3 WHERE space=$1 AND id=$2", [
        space,
        event.id,
        observed.fingerprint,
      ])
      return { id: event.id, changed: false }
    }
  }
  const evidence = observed?.evidence
  if (evidence && event.head) {
    const delta = await evidenceDelta(tx, space, event.last_ingest, evidence.documentId)
    if (delta && event.last_ingest) {
      evidence.delta = delta
      evidence.previousDocumentId = event.last_ingest
    }
    const [prior] = await tx.rows<{ manual: boolean }>(
      "SELECT capture_id IS NULL AS manual FROM qo_revision WHERE space=$1 AND event_id=$2 AND revision=$3",
      [space, event.id, event.head],
    )
    if (prior?.manual) evidence.followsManual = true
  }
  const change: Change = {
    ...input,
    ...(evidence ? { evidence } : {}),
    ...(evidence?.delta && evidence.delta.field !== "title" && evidence.delta.after
      ? { summary: evidence.delta.after }
      : {}),
    ...(evidence?.followsManual ? { certainty: "uncertain" as const } : {}),
    id: event.id,
    revision: event.head + 1,
    observedAt,
    captureId: observed?.captureId ?? null,
  }
  await tx.rows(
    "INSERT INTO qo_revision(space,event_id,revision,observed_at,capture_id,payload) VALUES ($1,$2,$3,$4,$5,$6)",
    [space, event.id, change.revision, observedAt, change.captureId, JSON.stringify(change)],
  )
  await tx.rows(
    "UPDATE qo_event SET head=$3,last_ingest=COALESCE($4,last_ingest) WHERE space=$1 AND id=$2",
    [space, event.id, change.revision, observed?.fingerprint ?? null],
  )
  return { id: event.id, changed: true }
}

export async function saveFeedback(tx: Sql, space: Space, entry: Feedback) {
  await tx.rows(
    "INSERT INTO qo_feedback(space,goal_id,event_id,revision,payload) VALUES ($1,$2,$3,$4,$5)",
    [space, entry.goalId, entry.eventId, entry.revision, JSON.stringify(entry)],
  )
}
export async function linkEvidence(tx: Sql, space: Space, entry: Judgement) {
  await tx.rows(
    "INSERT INTO qo_judgement(space,goal_id,consideration_id,event_id,revision,payload) VALUES ($1,$2,$3,$4,$5,$6)",
    [space, entry.goalId, entry.considerationId, entry.eventId, entry.revision, JSON.stringify(entry)],
  )
}

export async function payloads<T>(tx: Sql, sql: string, args: unknown[]) {
  return (await tx.rows<{ payload: T }>(sql, args)).map((row) => row.payload)
}

export async function timeline(tx: Sql, space: Space, id: string) {
  return payloads<Change>(
    tx,
    "SELECT payload FROM qo_revision WHERE space=$1 AND event_id=$2 ORDER BY revision DESC",
    [space, id],
  )
}

export async function feedbackHistory(tx: Sql, space: Space, id: string) {
  return payloads<Feedback>(
    tx,
    "SELECT payload FROM qo_feedback WHERE space=$1 AND event_id=$2 ORDER BY seq DESC",
    [space, id],
  )
}

export async function readData(tx: Sql, space: Space) {
  const entities = await tx.rows<Entity>(
    "SELECT id,name,kind FROM qo_entity WHERE space=$1 ORDER BY name,id",
    [space],
  )
  const goals = await tx.rows<Goal>(
    `SELECT g.id,g.name,g.objective,g.active,g.considerations,g.version,
    jsonb_agg(jsonb_build_object('entityId',b.entity_id,'scope',b.scope,'role',b.role,'hours',b.hours) ORDER BY b.position) AS bindings
    FROM qo_goal g JOIN qo_binding b ON (g.space,g.id)=(b.space,b.goal_id)
    WHERE g.space=$1 GROUP BY g.space,g.id ORDER BY g.name,g.id`,
    [space],
  )
  const events = await payloads<Change>(
    tx,
    `SELECT r.payload FROM qo_event e JOIN qo_revision r
    ON (e.space,e.id,e.head)=(r.space,r.event_id,r.revision) WHERE e.space=$1 ORDER BY r.observed_at DESC,e.id`,
    [space],
  )
  const feedback = await payloads<Feedback>(
    tx,
    `SELECT DISTINCT ON(f.goal_id,f.event_id) f.payload FROM qo_feedback f
    JOIN qo_event e ON (f.space,f.event_id,f.revision)=(e.space,e.id,e.head)
    WHERE f.space=$1 ORDER BY f.goal_id,f.event_id,f.seq DESC`,
    [space],
  )
  const links = await payloads<Judgement>(
    tx,
    `SELECT DISTINCT ON(goal_id,consideration_id,event_id) payload
    FROM qo_judgement WHERE space=$1 ORDER BY goal_id,consideration_id,event_id,seq DESC`,
    [space],
  )
  return { entities, goals, events, feedback, links: links.filter((link) => link.effect !== "clear") }
}

export type StateData = Awaited<ReturnType<typeof readData>>
