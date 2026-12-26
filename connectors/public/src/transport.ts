import { lookup } from "node:dns/promises"
import { get as httpGet } from "node:http"
import { Agent, get as httpsGet, type RequestOptions } from "node:https"
import ipaddr from "ipaddr.js"

export function isPublic(ip: string) {
  if (!ipaddr.isValid(ip)) return false
  const parsed = ipaddr.process(ip)
  return (
    parsed.range() === "unicast" &&
    (parsed.kind() === "ipv4" || ipaddr.IPv6.parse(ip).match(ipaddr.IPv6.parse("2000::"), 3))
  )
}

// Only fixed catalog endpoints may use an operator-provided proxy. URLs supplied by
// users or discovered in a document always use the checked, pinned address.
const serviceHosts = new Set([
  "news.google.com",
  "www.wikidata.org",
  "export.arxiv.org",
  "api.github.com",
  "api.x.com",
  "hn.algolia.com",
])
let serviceAgent: Agent | undefined
export async function publicRead(url: URL, service = false, xBearer?: string): Promise<string> {
  if (
    xBearer !== undefined &&
    (!service ||
      url.origin !== "https://api.x.com" ||
      !/^\/2\/users\/(?:by\/username\/[a-z0-9_]{1,20}|[1-9]\d{0,18}\/tweets)$/.test(url.pathname))
  )
    throw Error("X 授权仅用于 X 官方账号读取接口")
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash)
    throw Error("只支持无凭据的公开 HTTPS 来源")
  return readPinned(
    url,
    service,
    AbortSignal.timeout(url.hostname === "export.arxiv.org" ? 22000 : 15000),
    xBearer,
  )
}

// This path is exclusively for the operator-configured RSSHub endpoint. Never
// pass a URL supplied by a browser or extracted from a feed to it.
export function readConfiguredHub(url: URL) {
  // A cache miss may require the instance to retrieve the timeline first.
  const signal = AbortSignal.timeout(30000)
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const range = ipaddr.isValid(host) ? ipaddr.process(host).range() : undefined
  if (host === "localhost" || range === "loopback" || range === "private" || range === "uniqueLocal") {
    return readBounded(url, { signal, agent: false })
  }
  if (url.protocol !== "https:") throw Error("公网 RSSHub 实例需要 HTTPS")
  return readPinned(url, false, signal)
}

async function readPinned(url: URL, service: boolean, signal: AbortSignal, xBearer?: string) {
  const hostname = url.hostname.replace(/^\[|\]$/g, "")
  const proxy =
    service && serviceHosts.has(hostname) && (process.env.HTTPS_PROXY || process.env.https_proxy)
  if (proxy) serviceAgent ??= new Agent({ proxyEnv: process.env, keepAlive: true, maxSockets: 6 })
  const records = await Promise.race([
    lookup(hostname, { all: true, verbatim: false }),
    new Promise<never>((_, reject) =>
      signal.addEventListener("abort", () => reject(Error("域名解析超时")), { once: true }),
    ),
  ])
  if (!records.length || !records.every((r) => isPublic(r.address))) throw Error("禁止读取非公网地址")
  const pinned = records[0]!
  return readBounded(url, {
    signal,
    agent: proxy ? serviceAgent : false,
    family: proxy ? undefined : pinned.family,
    lookup: proxy
      ? undefined
      : (_host, _options, callback) => callback(null, pinned.address, pinned.family),
    headers: xBearer ? { Authorization: "Bearer " + xBearer } : {},
  })
}

function readBounded(url: URL, options: RequestOptions): Promise<string> {
  const get = url.protocol === "http:" ? httpGet : httpsGet
  return new Promise((resolve, reject) => {
    const req = get(
      url,
      {
        ...options,
        headers: {
          ...options.headers,
          "User-Agent": "QuietOwl/0.2 (https://github.com/kkkaywu/QuietOwl)",
          "Accept-Encoding": "identity",
        },
      },
      (res) => {
        res.on("error", reject)
        if (res.statusCode !== 200) {
          res.destroy()
          if (res.statusCode === 429 || res.headers["x-ratelimit-remaining"] === "0")
            return reject(Error("平台暂时限流，请稍后重试"))
          return reject(
            Error("HTTP " + res.statusCode + ((res.statusCode ?? 0) < 400 ? "，请使用最终地址" : "")),
          )
        }
        if (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity") {
          res.destroy()
          return reject(Error("来源未返回未压缩的响应"))
        }
        const buffers: Buffer[] = []
        let size = 0
        res.on("data", (chunk: Buffer) => {
          size += chunk.byteLength
          if (size > 4 * 1024 * 1024) {
            const declared = res.headers["content-length"]
            res.destroy(
              Error(
                "来源响应超过 4 MiB。声明长度" +
                  (declared ? declared + " 字节" : "未知") +
                  "，实际已收到 " +
                  size +
                  " 字节，本次未收录。",
              ),
            )
            return
          }
          buffers.push(chunk)
        })
        res.on("end", () => {
          try {
            resolve(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(buffers)))
          } catch {
            reject(Error("仅支持 UTF-8 来源"))
          }
        })
      },
    )
    req.on("error", (err) =>
      reject(Error(err.name === "AbortError" ? "读取超时" : "无法读取该来源，请检查网络和来源地址")),
    )
  })
}
