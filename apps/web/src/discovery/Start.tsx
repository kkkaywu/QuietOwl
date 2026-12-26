import { useEffect, useState } from "react"
import {
  ArrowRight,
  Rss,
  Feather,
  LockKeyhole,
  Search,
  Sparkles,
  UserRound,
  Building2,
  Boxes,
  Globe2,
  FilePenLine,
  AtSign,
  ArrowUpRight,
} from "lucide-react"
import {
  catalog,
  providerIds,
  providers,
  repositoryPattern,
  accountPattern,
  xProfileUrl,
  rssHubXUrl,
  type Provider,
  type Query,
} from "@quietowl/observation"
import { defaultObjective } from "@quietowl/intelligence"
import { entityKinds, type Entity } from "@quietowl/ontology"
import type { Suggestion } from "@quietowl/application"
import { issue, request, type Controller } from "../ui.tsx"
import type { Draft } from "./Discover.tsx"

export const kindLabel = { ...entityKinds, topic: "行业 / 领域" }
const examples = [
  { text: "李飞飞", icon: UserRound },
  { text: "人形机器人行业", icon: Globe2 },
  { text: "OpenAI", icon: Building2 },
  { text: "nodejs/node", icon: Boxes },
]
const keywords = providerIds.filter((id) => catalog[id].input === "keyword")
const norm = (s: string) => s.normalize("NFKC").trim().toLowerCase()
function initialQueries(term: string, url?: string): Query[] {
  if (url)
    return [
      { provider: /[./](?:xml|atom|rss|feed)(?:\/?$|[?#])/i.test(url) ? "feed" : "page", target: url },
    ]
  const subject = term.trim()
  if (!subject.replace(/^@/, "").trim() || subject.includes("://")) return []
  const queries: Query[] = keywords.map((provider) => ({ provider, target: subject.replace(/^@/, "") }))
  if (repositoryPattern.test(subject)) queries.push({ provider: "releases", target: subject })
  if (subject.startsWith("@") && accountPattern.test(subject.slice(1)))
    queries.push({ provider: "activity", target: subject.slice(1) })
  return queries
}

export function Start({
  app,
  seed,
  xStart,
  onDraft,
  begin,
}: {
  app: Controller
  seed?: Entity
  onDraft: (hasInput: boolean) => void
  xStart?: string
  begin: (value: Draft, queries: Query[]) => void
}) {
  const [network, setNetwork] = useState<"x" | "x-name" | "github" | undefined>(
    xStart === undefined ? undefined : "x",
  )
  const [input, setInput] = useState(xStart === undefined ? (seed?.name ?? "") : xStart ? "@" + xStart : "")
  const [suggestion, suggest] = useState<Suggestion>()
  const [override, edit] = useState<{ name?: string; kind?: Entity["kind"]; term?: string }>({})
  const [excluded, exclude] = useState<Provider[]>([])
  const [selection, select] = useState(seed?.id ?? "")
  const [error, setError] = useState("")
  const [loading, busy] = useState(!!input.trim())

  useEffect(() => onDraft(!!input.trim()), [input, onDraft])
  useEffect(() => {
    if (!input.trim()) return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      request<Suggestion>("personal", "plan", { input: input.trim(), network }, ctrl.signal)
        .then((r) => {
          if (!ctrl.signal.aborted) suggest(r)
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) setError(issue(e))
        })
        .finally(() => {
          if (!ctrl.signal.aborted) busy(false)
        })
    }, 290)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [input, network])

  function reset(text: string, platform = network) {
    setNetwork(platform)
    setInput(text)
    busy(!!text.trim())
    suggest(undefined)
    setError("")
    edit({})
    select((platform === "x" || platform === "x-name") && seed ? seed.id : "")
  }
  const handle = suggestion?.xHandle
  const byName = !!suggestion?.xByName
  const xMode = network === "x" || network === "x-name" || !!handle || byName
  const linked = handle && app.state.xProfiles.find((p) => p.handle === handle)
  const owner = linked ? app.state.entities.find((e) => e.id === linked.entityId) : undefined
  const name = (
    owner?.name ??
    override.name ??
    ((handle || input === seed?.name) && seed ? seed.name : suggestion?.name) ??
    ""
  ).trim()
  const matches = app.state.entities.filter((e) => norm(e.name) === norm(name))
  const existing = owner ?? matches.find((e) => selection === e.id)
  const kind = existing?.kind ?? override.kind ?? suggestion?.kind ?? "topic"
  const term = (override.term ?? name).trim()
  const queries: Query[] = handle
    ? [{ provider: "rsshub", target: handle }]
    : byName
      ? [{ provider: "wikidata", target: term }]
      : initialQueries(term, suggestion?.url)
  const enabled = queries.filter((q) => byName || handle || !excluded.includes(q.provider))
  const ok = !!(
    name &&
    suggestion &&
    !suggestion.chooseNetwork &&
    (!matches.length || existing || selection === "new")
  )
  function submit(onlyObject: boolean, alternative = false) {
    if (!ok || !suggestion) return
    const subject = existing?.name ?? name
    const objective =
      handle || byName
        ? "关注" + subject + " 在 X 上发布的公开帖子"
        : suggestion.specific
          ? suggestion.objective.replace(suggestion.name, () => subject).slice(0, 240)
          : defaultObjective(subject, kind)
    begin(
      {
        ...suggestion,
        kind,
        name: subject,
        term,
        existingId: existing?.id,
        separate: !!matches.length && selection === "new",
        objective,
      },
      onlyObject ? [] : alternative && handle ? [{ provider: "x", target: handle }] : enabled,
    )
  }
  return (
    <div className="startWrap">
      <div className="discCard startCard">
        <div className="startHeading">
          <div className="startMark">
            {xMode ? <AtSign /> : app.state.localModel ? <Sparkles /> : <Feather />}
          </div>
          <div>
            <h2>{xMode ? "关注 X 上的账号" : seed ? "为现有对象找来源" : "你想关注谁，或什么事？"}</h2>
            <p>
              {xMode
                ? byName || network === "x-name"
                  ? "用姓名查找公开资料里的候选账号。核对本人后再保存或设置跟踪。"
                  : "输入用户名，或粘贴 X 主页或帖子链接。QuietOwl 会自动生成 RSSHub 订阅地址。"
                : app.state.localModel
                  ? "输入名称或链接，本地 AI 会识别对象并排列候选来源。"
                  : "输入人名、组织、产品、话题或链接。"}
              {!xMode && "只跟踪你选中的来源。"}
            </p>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (enabled.length && term) submit(false)
          }}
        >
          <div className="entryChoice" role="group" aria-label="添加方式">
            <button
              type="button"
              aria-pressed={!xMode}
              onClick={() => {
                if (xMode || network) {
                  reset(seed?.name ?? "")
                  setNetwork(undefined)
                  select(seed?.id ?? "")
                }
              }}
            >
              跨平台查找
            </button>
            <button
              type="button"
              aria-pressed={xMode}
              onClick={() => {
                if (!xMode) reset(input, "x")
              }}
            >
              <AtSign /> X 账号
            </button>
          </div>
          <label className="interestField">
            <Search />
            <input
              aria-label={
                network === "x-name"
                  ? "要查找 X 账号的人名"
                  : network === "x"
                    ? "X 用户名或主页链接"
                    : "想关注的对象或一句话"
              }
              value={input}
              autoFocus
              maxLength={240}
              placeholder={
                network === "x-name"
                  ? "输入姓名，例如 李飞飞"
                  : network === "x"
                    ? catalog.x.placeholder
                    : "例如，我想关注李飞飞在空间智能上的观点"
              }
              onChange={(e) => {
                reset(e.target.value)
                if (network === "github") setNetwork(undefined)
              }}
            />
          </label>
          {xMode && (
            <button
              type="button"
              className="link xNameSwitch"
              onClick={() => {
                if (byName || network === "x-name") reset("", "x")
                else reset(input.includes("/") || input.startsWith("@") ? "" : input, "x-name")
              }}
            >
              {byName || network === "x-name"
                ? "已有用户名或链接，直接输入"
                : "只知道姓名？按姓名找 X 账号"}
            </button>
          )}
          {!input && !xMode && (
            <div className="examples">
              <span>试一试</span>
              {examples.map(({ text, icon: Icon }) => (
                <button key={text} type="button" onClick={() => reset(text)}>
                  <Icon />
                  {text}
                </button>
              ))}
            </div>
          )}
          {loading && (
            <p className="analyzing" role="status">
              <Sparkles />
              正在本机整理检索词…
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {suggestion?.chooseNetwork && (
            <div className="networkPrompt">
              <strong>这个用户名在哪个平台？</strong>
              <div className="line">
                <button type="button" className="secondary" onClick={() => reset(input, "x")}>
                  在 X 上关注
                </button>
                <button type="button" className="secondary" onClick={() => reset(input, "github")}>
                  查找 GitHub 账号
                </button>
              </div>
            </div>
          )}
          {suggestion && !suggestion.chooseNetwork && (
            <div className="interpret">
              <div className="line">
                {byName ? (
                  <span className="engine">
                    <UserRound />
                    按姓名查找 · 请核对同名账号
                  </span>
                ) : handle ? (
                  <a className="xLink" href={xProfileUrl(handle)} target="_blank" rel="noopener noreferrer">
                    打开 X 主页核对 @{handle}
                    <ArrowUpRight />
                  </a>
                ) : (
                  <span className="engine">
                    <Sparkles />
                    {suggestion.mode === "local" ? "本地 AI 辅助 · 可修改" : "本地规则 · 未启用 AI"}
                  </span>
                )}
                {suggestion.uncertain && !override.kind && !existing && <small>类型不确定，请核对</small>}
              </div>
              <div className="startFields">
                <label>
                  关注对象
                  <input
                    aria-label="关注对象名称"
                    disabled={!!owner}
                    maxLength={80}
                    value={override.name ?? name}
                    onChange={(e) => {
                      edit({ ...override, name: e.target.value })
                      select("")
                    }}
                  />
                </label>
                <label>
                  对象类型
                  <select
                    value={kind}
                    disabled={!!existing}
                    onChange={(e) => edit({ ...override, kind: e.target.value as Entity["kind"] })}
                  >
                    {Object.entries(kindLabel).map(([key, text]) => (
                      <option value={key} key={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {owner && <p className="hint">该账号已保存，将沿用「{owner.name}」。</p>}
              {!owner && !!matches.length && (
                <label className="duplicates">
                  已有同名记录，请选择
                  <select aria-label="同名对象" value={selection} onChange={(e) => select(e.target.value)}>
                    <option value="">先核对是否为同一个对象</option>
                    {matches.map((e) => (
                      <option value={e.id} key={e.id}>
                        沿用 {e.name} · {kindLabel[e.kind]} ·{" "}
                        {app.state.goals
                          .filter((g) => g.bindings.some((b) => b.entityId === e.id))
                          .map((g) => g.name)
                          .join("、") || "尚未关联"}
                      </option>
                    ))}
                    <option value="new">同名但不同，单独创建</option>
                  </select>
                </label>
              )}
              {byName ? (
                <section className="planBox" aria-label="X 账号查找范围">
                  <p>
                    仅向 <b>Wikidata</b> 查询「{term}」的公开资料。只会列出有出处的候选账号，不会调用 X
                    API。
                  </p>
                </section>
              ) : handle ? (
                <section className="planBox hubPlan" aria-label="X 跟踪说明">
                  <strong>
                    <Rss /> RSSHub 订阅
                  </strong>
                  <code>{rssHubXUrl(handle, app.state.rssHubBase)}</code>
                  <p>点击「查找订阅源」将向该实例发送 @{handle}，预览近期公开帖子。无需 X API 密钥。</p>
                  <button type="button" disabled={!ok} className="link" onClick={() => submit(false, true)}>
                    使用已有 RSS 或 X 官方 API
                  </button>
                </section>
              ) : (
                <section className="planBox" aria-label="本次查询">
                  {suggestion.url ? (
                    <p>
                      将访问 <b>{suggestion.url}</b>
                    </p>
                  ) : (
                    <label className="term">
                      公开检索词
                      <input
                        aria-label="公开检索词"
                        value={override.term ?? name}
                        maxLength={80}
                        onChange={(e) => edit({ ...override, term: e.target.value })}
                      />
                    </label>
                  )}
                  {!queries.length && (
                    <p role="alert">
                      {term.includes("://")
                        ? "如需查询网址，请在最上方单独输入公开 HTTPS 地址。"
                        : "请填写检索词，或跳过检索。"}
                    </p>
                  )}
                  {!!queries.length && (
                    <>
                      <div className="line planCount">
                        <span>将查询 {enabled.length} 项</span>
                        {queries.length > 1 && (
                          <button
                            className="link"
                            type="button"
                            onClick={() =>
                              exclude(
                                enabled.length === queries.length ? queries.map((q) => q.provider) : [],
                              )
                            }
                          >
                            {enabled.length === queries.length ? "取消全选" : "全选"}
                          </button>
                        )}
                      </div>
                      <div className="platformChoices">
                        {queries.map(({ provider }) => (
                          <label title={catalog[provider].description} key={provider}>
                            <input
                              type="checkbox"
                              checked={!excluded.includes(provider)}
                              onChange={(e) =>
                                exclude(
                                  e.target.checked
                                    ? excluded.filter((id) => id !== provider)
                                    : [...excluded, provider],
                                )
                              }
                            />
                            {providers[provider]}
                          </label>
                        ))}
                      </div>
                      <p>
                        {suggestion.url
                          ? "仅访问这条地址，不会把它发给搜索平台。"
                          : (term.startsWith("@") ? "检索时会去掉开头的 @。" : "") +
                            "下一步可按账号、仓库、网页或 RSS 地址继续查找。"}
                      </p>
                    </>
                  )}
                </section>
              )}
            </div>
          )}
          {!suggestion?.chooseNetwork && (
            <div className="searchActions">
              {suggestion ? (
                <button type="button" className="link" disabled={!ok} onClick={() => submit(true)}>
                  {handle ? "仅保存 X 主页" : "跳过检索，只添加对象"}
                </button>
              ) : (
                <span className="hint">
                  {network === "x-name"
                    ? "仅查 Wikidata 公开资料"
                    : xMode
                      ? "例如 @XDevelopers 或 x.com/XDevelopers"
                      : "也支持 GitHub 仓库名、网址和 RSS 地址"}
                </span>
              )}
              <button type="submit" className="primary" disabled={!ok || !term || !enabled.length}>
                {byName || (network === "x-name" && !handle)
                  ? "查找 X 账号"
                  : xMode
                    ? "查找订阅源"
                    : "查找来源"}
                <ArrowRight />
              </button>
            </div>
          )}
        </form>
      </div>
      <div className="privacy">
        <LockKeyhole />
        <p>
          {byName || network === "x-name"
            ? "输入时仅在本机处理。点击「查找 X 账号」才会向 Wikidata 发送以上姓名。"
            : xMode
              ? "输入时仅在本机解析用户名。打开主页会访问 X。请勿填写登录凭据或 API 密钥。"
              : "输入时仅在本机分析。点击「查找来源」才会向所选平台发送检索词或访问指定网址。请勿填写密钥或私人链接。"}
        </p>
      </div>
      <button className="advancedGoal" onClick={() => app.open({ type: "goal" })}>
        <FilePenLine />
        需要设置依赖、工时或多个对象？手动创建目标
      </button>
    </div>
  )
}
