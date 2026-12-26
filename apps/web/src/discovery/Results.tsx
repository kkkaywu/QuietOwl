import { useRef, useState } from "react"
import {
  AlertCircle,
  AtSign,
  ArrowUpRight,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronRight,
  Code2,
  FileText,
  Globe2,
  LibraryBig,
  LoaderCircle,
  Newspaper,
  Radio,
  RefreshCw,
  Rss,
  Search,
  Tag,
  Users,
} from "lucide-react"
import {
  catalog,
  providerIds,
  providers,
  isDirectory,
  type Provider,
  type Query,
} from "@quietowl/observation"
import type { Controller } from "../ui.tsx"
import { kindLabel } from "./Start.tsx"
import { Overview, candidatesFor, alternateTerm } from "./Overview.tsx"
import { XSource, XMatches } from "./XSource.tsx"
import { queryKey, panelFor, type SearchRow, type Draft } from "./Discover.tsx"

const panels = providerIds.filter((id) => id !== "rsshub")

const icons = {
  x: AtSign,
  rsshub: Rss,
  news: Newspaper,
  wikidata: LibraryBig,
  github: Code2,
  accounts: Users,
  activity: Radio,
  releases: Tag,
  feed: Rss,
  page: Globe2,
  hn: Building2,
  papers: FileText,
}
const needs = {
  xAccount: "需用户名",
  keyword: "可检索",
  repository: "需仓库",
  account: "需账号",
  feed: "需订阅地址",
  page: "需网址",
}
type Props = {
  app: Controller
  draft: Draft
  rows: Record<string, SearchRow>
  selected: string
  selectedId: Provider
  view: (id: Provider) => void
  select: (key: string) => void
  update: (key: string, data: Partial<SearchRow>) => void
  search: (q: Query, retry?: boolean) => void
  profiles: string[]
  changeProfile: (handle: string, save: boolean) => void
  previewX: (handle: string) => void
}
function status(provider: Provider, group: SearchRow[]) {
  const ok = group.filter((r) => r.result?.status === "ok")
  const count = ok.reduce((n, r) => n + (r.result?.status === "ok" ? r.result.items.length : 0), 0)
  if (!group.length) return needs[catalog[provider].input]
  if (group.some((r) => r.loading)) return "查找中"
  if (provider === "x" && group.every((r) => !r.result)) return "待设置"
  if (group.some((r) => r.result?.status === "error"))
    return ok.length ? count + " 条 · 部分失败" : "查询失败"
  return count ? count + " 条" : "暂无结果"
}
const matches = (r: SearchRow) => r.watch || r.indices.length > 0
function inputFor(draft: Draft, provider: Provider) {
  const input = catalog[provider].input
  if (input === "keyword") return draft.term.replace(/^@/, "")
  if (input === "xAccount") return draft.xHandle ?? ""
  if (input === "page" || input === "feed") return draft.url ?? ""
  if (input === "account") return draft.term.startsWith("@") ? draft.term.slice(1) : ""
  return draft.term.includes("/") ? draft.term : ""
}

export function Results(props: Props) {
  const {
    app,
    draft,
    rows,
    selected,
    selectedId,
    select,
    view,
    update,
    search,
    profiles,
    changeProfile,
    previewX,
  } = props
  const body = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLElement>(null)
  const [typed, setTyped] = useState<Partial<Record<Provider, string>>>({})
  const [expanded, more] = useState<Record<string, boolean>>({})
  const all = Object.values(rows)
  const leads = candidatesFor(all)
  const overview = selected === "overview"
  const current = rows[selected]
  const spec = catalog[selectedId]
  const group = all.filter((row) => panelFor(row.query.provider) === selectedId)
  const keyword = typed[selectedId] ?? current?.query.target ?? inputFor(draft, selectedId)
  const result = current?.result
  const done = panels.filter((p) =>
    all.some((r) => panelFor(r.query.provider) === p && r.result?.status === "ok" && r.result.items.length),
  )
  const pending = all.filter((r) => r.loading).length
  const existingWatch = app.state.watches.find(
    (w) => w.entityId === draft.existingId && current && queryKey(w.query) === queryKey(current.query),
  )
  const activeGoal = app.state.goals.find(
    (g) => g.active && g.bindings.some((b) => b.entityId === draft.existingId),
  )
  const Icon = icons[selectedId]
  function focus() {
    const narrow = matchMedia("(max-width: 790px)").matches
    if (narrow || (body.current && body.current.getBoundingClientRect().top < 100))
      requestAnimationFrame(() => body.current?.scrollIntoView({ block: "start", behavior: "instant" }))
  }
  function go(q: Query, retry = false) {
    setTyped((v) => ({ ...v, [q.provider]: undefined }))
    search(q, retry)
    focus()
  }
  const directory = isDirectory(selectedId)
  function openProvider(id: Provider) {
    setTyped((v) => ({ ...v, [id]: undefined }))
    view(id)
    focus()
  }
  const matchSubject = spec.input === "keyword"
  const targets = providerIds.filter(
    (p) => p !== "wikidata" && catalog[p].input === "keyword" && all.some((r) => r.query.provider === p),
  )
  function expandTerm(term: string) {
    for (const p of targets.toReversed()) go({ provider: p, target: term })
    if (overview) select("overview")
  }
  return (
    <div
      className={
        "resultsWrap" +
        ((draft.xHandle || draft.xByName) && selectedId === "x" && !overview ? " directX" : "")
      }
    >
      <div className="line subjectLine">
        <div>
          <h2>
            {draft.name}
            <span>{kindLabel[draft.kind]}</span>
          </h2>
          <p>
            {activeGoal
              ? "已有关注 · " + activeGoal.name
              : "核对身份和原文，再选择要跟踪的来源或收录的材料。"}
          </p>
        </div>
        <div className="scanTotals" role="status">
          {pending > 0 && (
            <>
              <LoaderCircle className="spin" />
              {pending} 项查询中 ·{" "}
            </>
          )}
          {!pending && draft.xHandle && !done.length ? "尚未读取帖子" : done.length + " 种来源有结果"}
        </div>
      </div>
      <div className="coverageGrid">
        <section className="discCard directory" aria-label="全部来源" ref={menu}>
          <div className="line">
            <h3>全部来源</h3>
            <span>{panels.length} 种</span>
          </div>
          <button
            className="sourceMenu overviewLink"
            aria-pressed={overview}
            onClick={() => {
              select("overview")
              focus()
            }}
          >
            <BookOpen />
            来源概览
            <ChevronRight />
          </button>
          {(["keyword", "direct"] as const).map((type) => (
            <div className="group" key={type}>
              <p>{type === "keyword" ? "按名称检索" : "按账号、仓库或网址跟踪"}</p>
              {panels
                .filter((id) => (catalog[id].input === "keyword") === (type === "keyword"))
                .map((id) => {
                  const group = all.filter((r) => panelFor(r.query.provider) === id)
                  const Mark = icons[id]
                  const count = leads.filter((lead) => lead.query.provider === id).length
                  const label = count && !group.length ? count + " 个候选" : status(id, group)
                  return (
                    <button
                      key={id}
                      className="sourceMenu"
                      aria-pressed={!overview && selectedId === id}
                      onClick={() => openProvider(id)}
                    >
                      <Mark />
                      <span>{providers[id]}</span>
                      {(group.some(matches) || (id === "x" && !!profiles.length)) && (
                        <CheckCircle2 className="picked" />
                      )}
                      <small className={label.includes("失败") ? "failed" : ""}>{label}</small>
                    </button>
                  )
                })}
            </div>
          ))}
        </section>
        <section
          className="discCard candidates"
          ref={body}
          aria-label={overview ? "来源概览" : spec.name + " 查询详情"}
        >
          <button
            className="link backToSources"
            onClick={() => menu.current?.scrollIntoView({ block: "start" })}
          >
            返回全部来源
          </button>
          {overview ? (
            <Overview
              app={app}
              draft={draft}
              rows={rows}
              leads={leads}
              go={go}
              update={update}
              open={openProvider}
              targets={targets}
              expand={expandTerm}
            />
          ) : (
            <>
              <div className="platformTitle">
                <div>
                  <Icon />
                </div>
                <div>
                  <h3>{spec.name}</h3>
                  <p>{spec.description}</p>
                </div>
              </div>
              {selectedId === "x" ? (
                <>
                  {draft.xByName && (
                    <XMatches
                      directory={rows[queryKey({ provider: "wikidata", target: draft.term })]}
                      active={current?.query.target}
                      leads={leads.filter((l) => l.query.provider === "x")}
                      choose={(query) => {
                        // A namesake is an alternative identity. Replace uncommitted links when switching.
                        for (const lead of leads)
                          if (lead.query.provider === "x" && lead.query.target !== query.target)
                            changeProfile(lead.query.target, false)
                        for (const row of group)
                          if (row.query.target !== query.target && matches(row))
                            update(queryKey(row.query), { watch: false, indices: [] })
                        changeProfile(query.target, true)
                        go(query)
                      }}
                      retry={() => {
                        go({ provider: "wikidata", target: draft.term }, true)
                        select("x")
                      }}
                    />
                  )}
                  <XSource
                    key={selected}
                    row={current}
                    profiles={profiles}
                    onProfile={changeProfile}
                    preview={previewX}
                    available={!!app.state.xAvailable}
                    rssHubBase={app.state.rssHubBase}
                    hubRow={current && rows[queryKey({ provider: "rsshub", target: current.query.target })]}
                    go={go}
                  />
                </>
              ) : (
                <form
                  className="retryLine"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!keyword.trim()) return
                    const query = { provider: selectedId, target: keyword.trim() }
                    const old = rows[queryKey(query)]
                    go(query, !old || old.result?.status === "error" || !matches(old))
                  }}
                >
                  <input
                    aria-label={spec.name + " 检索内容"}
                    value={keyword}
                    onChange={(e) => setTyped({ ...typed, [selectedId]: e.target.value })}
                    maxLength={matchSubject ? 120 : 1024}
                    placeholder={spec.placeholder}
                  />
                  <button className="secondary" disabled={!keyword.trim() || current?.loading}>
                    <Search />
                    查询
                  </button>
                </form>
              )}
              {!(draft.xByName && selectedId === "x") &&
                leads.some((l) => l.query.provider === selectedId && !rows[queryKey(l.query)]) && (
                  <details className="moreLeads" open={!current}>
                    <summary>从资料中找到的候选，请先核对</summary>
                    {leads
                      .filter((l) => l.query.provider === selectedId && !rows[queryKey(l.query)])
                      .map((lead) => (
                        <button key={queryKey(lead.query)} className="link" onClick={() => go(lead.query)}>
                          {selectedId === "x" ? "核对账号 @" : "预览 "}
                          {lead.query.target} · {lead.title}
                          <ChevronRight />
                        </button>
                      ))}
                  </details>
                )}
              {group.length > 1 && (
                <div className="historyQueries">
                  {group.map((r) => (
                    <button
                      key={queryKey(r.query)}
                      aria-pressed={r === current}
                      onClick={() => {
                        setTyped({ ...typed, [selectedId]: undefined })
                        select(queryKey(r.query))
                      }}
                    >
                      {matches(r) && <CheckCircle2 />}
                      {r.query.provider === "rsshub"
                        ? "RSSHub · @"
                        : r.query.provider === "x"
                          ? "X API · @"
                          : ""}
                      {r.query.target}
                    </button>
                  ))}
                </div>
              )}
              {!current && selectedId !== "x" && (
                <div className="needsInfo">
                  <Search />
                  <p>
                    {selectedId === "activity"
                      ? "输入 GitHub 用户名，或从账号搜索结果中选择。"
                      : selectedId === "releases"
                        ? "输入 owner/repo，或从仓库搜索结果中选择。"
                        : selectedId === "feed"
                          ? "需要订阅地址。如果只有博客网址，先读网页查找它声明的订阅。"
                          : selectedId === "page"
                            ? "输入公开 HTTPS 网址。这里会读取正文并查找订阅链接。"
                            : "可以调整检索词，再点查询。"}
                  </p>
                  {selectedId === "activity" && (
                    <button className="link" onClick={() => openProvider("accounts")}>
                      去选账号
                      <ChevronRight />
                    </button>
                  )}
                  {selectedId === "releases" && (
                    <button className="link" onClick={() => openProvider("github")}>
                      去选仓库
                      <ChevronRight />
                    </button>
                  )}
                  {selectedId === "feed" && (
                    <button className="link" onClick={() => openProvider("page")}>
                      查网页
                      <ChevronRight />
                    </button>
                  )}
                </div>
              )}
              {current?.loading && (
                <div role="status" className="needsInfo">
                  <LoaderCircle className="spin" />
                  {current.query.provider === "rsshub"
                    ? "正在通过 RSSHub 核对账号和帖子…"
                    : "正在查询 " + spec.name + "…"}
                </div>
              )}
              {result?.status === "error" && (
                <div className="needsInfo">
                  <AlertCircle />
                  <p role="alert">{result.error}</p>
                  {current?.query.provider !== "x" && (
                    <button className="link" onClick={() => go(current!.query, true)}>
                      <RefreshCw />
                      重试这个来源
                    </button>
                  )}
                </div>
              )}
              {result?.status === "ok" && current && (
                <>
                  {directory ? (
                    <div className="tip">
                      {selectedId === "accounts"
                        ? "同名账号可能属于其他人。先打开主页核对，再点“查看公开动态”选择跟踪。"
                        : "这里的资料帮助区分同名对象。可用别名在已选平台扩展检索。"}
                    </div>
                  ) : (
                    <label className={"watchOption" + (current.watch ? " on" : "")}>
                      <input
                        type="checkbox"
                        aria-label={
                          "持续跟踪 " + providers[current.query.provider] + " " + current.query.target
                        }
                        checked={current.watch}
                        disabled={!!existingWatch}
                        onChange={(e) => update(selected, { watch: e.target.checked })}
                      />
                      <span>
                        <strong>
                          {existingWatch
                            ? existingWatch.active
                              ? "已在持续跟踪"
                              : "已有暂停的监控"
                            : current.query.provider === "rsshub"
                              ? "持续跟踪 @" + current.query.target + " 的新帖"
                              : matchSubject
                                ? "持续跟踪这组搜索结果"
                                : "持续跟踪这个来源"}
                        </strong>
                        <small>
                          {existingWatch
                            ? "可在查询与监控中管理。"
                            : current.query.provider === "x"
                              ? "X 官方 API 按量计费。仅自动收录新帖和回复，已有帖子请单独勾选。"
                              : "只自动收录今后的新增和修订。现有材料请在下方单独勾选。"}
                        </small>
                      </span>
                      <Radio />
                    </label>
                  )}
                  <div className="line resultsTitle">
                    <h4>
                      {directory ? "候选资料" : "现在可收录"} · {result.items.length}
                    </h4>
                    <small>{result.semantic ? "本地 AI 辅助排序" : "按名称匹配排序"}</small>
                  </div>
                  {!result.items.length && (
                    <div className="needsInfo">
                      <BookOpen />
                      <p>
                        {selectedId === "x"
                          ? "此账号暂时没有可读取的公开帖子。可选择跟踪今后的更新。"
                          : "这次没有查到结果。试试英文名、别名或更短的关键词。"}
                      </p>
                    </div>
                  )}
                  {result.order.slice(0, expanded[selected] ? undefined : 4).map(({ index, match }) => {
                    const item = result.items[index]!
                    const checked = current.indices.includes(index)
                    const alias = alternateTerm(item, current.query.target)
                    const usableAlias = selectedId === "wikidata" && alias && targets.length > 0
                    return (
                      <article
                        className={"candidate" + (checked ? " selectedCandidate" : "")}
                        key={item.key}
                      >
                        {!directory && (
                          <input
                            type="checkbox"
                            aria-label={"收录 " + item.title}
                            checked={checked}
                            onChange={(e) =>
                              update(selected, {
                                indices: e.target.checked
                                  ? [...current.indices, index]
                                  : current.indices.filter((n) => n !== index),
                              })
                            }
                          />
                        )}
                        <div>
                          <div className="candidateMeta">
                            {item.source}
                            {match && <span>{match}</span>}
                            {item.published && Number.isFinite(Date.parse(item.published)) && (
                              <time>{new Date(item.published).toLocaleDateString("zh-CN")}</time>
                            )}
                          </div>
                          {item.url ? (
                            <a href={item.url} target="_blank" rel="noreferrer noopener">
                              {item.title}
                              <ArrowUpRight />
                            </a>
                          ) : (
                            <h4>{item.title}</h4>
                          )}
                          {!!item.text && item.text !== item.title && <p>{item.text}</p>}
                          {!!item.related?.length && (
                            <div className="suggestions">
                              {item.related.map((q) => (
                                <button
                                  className="link"
                                  key={queryKey(q)}
                                  title={q.target}
                                  onClick={() => go(q)}
                                >
                                  {q.provider === "x"
                                    ? "核对 X 账号 @" + q.target
                                    : q.provider === "activity"
                                      ? "查看公开动态 @" + q.target
                                      : q.provider === "releases"
                                        ? "查看版本 " + q.target
                                        : q.provider === "page"
                                          ? (selectedId === "wikidata" ? "读取网站 " : "读取项目主页 ") +
                                            q.target
                                          : "查看订阅 " + q.target}
                                  <ChevronRight />
                                </button>
                              ))}
                            </div>
                          )}
                          {usableAlias && (
                            <div className="suggestions">
                              <button
                                className="link"
                                title={targets.map((id) => providers[id]).join("、")}
                                onClick={() => expandTerm(alias)}
                              >
                                用「{alias}」扩搜 {targets.length} 项
                                <ChevronRight />
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    )
                  })}
                  {result.items.length > 4 && (
                    <button
                      className="link expandCandidates"
                      onClick={() => more({ ...expanded, [selected]: !expanded[selected] })}
                    >
                      {expanded[selected] ? "收起" : "查看其余 " + (result.items.length - 4) + " 条"}
                    </button>
                  )}
                  <p className="hint coverageNote">{result.coverage} · 预览最多保留 30 分钟</p>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
