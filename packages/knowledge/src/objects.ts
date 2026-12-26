import type { Space, Change } from "@quietowl/ontology"
import type { Sql } from "./database.ts"

// Keep the object's history available even when all of its goals have been paused.
// A revision is a change in our evidence. Its timestamp does not assert when it happened in the world.
export async function objectHistory(
  tx: Sql,
  space: Space,
  id: string,
  after?: { eventId: string; revision: number },
) {
  const limit = 30
  const rows = await tx.rows<{ payload: Change; current: boolean }>(
    `
    SELECT r.payload, (e.head=r.revision) AS current
    FROM qo_event e JOIN qo_revision r ON (e.space,e.id)=(r.space,r.event_id)
    WHERE e.space=$1 AND e.entity_id=$2
      AND ($3::text IS NULL OR (r.observed_at,r.event_id,r.revision) < (
        SELECT old.observed_at,old.event_id,old.revision FROM qo_revision old
        JOIN qo_event previous ON (previous.space,previous.id)=(old.space,old.event_id)
        WHERE old.space=$1 AND previous.entity_id=$2 AND old.event_id=$3 AND old.revision=$4))
    ORDER BY r.observed_at DESC,r.event_id DESC,r.revision DESC LIMIT $5`,
    [space, id, after?.eventId ?? null, after?.revision ?? null, limit + 1],
  )
  const entries = rows.slice(0, limit).map(({ payload, current }) => {
    const { id, revision, observedAt, title, source, url, certainty, summary, kind, scope } = payload
    return { id, revision, observedAt, title, source, url, certainty, summary, kind, scope, current }
  })
  const last = entries.at(-1)
  return { entries, next: rows.length > limit && last ? last.id + ":" + last.revision : null }
}
export type ObjectHistory = Awaited<ReturnType<typeof objectHistory>>
