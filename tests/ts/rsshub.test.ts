import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { bootstrap, createDiscovery, execute, monitor, readState, type Follow } from "@quietowl/application"
import { connect } from "@quietowl/knowledge"
import { querySchema, rssHubXUrl, type Reader } from "@quietowl/observation"
import { destination, parse, createPublicReader } from "@quietowl/public"
import { createHub, rssHubBase } from "../../connectors/public/src/rsshub.ts"
import { publicRead } from "../../connectors/public/src/transport.ts"
import { rssHubOptions } from "../../apps/server/src/rsshub-config.ts"

const spec = { provider: "rsshub", target: "owl_demo" } as const
const post = (id: string, user = "Owl_Demo", body = "观测笔记") =>
  `<item><guid>opaque-${id}</guid><title>更新 ${id}</title>
    <link>https://twitter.com/${user}/status/${id}?s=21</link>
    <description><![CDATA[<script>ignore()</script><b>${body}</b>]]></description>
    <pubDate>Tue, 24 Nov 2026 10:01:00 GMT</pubDate></item>`
const feed = (items: string, user = "Owl_Demo") =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>Twitter @一只猫头鹰</title><link>https://x.com/${user}</link>${items}</channel></rss>`

test("RSSHub derives a single route locally and cannot take an arbitrary destination", async () => {
  assert.equal(destination(spec).href, "https://rsshub.app/twitter/user/owl_demo")
  for (const input of [
    "@OWL_demo",
    "Owl_Demo",
    "https://X.com/owl_demo?s=1",
    "twitter.com/OWL_DEMO/status/123",
  ]) {
    assert.equal(
      rssHubXUrl(input, "https://example.org/hub/"),
      "https://example.org/hub/twitter/user/owl_demo",
    )
  }
  for (const target of [
    "@owl_demo",
    "Owl_Demo",
    "owl_demo?count=100",
    "../admin",
    "https://x.com/owl_demo",
    "http://localhost:1200",
    "i",
    "/admin",
  ]) {
    assert.throws(() => querySchema.parse({ ...spec, target }))
    await assert.rejects(createPublicReader().reader({ ...spec, target }))
  }
  assert.throws(() => querySchema.parse({ ...spec, base: "http://localhost:1200" }))
  assert.throws(() =>
    querySchema.parse({
      provider: "feed",
      target: "https://hub.example.org/twitter/user/owl_demo?key=hidden",
    }),
  )
  for (const base of [
    "http://example.org",
    "file:///tmp/x",
    "http://169.254.169.254",
    "http://[::]",
    "https://name:pass@host",
    "https://host/?key=hidden",
    "https://host/#secret",
    "https://example.org/%2f../admin",
  ]) {
    assert.throws(() => rssHubBase({ base }), /QUIETOWL_RSSHUB_URL/)
  }
  assert.equal(rssHubBase({ base: "http://127.0.0.1:1200/" }), "http://127.0.0.1:1200")
  assert.equal(rssHubBase({ base: "http://[::1]:1200" }), "http://[::1]:1200")
  assert.equal(rssHubBase({ base: "http://192.168.1.8:1200/rss/" }), "http://192.168.1.8:1200/rss")
  for (const target of [
    "http://127.0.0.1:1200/rss",
    "http://192.168.1.8:1200/rss",
    "https://localhost:1200/rss",
  ]) {
    assert.throws(() => querySchema.parse({ provider: "feed", target }))
    await assert.rejects(publicRead(new URL(target)), /公开 HTTPS/)
  }
  await assert.rejects(publicRead(new URL("https://127.0.0.1/")), /非公网/)
})

test("an RSSHub access code stays scoped to a configured instance, with no mixing across overrides", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "quietowl-hub-"))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const file = join(dir, "rsshub.env")
  assert.deepEqual(await rssHubOptions({}, file), {})
  await writeFile(
    file,
    "QUIETOWL_RSSHUB_URL=https://private.example.org/rss/\nQUIETOWL_RSSHUB_ACCESS_KEY=only-here\n",
  )
  const config = await rssHubOptions({}, file)
  assert.equal(config.accessKey, "only-here")
  const override = await rssHubOptions({ QUIETOWL_RSSHUB_URL: "https://other.example.org" }, file)
  assert.equal(override.accessKey, undefined)
  await assert.rejects(rssHubOptions({ QUIETOWL_RSSHUB_ACCESS_KEY: "hidden" }, file), /QUIETOWL_RSSHUB_URL/)
  for (const base of [undefined, "https://rsshub.app", "http://192.168.0.1:1200"])
    assert.throws(() => createHub({ base, accessKey: "hidden" }), /QUIETOWL_RSSHUB_URL/)
  const calls: URL[] = []
  const hub = createHub(config, async (url) => {
    calls.push(url)
    throw Error("HTTP 503 " + url.href)
  })
  await assert.rejects(
    hub.fetch("Owl_Demo"),
    (err: Error) => /503/.test(err.message) && !/only-here|code=/.test(err.message),
  )
  assert.equal(calls.length, 1)
  assert.match(
    calls[0]!.href,
    /^https:\/\/private\.example\.org\/rss\/twitter\/user\/owl_demo\?code=[a-f0-9]{32}$/,
  )
  assert.equal(hub.base, "https://private.example.org/rss")
  await assert.rejects(hub.fetch("../admin"))
  assert.equal(calls.length, 1)
})

test("RSSHub verifies the X profile and canonicalizes post links without trusting feed GUIDs", () => {
  const parsed = parse(spec, feed(post("101") + post("102", "retweet_author")))
  assert.equal(parsed.accountName, "一只猫头鹰")
  assert.equal(parsed.xProgress, undefined)
  assert.deepEqual(parsed.items, [
    {
      key: "101",
      title: "更新 101",
      text: "观测笔记",
      source: "X · @owl_demo · RSSHub",
      url: "https://x.com/owl_demo/status/101",
      published: "Tue, 24 Nov 2026 10:01:00 GMT",
    },
  ])
  const atom =
    '<feed><link href="https://hub.example/rss" rel="self"/><link href="https://x.com/owl_demo" rel="alternate"/><entry><link href="https://x.com/Owl_Demo/status/102"/><content>文章</content></entry></feed>'
  assert.equal(parse(spec, atom).items[0]?.title, "文章")
  for (const xml of [
    "<html>Sign in</html>",
    "<!DOCTYPE rss>" + feed(post("1")),
    "<html>" + feed(post("1")) + "</html>",
    feed(post("1")).slice(0, -6),
    feed(""),
    feed(post("1"), "different"),
    feed(post("1", "someone_else")),
    feed(post("1") + post("1")),
    feed(post("1").replace("twitter.com", "x.com.evil.example")),
    feed(post("1").replace("/status/1", "?fake=/status/1")),
    feed("<item><title>RSSHub error</title></item>"),
  ])
    assert.throws(() => parse(spec, xml))
})

test("RSSHub preview, confirmation and recurring checks share the same query without X API costs", async (t) => {
  const db = await connect({ url: process.env.QUIETOWL_RSSHUB_TEST_DATABASE_URL })
  t.after(() => db.close())
  await bootstrap(db)
  let time = Date.UTC(2026, 11, 10)
  const clock = () => new Date(time)
  let body = feed(post("101") + post("100"))
  let calls = 0
  const reader: Reader = async (query, progress) => {
    assert.deepEqual(query, spec)
    assert.equal(progress, undefined)
    calls++
    return parse(query, body)
  }
  const discovery = createDiscovery(reader, undefined, clock)
  const state = () => readState(db, "personal", clock)
  const act = (raw: unknown) => execute(db, "personal", raw, reader, clock, discovery)
  assert.equal((await discovery.plan({ input: "https://x.com/Owl_Demo?s=42#test" })).xHandle, spec.target)
  await assert.rejects(act({ action: "query", query: spec }), /添加关注/)
  assert.equal(calls, 0)
  const preview = await discovery.preview({ query: spec, context: "关注公开帖子" })
  assert.ok(preview.status === "ok")
  assert.equal(calls, 1)
  assert.equal((await state()).watches.length, 0)
  const command: Follow = {
    action: "follow",
    subject: { name: "一只猫头鹰", kind: "person" },
    goal: { name: "跟踪账号", objective: "关注公开帖子" },
    minutes: 60,
    selections: [{ previewId: preview.id, indices: [0], watch: true }],
    withoutSources: false,
  }
  await act(command)
  const saved = await state()
  const watch = saved.watches[0]!
  assert.deepEqual(watch.query, spec)
  assert.equal(watch.cursor, null)
  // Choosing a post in a preview is not a completed monitor run.
  assert.equal(watch.lastChangedCount, null)
  assert.equal(watch.lastChangeAt, null)
  assert.deepEqual(saved.xProfiles, [{ handle: spec.target, accountId: null, entityId: watch.entityId }])
  assert.equal(saved.events, 1)
  const duplicate = await discovery.preview({ query: spec, context: "" })
  assert.ok(duplicate.status === "ok")
  await assert.rejects(
    act({
      ...command,
      existingId: watch.entityId,
      selections: [{ previewId: duplicate.id, indices: [], watch: true }],
    }),
    /相同监控/,
  )
  assert.equal((await state()).goals.length, 1)
  assert.equal((await monitor(db, reader, clock)).length, 0)
  const tick = async (response: string) => {
    body = response
    time += 3600 * 1000
    const [result] = await monitor(db, reader, clock)
    assert.ok(result)
    return result
  }
  assert.match((await tick(feed(post("103"), "changed"))).error!, /不符/)
  assert.equal((await state()).watches[0]!.lastChangedCount, null)
  assert.equal((await state()).events, 1)
  assert.equal((await tick(feed(post("102") + post("101") + post("100")))).changed.length, 1)
  const changeAt = clock().toISOString()
  const firstRun = (await state()).watches[0]!
  assert.equal(firstRun.lastCount, 3)
  assert.equal(firstRun.lastChangedCount, 1)
  assert.equal(firstRun.lastChangeAt, changeAt)
  assert.equal((await tick(feed(post("102") + post("101") + post("100")))).changed.length, 0)
  const repeat = (await state()).watches[0]!
  assert.equal(repeat.lastCount, 3)
  assert.equal(repeat.lastChangedCount, 0)
  assert.equal(repeat.lastChangeAt, changeAt)
  assert.equal((await state()).events, 2)
  assert.equal((await tick(feed(post("100", "owl_demo", "修订内容")))).changed.length, 1)
  assert.equal((await state()).events, 3)
  assert.equal((await tick(feed(post("100", "owl_demo", "再次修订")))).changed.length, 1)
  const editedAt = clock().toISOString()
  assert.equal((await state()).watches[0]!.lastChangeAt, editedAt)
  assert.match((await tick(feed(post("103"), "changed"))).error!, /不符/)
  const failed = (await state()).watches[0]!
  assert.equal(failed.lastChangedCount, null)
  assert.equal(failed.lastChangeAt, editedAt)
  body = feed(post("100", "owl_demo", "再次修订"))
  await act({ action: "toggle", id: watch.id, active: false })
  await act({ action: "toggle", id: watch.id, active: true })
  await act({ action: "refresh", id: watch.id })
  assert.equal((await state()).events, 3)
  assert.equal((await state()).watches[0]!.lastChangedCount, 0)
  assert.equal((await state()).watches[0]!.lastChangeAt, editedAt)
})
