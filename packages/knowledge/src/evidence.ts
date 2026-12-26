import { createHash } from "node:crypto"
import type { Evidence, EvidenceDelta, Space } from "@quietowl/ontology"
import {
  clipText,
  excerptLimit,
  type Observation,
  type Query,
  type SourceDocument,
  type Capture,
} from "@quietowl/observation"
import type { Sql } from "./database.ts"

export function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex")
}

export function materialOf(item: Observation): SourceDocument {
  return item.document ?? { title: item.title, body: item.text, summary: "" }
}

// The text identity deliberately excludes transport metadata. Two independent
// captures remain two provenance records even if they share the same bytes.
export function contentFingerprint(item: Observation) {
  const { title, body, summary } = materialOf(item)
  return "text-v2:" + digest([title, body, summary])
}

export function legacyFingerprint(item: Observation) {
  return (
    item.legacyFingerprint ??
    digest([item.title, item.previousExcerpt ?? item.text, item.url, item.source, item.published])
  )
}

export function sourceForm(provider: Query["provider"], doc: SourceDocument): Evidence["form"] {
  if (!doc.body) return doc.summary ? "summary" : "headline"
  if (provider === "rsshub" || provider === "x") return "post"
  if (provider === "papers") return "summary"
  return provider === "page" || provider === "feed" || provider === "releases" ? "body" : "description"
}

type Success = Extract<Capture, { status: "ok" }>
export function compactItem(item: Observation, limit = excerptLimit): Observation {
  const { title, key, source, url, published, related, alias } = item
  return {
    title,
    key,
    source,
    url,
    published,
    text: clipText(item.text, limit),
    ...(related ? { related } : {}),
    ...(alias ? { alias } : {}),
  }
}

export async function saveCapture(tx: Sql, space: Space, capture: Capture) {
  const slots: string[] = []
  const docs = new Map<string, SourceDocument>()
  const payload =
    capture.status !== "ok"
      ? capture
      : {
          ...capture,
          snapshot: {
            ...capture.snapshot,
            items: capture.snapshot.items.map((item) => {
              const id = contentFingerprint(item)
              slots.push(id)
              docs.set(id, materialOf(item))
              return { ...compactItem(item, 0), documentId: id, legacyFingerprint: legacyFingerprint(item) }
            }),
          },
        }
  await tx.rows(
    "INSERT INTO qo_capture(space,id,source_id,observed_at,status,payload) VALUES ($1,$2,$3,$4,$5,$6)",
    [space, capture.id, capture.sourceId, capture.observedAt, capture.status, JSON.stringify(payload)],
  )
  if (!slots.length) return
  // Lock documents in a stable order when captures share several texts.
  const rows = [...docs]
    .sort(([a], [b]) => (a < b ? -1 : a === b ? 0 : 1))
    .map(([id, payload]) => ({ id, payload }))
  await tx.rows(
    `INSERT INTO qo_document(space,id,payload)
    SELECT $1, d.id, d.payload FROM jsonb_to_recordset($2::jsonb) AS d(id text,payload jsonb)
    ORDER BY d.id ON CONFLICT DO NOTHING`,
    [space, JSON.stringify(rows)],
  )
  await tx.rows(
    `INSERT INTO qo_capture_item(space,capture_id,item_index,document_id)
    SELECT $1,$2,(i.n-1)::int,i.id FROM jsonb_array_elements_text($3::jsonb)
    WITH ORDINALITY AS i(id,n)`,
    [space, capture.id, JSON.stringify(slots)],
  )
}

async function hydrate(tx: Sql, space: Space, capture: Success) {
  const { items } = capture.snapshot
  if (!items.some((i) => i.documentId)) return
  const docs = await tx.rows<{ item_index: number; document_id: string; payload: SourceDocument }>(
    `SELECT i.item_index,i.document_id,d.payload
    FROM qo_capture_item i JOIN qo_document d ON (d.space,d.id)=(i.space,i.document_id)
    WHERE i.space=$1 AND i.capture_id=$2`,
    [space, capture.id],
  )
  if (docs.length !== items.length) throw Error("采集材料不完整")
  for (const row of docs) {
    const item = items[row.item_index]
    if (!item || item.documentId !== row.document_id) throw Error("采集材料与条目不匹配")
    item.document = row.payload
    item.text = clipText(row.payload.body || row.payload.summary, excerptLimit).trimEnd()
  }
}

export async function getCapture(tx: Sql, space: Space, id: string) {
  const [data] = await tx.rows<{ payload: Capture }>(
    "SELECT payload FROM qo_capture WHERE space=$1 AND id=$2",
    [space, id],
  )
  const capture = data?.payload
  if (capture?.status === "ok") await hydrate(tx, space, capture)
  return capture
}

// Read only material reachable from a revision in this space. Neither raw
// document identifiers nor candidate-only captures are accepted here.
export async function revisionDocument(tx: Sql, space: Space, id: string, revision: number) {
  const [row] = await tx.rows<{ payload: SourceDocument }>(
    `SELECT d.payload
    FROM qo_revision r JOIN qo_capture_item i
    ON (r.space,r.capture_id,(r.payload->'evidence'->>'itemIndex')::int)=(i.space,i.capture_id,i.item_index)
    JOIN qo_document d ON (d.space,d.id)=(i.space,i.document_id)
    WHERE r.space=$1 AND r.event_id=$2 AND r.revision=$3 AND i.document_id=r.payload->'evidence'->>'documentId'`,
    [space, id, revision],
  )
  return row?.payload
}

function context(text: string, offset: number) {
  let start = Math.max(0, offset - 95)
  if (start && /[\uDC00-\uDFFF]/.test(text[start] ?? "")) start--
  const visible = clipText(text.slice(start), 235)
  return (start ? "…" : "") + visible + (start + visible.length < text.length ? "…" : "")
}

// This is a locator for the first difference, not a semantic summary or a
// claim that the first difference is the only one.
export function firstDifference(
  previous: SourceDocument,
  current: SourceDocument,
): EvidenceDelta | undefined {
  for (const field of ["body", "summary", "title"] as const) {
    const a = previous[field],
      b = current[field]
    if (a === b) continue
    let offset = 0
    while (offset < a.length && offset < b.length && a[offset] === b[offset]) offset++
    if (offset > 0 && /[\uDC00-\uDFFF]/.test(a[offset] ?? b[offset] ?? "")) offset--
    return { field, offset, before: context(a, offset), after: context(b, offset) }
  }
}

export async function evidenceDelta(tx: Sql, space: Space, previousId: string | null, id: string) {
  if (!previousId?.startsWith("text-v2:")) return
  const [row] = await tx.rows<{ previous: SourceDocument; current: SourceDocument }>(
    `SELECT a.payload AS previous, b.payload AS current
    FROM qo_document a JOIN qo_document b ON a.space=b.space
    WHERE a.space=$1 AND a.id=$2 AND b.id=$3`,
    [space, previousId, id],
  )
  if (!row) throw Error("修订缺少可核对的来源")
  return firstDifference(row.previous, row.current)
}
