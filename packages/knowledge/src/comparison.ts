import { diffChars } from "diff"
import type { SourceDocument } from "@quietowl/observation"
import type { Space } from "@quietowl/ontology"
import type { Sql } from "./database.ts"

export type ChangedRange = {
  field: keyof SourceDocument
  oldStart: number
  oldEnd: number
  newStart: number
  newEnd: number
  coarse: boolean
}

export type DocumentComparison = {
  previous: SourceDocument
  current: SourceDocument
  ranges: ChangedRange[]
}

// UTF-16 offsets map directly to slices of the stored text and the browser
// selection. Prefix and suffix trimming must not split a Unicode scalar.
function splitsPair(value: string, n: number) {
  return n > 0 && n < value.length && /[\uDC00-\uDFFF]/.test(value[n]!)
}

function changedRanges(field: keyof SourceDocument, before: string, after: string): ChangedRange[] {
  if (before === after) return []
  let prefix = 0,
    a = before.length,
    b = after.length
  while (prefix < a && prefix < b && before[prefix] === after[prefix]) prefix++
  if (splitsPair(before, prefix) || splitsPair(after, prefix)) prefix--
  while (a > prefix && b > prefix && before[a - 1] === after[b - 1]) {
    a--
    b--
  }
  if (splitsPair(before, a) || splitsPair(after, b)) {
    a++
    b++
  }
  const bounds = { field, oldStart: prefix, oldEnd: a, newStart: prefix, newEnd: b }
  // A single pure insertion or deletion is exact irrespective of its size.
  if (a === prefix || b === prefix) return [{ ...bounds, coarse: false }]
  const unresolved = [{ ...bounds, coarse: true }]
  if (a + b - 2 * prefix > 65536) return unresolved
  const edits = diffChars(before.slice(prefix, a), after.slice(prefix, b), {
    maxEditLength: 640,
    timeout: 45,
  })
  if (!edits) return unresolved
  let oldCursor = prefix,
    newCursor = prefix
  const ranges: ChangedRange[] = []
  for (const part of edits) {
    const oldStart = oldCursor,
      newStart = newCursor
    if (!part.added) oldCursor += part.value.length
    if (!part.removed) newCursor += part.value.length
    if (!part.added && !part.removed) continue
    const last = ranges.at(-1)
    if (last && last.oldEnd === oldStart && last.newEnd === newStart) {
      last.oldEnd = oldCursor
      last.newEnd = newCursor
    } else {
      ranges.push({ field, oldStart, oldEnd: oldCursor, newStart, newEnd: newCursor, coarse: false })
    }
    if (ranges.length > 96) return unresolved
  }
  return ranges
}

export function compareDocuments(previous: SourceDocument, current: SourceDocument): DocumentComparison {
  const ranges = (["body", "summary", "title"] as const).flatMap((field) =>
    changedRanges(field, previous[field], current[field]),
  )
  return { previous, current, ranges }
}

export async function compareRevision(tx: Sql, space: Space, id: string, revision: number) {
  // Only server-authored evidence selects the two documents. The previous
  // source reading can precede an intervening manual correction.
  const [row] = await tx.rows<{ previous: SourceDocument; current: SourceDocument }>(
    `SELECT a.payload AS previous,b.payload AS current
    FROM qo_revision r JOIN qo_capture_item i
      ON (r.space,r.capture_id,(r.payload->'evidence'->>'itemIndex')::int)=(i.space,i.capture_id,i.item_index)
    JOIN qo_document b ON (b.space,b.id)=(i.space,i.document_id)
    JOIN qo_document a ON a.space=r.space AND a.id=r.payload->'evidence'->>'previousDocumentId'
    WHERE r.space=$1 AND r.event_id=$2 AND r.revision=$3 AND i.document_id=r.payload->'evidence'->>'documentId'`,
    [space, id, revision],
  )
  return row && compareDocuments(row.previous, row.current)
}
