import { createServer, type IncomingMessage } from "node:http"
import { readFile } from "node:fs/promises"
import { extname } from "node:path"
import { ZodError } from "zod"
import {
  Conflict,
  execute,
  readState,
  timeline,
  objectHistory,
  feedbackHistory,
  createDiscovery,
  researchOverview,
  readResearch,
  changeResearch,
  readResearchExcerpt,
  ExpiredPreviews,
  type Vectorize,
} from "@quietowl/application"
import { compareRevision, revisionDocument, getCapture, type Database } from "@quietowl/knowledge"
import { defaultRssHub, type Reader } from "@quietowl/observation"
import { readPortrait } from "./portrait.ts"
import type { ResearchService } from "./research.ts"
import { modelSettings } from "./model-settings.ts"
import { chatService, type Adapters } from "./chat.ts"

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".md": "text/plain; charset=utf-8",
}
async function body(request: IncomingMessage) {
  const chunks: Buffer[] = []
  let count = 0
  for await (const chunk of request) {
    count += chunk.length
    if (count > 256 * 1024) throw new Conflict("输入超过 256 KiB")
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown
  } catch {
    throw new Conflict("无效的 JSON 请求")
  }
}

export function createApp(
  db: Database,
  reader: Reader,
  embed?: Vectorize,
  xAvailable = false,
  rssHubBase = defaultRssHub,
  assets = new URL("../../web/dist/", import.meta.url),
  portraits?: URL,
  research?: ResearchService,
  adapters?: Adapters,
  settings = modelSettings(),
  modelFetch: typeof fetch = fetch,
) {
  const chat = chatService(db, adapters, settings, modelFetch)
  const discovery = createDiscovery(reader, embed)
  return createServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff")
    response.setHeader("Referrer-Policy", "no-referrer")
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    response.setHeader("Cache-Control", "no-store")
    function send(status: number, value: unknown) {
      response.writeHead(status, { "content-type": "application/json; charset=utf-8" })
      response.end(JSON.stringify(value))
    }
    try {
      const host = request.headers.host
      const port = request.socket.localPort
      const origin = request.headers.origin
      if (!host || ![`127.0.0.1:${port}`, `localhost:${port}`].includes(host))
        return send(403, { message: "仅限本机同源访问" })
      const url = new URL(request.url ?? "/", "http://" + host)
      const api =
        /^\/api\/(sample|personal)\/(state|action|history|responses|object|capture|document|plan|preview|research|chat|models)$/.exec(
          url.pathname,
        )
      if (api) {
        if (
          (origin && origin !== `http://${host}`) ||
          request.headers["sec-fetch-site"] === "cross-site" ||
          request.headers["x-quietowl"] !== "local"
        )
          return send(403, { message: "仅限本机同源访问" })
        const space = api[1] === "personal" ? "personal" : "sample"
        const id = url.searchParams.get("id") ?? ""
        if (api[2] === "models" && space === "personal") {
          if (request.method === "GET") return send(200, await settings.read())
          if (request.method === "POST" && request.headers["content-type"]?.startsWith("application/json")) {
            if (origin !== "http://" + host) return send(403, { message: "仅限本机同源访问" })
            return send(200, await settings.change(await body(request)))
          }
        }
        if (api[2] === "chat" && space === "personal") {
          if (request.method === "GET") return send(200, await chat.history(id))
          if (request.method === "POST" && request.headers["content-type"]?.startsWith("application/json")) {
            if (origin !== "http://" + host) return send(403, { message: "请从本机页面发起对话" })
            if (id) {
              chat.stop(id)
              return send(200, { ok: true })
            }
            return await chat.send(await body(request), response)
          }
        }
        if (request.method === "GET" && api[2] === "state")
          return send(200, {
            ...(await readState(db, space)),
            localModel: !!embed,
            xAvailable,
            rssHubBase,
            research:
              space === "personal" && research
                ? await researchOverview(db, new Date(), research.options)
                : undefined,
          })
        if (request.method === "GET" && api[2] === "research" && space === "personal" && research) {
          if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return send(400, { message: "请指定有效人物" })
          if (url.searchParams.has("key")) {
            const excerpt = await readResearchExcerpt(db, Object.fromEntries(url.searchParams))
            return excerpt ? send(200, excerpt) : send(404, { message: "该版本已不在当前画像范围内" })
          }
          return send(200, await readResearch(db, id, new Date(), research.options))
        }
        if (request.method === "GET" && api[2] === "history") return send(200, await timeline(db, space, id))
        if (request.method === "GET" && api[2] === "responses")
          return send(200, await feedbackHistory(db, space, id))
        if (request.method === "GET" && api[2] === "object") {
          const after = url.searchParams.get("after")
          const cursor = after && /^([\w-]{1,80}):([1-9]\d{0,8})$/.exec(after)
          if (after && !cursor) return send(400, { message: "无效的历史位置" })
          const history = await objectHistory(
            db,
            space,
            id,
            cursor ? { eventId: cursor[1]!, revision: Number(cursor[2]) } : undefined,
          )
          if (portraits && space === "personal" && !cursor && url.searchParams.get("portrait") === "1") {
            return send(200, { ...history, ...(await readPortrait(db, portraits, id)) })
          }
          return send(200, history)
        }
        if (request.method === "GET" && api[2] === "document") {
          const version = url.searchParams.get("revision") ?? ""
          if (!/^[1-9]\d{0,8}$/.test(version)) return send(400, { message: "请指定有效的证据版本" })
          const read = url.searchParams.get("compare") === "1" ? compareRevision : revisionDocument
          const doc = await read(db, space, id, Number(version))
          return doc ? send(200, doc) : send(404, { message: "这个版本没有单独保存的原始材料" })
        }
        if (request.method === "GET" && api[2] === "capture")
          return send(200, (await getCapture(db, space, id)) ?? null)
        if (request.method === "POST" && request.headers["content-type"]?.startsWith("application/json")) {
          if (api[2] === "action") {
            const input = await body(request)
            const startsResearch =
              input &&
              typeof input === "object" &&
              "action" in input &&
              input.action === "follow" &&
              "research" in input &&
              input.research
            if (startsResearch && !research) throw new Conflict("此服务未启用调研")
            const value = await execute(db, space, input, reader, undefined, discovery)
            if (space === "personal" && startsResearch) research?.wake()
            return send(200, value)
          }
          if (space !== "personal") throw new Conflict("示例空间保持离线，请先进入我的空间")
          if (api[2] === "research" && research) {
            await changeResearch(db, await body(request), research.options, new Date())
            research.wake()
            return send(200, { ok: true })
          }
          if (api[2] === "plan") return send(200, await discovery.plan(await body(request)))
          if (api[2] === "preview") return send(200, await discovery.preview(await body(request)))
        }
        return send(405, { message: "无效的请求方式" })
      }
      const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1)
      const mime = types[extname(name)]
      if (
        request.method !== "GET" ||
        !mime ||
        !/^(?:index\.html|assets\/[a-zA-Z0-9._-]+|favicon\.svg|THIRD_PARTY\.md)$/.test(name)
      )
        return send(404, { message: "未找到资源" })
      const content = await readFile(new URL(name, assets))
      response.writeHead(200, { "content-type": mime })
      response.end(content)
    } catch (err) {
      if (err instanceof ZodError) {
        const first = err.issues[0]
        return send(400, {
          message:
            first?.code === "custom" && first.message !== "Invalid input"
              ? first.message
              : "请检查必填项、链接、数字与时间格式",
        })
      }
      if (err instanceof ExpiredPreviews) return send(409, { message: err.message, expired: err.previewIds })
      if (err instanceof Conflict) return send(409, { message: err.message })
      if (err instanceof Error && "code" in err && err.code === "ENOENT")
        return send(404, { message: "未找到界面文件，请先构建" })
      console.error("QuietOwl request failed", err instanceof Error ? err.name : "Error")
      send(500, { message: "处理失败，数据未能正常读取或写入" })
    }
  })
}
