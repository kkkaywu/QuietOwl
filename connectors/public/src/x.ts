import { z } from "zod"
import { clipText, excerptLimit, xHandle, type Snapshot, type XProgress } from "@quietowl/observation"
import { publicRead } from "./transport.ts"

const id = z.string().regex(/^[1-9]\d{0,18}$/)
const account = z.object({ id, username: z.string(), name: z.string(), protected: z.boolean().optional() })
const post = z.object({
  id,
  text: z.string(),
  created_at: z.string().optional(),
  author_id: id.optional(),
  note_post: z.object({ text: z.string() }).optional(),
  note_tweet: z.object({ text: z.string() }).optional(),
  referenced_tweets: z.array(z.object({ type: z.string() })).optional(),
  referenced_posts: z.array(z.object({ type: z.string() })).optional(),
})
const response = z.object({
  data: z.array(post).optional(),
  errors: z.array(z.unknown()).optional(),
  meta: z
    .object({ result_count: z.number().int().nonnegative(), next_token: z.string().optional() })
    .optional(),
})
const compact = (s: string) => s.replace(/[\s\u0000]+/g, " ").trim()
const larger = (a: string, b?: string) => !b || BigInt(a) > BigInt(b)

export function xAccountEndpoint(handle: string) {
  if (xHandle(handle) !== handle) throw Error("请核对 X 用户名")
  return new URL("https://api.x.com/2/users/by/username/" + handle + "?user.fields=protected")
}
export function xPostsEndpoint(progress: XProgress) {
  const url = new URL("https://api.x.com/2/users/" + id.parse(progress.accountId) + "/tweets")
  url.searchParams.set("max_results", "10")
  url.searchParams.set("exclude", "retweets")
  url.searchParams.set("post.fields", "author_id,created_at,note_post")
  if (progress.newestId) url.searchParams.set("since_id", id.parse(progress.newestId))
  return url
}

export function parseXPosts(handle: string, progress: XProgress, body: string): Snapshot {
  const result = response.parse(JSON.parse(body))
  if (result.errors?.length || (!result.data && result.meta?.result_count !== 0))
    throw Error("X 没有返回完整的公开时间线，请检查账号权限或稍后重试")
  const entries = result.data ?? []
  if (
    (result.meta && result.meta.result_count !== entries.length) ||
    entries.length > 10 ||
    new Set(entries.map((item) => item.id)).size !== entries.length
  )
    throw Error("X 返回的帖子列表不完整")
  const next = { ...progress }
  const items = entries.flatMap((item) => {
    if (item.author_id && item.author_id !== progress.accountId)
      throw Error("帖子作者与已选账号不一致，请重新核对")
    if (!larger(item.id, progress.newestId)) return []
    if (larger(item.id, next.newestId)) next.newestId = item.id
    const references = item.referenced_posts ?? item.referenced_tweets ?? []
    if (references.some((r) => r.type === "retweeted" || r.type === "reposted")) return []
    const body = compact(item.note_post?.text || item.note_tweet?.text || item.text).toWellFormed()
    const text = clipText(body, excerptLimit)
    const headline = Array.from(text).slice(0, 90).join("")
    const title = headline ? headline + (headline === text ? "" : "…") : "查看 X 原帖"
    return [
      {
        key: item.id,
        title,
        text,
        ...(text === body ? {} : { document: { title, body, summary: "" } }),
        source: "X · @" + handle,
        url: "https://x.com/i/web/status/" + item.id,
        published: item.created_at ?? null,
      },
    ]
  })
  return {
    items,
    xProgress: next,
    coverage:
      "公开帖子和回复，排除纯转发。每次最多 10 条" +
      (result.meta?.next_token ? "，还有更早内容未读取" : ""),
  }
}

type Request = (url: URL) => Promise<string>
export function xConfigured() {
  return !!process.env.QUIETOWL_X_BEARER_TOKEN?.trim()
}
async function authorizedRead(url: URL) {
  const token = process.env.QUIETOWL_X_BEARER_TOKEN?.trim()
  if (!token) throw Error("未配置 X 官方 API。可以先保存主页，或使用已有的公开订阅。")
  try {
    return await publicRead(url, true, token)
  } catch (err) {
    const message = err instanceof Error ? err.message : ""
    if (message.startsWith("HTTP 401")) throw Error("X 凭据无效，请检查本机的 Bearer Token")
    if (message.startsWith("HTTP 402")) throw Error("X API 可用额度不足，请检查开发者控制台")
    if (message.startsWith("HTTP 403")) throw Error("X 未授权读取该账号，请检查账号可见性和 API 权限")
    if (message.startsWith("HTTP 404")) throw Error("未找到这个 X 账号，请核对用户名")
    if (message.includes("限流")) throw Error("X 正在限流，请稍后重试")
    throw Error("无法连接 X 官方 API，请检查网络和服务状态")
  }
}

export async function readX(
  handle: string,
  progress?: XProgress,
  request: Request = authorizedRead,
): Promise<Snapshot> {
  try {
    const lookup = xAccountEndpoint(handle)
    let name: string | undefined
    if (!progress) {
      const payload = z.object({ data: account.optional() }).parse(JSON.parse(await request(lookup)))
      if (!payload.data || payload.data.username.toLowerCase() !== handle)
        throw Error("未找到该 X 账号，请核对用户名")
      if (payload.data.protected) throw Error("此账号的帖子受保护，只能保存主页")
      name = compact(payload.data.name).slice(0, 80)
      progress = { accountId: payload.data.id }
    }
    // Subsequent reads use the immutable X user ID. Reusing a handle cannot redirect a watch.
    const body = await request(xPostsEndpoint(progress))
    return { ...parseXPosts(handle, progress, body), accountName: name }
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof z.ZodError)
      throw Error("X API 的响应格式与预期不符")
    throw error
  }
}
