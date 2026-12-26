import { randomUUID } from "node:crypto"
import type { Space } from "@quietowl/ontology"
import {
  feedLimit,
  providers,
  type Snapshot,
  type Capture,
  type Query,
  type Watch,
  type XProgress,
  type XProfile,
} from "@quietowl/observation"
import type { Sql } from "./database.ts"

export async function xProfiles(tx: Sql, space: Space) {
  return tx.rows<XProfile>(
    'SELECT entity_id AS "entityId",handle,account_id AS "accountId" FROM qo_profile WHERE space=$1 AND platform=$2 ORDER BY handle',
    [space, "x"],
  )
}

export async function saveXProfile(
  tx: Sql,
  space: Space,
  entityId: string,
  handle: string,
  accountId?: string,
) {
  const saved = await tx.rows(
    `INSERT INTO qo_profile(space,entity_id,platform,handle,account_id) VALUES($1,$2,'x',$3,$4)
    ON CONFLICT (space,platform,handle) DO UPDATE SET account_id=COALESCE(qo_profile.account_id,excluded.account_id)
    WHERE qo_profile.entity_id=excluded.entity_id AND
      (qo_profile.account_id IS NULL OR excluded.account_id IS NULL OR qo_profile.account_id=excluded.account_id)
    RETURNING handle`,
    [space, entityId, handle, accountId ?? null],
  )
  return !!saved.length
}

export async function addWatch(
  tx: Sql,
  space: Space,
  entityId: string,
  spec: Query,
  minutes: number,
  now: Date,
  preview?: {
    omitted: Record<string, string>
    at: string
    count: number
    progress?: XProgress
    window?: Snapshot["window"]
  },
) {
  const query = JSON.stringify(spec)
  const [existing] = await tx.rows<{ id: string }>(
    "SELECT id FROM qo_watch WHERE space=$1 AND entity_id=$2 AND spec=$3",
    [space, entityId, query],
  )
  if (existing) return null
  const [channel] = await tx.rows<{ id: string }>(
    "SELECT channel_id AS id FROM qo_watch WHERE space=$1 AND spec=$2 LIMIT 1",
    [space, query],
  )
  const channelId = channel?.id ?? randomUUID()
  if (!channel)
    await tx.rows("INSERT INTO qo_entity(space,id,name,kind) VALUES ($1,$2,$3,'channel')", [
      space,
      channelId,
      (providers[spec.provider] + " · " + spec.target).slice(0, 80),
    ])
  const id = randomUUID()
  await tx.rows(
    "INSERT INTO qo_watch(space,id,entity_id,channel_id,spec,minutes,next_at,initial_omissions,last_at,last_count,reader_progress,feed_limit,last_window) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
    [
      space,
      id,
      entityId,
      channelId,
      query,
      minutes,
      new Date(+now + (preview ? minutes * 60000 : 0)).toISOString(),
      JSON.stringify(preview?.omitted ?? {}),
      preview?.at ?? null,
      preview?.count ?? null,
      preview?.progress ? JSON.stringify(preview.progress) : null,
      feedLimit,
      preview?.window ? JSON.stringify(preview.window) : null,
    ],
  )
  return id
}

export async function watches(tx: Sql, space: Space) {
  // A capture can also be attached to another entity by hand. Count only
  // revisions of the watched entity, including ones superseded since the run.
  const rows = await tx.rows<Watch & { channelId: string }>(
    `WITH changes AS (
      SELECT c.source_id, max(r.observed_at) AS last_change_at,
        (count(DISTINCT r.event_id) FILTER (WHERE c.id=w.cursor_id))::int AS changed
      FROM qo_revision r
      JOIN qo_capture c ON (c.space,c.id)=(r.space,r.capture_id)
      JOIN qo_watch w ON (w.space,w.id)=(c.space,c.source_id)
      JOIN qo_event e ON (e.space,e.id,e.entity_id)=(r.space,r.event_id,w.entity_id)
      WHERE r.space=$1 GROUP BY c.source_id
    )
    SELECT id, entity_id AS "entityId",channel_id AS "channelId",spec AS query,minutes AS "everyMinutes",active,
    next_at AS "nextAt",last_at AS "lastAt",last_error AS "lastError",last_count AS "lastCount",cursor_id AS cursor,last_window AS "window",
    last_change_at AS "lastChangeAt",
    CASE WHEN cursor_id IS NOT NULL AND last_error IS NULL THEN COALESCE(changed,0) END AS "lastChangedCount"
    FROM qo_watch LEFT JOIN changes ON source_id=id WHERE space=$1 ORDER BY active DESC,next_at,id`,
    [space],
  )
  return rows.map((w) => ({
    ...w,
    window: w.window ?? undefined,
    nextAt: new Date(w.nextAt).toISOString(),
    lastAt: w.lastAt ? new Date(w.lastAt).toISOString() : null,
    lastChangeAt: w.lastChangeAt ? new Date(w.lastChangeAt).toISOString() : null,
  }))
}

export async function isXWatch(tx: Sql, space: Space, id: string) {
  const matches = await tx.rows(
    "SELECT id FROM qo_watch WHERE space=$1 AND id=$2 AND spec->>'provider'='x'",
    [space, id],
  )
  return matches.length > 0
}

export async function toggleWatch(tx: Sql, space: Space, id: string, active: boolean, now: Date) {
  const updated = await tx.rows(
    "UPDATE qo_watch SET active=$3,next_at=$4,lease_id=NULL,lease_until=NULL WHERE space=$1 AND id=$2 RETURNING id",
    [space, id, active, now.toISOString()],
  )
  return updated.length > 0
}

export type Lease = {
  id: string
  token: string
  query: Query
  entityId: string
  omitted: Record<string, string>
  progress: XProgress | null
  priorLimit: number | null
  previousRead: Date | null
}
export async function claim(tx: Sql, space: Space, now: Date, watchId?: string) {
  const token = randomUUID()
  const rows = await tx.rows<Lease>(
    `WITH due AS (
    SELECT space,id FROM qo_watch WHERE space=$1 AND active AND (lease_until IS NULL OR lease_until<$2)
    AND (( $4::text IS NULL AND next_at <= $2) OR id=$4)
    ORDER BY next_at,id LIMIT 10 FOR UPDATE SKIP LOCKED)
    UPDATE qo_watch w SET lease_id=$3,lease_until=$2::timestamptz+interval '2 minutes'
    FROM due WHERE (w.space,w.id)=(due.space,due.id)
    RETURNING w.id,w.lease_id AS token,w.spec AS query,w.entity_id AS "entityId",w.initial_omissions AS omitted,w.reader_progress AS progress, w.feed_limit AS "priorLimit",
    COALESCE((SELECT c.observed_at FROM qo_capture c WHERE (c.space,c.id)=(w.space,w.cursor_id)),
             CASE WHEN w.last_error IS NULL THEN w.last_at END) AS "previousRead"`,
    [space, now.toISOString(), token, watchId ?? null],
  )
  return rows
}

export async function finish(tx: Sql, space: Space, lease: Lease, capture: Capture) {
  const success = capture.status === "ok"
  const updated = await tx.rows(
    `UPDATE qo_watch SET
    last_at=$4,next_at=$4::timestamptz+minutes*interval '1 minute',last_error=$5,
    last_count=$6,cursor_id=COALESCE($7,cursor_id),lease_id=NULL,lease_until=NULL,initial_omissions=$8,
    reader_progress=COALESCE($9::jsonb,reader_progress),feed_limit=COALESCE($10,feed_limit),last_window=COALESCE($11::jsonb,last_window)
    WHERE space=$1 AND id=$2 AND lease_id=$3 AND active RETURNING id`,
    [
      space,
      lease.id,
      lease.token,
      capture.observedAt,
      success ? null : capture.error,
      success ? capture.snapshot.items.length : null,
      success ? capture.id : null,
      JSON.stringify(lease.omitted),
      success && capture.snapshot.xProgress ? JSON.stringify(capture.snapshot.xProgress) : null,
      success ? feedLimit : null,
      success && capture.snapshot.window ? JSON.stringify(capture.snapshot.window) : null,
    ],
  )
  return updated.length === 1
}
