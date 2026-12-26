import { createHash } from "node:crypto"
import ipaddr from "ipaddr.js"
import { defaultRssHub, rssHubXUrl, xHandle, xProfileUrl, type Observation } from "@quietowl/observation"
import { isPublic, readConfiguredHub } from "./transport.ts"

export type RssHubOptions = { base?: string; accessKey?: string }

// Instance selection is a deployment setting, never a query parameter. HTTP is
// allowed only for explicitly configured loopback and private network literals.
export function rssHubBase(options: RssHubOptions = {}) {
  try {
    const raw = options.base?.trim() ?? defaultRssHub
    const url = new URL(raw)
    const host = url.hostname.replace(/^\[|\]$/g, "")
    const range = ipaddr.isValid(host) ? ipaddr.process(host).range() : undefined
    const local = host === "localhost" || range === "loopback"
    const privateHost = local || range === "private" || range === "uniqueLocal"
    if (
      !/^https?:\/\//i.test(raw) ||
      /[\s?#@\\]/.test(raw) ||
      url.username ||
      url.password ||
      !/^\/(?:[A-Za-z0-9._~-]+\/)*[A-Za-z0-9._~-]*$/.test(url.pathname) ||
      (range && !privateHost && !isPublic(host)) ||
      (url.protocol !== "https:" && !privateHost) ||
      (options.accessKey &&
        (!options.base || host === "rsshub.app" || (!local && url.protocol !== "https:")))
    )
      throw Error()
    return url.origin + url.pathname.replace(/\/+$/, "")
  } catch {
    throw Error(
      "请检查 QUIETOWL_RSSHUB_URL。使用无凭据的 HTTPS 实例地址，本机或局域网 IP 可用 HTTP。访问密钥仅限自建 HTTPS 实例或本机。",
    )
  }
}

export function createHub(options: RssHubOptions = {}, read = readConfiguredHub) {
  const base = rssHubBase(options)
  const key = options.accessKey
  return {
    base,
    async fetch(handle: string) {
      const url = new URL(rssHubXUrl(handle, base))
      // Use RSSHub's documented path-scoped access code. Neither the shared
      // key nor this query string is exposed in a preview or persisted watch.
      if (key)
        url.searchParams.set(
          "code",
          createHash("md5")
            .update(url.pathname + key)
            .digest("hex"),
        )
      try {
        return await read(url)
      } catch (error) {
        const reason = error instanceof Error ? error.message : ""
        if (/限流|^HTTP 429/.test(reason)) throw Error("RSSHub 实例暂时限流，请稍后重试。")
        if (/^HTTP (401|403)/.test(reason))
          throw Error("RSSHub 实例拒绝访问，请核对实例权限和 X 路由配置。")
        if (/^HTTP 404/.test(reason))
          throw Error("RSSHub 没有找到此账号或当前实例未提供 X 路由，请核对用户名。")
        if (/^HTTP 3\d\d/.test(reason)) throw Error("RSSHub 返回了重定向，请配置实例的最终地址。")
        if (/超时/.test(reason)) throw Error("RSSHub 读取超时，请稍后重试或更换实例。")
        if (/4 MiB/.test(reason)) {
          const lengths = /声明长度(\d+ 字节|未知)，实际已收到 (\d+) 字节/.exec(reason)
          throw Error("RSSHub 返回内容超过 4 MiB。" + (lengths ? lengths[0] + "，本次未收录。" : ""))
        }
        const status = /^HTTP \d{3}/.exec(reason)?.[0]
        throw Error(
          "暂时无法读取 RSSHub" + (status ? "（" + status + "）" : "") + "，请检查网络或实例的 X 路由。",
        )
      }
    },
  }
}

export function rssHubPosts(target: string, profile: string, entries: Observation[]) {
  if (xHandle(profile) !== target || !/^https:\/\/[^/]+\/[a-z0-9_]+\/?(?:[?#].*)?$/i.test(profile))
    throw Error("RSSHub 返回的账号主页与 @" + target + " 不符，无法确认订阅。")
  if (!entries.length)
    throw Error("RSSHub 未返回可核对的公开帖子，账号可能暂无内容、受保护或实例暂时不可用。")
  const posts: Observation[] = []
  for (const item of entries) {
    const status =
      item.url && /^\/[a-z0-9_]+\/status\/([1-9]\d{0,19})\/?$/i.exec(new URL(item.url).pathname)
    const author = xHandle(item.url)
    if (!author || !status || (!item.title && !item.text))
      throw Error("RSSHub 未返回有效的 X 帖子，请检查实例和用户名。")
    // Some instances include reposts. Only keep posts linked to this profile.
    if (author !== target) continue
    const id = status[1]!
    posts.push({
      ...item,
      key: id,
      title: item.title || item.text,
      source: "X · @" + target + " · RSSHub",
      url: xProfileUrl(target) + "/status/" + id,
    })
  }
  if (!posts.length) throw Error("RSSHub 未返回属于 @" + target + " 的公开帖子，请核对账号。")
  return posts
}
