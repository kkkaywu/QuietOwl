import { clean, compact, extract } from "./document.ts"
import { load } from "cheerio"
import { z } from "zod"
import {
  querySchema,
  rssHubXUrl,
  providers,
  clipText,
  excerptLimit,
  feedLimit,
  xHandle,
  type Observation,
  type Query,
  type Reader,
  type Snapshot,
} from "@quietowl/observation"
import { publicRead } from "./transport.ts"
import { readX, xAccountEndpoint } from "./x.ts"
import { createHub, rssHubPosts, type RssHubOptions } from "./rsshub.ts"
export { xConfigured } from "./x.ts"
export { researchReader } from "./research.ts"
export type { RssHubOptions } from "./rsshub.ts"

const firstPage = 12
export function destination(spec: Query, hubBase?: string) {
  const { provider, target } = querySchema.parse(spec)
  switch (provider) {
    case "x":
      return xAccountEndpoint(target)
    case "rsshub":
      return new URL(rssHubXUrl(target, hubBase))
    case "news": {
      const url = new URL("https://news.google.com/rss/search")
      const region = /\p{Script=Han}/u.test(target)
        ? { hl: "zh-CN", gl: "CN", ceid: "CN:zh-Hans" }
        : { hl: "en-US", gl: "US", ceid: "US:en" }
      url.search = new URLSearchParams({ q: target, ...region }).toString()
      return url
    }
    case "wikidata": {
      const url = new URL("https://www.wikidata.org/w/api.php")
      url.search = new URLSearchParams({
        action: "wbsearchentities",
        search: target,
        language: /\p{Script=Han}/u.test(target) ? "zh" : "en",
        format: "json",
        limit: "6",
      }).toString()
      return url
    }
    case "papers": {
      const url = new URL("https://export.arxiv.org/api/query")
      url.search = new URLSearchParams({
        search_query: 'all:"' + target.replaceAll('"', "") + '"',
        start: "0",
        max_results: String(firstPage),
        sortBy: "submittedDate",
        sortOrder: "descending",
      }).toString()
      return url
    }
    case "accounts": {
      const url = new URL("https://api.github.com/search/users")
      url.searchParams.set("q", target)
      url.searchParams.set("per_page", String(firstPage))
      return url
    }
    case "activity":
      return new URL("https://api.github.com/users/" + target + "/events/public?per_page=" + firstPage)
    case "releases":
      return new URL("https://api.github.com/repos/" + target + "/releases?per_page=" + firstPage)
    case "github": {
      const url = new URL("https://api.github.com/search/repositories")
      url.searchParams.set("q", target)
      url.searchParams.set("per_page", String(firstPage))
      return url
    }
    case "hn": {
      const url = new URL("https://hn.algolia.com/api/v1/search_by_date")
      url.searchParams.set("query", target)
      url.searchParams.set("tags", "story")
      url.searchParams.set("hitsPerPage", String(firstPage))
      return url
    }
    case "page":
    case "feed":
      return new URL(target)
  }
}

function safeLink(value: string, base?: string) {
  if (!value.trim()) return ""
  try {
    const url = new URL(value, base)
    return !url.username && !url.password && /^https?:$/.test(url.protocol) && url.href.length <= 2000
      ? url.href
      : ""
  } catch {
    return ""
  }
}
const nullableText = z.string().nullish()
const repo = z.object({
  id: z.number(),
  full_name: z.string(),
  description: nullableText,
  html_url: z.string(),
  created_at: nullableText,
  homepage: nullableText,
})
const release = z.object({
  id: z.number(),
  name: nullableText,
  tag_name: z.string(),
  html_url: z.string(),
  published_at: nullableText,
  body: nullableText,
})
const story = z.object({
  objectID: z.string(),
  title: nullableText,
  story_text: nullableText,
  url: nullableText,
  created_at: nullableText,
})

function related(...suggestions: Query[]) {
  return suggestions.filter((q) => querySchema.safeParse(q).success).slice(0, 4)
}
const user = z.object({ login: z.string(), id: z.number(), html_url: z.string(), type: z.string() })
const activity = z.object({
  id: z.string(),
  type: z.string(),
  actor: z.object({ login: z.string() }),
  repo: z.object({ name: z.string() }),
  created_at: nullableText,
})
const identity = z.object({ id: z.string().regex(/^Q\d+$/), label: z.string(), description: nullableText })
const eventTypes: Record<string, string> = {
  PushEvent: "推送了代码",
  CreateEvent: "创建了内容",
  WatchEvent: "收藏了仓库",
  IssuesEvent: "更新了议题",
  PullRequestEvent: "更新了合并请求",
  ReleaseEvent: "发布了版本",
  ForkEvent: "派生了仓库",
}

export function parse(spec: Query, body: string): Snapshot {
  const { provider, target } = spec
  let entries: Observation[]
  let coverage = "仅最新或搜索结果首页，最多 12 条"
  let accountName: string | undefined
  let window: Snapshot["window"]
  const source = providers[provider]
  switch (provider) {
    case "x":
      throw Error("读取 X 帖子前需要核对账号")
    case "wikidata": {
      const payload = JSON.parse(body)
      if (payload?.error) throw Error("Wikidata 暂时繁忙，请稍后重试")
      entries = z
        .object({ search: z.array(identity) })
        .parse(payload)
        .search.map((item) => ({
          key: item.id,
          title: item.label,
          text: item.description ?? "",
          source,
          url: "https://www.wikidata.org/wiki/" + item.id,
          published: null,
        }))
      coverage = "核对对象身份，可能包含同名条目"
      break
    }
    case "accounts": {
      entries = z
        .object({ items: z.array(user) })
        .parse(JSON.parse(body))
        .items.map((account) => ({
          key: String(account.id),
          title: "@" + account.login,
          text: account.type === "Organization" ? "组织账号" : "个人账号",
          source,
          url: account.html_url,
          published: null,
          related: related({ provider: "activity", target: account.login }),
        }))
      coverage = "搜索命中不代表已经确认身份"
      break
    }
    case "activity": {
      entries = z
        .array(activity)
        .parse(JSON.parse(body))
        .map((item) => ({
          key: item.id,
          title:
            "@" + item.actor.login + " " + (eventTypes[item.type] ?? item.type) + " · " + item.repo.name,
          text: item.repo.name + " · " + item.type,
          source: "GitHub · @" + item.actor.login,
          url: "https://github.com/" + item.repo.name,
          published: item.created_at ?? null,
          related: related({ provider: "releases", target: item.repo.name }),
        }))
      break
    }
    case "releases":
      entries = z
        .array(release)
        .parse(JSON.parse(body))
        .map((row) => ({
          key: String(row.id),
          title: row.name || row.tag_name,
          text: row.body ?? "",
          url: row.html_url,
          source: "GitHub · " + target,
          published: row.published_at ?? null,
        }))
      break
    case "github":
      entries = z
        .object({ items: z.array(repo) })
        .parse(JSON.parse(body))
        .items.map((row) => ({
          key: String(row.id),
          title: row.full_name,
          text: row.description ?? "",
          url: row.html_url,
          source,
          published: row.created_at ?? null,
          related: related(
            { provider: "releases", target: row.full_name },
            { provider: "page", target: safeLink(row.homepage ?? "") },
          ),
        }))
      break
    case "hn":
      entries = z
        .object({ hits: z.array(story) })
        .parse(JSON.parse(body))
        .hits.map((hit) => {
          const content = extract(hit.story_text ?? "")
          return {
            key: hit.objectID,
            title: hit.title ?? "",
            text: content.text,
            previousExcerpt: content.legacy,
            url: hit.url || "https://news.ycombinator.com/item?id=" + hit.objectID,
            source,
            published: hit.created_at ?? null,
          }
        })
      break
    case "page": {
      const $ = load(body)
      const title = $("title").first().text()
      const feeds = $("link[rel~=alternate][href]")
        .toArray()
        .filter((el) => /application\/(rss|atom)\+xml/i.test($(el).attr("type") ?? ""))
        .map((el) => safeLink($(el).attr("href") ?? "", target))
      const { text, legacy } = extract(body)
      if (!text) throw Error("未发现静态正文")
      entries = [
        {
          key: target,
          title: title.trim() || new URL(target).hostname,
          text,
          previousExcerpt: legacy,
          url: target,
          source: new URL(target).hostname,
          published: null,
          related: related(
            ...Array.from(new Set(feeds)).map((target) => ({ provider: "feed" as const, target })),
          ),
        },
      ]
      coverage = "提取本次响应中的静态正文，未加载动态内容"
      break
    }
    case "news":
    case "papers":
    case "rsshub":
    case "feed": {
      if (/<!DOCTYPE|<!ENTITY/i.test(body)) throw Error("不支持包含 DTD 的订阅")
      const $ = load(body, { xml: true })
      if (
        provider === "rsshub" &&
        ($.root().children().length !== 1 ||
          !(
            ($.root().children("rss").children("channel").length === 1 && /<\/rss>\s*$/.test(body)) ||
            ($.root().children("feed").length === 1 && /<\/feed>\s*$/.test(body))
          ))
      )
        throw Error("RSSHub 未返回有效订阅。请检查实例是否支持 X 账号和该账号是否公开。")
      if (!$("rss,feed").length) throw Error("需要 RSS 2.0 或 Atom 订阅地址")
      const name =
        provider === "feed"
          ? $("channel > title,feed > title").first().text().trim() || new URL(target).hostname
          : source
      const nodes = $("rss > channel > item,feed > entry, RDF > item")
      const limit = provider === "feed" ? feedLimit : firstPage
      window = { received: nodes.length, processed: Math.min(limit, nodes.length) }
      if (provider === "feed") coverage = "RSS / Atom · 本次响应 " + nodes.length + " 条"
      entries = nodes
        .slice(0, limit)
        .toArray()
        .map((item) => {
          const field = (selector: string) => $(item).children(selector).first().text().trim()
          const link = $(item)
            .children("link")
            .filter((_, el) => !$(el).attr("rel") || $(el).attr("rel") === "alternate")
            .first()
          const url = safeLink(
            link.attr("href") || link.text().trim(),
            provider === "feed" ? target : undefined,
          )
          const title = field("title")
          if (provider === "papers" && (field("id").includes("api/errors") || title === "Error"))
            throw Error("arXiv 暂时无法处理这个检索词")
          const children = $(item).children()
          const readText = (tag: string) => {
            const node = children.filter((_, child) => child.name === tag).first()
            // Atom XHTML contains nested elements. RSS may carry HTML in CDATA.
            return extract(node.children().length ? (node.html() ?? "") : node.text())
          }
          const content =
            provider === "news" ? "" : readText("content:encoded").text || readText("content").text
          const summary =
            provider === "news" ? "" : readText("summary").text || readText("description").text
          const text = content || summary
          const previous = provider === "news" ? "" : extract(field("description,summary,content")).legacy
          const body = content || (provider === "rsshub" ? text : "")
          const distinctSummary = summary !== body ? summary : ""
          return {
            key:
              (provider === "papers" ? field("id").replace(/v\d+$/, "") : field("guid,id")) || url || title,
            title,
            text,
            previousExcerpt: previous,
            ...(distinctSummary
              ? { document: { title: clean(title) || "无标题", body, summary: distinctSummary } }
              : {}),
            url,
            source: provider === "news" ? field("source") || name : name,
            published: field("pubDate,published,updated") || null,
          }
        })
      if (provider === "rsshub") {
        const profile = $(
          "rss > channel > link,feed > link:not([rel]),feed > link[rel='alternate']",
        ).first()
        entries = rssHubPosts(target, profile.attr("href") || profile.text().trim(), entries)
        const title = $("rss > channel > title,feed > title").first().text().trim()
        if (/^(?:Twitter|X)\s+@/i.test(title))
          accountName = compact(title.replace(/^(?:Twitter|X)\s+@/i, ""), 80)
        coverage = "RSSHub 近期公开帖子，最多 12 条。可能遗漏回复、转发和两次检查之间的更新。"
      }
    }
  }
  if (window && window.received > window.processed)
    coverage += "，只解析前 " + window.processed + " 条，可能遗漏后续内容"
  const items = entries.slice(0, provider === "feed" ? feedLimit : firstPage).map((item) => {
    const { previousExcerpt, document, ...rest } = item
    const title = clean(item.title) || "无标题"
    const full = clean(item.text)
    const text = compact(full, excerptLimit)
    const material = document
      ? { ...document, title }
      : full !== text || title.length > 220
        ? { title, body: full, summary: "" }
        : undefined
    return {
      ...rest,
      ...(material ? { document: material } : {}),
      ...(previousExcerpt !== undefined && previousExcerpt !== text ? { previousExcerpt } : {}),
      key: compact(item.key, 2048),
      source: compact(item.source, 160),
      title: clipText(title, 220),
      text,
      url: safeLink(item.url),
      published: item.published ? compact(item.published, 120) : null,
    }
  })
  if (items.some((d) => !d.key) || new Set(items.map((d) => d.key)).size !== items.length)
    throw Error("来源中有缺失或重复的条目标识")
  return { items, coverage, ...(window ? { window } : {}), ...(accountName ? { accountName } : {}) }
}

export function createPublicReader(options: RssHubOptions = {}) {
  const hub = createHub(options)
  const reader: Reader = async (spec, progress) => {
    if (spec.provider === "x") return readX(spec.target, progress)
    if (spec.provider === "rsshub") {
      const query = querySchema.parse(spec)
      return parse(query, await hub.fetch(query.target))
    }
    return readOther(spec)
  }
  return { reader, rssHubBase: hub.base }
}
export const readPublic = createPublicReader().reader

async function readOther(spec: Query) {
  const address = destination(spec)
  let body: string
  try {
    body = await publicRead(address, spec.provider !== "page" && spec.provider !== "feed")
  } catch (e) {
    if (e instanceof Error && !("code" in e)) throw e
    throw Error("无法解析或连接来源，请检查网络和域名")
  }
  try {
    const snapshot = parse(spec, body)
    if (spec.provider === "wikidata" && snapshot.items.length)
      await enrichDirectory(snapshot.items).catch(() => {})
    return snapshot
  } catch (e) {
    if (e instanceof SyntaxError || e instanceof z.ZodError) throw Error("来源响应格式与预期不符")
    throw e
  }
}

// Wikidata P856, P1019, P2002 and P2037 describe websites, feeds, X and GitHub names. Claims
// can be stale or incorrect. A candidate is never contacted without a separate click.
const directoryDetails = z.object({
  labels: z.record(z.string(), z.object({ value: z.string() })).optional(),
  claims: z.record(z.string(), z.array(z.unknown())).optional(),
})
const statement = z.object({
  rank: z.enum(["normal", "preferred"]),
  qualifiers: z.object({ P582: z.unknown().optional() }).optional(),
  mainsnak: z.object({ snaktype: z.literal("value"), datavalue: z.object({ value: z.string() }) }),
})
export function attachDirectoryDetails(items: Observation[], body: string) {
  const data = z.object({ entities: z.record(z.string(), z.unknown()) }).parse(JSON.parse(body))
  for (const item of items) {
    const row = directoryDetails.safeParse(data.entities[item.key])
    if (!row.success) continue
    const { labels, claims } = row.data
    const alias = [labels?.en?.value, labels?.zh?.value].find(
      (value) => value && value !== item.title && value.length <= 80,
    )
    if (alias) item.alias = compact(alias, 80)
    const candidates: Query[] = []
    for (const [key, provider] of [
      ["P856", "page"],
      ["P1019", "feed"],
      ["P2002", "x"],
      ["P2037", "activity"],
    ] as const) {
      for (const entry of claims?.[key] ?? []) {
        const value = statement.safeParse(entry)
        if (!value.success || value.data.qualifiers?.P582) continue
        const target = value.data.mainsnak.datavalue.value.trim()
        const query = querySchema.safeParse({
          provider,
          target: provider === "x" ? xHandle(target) : target,
        })
        if (!query.success) continue
        candidates.push(query.data)
        break
      }
    }
    if (candidates.length) item.related = candidates
  }
}
async function enrichDirectory(items: Observation[]) {
  const url = new URL("https://www.wikidata.org/w/api.php")
  url.search = new URLSearchParams({
    action: "wbgetentities",
    ids: items.map((item) => item.key).join("|"),
    props: "labels|claims",
    languages: "en|zh",
    format: "json",
  }).toString()
  try {
    attachDirectoryDetails(items, await publicRead(url, true))
  } catch (error) {
    if (!(error instanceof Error && error.message.includes("4 MiB"))) throw error
    url.searchParams.set("props", "labels")
    attachDirectoryDetails(items, await publicRead(url, true))
  }
}
