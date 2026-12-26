import type { DocumentComparison } from "@quietowl/application"
import { useState } from "react"
import { ChevronDown, ChevronLeft, ChevronRight, FileText } from "lucide-react"
import type { Change, Evidence } from "@quietowl/ontology"
import { clipText, type SourceDocument } from "@quietowl/observation"
import { issue, request, type Controller } from "./ui.tsx"
import { Translation } from "./Translation.tsx"

const formNames: Record<Evidence["form"], string> = {
  post: "公开帖子",
  body: "来源正文",
  summary: "仅来源摘要",
  headline: "仅标题",
  description: "来源描述",
}
const fields = { title: "标题", body: "正文", summary: "来源摘要" }

export function EvidenceLabel({ event }: { event: Change }) {
  if (!event.captureId) return null
  const meta = event.evidence
  return <span className="materialKind">{meta ? formNames[meta.form] : "旧版摘录"}</span>
}

const pageSize = 1600
function pageBoundary(text: string, index: number) {
  const offset = index * pageSize
  if (offset >= text.length) return text.length
  return offset - Number(/[\uDC00-\uDFFF]/.test(text[offset] ?? ""))
}

type Field = keyof SourceDocument
function TextPages({
  app,
  material,
  version,
}: {
  app: Controller
  material: SourceDocument
  version: Change
}) {
  const { body, summary } = material
  const delta = version.evidence?.delta
  const [field, select] = useState<Field>(
    delta && material[delta.field] ? delta.field : body ? "body" : summary ? "summary" : "title",
  )
  const source = material[field]
  const last = Math.max(0, Math.ceil(source.length / pageSize) - 1)
  const pageOfChange = delta?.field === field ? Math.min(last, Math.floor(delta.offset / pageSize)) : 0
  const [page, setPage] = useState(pageOfChange)
  const start = pageBoundary(source, page),
    end = pageBoundary(source, page + 1)
  const part = source.slice(start, end)
  return (
    <div className="sourcePages">
      <div className="sourcePager">
        {(Object.keys(fields) as Field[])
          .filter((key) => material[key])
          .map((key) => (
            <button
              className="link"
              key={key}
              aria-pressed={key === field}
              onClick={() => {
                select(key)
                setPage(0)
              }}
            >
              {fields[key]}
            </button>
          ))}
      </div>
      {last > 0 && (
        <div className="sourcePager">
          <button
            className="icon"
            disabled={page === 0}
            aria-label="上一段"
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </button>
          <span>
            第 {page + 1} / {last + 1} 段
          </span>
          <button
            className="icon"
            disabled={page === last}
            aria-label="下一段"
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </button>
          {page !== 0 && (
            <button className="link" onClick={() => setPage(0)}>
              开头
            </button>
          )}
          {delta && pageOfChange > 0 && page !== pageOfChange && (
            <button className="link" onClick={() => setPage(pageOfChange)}>
              首处变化
            </button>
          )}
        </div>
      )}
      <blockquote dir="auto">{part}</blockquote>
      <Translation
        app={app}
        date={version.evidence!.published ?? version.observedAt}
        range={"material:" + version.evidence!.documentId + ":" + field + ":" + start + ":" + end}
        text={part}
        label={last > 0 ? "当前段落" : "来源材料"}
      />
    </div>
  )
}

function RangeText({ source, start, end }: { source: string; start: number; end: number }) {
  const section = source.slice(start, end)
  const [page, setPage] = useState(0)
  const pages = Math.ceil(section.length / pageSize)
  const offset = Math.max(0, start - 95)
  const first = offset - Number(/[\uDC00-\uDFFF]/.test(source[offset] ?? ""))
  const head = page === 0 ? source.slice(first, start) : ""
  const tail = page >= pages - 1 ? clipText(source.slice(end), 95) : ""
  return (
    <>
      <p dir="auto">
        {first > 0 || page > 0 ? "…" : ""}
        {head}
        <mark>
          {section ? section.slice(pageBoundary(section, page), pageBoundary(section, page + 1)) : "∅"}
        </mark>
        {tail}
        {end + tail.length < source.length || page < pages - 1 ? "…" : ""}
      </p>
      {pages > 1 && (
        <div className="sourcePager">
          <button className="link" disabled={!page} onClick={() => setPage(page - 1)}>
            上一段
          </button>
          {page + 1} / {pages}
          <button className="link" disabled={page === pages - 1} onClick={() => setPage(page + 1)}>
            下一段
          </button>
        </div>
      )}
    </>
  )
}

function RangeList({ comparison }: { comparison: DocumentComparison }) {
  const { ranges, previous, current } = comparison
  const [index, select] = useState(0)
  const range = ranges[index]
  if (!range) return <p>未发现文本变化。</p>
  const { field, oldStart, oldEnd, newStart, newEnd } = range
  const combined = ranges.filter((r) => r.coarse).length
  return (
    <section className="rangeList">
      <div className="sourcePager">
        <button
          className="icon"
          disabled={!index}
          aria-label="上一处变化"
          onClick={() => select(index - 1)}
        >
          <ChevronLeft />
        </button>
        <strong>
          变化范围 {index + 1} / {ranges.length} · {fields[field]}
        </strong>
        <button
          className="icon"
          disabled={index === ranges.length - 1}
          aria-label="下一处变化"
          onClick={() => select(index + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      {combined > 0 && (
        <p className="coverageHint">{combined} 个范围已合并显示，可能包含多处变化，需核读原文。</p>
      )}
      <div key={index} className="sourceDiff">
        <div>
          <span>原先</span>
          <div>
            <RangeText source={previous[field]} start={oldStart} end={oldEnd} />
          </div>
        </div>
        <div>
          <span>现在</span>
          <div>
            <RangeText source={current[field]} start={newStart} end={newEnd} />
          </div>
        </div>
        <small>
          {range.coarse ? "高亮为尚未逐处区分的范围。" : "高亮表示文本变化。"}∅ 表示此处没有文字。
        </small>
      </div>
    </section>
  )
}

function Compare({ app, version }: { app: Controller; version: Change }) {
  const [comparison, setComparison] = useState<DocumentComparison>()
  const [busy, load] = useState(false)
  const [message, report] = useState("")
  const [expanded, expand] = useState(false)
  async function toggle() {
    if (comparison) {
      expand(!expanded)
      return
    }
    load(true)
    report("")
    try {
      const path =
        "document?id=" + encodeURIComponent(version.id) + "&revision=" + version.revision + "&compare=1"
      setComparison(await request<DocumentComparison>(app.state.space, path))
      expand(true)
    } catch (e) {
      report(issue(e))
    } finally {
      load(false)
    }
  }
  return (
    <div>
      <button
        className="link materialButton"
        aria-expanded={expanded}
        disabled={busy}
        onClick={() => void toggle()}
      >
        <ChevronDown />
        {busy ? "正在对比…" : expanded ? "收起变化范围" : "对比全部变化范围"}
      </button>
      {expanded && comparison && <RangeList comparison={comparison} />}
      {message && <p role="alert">{message}</p>}
    </div>
  )
}

export function SourceMaterial({ app, version }: { app: Controller; version: Change }) {
  const [material, setMaterial] = useState<SourceDocument>()
  const [pending, load] = useState(false)
  const [expanded, expand] = useState(false)
  const [message, setMessage] = useState("")
  const evidence = version.evidence
  if (!evidence)
    return (
      <>
        {version.captureId && (
          <p className="coverageHint">旧版记录只保留了当时的摘录，无法判断来源是否完整。</p>
        )}
        {version.excerpt ? (
          <blockquote dir="auto">{version.excerpt}</blockquote>
        ) : (
          <p dir="auto">{version.summary}</p>
        )}
        <Translation
          app={app}
          date={version.observedAt}
          range={"version:" + version.id + ":" + version.revision}
          text={version.excerpt || version.summary}
          label="记录片段"
        />
      </>
    )
  const delta = evidence.delta
  const showMore =
    evidence.length > 1200 ||
    (evidence.hasSummary && evidence.form !== "summary") ||
    !!delta ||
    version.title.length >= 220
  async function toggle() {
    if (material) {
      expand(!expanded)
      return
    }
    load(true)
    setMessage("")
    try {
      const path = "document?id=" + encodeURIComponent(version.id) + "&revision=" + version.revision
      setMaterial(await request<SourceDocument>(app.state.space, path))
      expand(true)
    } catch (e) {
      setMessage(issue(e))
    } finally {
      load(false)
    }
  }
  return (
    <div className="sourceMaterial">
      <div className="materialCaption">
        <FileText />
        <EvidenceLabel event={version} />
        <span>本次实收 {evidence.length.toLocaleString()} 字符</span>
      </div>
      {evidence.form === "summary" || evidence.form === "headline" ? (
        <p className="coverageHint">
          未读取链接中的正文，所示内容仅代表本次收到的{evidence.form === "summary" ? "摘要" : "标题"}。
        </p>
      ) : null}
      {evidence.followsManual && (
        <p className="coverageHint">上一个版本由你更正。来源再次变化，请对照此前的记录。</p>
      )}
      {delta ? (
        <div className="sourceDiff">
          <h4>{fields[delta.field]}的首处变化 · 与上次来源内容对比</h4>
          <div>
            <span>原先</span>
            <p dir="auto">{delta.before || "（空）"}</p>
          </div>
          <div>
            <span>现在</span>
            <p dir="auto">{delta.after || "（空）"}</p>
          </div>
          <small>这里只展示首处差异的上下文，其他位置也可能已更新。</small>
        </div>
      ) : (
        !expanded &&
        evidence.form !== "headline" && (
          <blockquote dir="auto">
            {showMore
              ? clipText(version.excerpt, 360) + (version.excerpt.length > 360 ? "…" : "")
              : version.excerpt}
          </blockquote>
        )
      )}
      {evidence.previousDocumentId && <Compare app={app} version={version} />}
      {showMore && (
        <button
          className="link materialButton"
          onClick={() => void toggle()}
          aria-expanded={expanded}
          disabled={pending}
        >
          <ChevronDown />
          {pending ? "正在读取…" : expanded ? "收起材料" : "查看本次实收材料"}
        </button>
      )}
      {expanded && material && <TextPages app={app} material={material} version={version} />}
      {!showMore && (
        <Translation
          app={app}
          date={evidence.published ?? version.observedAt}
          range={"material:" + evidence.documentId}
          text={version.excerpt}
          label="来源材料"
        />
      )}
      {message && <p role="alert">{message}</p>}
    </div>
  )
}
