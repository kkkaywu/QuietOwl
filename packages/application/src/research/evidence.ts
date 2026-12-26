import type { Vectorize } from "@quietowl/intelligence"
import type { ResearchPage, ResearchLead } from "@quietowl/observation"
import { clipText } from "@quietowl/observation"
import {
  digest,
  type Finding,
  type SourceEdition,
  type SourceInfo,
  type ResearchConfig,
} from "@quietowl/knowledge"

const normalize = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ")
const escape = (str: string) => str.replace(/[.*+?^$()|[\]\\]/g, "\\$&")
const matches = (s: string) =>
  new RegExp(
    /[\p{Script=Han}\p{Script=Hiragana}]/u.test(s)
      ? escape(s)
      : "(?<![\\p{Script=Latin}\\p{N}_])" + escape(s) + "(?![\\p{Script=Latin}\\p{N}_])",
    "iu",
  )
export function identity(config: ResearchConfig) {
  const name = config.name.replace(/[（(]([^()（）]+)[）)]/g, " $1 ").trim()
  const full = config.name.match(/[（(]([^()（）]+)[）)]/)?.[1]?.trim() || name
  const first = config.name.split(/[（(]/)[0]?.trim() || full
  const surname = full.trim().split(/\s+/).at(-1)
  const alternate =
    first !== full && surname && full.includes(" ") && !first.includes(" ") ? first + " " + surname : first
  const names = [...new Set([full, alternate].filter(Boolean))]
  const generic =
    /^(?:the|of|and|inc\.?|labs?|corp\.?|team|llc|company|group|ai|tech|公司|技术|团队|行业|负责人|人工智能)$/i
  const terms = config.context.split(/[\s,，、/]+/u).filter((t) => t.length >= 2 && !generic.test(t))
  return { full, alternate, names, terms }
}

export function assessIdentity(
  config: ResearchConfig,
  page: ResearchPage,
  handles: string[],
): SourceInfo["reason"] {
  const { names, terms } = identity(config)
  const text = page.body
  const contexts = terms.map(matches)
  const accounts = handles.map(
    (h) =>
      new RegExp(
        "(?<![\\w.])(?:@|(?:https?://)?(?:www\\.)?(?:x|twitter)\\.com/)" + escape(h) + "(?!\\w|\\.\\w)",
        "i",
      ),
  )
  let found = false
  for (const name of names) {
    const re = matches(name)
    for (const m of text.matchAll(new RegExp(re.source, "giu"))) {
      const at = m.index
      found = true
      const close = text.slice(Math.max(0, at - 160), at + name.length + 270)
      if (accounts.some((a) => a.test(close))) return "handle"
      if (
        contexts.some((c) => c.test(close)) &&
        (name.includes(" ") || /\p{Script=Han}/u.test(name) || name.startsWith("@"))
      )
        return "context"
      if (at > 20000) break
    }
  }
  return found ? "name" : "missing"
}

const jobs =
  /^(?:\s*[,，]\s*|\s+(?:is|was|serves as|joined)\s+|\s*(?:是|担任|负责|任职|出任|加入|将任|现任|创立|创办))[^,.!?:;，。；！？：\[\]]{0,52}(?:\b(?:leads?|head|director|founder|chief|engineers?|manager|researcher|president|vp|c[etpo]o)\b|负责人|工程师|研究员|首席|总监|创始人|主管|经理|开发者)|^\s*(?:曾任|担任|负责|任职|出任|加入|将任|现任|创立|创办|不再负责|辞任)|^\s+(?:leads|founded|joined|left|resigned|stepped down|heads)\b/i
const work =
  /^(?:\s+(?:shared|discusses|discussed|authored|built|created|published|wrote|released|introduced|presented|explains|talks)\b|\s*(?:发表|开发|介绍|发布|参与|撰写|主导|分享|谈到|回顾|解释))/i
const stop = /[.?!。！？；;]\s*(?=[\p{Lu}\p{Script=Han}]|\[|$)/u
const trimPassage = (s: string, n: number) => {
  const text = s.trim()
  const pos = text.search(stop)
  return clipText(pos >= 0 ? text.slice(0, pos + 1) : text, n).trim()
}
const topicOf = (s: string) => {
  if (/\bcloud\b|云端|云上/i.test(s)) return "云端环境"
  if (/code review|代码审查/i.test(s)) return "代码审查"
  if (/open.source|开源/i.test(s)) return "开源"
  if (/security|privacy|安全|隐私/i.test(s)) return "安全与隐私"
  if (/\bagents?\b|智能体/i.test(s)) return "智能体"
  if (/testing|debugg|测试|调试/i.test(s)) return "测试与调试"
  return "公开发言"
}

// Require an explicit speaker label. A matching name inside the host's speech,
// show notes, an adjacent guest's answer or a page title never supplies one.
export function passages(config: ResearchConfig, page: ResearchPage): Finding[] {
  const { names } = identity(config)
  const labels = names.map(normalize)
  const body = page.body
  const found: Finding[] = []
  const add = (kind: Finding["kind"], passage: string, offset: number, time?: string) => {
    if (!passage || found.some((f) => f.passage === passage)) return
    found.push({
      kind,
      passage,
      offset,
      time,
      topic:
        kind === "speech"
          ? topicOf(passage)
          : kind === "role"
            ? "职责与经历"
            : kind === "work"
              ? "项目与作品"
              : "材料提及",
      attribution: kind === "speech" ? "speaker" : page.format === "show" ? "show" : "publisher",
    })
  }
  const turns = [...body.matchAll(/\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*([^\[\]:：\n]{1,80})[:：]\s*/gu)]
  if (page.format === "page") {
    for (const [i, match] of turns.entries()) {
      const speaker = normalize(match[2]!)
      if (!labels.includes(speaker)) continue
      const start = match.index + match[0].length
      const end = turns[i + 1]?.index ?? body.length
      const line = body
        .slice(start, Math.min(start + 640, end))
        .split(/\[\d{1,2}:\d{2}|\n/)[0]!
        .trim()
      if (line.length < 32 || /(?:^|\s)[\p{Lu}][\p{L} -]{1,32}:\s/u.test(line)) continue
      // Prefer complete sentences to a fixed-length substring of a speaker turn.
      const boundaries = Array.from(line.matchAll(new RegExp(stop.source, "gu")), (m) => m.index + 1)
      const endOfQuote =
        boundaries.find((n) => n >= 100 && n <= 300) ?? boundaries.filter((n) => n <= 300).at(-1)
      const quote = endOfQuote ? line.slice(0, endOfQuote) : clipText(line, 290).trim()
      if (quote.length < 24) continue
      add("speech", quote, body.indexOf(quote, start), match[1])
      if (found.length >= 40) break
    }
  }
  const authored = body.slice(0, turns[0]?.index ?? body.length)
  for (const name of names) {
    const pattern = matches(name)
    const re = new RegExp(pattern.source, "giu")
    for (const m of authored.matchAll(re)) {
      const start = m.index
      const tail = authored.slice(start + m[0].length, start + m[0].length + 240)
      const credit = /^\s*[,，][^,，.]{1,65}[,，]\s*(?:\d|[A-Za-z]+ \d)/.test(tail)
      const repeated = names.some((n) => matches(n).test(tail.slice(0, 32)))
      const kind = jobs.test(tail) && !credit && !repeated ? "role" : work.test(tail) ? "work" : "mention"
      const excerpt = trimPassage(
        authored
          .slice(start, start + 250)
          .split(
            /\s(?:What[’\x27]s next|Read more|Learn more|Share this|Table of contents|上一篇|下一篇)\b/,
          )[0]!,
        230,
      )
      if (excerpt.length < m[0].length + 6) continue
      // A search headline often asks whether a person holds a role. Preserve
      // the mention without converting a question into an affirmative claim.
      const prefix = authored.slice(Math.max(0, start - 36), start)
      const question = /[?？]/.test(excerpt) || /\b(?:who is|could|does|did|will|was|is)\s+$/i.test(prefix)
      add(question ? "mention" : kind, excerpt, start)
      if (found.length >= 55) break
    }
  }
  return found.filter((f) => body.slice(f.offset, f.offset + f.passage.length) === f.passage)
}

export async function rank<T>(
  items: T[],
  query: string,
  text: (item: T) => string,
  embed?: Vectorize,
): Promise<T[]> {
  if (!embed || items.length < 2) return items
  const [q, ...vectors] = await embed([
    "query: " + query,
    ...items.map((i) => "passage: " + text(i).slice(0, 280)),
  ])
  return items
    .map((item, i) => ({ item, score: vectors[i]!.reduce((sum, x, j) => sum + x * q![j]!, 0) }))
    .sort((a, b) => b.score - a.score)
    .map((r) => r.item)
}

export async function analyze(
  config: ResearchConfig,
  page: ResearchPage,
  lead: ResearchLead,
  handles: string[],
  embed?: Vectorize,
): Promise<SourceInfo> {
  const reason = assessIdentity(config, page, handles)
  const choices = reason === "missing" ? [] : passages(config, page)
  const speech = choices.filter((f) => f.kind === "speech")
  const ordered = await rank(
    speech,
    config.context + " views opinions project experience trade-offs 经验 观点 取舍",
    (f) => f.passage,
    embed,
  )
  const topics = new Set<string>()
  const quotes = ordered
    .filter((f) => {
      if (topics.has(f.topic)) return false
      topics.add(f.topic)
      return true
    })
    .slice(0, 4)
  const roles = choices.filter((f) => f.kind === "role").slice(0, 2)
  const works = choices.filter((f) => f.kind === "work").slice(0, 1)
  const findings = [...roles, ...works, ...quotes]
  if (!findings.length) findings.push(...choices.slice(0, 1))
  return {
    identity: digest([config.name, config.context]),
    reason,
    lead,
    title: page.title,
    url: page.url,
    published: page.published,
    format: page.format,
    findings,
  }
}
export function visible(source: Pick<SourceEdition, "reason" | "choice" | "findings">) {
  if (source.choice === "excluded" || !source.findings.length || source.reason === "missing") return false
  return source.choice === "approved" || source.reason === "handle" || source.reason === "context"
}
export function claimKey(f: Finding) {
  return digest([f.kind, f.attribution, normalize(f.passage).replace(/\s+/g, " ")])
}
export function statements(sources: SourceEdition[]) {
  const map = new Map<string, Finding & { refs: { key: string; revision: number; index: number }[] }>()
  for (const source of sources.filter(visible)) {
    source.findings.forEach((f, index) => {
      if (f.kind === "mention") return
      const key = claimKey(f)
      const record = map.get(key) ?? { ...f, refs: [] }
      record.refs.push({ key: source.key, revision: source.revision, index })
      map.set(key, record)
    })
  }
  return map
}
