import { fileURLToPath } from "node:url"
import { once } from "node:events"
import { createServer } from "node:http"
import { createHash } from "node:crypto"
import { bootstrap } from "@quietowl/application"
import { connect } from "@quietowl/knowledge"
import { createPublicReader, parse } from "@quietowl/public"
import { createApp } from "../../apps/server/src/http.ts"
import { localEmbeddings } from "../../apps/server/src/embeddings.ts"
import { researchWorker } from "../../apps/server/src/research.ts"

// Exercise the real API, HTTP transport and database without a personal workspace
// or internet access. A private instance requires a route-scoped access code.
const key = "test-only-hub-secret"
let updatesRead = 0
const hub = createServer((req, res) => {
  const url = new URL(req.url!, "http://localhost")
  const match = /^\/sub\/twitter\/user\/([a-z0-9_]+)$/.exec(url.pathname)
  if (
    !match ||
    req.method !== "GET" ||
    req.headers.authorization ||
    url.search !==
      "?code=" +
        createHash("md5")
          .update(url.pathname + key)
          .digest("hex")
  ) {
    res.writeHead(403).end()
    return
  }
  const user = match[1]!
  const round = user === "owl_updates" ? ++updatesRead : 0
  if (round === 4) return void res.writeHead(503).end()
  if (user === "owl_busy") return void res.writeHead(429).end()
  if (user === "owl_redirect") return void res.writeHead(302, { Location: "/another" }).end()
  res.writeHead(200, { "Content-Type": "application/rss+xml" })
  res.end(`<rss version="2.0"><channel><title>Twitter @林间笔记</title><link>https://x.com/${user}</link>
    ${round >= 2 ? "<item><title>清晨的观测报告</title><link>https://x.com/owl_updates/status/903</link><description>本周第一次发现新的种群。</description></item>" : ""}
    <item><title>新一期观鸟记录</title><link>https://x.com/${user}/status/902</link><description>记录城市里夜行鸟类的活动时间。</description><pubDate>Wed, 25 Nov 2026 18:52:05 GMT</pubDate></item>
    <item><title>迁徙季的观察方法</title><link>https://x.com/${user}/status/901</link><description>怎样区分不同鸟类的叫声。</description></item>
    </channel></rss>`)
})
hub.listen(0, "127.0.0.1")
await once(hub, "listening")
const address = hub.address()
if (!address || typeof address === "string") throw Error("Missing test listener")
const { reader: hubReader, rssHubBase } = createPublicReader({
  base: "http://127.0.0.1:" + address.port + "/sub",
  accessKey: key,
})
const db = await connect()
await bootstrap(db)
const rounds = new Map<string, number>()
const research = researchWorker(
  db,
  { engine: "search.example.org" },
  {
    reader: {
      async search({ term, kind }) {
        if (kind === "podcasts") return []
        const name = term.split('"')[1]!
        return ["roundtable", "namesake"].map((key) => ({
          title: name + " · 海岬工作室",
          via: "web" as const,
          url: "https://example.org/" + key + "/" + encodeURIComponent(name),
        }))
      },
      async read(lead) {
        const name = decodeURIComponent(lead.url.split("/").at(-1)!)
        const n = rounds.get(lead.url) ?? 0
        rounds.set(lead.url, n + 1)
        const speech =
          n === 0
            ? "团队的测试环境从本机移到了云端，这样每位贡献者都可以直接复用项目的配置。"
            : "这次我们先在本地跑测试，只有长时间的构建才放到云端，减少等待时间。"
        const body = lead.url.includes("namesake")
          ? name + "担任风筝研究会的负责人。"
          : name + "担任海岬工作室的工程师。[00:02:15] " + name + "：" + speech
        return {
          url: lead.url,
          title: lead.url.includes("namesake") ? "同名讲者介绍" : "海岬工作室访谈",
          published: "2026-01-16",
          format: "page" as const,
          body,
        }
      },
    },
  },
)
let firstHn = true
const readings = new Map<string, number>()
const fixture = fileURLToPath(new URL("./fixtures/chat-agent.mjs", import.meta.url))
const server = createApp(
  db,
  async (spec, progress) => {
    switch (spec.provider) {
      case "rsshub":
        return hubReader(spec)
      case "x":
        return {
          accountName: "示例账号",
          coverage: "模拟 X 公开帖子",
          xProgress: { accountId: "10001", newestId: "10002" },
          items: progress
            ? []
            : [
                {
                  key: "10002",
                  title: "演示公开帖子",
                  text: "来自隔离测试的内容",
                  source: "X · @" + spec.target,
                  url: "https://x.com/i/web/status/10002",
                  published: null,
                },
              ],
        }
      case "news":
        return parse(
          spec,
          "<rss><channel><item><guid>report-1</guid><title>空间智能研究新进展</title><source>科技示例周刊</source><link>https://example.org/1</link></item><item><guid>report-2</guid><title>未选的新闻材料</title></item></channel></rss>",
        )
      case "wikidata":
        if (spec.target === "示例研究员")
          return {
            coverage: "模拟公开目录",
            items: [
              {
                key: "Q123",
                title: "示例研究员",
                text: "计算机科学家",
                source: "Wikidata",
                url: "https://www.wikidata.org/wiki/Q123",
                published: null,
                related: [{ provider: "x", target: "owl_scientist" }],
              },
              {
                key: "Q456",
                title: "示例研究员",
                text: "建筑师",
                source: "Wikidata",
                url: "https://www.wikidata.org/wiki/Q456",
                published: null,
                related: [{ provider: "x", target: "owl_architect" }],
              },
            ],
          }
        return parse(
          spec,
          JSON.stringify({
            search: [{ id: "Q123", label: "Fei-Fei Li", description: "示例人物资料，仅供测试" }],
          }),
        )
      case "accounts":
        return parse(
          spec,
          JSON.stringify({
            items: [
              { id: 10, login: "lab-example", type: "User", html_url: "https://github.com/lab-example" },
            ],
          }),
        )
      case "activity":
        return parse(
          spec,
          JSON.stringify([
            {
              id: "evt",
              actor: { login: "lab-example" },
              type: "PushEvent",
              repo: { name: "example/tool" },
            },
          ]),
        )
      case "github":
        return parse(
          spec,
          JSON.stringify({
            items: [
              {
                id: 55,
                full_name: "example/tool",
                html_url: "https://github.com/example/tool",
                homepage: "https://example.org/",
              },
            ],
          }),
        )
      case "hn":
        if (firstHn && spec.target === "李飞飞") {
          firstHn = false
          throw Error("平台暂时不可用")
        }
        return parse(spec, JSON.stringify({ hits: [{ objectID: "6", title: "社区讨论示例" }] }))
      case "papers":
        return parse(spec, "<feed/>")
      case "page":
        return parse(
          spec,
          '<title>项目首页</title><link rel="alternate" type="application/rss+xml" href="/blog.xml"><main>示例网站</main>',
        )
      case "feed":
        if (spec.target.startsWith("https://example.org/read-language/")) {
          const n = (readings.get(spec.target) ?? 0) + 1
          readings.set(spec.target, n)
          const prefix = "Details are provisional. ".repeat(520)
          const name = spec.target.endsWith("/mentions") ? "Riverstone" : "Boreal"
          const heading = name === "Riverstone" ? "Research weekly" : name + " release notes"
          const posting =
            n === 1 ? "will discontinue the old service." : "will NOT discontinue the old service."
          const deadline = n === 1 ? "July." : "June."
          return parse(
            spec,
            "<feed><title>Research notes</title><entry><id>announcement</id><title>" +
              heading +
              "</title><summary>Short note.</summary><content>" +
              prefix +
              "The team " +
              posting +
              " Availability changes in " +
              deadline +
              " Reviewed by " +
              name +
              ".</content></entry></feed>",
          )
        }
        return parse(
          spec,
          "<rss><channel><title>示例博客</title><item><guid>blog-1</guid><title>工作记录</title></item></channel></rss>",
        )
    }
    if (spec.provider !== "releases" || spec.target !== "example/tool") throw Error("Unexpected test source")
    return parse(
      spec,
      JSON.stringify([
        {
          id: 7,
          tag_name: "v1.2.0",
          body: "New local export",
          html_url: "https://example.org/tool/releases/7",
        },
      ]),
    )
  },
  process.env.QUIETOWL_UI_LOCAL_MODEL === "1" ? localEmbeddings() : undefined,
  false,
  rssHubBase,
  new URL("../../apps/web/.tests/dist/", import.meta.url),
  new URL("./fixtures/portraits/", import.meta.url),
  research,
  { Codex: fixture, Claude: fixture },
  undefined,
  async (url, init) => {
    const body = JSON.parse(String(init?.body))
    if (
      String(url) !== "https://api.deepseek.com/chat/completions" ||
      new Headers(init?.headers).get("authorization") !== "Bearer fictional-test-key"
    )
      throw Error("Unexpected model request")
    if (
      body.tools.length !== 3 ||
      !body.tools.some((t: { function: { name: string } }) => t.function.name === "search")
    )
      throw Error("Unexpected tools")
    const user = body.messages.find((m: { role: string }) => m.role === "user").content
    const input = JSON.parse(typeof user === "string" ? user : user[0].text)
    if (input.question === "模拟认证失败")
      return new Response(JSON.stringify({ error: { message: "fictional-test-key" } }), {
        status: 401,
        headers: { "content-type": "application/json" },
      })
    if (input.question === "中断查询") {
      const partial = {
        id: "partial",
        model: body.model,
        choices: [{ index: 0, delta: { role: "assistant", content: "收到部分回复" }, finish_reason: null }],
      }
      return new Response(
        new ReadableStream({
          start(controller) {
            init?.signal?.throwIfAborted()
            controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify(partial) + "\n\n"))
            init?.signal?.addEventListener(
              "abort",
              () => controller.error(new DOMException("cancelled", "AbortError")),
              { once: true },
            )
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      )
    }
    if (input.previous.some((t: { question: string }) => ["模拟认证失败", "中断查询"].includes(t.question)))
      throw Error("invalid replay")
    const result = body.messages.find((m: { role: string }) => m.role === "tool")
    const delta = result
      ? { content: "据记录，" + JSON.parse(result.content).events[0].title + "[1]" }
      : {
          tool_calls: [
            { id: "call_lookup", index: 0, type: "function", function: { name: "search", arguments: "{}" } },
          ],
        }
    const chunk = {
      id: "test",
      model: body.model,
      choices: [
        { index: 0, delta: { role: "assistant", ...delta }, finish_reason: result ? "stop" : "tool_calls" },
      ],
    }
    return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    })
  },
)
server.listen(Number(process.env.QUIETOWL_PORT), "127.0.0.1")
await once(server, "listening")
process.once("SIGTERM", () => {
  server.close(() => void research.stop().then(() => db.close()))
  hub.close()
})
