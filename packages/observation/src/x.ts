// A handle is a public locator. Only X can resolve it to a stable account ID.
const reserved = new Set([
  "home",
  "search",
  "explore",
  "messages",
  "notifications",
  "settings",
  "intent",
  "share",
  "hashtag",
  "i",
  "login",
  "signup",
  "compose",
  "privacy",
  "tos",
  "about",
  "help",
  "download",
  "account",
  "jobs",
  "communities",
  "premium",
])
const site = /^(?:https?:\/\/)?(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com(?=\/|$)/i
const prompt =
  /^(?:(?:请|帮我|我想|我要|关注|跟踪|追踪|订阅|一下|\s)*)(?:x|twitter|推特|叉)\s*(?:平台)?(?:上(?:面)?的?)?\s*(?:账号|用户)?\s*(?:[:：]\s*|(?=@))/i
const byName =
  /^(?:(?:请|帮我|我想|我要|关注|跟踪|追踪|订阅|一下|\s)*)(?:x|twitter|推特|叉)\s*(?:平台)?上(?:面)?的?\s*(.+)$/i

// A real name only generates a directory search proposal. It never becomes a guessed handle.
export function xPersonName(input: string, mode?: "x" | "x-name" | "github") {
  const text = input.trim().normalize("NFKC")
  if (site.test(text) || prompt.test(text) || text.startsWith("@")) return
  const explicit = byName.exec(text)
  if (!explicit && mode !== "x-name" && !(mode === "x" && !xHandle(text))) return
  const name = (explicit?.[1] ?? text).trim()
  if (
    !name ||
    name.length > 80 ||
    !/^[\p{L}][\p{L}\p{M}\p{N} .'’·-]*$/u.test(name) ||
    /(?:x|twitter)\.com/i.test(name)
  )
    return
  if (mode === "x" && !explicit && /^[a-z0-9._-]+$/i.test(name)) return
  return name
}

export function xHandle(input: string): string | undefined {
  let value = input.trim().normalize("NFKC")
  if (site.test(value)) {
    // Accept shared links, dropping tracking parameters. Never visit the pasted URL.
    const match = value.match(
      /^(?:https:\/\/)?(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com\/([a-z0-9_]+)(?:\/(?:status\/\d{1,20}|with_replies|media|highlights|articles))?\/?(?:[?#]\S*)?$/i,
    )
    if (!match) return
    value = match[1]!
  } else {
    value = value.replace(prompt, "").replace(/^@/, "")
  }
  return /^[a-z0-9_]{1,20}$/i.test(value) && !reserved.has(value.toLowerCase())
    ? value.toLowerCase()
    : undefined
}
export function isXReference(input: string) {
  const term = input.trim().normalize("NFKC")
  return site.test(term) || prompt.test(term)
}
export function xProfileUrl(handle: string) {
  const user = xHandle(handle)
  if (!user) throw Error("无效的 X 用户名")
  return "https://x.com/" + user
}
export const defaultRssHub = "https://rsshub.app"

// Only the normalized username is persisted. The server chooses the instance for
// both previews and scheduled reads. No user-supplied URL is used for requests.
export function rssHubXUrl(handle: string, base = defaultRssHub) {
  const user = xHandle(handle)
  if (!user) throw Error("无效的 X 用户名")
  return base.replace(/\/+$/, "") + "/twitter/user/" + user
}

export type XProfile = { entityId: string; handle: string; accountId: string | null }
export type XProgress = { accountId: string; newestId?: string }
