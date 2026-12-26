import { load } from "cheerio"
import { z } from "zod"
import {
  querySchema,
  type ResearchLead,
  type ResearchPage,
  type ResearchReader,
} from "@quietowl/observation"
import { clean, compact, extract } from "./document.ts"
import { publicRead } from "./transport.ts"

function address(raw: string) {
  try {
    const u = new URL(raw)
    for (const key of [...u.searchParams.keys()])
      if (/^(utm_|fbclid$|gclid$)/i.test(key)) u.searchParams.delete(key)
    u.hash = ""
    const parsed = querySchema.safeParse({ provider: "page", target: u.href })
    if (
      parsed.success &&
      !/\.(?:mp3|m4a|wav|ogg|mp4|mov|pdf|zip|exe|dmg|jpe?g|webp|png)$/i.test(u.pathname)
    )
      return u.href
  } catch {}
  return ""
}

function rss(xml: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("无法解析订阅")
  const $ = load(xml, { xml: true })
  if (!$("rss > channel").length) throw Error("未返回 RSS")
  return $
}
const episodes = z.object({ results: z.array(z.unknown()).max(100) })
const episode = z.object({
  trackViewUrl: z.string(),
  trackName: z.string(),
  episodeGuid: z.string().min(1).max(1024),
  feedUrl: z.string(),
})

export function searchHits(body: string, kind: "web" | "podcasts"): ResearchLead[] {
  if (kind === "podcasts")
    return episodes.parse(JSON.parse(body)).results.flatMap((row) => {
      const result = episode.safeParse(row)
      if (!result.success) return []
      const data = result.data
      const url = address(data.trackViewUrl),
        feed = address(data.feedUrl)
      if (!url || !feed || !data.trackName || /[\u0000-\u001f]/.test(data.episodeGuid)) return []
      return [
        {
          url,
          title: compact(data.trackName, 240),
          via: "podcasts" as const,
          episode: { feed, guid: data.episodeGuid },
        },
      ]
    })
  const $ = rss(body)
  return $("channel > item")
    .slice(0, 12)
    .toArray()
    .flatMap((node) => {
      const url = address($(node).children("link").text().trim())
      const title = compact($(node).children("title").text(), 240)
      return url && title ? [{ url, title, via: "web" as const }] : []
    })
}

function published(raw?: string) {
  // A publication day belongs to the publisher's calendar. Converting local
  // midnight to UTC changes the reported day in positive UTC offsets.
  if (!raw) return null
  const text = raw.trim()
  const iso = text.match(/^(\d{4}-\d\d-\d\d)(?:[T\s]|$)/)?.[1]
  const named = text.match(
    /^(?:[a-z]{3},\s*)?((?:[a-z]{3,9}\s+\d{1,2},?|\d{1,2}\s+[a-z]{3,9})\s+\d{4})\b/i,
  )?.[1]
  const instant = Date.parse(iso ? iso + "T00:00:00Z" : named ? named + " 00:00:00 GMT" : "")
  if (!Number.isFinite(instant)) return null
  const day = new Date(instant).toISOString().slice(0, 10)
  return iso && iso !== day ? null : day
}

export function researchPage(lead: ResearchLead, raw: string): ResearchPage {
  if (lead.episode) {
    const $ = rss(raw)
    const item = $("channel > item").filter(
      (_, node) => $(node).children("guid").text().trim() === lead.episode!.guid,
    )
    if (item.length !== 1) throw Error("未在公开订阅中核对到此期节目")
    const url = address(item.children("link").text().trim()) || lead.url
    const body = extract(item.children("description").text()).text
    const title = compact(item.children("title").text(), 240)
    if (!body || !title) throw Error("未找到节目说明")
    return { url, title, body, format: "show", published: published(item.children("pubDate").text()) }
  }
  const $ = load(raw)
  const title = compact(
    $("title").first().text() || $("h1").first().text() || new URL(lead.url).hostname,
    240,
  )
  const body = extract(raw).text
  const date =
    $('meta[property="article:published_time"],meta[name="datePublished"],meta[itemprop="datePublished"]')
      .first()
      .attr("content") || $("article time[datetime]").first().attr("datetime")
  if (!title || !body || !clean(body)) throw Error("未取得可核对的正文")
  const posted = body
    .slice(0, 380)
    .match(/\b(?:Posted|Published)(?: on)?\s+([A-Z][a-z]{2,8}\s+\d{1,2},\s+(?:19|20)\d{2})\b/)?.[1]
  return { url: lead.url, title, body, format: "page", published: published(date) ?? published(posted) }
}

// Neither snippets nor directory descriptions become evidence. Read the actual
// publisher's static page or a specific entry of their RSS feed, never audio.
export function researchReader(
  region: "cn" | "global" = "global",
  read: (url: URL) => Promise<string> = publicRead,
): ResearchReader {
  return {
    async search({ kind, term }) {
      const podcasts = kind === "podcasts"
      const url = new URL(
        podcasts
          ? "https://itunes.apple.com/search"
          : region === "cn"
            ? "https://cn.bing.com/search"
            : "https://www.bing.com/search",
      )
      url.search = podcasts
        ? new URLSearchParams({ term, entity: "podcastEpisode", limit: "10" }).toString()
        : new URLSearchParams({ format: "rss", setlang: "en-US", cc: "us", q: term }).toString()
      return searchHits(await read(url), kind)
    },
    async read(lead) {
      const target = address(lead.episode?.feed ?? lead.url)
      if (!target || !address(lead.url)) throw Error("不支持的来源")
      return researchPage(lead, await read(new URL(target)))
    },
  }
}
