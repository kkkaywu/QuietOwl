import { useState } from "react"
import { ScanSearch, ChevronDown, ArrowUpRight } from "lucide-react"
import { entityKinds } from "@quietowl/ontology"
import { includesSubject, type ReadingTarget } from "./reading.ts"
import type { State } from "@quietowl/application"
import { format, issue, type Controller } from "./ui.tsx"
import { Translation } from "./Translation.tsx"

type Entry = State["mentions"]["pending"][number]
const fields = { title: "标题", body: "正文", summary: "来源摘要" }
function Candidate({ app, item }: { app: Controller; item: Entry }) {
  const { hit, ids, key, eventId, revision, lastChoice } = item
  const [selection, choose] = useState("")
  const [message, setMessage] = useState("")
  const id = ids.length === 1 ? ids[0] : selection
  const subject = app.state.entities.find((e) => e.id === id)
  const description = (id: string) => {
    const entity = app.state.entities.find((e) => e.id === id)!
    const goals = app.state.goals.filter((g) => g.active && g.bindings.some((b) => b.entityId === id))
    return entity.name + " · " + entityKinds[entity.kind] + " · " + goals.map((g) => g.name).join(" / ")
  }
  async function decide(entityId: string | null) {
    setMessage("")
    try {
      const result = await app.save({ action: "mention", eventId, revision, key, entityId })
      app.notify(
        entityId
          ? Array.isArray(result.changed) && result.changed.length
            ? "已收录，仍按来源陈述处理"
            : "该对象已有这条材料"
          : "已略过这个版本的提及",
      )
    } catch (e) {
      setMessage(issue(e))
    }
  }
  const passage = hit.before + hit.match + hit.after
  return (
    <section className="mention">
      <small>
        {item.source} · {format(item.observedAt)} · {fields[hit.field]}提及
      </small>
      {item.url ? (
        <a href={item.url} rel="noopener noreferrer" target="_blank" dir="auto">
          {item.title}
          <ArrowUpRight />
        </a>
      ) : (
        <strong dir="auto">{item.title}</strong>
      )}
      <p dir="auto">
        {hit.before}
        <mark>{hit.match}</mark>
        {hit.after}
      </p>
      <Translation
        app={app}
        text={passage}
        range={"mention:" + eventId + ":" + revision + ":" + hit.field + ":" + hit.offset}
        label="提及片段"
        date={item.observedAt}
      />
      {ids.length > 1 && (
        <label>
          发现同名对象，请核对归属
          <select value={selection} onChange={(e) => choose(e.target.value)}>
            <option value="">请选择对象</option>
            {ids.map((i) => (
              <option value={i} key={i}>
                {description(i)}
              </option>
            ))}
          </select>
          {lastChoice && <small>此来源上次选择了 {description(lastChoice)}。本次需重新核对。</small>}
        </label>
      )}
      <div className="mentionActions">
        <button
          disabled={app.busy || !subject}
          className="secondary"
          onClick={() => subject && void decide(subject.id)}
        >
          {subject ? "收录到 " + subject.name : "确认收录"}
        </button>
        <button disabled={app.busy} className="link" onClick={() => void decide(null)}>
          略过此版本
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
  )
}

export function Mentions({ app, target }: { app: Controller; target?: ReadingTarget }) {
  const [limit, more] = useState(5)
  const { pending, coverage } = app.state.mentions
  const matches = pending.filter((item) => item.ids.some((id) => includesSubject(target, id)))
  if (!matches.length) return null
  const { sources, from, to } = coverage
  return (
    <details className="mentions">
      <summary>
        <ScanSearch />
        <strong>新发现</strong>
        <span>{matches.length} 条提及待核对</span>
        <ChevronDown />
      </summary>
      <div className="mentionScope">
        <p>
          来自其他对象的已收录材料。只匹配原文中的名称，尚未归属，不触发提醒。确认收录后保留同一份来源。
        </p>
        <details>
          <summary>
            匹配范围 · {sources.length} 个来源标记 · {coverage.count} 个当前版本
          </summary>
          <p>
            {from && to && format(from) + " 至 " + format(to)} · {sources.join("、")}
          </p>
          <p>仅在收录或修订时查找当时已关注的其他名称。未回溯旧版材料，也未查找别名或单字名称。</p>
        </details>
      </div>
      {matches.slice(0, limit).map((item) => (
        <Candidate
          key={JSON.stringify([item.eventId, item.revision, item.key, item.ids])}
          app={app}
          item={item}
        />
      ))}
      {matches.length > limit && (
        <button className="link" onClick={() => more(limit + 5)}>
          查看更多提及
        </button>
      )}
    </details>
  )
}
