import { test } from "node:test"
import assert from "node:assert/strict"
import { bootstrap, createDiscovery, execute, monitor, readState, type Follow } from "@quietowl/application"
import { connect } from "@quietowl/knowledge"
import { querySchema, xHandle, xProfileUrl, type Reader, type XProgress } from "@quietowl/observation"
import { readX, parseXPosts, xAccountEndpoint, xPostsEndpoint } from "../../connectors/public/src/x.ts"
import { publicRead } from "../../connectors/public/src/transport.ts"

const spec = { provider: "x", target: "owl_demo" } as const
const accountId = "1801000000000000007"
const id = "1910000000000000001"
const newer = "1910000000000000002"
const identity = { id: accountId, username: "Owl_Demo", name: "示例人物", protected: false }
const profile = JSON.stringify({ data: identity })
const response = (id: string) =>
  JSON.stringify({ data: [{ id, text: "公开发言 " + id }], meta: { result_count: 1 } })

test("public X references stay local, and ambiguous handles require a network", async () => {
  let calls = 0
  const discovery = createDiscovery(async () => {
    calls++
    throw Error("unexpected query")
  })
  for (const input of [
    "x.com/Owl_Demo",
    "https://twitter.com/owl_DEMO/",
    "https://mobile.twitter.com/Owl_Demo/status/1234?s=20#fragment",
    "https://x.com/Owl_Demo/with_replies",
    "我想关注 X 上的 @Owl_Demo",
    "关注叉上面的 @Owl_Demo",
    "推特：@Owl_Demo",
  ]) {
    const plan = await discovery.plan({ input })
    assert.equal(plan.xHandle, spec.target, input)
    assert.equal(plan.name, "@owl_demo")
    assert.equal(plan.url, undefined)
    assert.equal(xProfileUrl(input), "https://x.com/owl_demo")
  }
  assert.equal((await discovery.plan({ input: "@OwlDemo" })).chooseNetwork, true)
  for (const plan of [
    { input: "我要关注叉上面的李飞飞" },
    { input: "我想关注 X 上的 Fei-Fei Li" },
    { input: "李飞飞", network: "x" },
    { input: "Fei-Fei Li", network: "x" },
    { input: "Fei-Fei Li", network: "x-name" },
  ]) {
    const result = await discovery.plan(plan)
    assert.equal(result.xByName, true)
    assert.equal(result.xHandle, undefined)
    assert.ok(["李飞飞", "Fei-Fei Li"].includes(result.name))
  }
  assert.equal((await discovery.plan({ input: "Owl_Demo", network: "x" })).xHandle, "owl_demo")
  assert.equal((await discovery.plan({ input: "@OwlDemo", network: "github" })).chooseNetwork, undefined)
  for (const value of [
    "https://x.com/home",
    "x.com/search?q=abc",
    "https://x.com/i/web/status/123",
    "https://x.com/a/followers",
    "https://x.com.evil.example/abc",
    "https://name:pass@x.com/owl",
    "http://x.com/example",
    "@a-b",
    "@例子",
    "@user name",
    "a".repeat(21),
  ]) {
    assert.equal(xHandle(value), undefined, value)
    assert.throws(() => querySchema.parse({ ...spec, target: value }))
    await assert.rejects(discovery.plan({ input: value, network: "x" }))
  }
  assert.throws(() => querySchema.parse({ ...spec, target: "@Owl_Demo" }))
  for (const provider of ["page", "feed"])
    assert.throws(() => querySchema.parse({ provider, target: "https://x.com/owl_demo" }), /添加 X 账号/)
  await assert.rejects(discovery.preview({ query: spec, context: "" }), /计费/)
  assert.equal(calls, 0)
})

test("X requests are confined to the official API and pin the initial immutable user id", async () => {
  for (const url of [
    "https://example.org/2/users/me",
    "https://api.x.com/2/other",
    "http://api.x.com/2/users/me",
  ]) {
    await assert.rejects(publicRead(new URL(url), true, "dummy"), /官方/)
  }
  assert.throws(() => xAccountEndpoint("../other"))
  assert.throws(() => xPostsEndpoint({ accountId: "a/b" }))
  assert.throws(() => xPostsEndpoint({ accountId, newestId: "1&other" }))
  const calls: URL[] = []
  const first = await readX(spec.target, undefined, async (url) => {
    calls.push(url)
    if (calls.length === 1) return profile
    return JSON.stringify({
      data: [
        {
          id: newer,
          text: "short",
          author_id: accountId,
          note_post: { text: "完整正文" },
          created_at: "2026-05-10T00:00:00Z",
        },
        { id, text: "reply", referenced_tweets: [{ type: "replied_to" }] },
        { id: "1910000000000000000", text: "repost", referenced_posts: [{ type: "reposted" }] },
      ],
      meta: { result_count: 3, next_token: "more" },
    })
  })
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.href, "https://api.x.com/2/users/by/username/owl_demo?user.fields=protected")
  const timeline = calls[1]!
  assert.equal(timeline.origin, "https://api.x.com")
  assert.equal(timeline.pathname, "/2/users/" + accountId + "/tweets")
  assert.equal(timeline.searchParams.get("exclude"), "retweets")
  assert.equal(timeline.searchParams.get("max_results"), "10")
  assert.equal(timeline.searchParams.get("post.fields"), "author_id,created_at,note_post")
  assert.equal(timeline.searchParams.has("since_id"), false)
  assert.deepEqual(
    first.items.map((i) => i.text),
    ["完整正文", "reply"],
  )
  assert.equal(first.items[0]!.url, "https://x.com/i/web/status/" + newer)
  assert.match(first.coverage, /更多|更早/)
  assert.deepEqual(first.xProgress, { accountId, newestId: newer })
  assert.equal(first.accountName, "示例人物")
  const second = await readX(spec.target, first.xProgress, async (url) => {
    calls.push(url)
    return JSON.stringify({ meta: { result_count: 0 } })
  })
  assert.equal(calls.length, 3)
  assert.equal(calls[2]!.pathname, timeline.pathname)
  assert.equal(calls[2]!.searchParams.get("since_id"), newer)
  assert.deepEqual(second.xProgress, first.xProgress)
  assert.deepEqual(second.items, [])
  assert.deepEqual(parseXPosts(spec.target, first.xProgress!, response(id)).items, [])
})

test("X refuses ambiguous identity, protected data, partial responses and wrong authors", async () => {
  for (const invalid of [
    { ...identity, protected: true },
    { ...identity, username: "somebody_else" },
    { ...identity, id: 23 },
  ]) {
    let requests = 0
    await assert.rejects(
      readX(spec.target, undefined, async () => {
        requests++
        return JSON.stringify({ data: invalid })
      }),
    )
    assert.equal(requests, 1)
  }
  const progress = { accountId, newestId: id }
  for (const payload of [
    {},
    { errors: [{ message: "private details" }], data: [{ id: newer, text: "bad" }] },
    { data: [{ id: newer, text: "bad", author_id: "300" }] },
    {
      data: [
        { id: newer, text: "a" },
        { id: newer, text: "b" },
      ],
    },
    { meta: { result_count: 1 } },
    { meta: { result_count: 2 }, data: [{ id: newer, text: "partial response" }] },
    { data: [{ id: "1a", text: "bad" }] },
  ])
    await assert.rejects(readX(spec.target, progress, async () => JSON.stringify(payload)))
  assert.deepEqual(progress, { accountId, newestId: id })
})

test("saving a profile is free, paid reads are explicit and progress survives empty and failed reads", async (t) => {
  const db = await connect({ url: process.env.QUIETOWL_X_TEST_DATABASE_URL })
  t.after(() => db.close())
  await bootstrap(db)
  const observed: (XProgress | undefined)[] = []
  let time = Date.UTC(2026, 5, 8)
  const clock = () => new Date(time)
  let payload = response(id)
  let resolved = accountId
  const reader: Reader = async (query, progress) => {
    assert.deepEqual(query, spec)
    observed.push(progress)
    if (!payload) throw Error("限流")
    return {
      ...parseXPosts(spec.target, progress ?? { accountId: resolved }, payload),
      accountName: "示例人物",
    }
  }
  const discovery = createDiscovery(reader, undefined, clock)
  const state = () => readState(db, "personal", clock)
  const save = (cmd: Follow) => execute(db, "personal", cmd, reader, clock, discovery)
  const command: Follow = {
    action: "follow",
    subject: { name: "示例人物", kind: "person" },
    goal: { name: "跟踪示例", objective: "关注发言" },
    minutes: 60,
    selections: [],
    withoutSources: true,
    xProfiles: [spec.target],
  }
  await save(command)
  const free = await state()
  const entityId = free.entities[0]!.id
  assert.deepEqual(free.xProfiles, [{ handle: spec.target, entityId, accountId: null }])
  assert.equal(free.watches.length, 0)
  assert.deepEqual((await readState(db, "sample", clock)).xProfiles, [])
  await assert.rejects(save({ ...command, subject: { kind: "person", name: "另一位" } }), /关联其他对象/)
  await assert.rejects(
    execute(db, "personal", { action: "query", query: spec }, reader, clock, discovery),
    /计费/,
  )
  await assert.rejects(
    execute(
      db,
      "personal",
      { action: "watch", query: spec, entityId, minutes: 60 },
      reader,
      clock,
      discovery,
    ),
    /计费/,
  )
  assert.deepEqual(await state(), free)
  assert.equal(observed.length, 0)
  const preview = async () => {
    const result = await discovery.preview({ query: spec, context: "私人目标", allowPaidXRead: true })
    assert.equal(result.status, "ok")
    return result
  }
  const first = await preview()
  assert.equal(first.accountName, "示例人物")
  const existing = {
    existingId: entityId,
    goal: { id: free.goals[0]!.id, version: free.goals[0]!.version },
  }
  const start: Follow = {
    ...command,
    ...existing,
    withoutSources: false,
    selections: [{ previewId: first.id, watch: true, indices: [] }],
  }
  await assert.rejects(save(start), /按量计费/)
  assert.deepEqual(await state(), free)
  await save({ ...start, allowPaidXWatch: true })
  const saved = await state()
  assert.equal(saved.watches.length, 1)
  const watchId = saved.watches[0]!.id
  await assert.rejects(
    execute(db, "personal", { action: "refresh", id: watchId }, reader, clock, discovery),
    /计费/,
  )
  assert.equal(saved.xProfiles[0]!.accountId, accountId)
  assert.equal(saved.briefs.length, 0)
  await monitor(db, reader, clock)
  assert.equal(observed.length, 1)
  const tick = async (body: string) => {
    payload = body
    time += 3600000
    const [result] = await monitor(db, reader, clock)
    assert.ok(result)
    return result
  }
  assert.match((await tick("")).error!, /限流/)
  assert.equal((await tick(JSON.stringify({ meta: { result_count: 0 } }))).changed.length, 0)
  assert.equal((await tick(response(newer))).changed.length, 1)
  assert.equal((await tick(response(newer))).changed.length, 0)
  const initial = { accountId, newestId: id }
  assert.deepEqual(observed, [undefined, initial, initial, initial, { accountId, newestId: newer }])
  assert.equal((await state()).briefs.length, 1)
  resolved = "12345"
  const replaced = await preview()
  await assert.rejects(
    save({ ...start, selections: [{ previewId: replaced.id, watch: false, indices: [0] }] }),
    /身份发生变化/,
  )
  assert.equal((await state()).xProfiles[0]!.accountId, accountId)
  await execute(db, "personal", { action: "toggle", id: watchId, active: false }, reader, clock, discovery)
  const resume = { action: "toggle", id: watchId, active: true }
  await assert.rejects(execute(db, "personal", resume, reader, clock, discovery), /计费/)
  assert.equal((await state()).watches[0]!.active, false)
  await execute(db, "personal", { ...resume, allowPaidXWatch: true }, reader, clock, discovery)
  assert.equal((await state()).watches[0]!.active, true)
  await execute(
    db,
    "personal",
    { action: "refresh", id: watchId, allowPaidXRead: true },
    reader,
    clock,
    discovery,
  )
  assert.equal(observed.at(-1)?.accountId, accountId)
})
