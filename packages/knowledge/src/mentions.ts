import type { Change, Entity, Goal, Space } from "@quietowl/ontology"
import { clipText, type Query, type SourceDocument } from "@quietowl/observation"
import { digest } from "./evidence.ts"
import type { Sql } from "./database.ts"

type Name = { key: string; pattern: RegExp; ids: string[] }
type Hit = {
  field: keyof SourceDocument
  offset: number
  before: string
  match: string
  after: string
}
const noSpaces = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}`
const word = String.raw`(?:(?![${noSpaces}])[\p{L}\p{N}\p{M}_])`
const boundary = new RegExp(word, "u")
const keyOf = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase()

// These are literal name mentions, never entity resolution. Do not use
// substring hits inside another word or interpret a name as a regex.
export function nameIndex(entities: Pick<Entity, "id" | "name">[]): Name[] {
  const names = new Map<string, string[]>()
  for (const entity of entities) {
    const key = keyOf(entity.name)
    if (Array.from(key).length < 2 || !/\p{L}/u.test(key)) continue
    const ids = names.get(key) ?? []
    ids.push(entity.id)
    names.set(key, ids)
  }
  return Array.from(names, ([key, ids]) => {
    const characters = Array.from(key)
    const left = boundary.test(characters[0]!) ? "(?<!" + word + ")" : ""
    const right = boundary.test(characters.at(-1)!) ? "(?!" + word + ")" : ""
    const literal = key.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&")
    return { key, ids, pattern: new RegExp(left + literal + right, "iu") }
  })
}

export async function activeNames(tx: Sql, space: Space) {
  return nameIndex(
    await tx.rows<Pick<Entity, "id" | "name">>(
      `SELECT DISTINCT e.id,e.name
    FROM qo_entity e JOIN qo_binding b ON (b.space,b.entity_id)=(e.space,e.id)
    JOIN qo_goal g ON (g.space,g.id)=(b.space,b.goal_id) WHERE e.space=$1 AND g.active`,
      [space],
    ),
  )
}

export function findNames(names: Name[], sourceEntity: string, doc: SourceDocument) {
  const hits: Array<{ key: string; hit: Hit }> = []
  for (const { key, pattern, ids } of names) {
    if (ids.includes(sourceEntity)) continue
    for (const field of ["title", "body", "summary"] as const) {
      const text = doc[field]
      const match = pattern.exec(text)
      if (!match) continue
      const offset = match.index
      let start = Math.max(0, offset - 90)
      if (/[\uDC00-\uDFFF]/.test(text[start] ?? "")) start--
      const rest = text.slice(offset + match[0].length)
      const after = clipText(rest, 110)
      hits.push({
        key,
        hit: {
          field,
          offset,
          before: (start ? "…" : "") + text.slice(start, offset),
          match: match[0],
          after: after + (after.length < rest.length ? "…" : ""),
        },
      })
      break
    }
  }
  return hits
}

export async function indexMentions(
  tx: Sql,
  space: Space,
  names: Name[],
  entityId: string,
  eventId: string,
  doc: SourceDocument,
  query: Query,
  itemKey: string,
) {
  const hits = findNames(names, entityId, doc)
  if (!hits.length) return
  // Search results may contain many publishers. Limit any history hint
  // to the same item unless the query identifies a specific source.
  const sourceKey = digest([
    query.provider,
    query.target,
    ["feed", "page", "x", "rsshub", "releases", "activity"].includes(query.provider) ? null : itemKey,
  ])
  await tx.rows(
    `INSERT INTO qo_mention(space,event_id,revision,name_key,source_key,hit)
    SELECT e.space,e.id,e.head,h.key,$3,h.hit FROM qo_event e
    CROSS JOIN jsonb_to_recordset($4::jsonb) AS h(key text,hit jsonb)
    WHERE e.space=$1 AND e.id=$2`,
    [space, eventId, sourceKey, JSON.stringify(hits)],
  )
}

type MentionRow = {
  eventId: string
  revision: number
  key: string
  hit: Hit
  lastChoice: string | null
  origin: string
  linked: string[]
}
type Context = { entities: Entity[]; goals: Goal[]; events: Change[] }

export async function readMentions(tx: Sql, space: Space, data: Context) {
  const scanned = data.events.filter((e) => e.evidence?.namesScanned !== undefined)
  const sources = [...new Set(scanned.map((e) => e.source))]
  const coverage = {
    count: scanned.length,
    sources,
    from: scanned.at(-1)?.observedAt,
    to: scanned[0]?.observedAt,
  }
  const active = new Set(
    data.goals.filter((g) => g.active).flatMap((g) => g.bindings.map((b) => b.entityId)),
  )
  const names = new Map(nameIndex(data.entities.filter((e) => active.has(e.id))).map((n) => [n.key, n.ids]))
  const events = new Map(scanned.map((e) => [e.id, e]))
  const rows = await tx.rows<MentionRow>(
    `SELECT m.event_id AS "eventId",m.revision,m.name_key AS key,m.hit,e.origin,
    (SELECT prior.chosen_entity FROM qo_mention prior WHERE prior.space=m.space AND prior.name_key=m.name_key
       AND prior.source_key=m.source_key AND prior.chosen_entity IS NOT NULL ORDER BY prior.reviewed_at DESC LIMIT 1) AS "lastChoice",
    ARRAY(SELECT other.entity_id FROM qo_event other WHERE other.space=e.space AND other.origin=e.origin
       AND (other.last_ingest=e.last_ingest OR other.last_source_at>e.last_source_at)) AS linked
    FROM qo_mention m JOIN qo_event e ON (m.space,m.event_id,m.revision)=(e.space,e.id,e.head)
    WHERE m.space=$1 AND m.reviewed_at IS NULL ORDER BY e.last_source_at DESC,e.id,m.name_key`,
    [space],
  )
  const seen = new Set<string>()
  const pending = rows.flatMap((row) => {
    const event = events.get(row.eventId)
    if (!event?.evidence || event.revision !== row.revision) return []
    const ids = names.get(row.key)
    if (!ids?.length || ids.some((id) => row.linked.includes(id))) return []
    const identity = JSON.stringify([row.origin, event.evidence.documentId, row.key])
    if (seen.has(identity)) return []
    seen.add(identity)
    const { key, hit, revision, eventId, lastChoice } = row
    return [
      {
        eventId,
        revision,
        key,
        hit,
        ids,
        lastChoice: lastChoice && ids.includes(lastChoice) ? lastChoice : null,
        title: event.title,
        url: event.url,
        source: event.source,
        observedAt: event.observedAt,
      },
    ]
  })
  return { coverage, pending }
}

export async function decideMention(
  tx: Sql,
  space: Space,
  ref: { eventId: string; revision: number; key: string; entityId: string | null },
  now: Date,
) {
  // Parallel monitors may receive the same item. Apply this decision to
  // that source item and identical version only, never to another title.
  await tx.rows(
    `UPDATE qo_mention m SET reviewed_at=$5,chosen_entity=$6 FROM qo_event e, qo_event source
    WHERE (m.space,m.event_id,m.revision)=(e.space,e.id,e.head) AND m.name_key=$4 AND m.reviewed_at IS NULL
    AND (source.space,source.id,source.head)=($1,$2,$3)
    AND (e.space,e.origin,e.last_ingest)=(source.space,source.origin,source.last_ingest)`,
    [space, ref.eventId, ref.revision, ref.key, now.toISOString(), ref.entityId],
  )
}
