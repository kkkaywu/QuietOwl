import { ArrowUpRight, ChevronRight, CircleCheck, ListFilter, LoaderCircle, Radio } from "lucide-react"
import {
  catalog,
  isDirectory,
  providers,
  type Query,
  type Provider,
  type Observation,
} from "@quietowl/observation"
import { queryKey, type SearchRow, type Draft } from "./Discover.tsx"
import type { Controller } from "../ui.tsx"

export type Lead = { query: Query; from: Provider; title: string; url: string; text: string }
export function alternateTerm(item: Observation, target: string) {
  const term = (item.alias && item.alias !== target ? item.alias : item.title).trim()
  return term && term.toLowerCase() !== target.toLowerCase() && term.length <= 80 && !term.includes("://")
    ? term
    : ""
}
export function candidatesFor(rows: SearchRow[]) {
  const leads = new Map<string, Lead>()
  // Keep provenance and provider rankings. A directory claim takes precedence over a name match.
  for (const provider of ["wikidata", "page", "accounts", "github", "activity"] as const) {
    for (const row of rows) {
      const result = row.result
      if (row.query.provider !== provider || result?.status !== "ok") continue
      for (const { index } of result.order) {
        const item = result.items[index]!
        for (const query of item.related ?? []) {
          const key = queryKey(query)
          if (!leads.has(key))
            leads.set(key, { query, from: provider, title: item.title, url: item.url, text: item.text })
        }
      }
    }
  }
  return [...leads.values()]
}

const priorities: Record<Draft["kind"], Provider[]> = {
  person: ["news", "papers", "hn", "github"],
  organization: ["news", "github", "hn", "papers"],
  product: ["news", "hn", "github", "papers"],
  project: ["github", "hn", "news", "papers"],
  topic: ["news", "papers", "hn", "github"],
  channel: ["news", "hn", "papers", "github"],
}
type Props = {
  app: Controller
  draft: Draft
  rows: Record<string, SearchRow>
  leads: Lead[]
  go: (q: Query) => void
  update: (key: string, data: Partial<SearchRow>) => void
  open: (p: Provider) => void
  targets: Provider[]
  expand: (term: string) => void
}

export function Overview({ app, draft, rows, leads, go, update, open, targets, expand }: Props) {
  const all = Object.values(rows)
  const priority = priorities[draft.kind]
  const reports = all
    .filter(
      (r) =>
        !isDirectory(r.query.provider) &&
        r.result?.status === "ok" &&
        (r.result.items.length || r.watch || catalog[r.query.provider].input !== "keyword"),
    )
    .sort((a, b) => priority.indexOf(a.query.provider) - priority.indexOf(b.query.provider))
  const identities = all.filter(
    (row) => isDirectory(row.query.provider) && row.result?.status === "ok" && row.result.items.length,
  )
  const pending = all.some((r) => r.loading)
  const identity = identities.find((row) => row.query.provider === "wikidata")
  const result = identity?.result
  const match = result?.status === "ok" && result.order[0] ? result.items[result.order[0].index] : undefined
  const alias = identity && match ? alternateTerm(match, identity.query.target) : ""
  const missing = targets.filter((provider) => !rows[queryKey({ provider, target: alias })])
  const directFirst = ["person", "organization", "channel", "project"].includes(draft.kind)
  const candidates = leads.filter((lead) => !rows[queryKey(lead.query)]).slice(0, 4)
  const queries = (
    <section className="overviewGroup">
      <h4>
        <Radio />
        可持续跟踪的来源
      </h4>
      <p>勾选后会跟踪未来的变化。只想收录某篇材料，点「挑选内容」。</p>
      {reports.map((row) => {
        const result = row.result
        if (result?.status !== "ok") return null
        const { query } = row
        const first = result.order[0]
        const sample = first ? result.items[first.index] : undefined
        const existing = app.state.watches.find(
          (w) => w.entityId === draft.existingId && queryKey(w.query) === queryKey(query),
        )
        return (
          <article key={queryKey(query)} className="overviewRow">
            <label>
              <input
                type="checkbox"
                aria-label={"持续跟踪 " + providers[query.provider] + " " + query.target}
                checked={row.watch}
                disabled={!!existing}
                onChange={(e) => update(queryKey(query), { watch: e.target.checked })}
              />
              <span>
                <strong>{providers[query.provider]}</strong> · {query.target}
                {query.provider === "x" && <em>官方 API 按量计费</em>}
                {existing && <em>{existing.active ? "已在跟踪" : "已有暂停的监控"}</em>}
                <small>{sample ? "例如「" + sample.title + "」" : "目前没有动态"}</small>
              </span>
            </label>
            <button className="link" onClick={() => go(query)}>
              挑选内容 · {result.items.length}
              <ChevronRight />
            </button>
          </article>
        )
      })}
      {!reports.length && (
        <p className="emptyLine">
          {pending ? "正在检索相关材料…" : "暂时没有可直接跟踪的结果。可以修改关键词或输入具体网址。"}
        </p>
      )}
    </section>
  )
  const linked = (
    <section className="overviewGroup">
      <h4>
        <ListFilter />
        可能相关的账号和网站
      </h4>
      <p>来自公开资料或搜索结果。请先核对身份，点击「预览」才会访问对应来源。</p>
      {candidates.map(({ query, title, url, from, text }) => (
        <article className="overviewRow" key={queryKey(query)}>
          <div>
            <strong>{providers[query.provider]}</strong> · {query.target}
            <small>
              {providers[from]} ·{" "}
              {url ? (
                <a href={url} rel="noreferrer noopener" target="_blank">
                  {title}
                  <ArrowUpRight />
                </a>
              ) : (
                title
              )}
              {text ? " · " + text.slice(0, 70) : ""}
            </small>
          </div>
          <button
            className="secondary"
            onClick={() => go(query)}
            aria-label={(query.provider === "x" ? "核对 X 账号 @" : "预览 ") + query.target}
          >
            {query.provider === "x" ? "核对账号" : "预览"}
            <ChevronRight />
          </button>
        </article>
      ))}
      {!candidates.length && (
        <p className="emptyLine">
          {pending
            ? "正在核对公开资料…"
            : leads.length
              ? "已预览关联来源，可在来源列表中查看。"
              : "暂未找到关联渠道。可以手动提供公开账号、网址或订阅地址。"}
        </p>
      )}
      <div className="suggestions">
        {identities.map((row) => (
          <button key={queryKey(row.query)} className="link" onClick={() => open(row.query.provider)}>
            查看{providers[row.query.provider]}全部候选
            <ChevronRight />
          </button>
        ))}
      </div>
    </section>
  )
  return (
    <>
      <div className="platformTitle">
        <div>{pending ? <LoaderCircle className="spin" /> : <CircleCheck />}</div>
        <div>
          <h3>来源概览</h3>
          <p>
            {draft.kind === "topic"
              ? "从行业报道、论文和讨论中选择要跟踪的检索词。"
              : draft.kind === "person"
                ? "报道提到的人和发布内容的账号需要分别核对。"
                : "选择要跟踪的渠道，或只收录这次查到的材料。"}
          </p>
        </div>
      </div>
      {alias && match && missing.length > 0 && (
        <div className="alternateSearch">
          <p>
            Wikidata 候选 ·{" "}
            <a href={match.url} target="_blank" rel="noopener noreferrer">
              {match.title}
              <ArrowUpRight />
            </a>
            {match.text ? " · " + match.text.slice(0, 85) : ""}
          </p>
          <button
            className="link"
            title={missing.map((id) => providers[id]).join("、")}
            onClick={() => expand(alias)}
          >
            用「{alias}」扩搜 {missing.length} 项<ChevronRight />
          </button>
        </div>
      )}
      {directFirst ? linked : queries}
      {directFirst ? queries : linked}
      {all.some((row) => row.result?.status === "error") && (
        <p className="hint">部分查询失败。点击对应来源查看原因或重试，其他结果仍然可用。</p>
      )}
      <p className="hint coverageNote">预览最多保留 30 分钟 · 确认前不会收录或开启监控</p>
    </>
  )
}
