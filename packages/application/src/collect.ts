import { randomUUID } from "node:crypto"
import type { Capture, Query, Reader, XProgress } from "@quietowl/observation"
import { clipText, feedLimit } from "@quietowl/observation"
import { changeInput } from "@quietowl/ontology"
import { suggestKind } from "@quietowl/intelligence"
import {
  claim,
  activeNames,
  indexMentions,
  contentFingerprint,
  legacyFingerprint,
  sourceForm,
  compactItem,
  Conflict,
  digest,
  finish,
  getCapture,
  recordChange,
  requireEntity,
  saveCapture,
  workspace,
  type Database,
  type Sql,
} from "@quietowl/knowledge"

export async function collect(
  query: Query,
  read: Reader,
  clock: () => Date,
  sourceId: string | null = null,
  progress?: XProgress,
): Promise<Capture> {
  const header = {
    id: randomUUID(),
    query,
    sourceId,
    trigger: sourceId ? ("monitor" as const) : ("query" as const),
  }
  try {
    if (query.provider === "x" && sourceId && !progress?.accountId)
      throw Error("请先核对 X 账号身份，再开启监控")
    const snapshot = await read(query, progress)
    if (
      query.provider === "x" &&
      (!snapshot.xProgress?.accountId || (progress && snapshot.xProgress.accountId !== progress.accountId))
    )
      throw Error("X 账号身份与已确认的记录不一致")
    return { ...header, observedAt: clock().toISOString(), status: "ok", snapshot }
  } catch (err) {
    return {
      ...header,
      observedAt: clock().toISOString(),
      status: "error",
      error: err instanceof Error ? err.message.slice(0, 280) : "读取失败",
    }
  }
}

export { contentFingerprint } from "@quietowl/knowledge"

export async function integrate(tx: Sql, entityId: string, captureId: string, indices?: number[]) {
  await requireEntity(tx, "personal", entityId)
  const capture = await getCapture(tx, "personal", captureId)
  if (!capture || capture.status !== "ok") throw new Conflict("采集记录不可用")
  const { provider, target } = capture.query
  const { items } = capture.snapshot
  const selected = indices ?? items.map((_, i) => i)
  const names = await activeNames(tx, "personal")
  const changed: string[] = []
  for (const index of new Set(selected)) {
    const item = items[index]
    if (!item) throw new Conflict("找不到对应条目")
    const data = changeInput.parse({
      entityId,
      title: item.title,
      source: item.source,
      url: item.url,
      summary: clipText(item.text || item.title, 480),
      excerpt: item.text || item.title,
      scope: "",
      certainty: "reported",
      kind:
        provider === "releases" ? "release" : provider === "papers" ? "finding" : suggestKind(item.title),
      deadline: null,
    })
    const origin = digest([provider, provider === "feed" || provider === "page" ? target : null, item.key])
    const legacy = legacyFingerprint(item)
    const doc = item.document
    const evidence =
      item.documentId && doc
        ? {
            documentId: item.documentId,
            itemIndex: index,
            form: sourceForm(provider, doc),
            length: (doc.body || doc.summary || doc.title).length,
            hasSummary: !!doc.summary,
            namesScanned: names.filter((n) => !n.ids.includes(entityId)).length,
            published: item.published,
          }
        : undefined
    const result = await recordChange(tx, "personal", data, capture.observedAt, {
      kind: "capture",
      origin,
      fingerprint: evidence?.documentId ?? legacy,
      legacy,
      evidence,
      captureId,
    })
    if (result.changed) {
      changed.push(result.id)
      // Only a scheduling hint. Never copy private goals or post text to a search.
      if (
        /\b(?:appointed|stepping down|resigned|joining|correction|retract\w*|new role|leaving)\b|任命|辞任|离职|更正|撤回|履新|不再负责/i.test(
          data.title + " " + data.summary,
        )
      )
        await tx.rows(
          `UPDATE qo_research_job SET signal_at=$2,
          due=least(due,$2::timestamptz+interval '5 minutes')
          WHERE space='personal' AND entity_id=$1 AND enabled AND
          (signal_at IS NULL OR signal_at<$2::timestamptz-interval '6 hours')`,
          [entityId, capture.observedAt],
        )
      if (doc && evidence)
        await indexMentions(tx, "personal", names, entityId, result.id, doc, capture.query, item.key)
    }
  }
  return changed
}

// Manual queries never claim a watch or advance its consumption cursor.
export async function queryOnce(db: Database, spec: Query, reader: Reader, clock: () => Date) {
  const capture = await collect(spec, reader, clock)
  await db.transaction((tx) => saveCapture(tx, "personal", capture))
  if (capture.status !== "ok") return capture
  return {
    ...capture,
    snapshot: { ...capture.snapshot, items: capture.snapshot.items.map((i) => compactItem(i)) },
  }
}

export async function monitor(db: Database, reader: Reader, clock: () => Date, watchId?: string) {
  const leases = await db.transaction((tx) => claim(tx, "personal", clock(), watchId))
  if (watchId && !leases.length) throw new Conflict("该监控已暂停或正在读取")
  const inflight = new Map<string, Promise<Capture>>()
  const captures = await Promise.all(
    leases.map(async (lease) => {
      const key = digest([lease.query.provider, lease.query.target, lease.progress])
      let pending = inflight.get(key)
      if (!pending) {
        pending = collect(lease.query, reader, clock, lease.id, lease.progress ?? undefined)
        inflight.set(key, pending)
      }
      const result = await pending
      return { lease, capture: { ...result, id: randomUUID(), sourceId: lease.id } }
    }),
  )
  const reports = []
  for (const { lease, capture } of captures) {
    const report = await db.transaction(async (tx) => {
      await workspace(tx, "personal", true)
      // A watch created from a preview starts after that preview. An unselected item
      // stays out even if it briefly drops out of the provider's result window.
      const indices =
        capture.status === "ok"
          ? capture.snapshot.items.flatMap((item, index) => {
              const key = digest(item.key)
              const current = contentFingerprint(item)
              const excluded = lease.omitted[key]
              if (excluded === current) return []
              if (excluded && excluded === legacyFingerprint(item)) {
                lease.omitted[key] = current
                return []
              }
              // Expanding a previous 12-item feed must not flood the inbox
              // with its historical tail. Keep dated new arrivals eligible.
              if (
                lease.query.provider === "feed" &&
                lease.previousRead &&
                index >= (lease.priorLimit ?? 12) &&
                (lease.priorLimit ?? 12) < feedLimit &&
                !excluded &&
                !(item.published && Date.parse(item.published) > +new Date(lease.previousRead))
              ) {
                lease.omitted[key] = current
                return []
              }
              delete lease.omitted[key]
              return [index]
            })
          : []
      if (!(await finish(tx, "personal", lease, capture))) return null
      const retained =
        capture.status === "ok" && indices.length !== capture.snapshot.items.length
          ? {
              ...capture,
              snapshot: {
                ...capture.snapshot,
                coverage: capture.snapshot.coverage + "，已排除首次跳过或扩展窗口中的历史条目",
                items: indices.map((i) => capture.snapshot.items[i]!),
              },
            }
          : capture
      await saveCapture(tx, "personal", retained)
      const changed = indices.length ? await integrate(tx, lease.entityId, capture.id) : []
      return { id: lease.id, changed, error: capture.status === "error" ? capture.error : null }
    })
    if (report) reports.push(report)
  }
  return reports
}
