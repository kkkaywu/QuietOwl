import { test } from "node:test"
import assert from "node:assert/strict"
import {
  bootstrap,
  createDiscovery,
  execute,
  monitor,
  readState,
  type Follow,
  type Reply,
} from "@quietowl/application"
import { createAssistant, parseInterest } from "@quietowl/intelligence"
import { connect, Conflict, getCapture } from "@quietowl/knowledge"
import type { Observation, Provider, Reader } from "@quietowl/observation"
import { localEmbeddings } from "../../apps/server/src/embeddings.ts"

test("interest planning keeps private context local and keeps entity, request and type distinct", async () => {
  let calls = 0
  const discovery = createDiscovery(async () => {
    calls++
    throw Error("unexpected provider request")
  })
  for (const [input, name, kind] of [
    ["我想关注一个叫卡兹克的博主", "卡兹克", "person"],
    ["我想关注李飞飞在空间智能上的观点", "李飞飞", "person"],
    ["我想追踪一下人形机器人行业的热门事件", "人形机器人", "topic"],
    ["行业：芯片制造", "芯片制造", "topic"],
    ["我想了解 OpenAI 关于大模型的观点", "OpenAI", "organization"],
    ["人物：张伟", "张伟", "person"],
    ["跟踪图像生成行业的最新动态", "图像生成", "topic"],
    ["https://github.com/nodejs/node.git", "nodejs/node", "project"],
    ["https://example.org/news.xml", "example.org", "channel"],
    ["Linus Torvalds", "Linus Torvalds", "person"],
  ]) {
    const plan = await discovery.plan({ input })
    assert.equal(plan.name, name, input)
    assert.equal(plan.kind, kind, input)
    assert.equal(plan.mode, "rules")
    assert.ok(plan.objective.includes(name!))
  }
  assert.equal(
    parseInterest("https://github.com/example/tool/issues/45").url,
    "https://github.com/example/tool/issues/45",
  )
  assert.equal((await discovery.plan({ input: "未知词" })).uncertain, true)
  for (const input of [
    "",
    "http://example.org",
    "https://me:password@example.org",
    "https://example.org/?token=private",
    "我想看 https://example.org/?token=private",
    "https://example.org/a b",
  ]) {
    await assert.rejects(discovery.plan({ input }))
  }
  await assert.rejects(
    discovery.preview({
      query: { provider: "news", target: "https://example.org/?token=private" },
      context: "",
    }),
  )
  assert.equal(calls, 0)
})

test("semantic ranking preserves original indices and falls back on an unavailable model", async () => {
  const items = [
    { title: "Other item", text: "Other" },
    { title: "李飞飞的演讲", text: "公开发言" },
  ]
  const assistant = createAssistant(async (texts) =>
    texts.map((text) => Float32Array.from(text.includes("Other") ? [0, 1] : [1, 0])),
  )
  const rank = await assistant.rank("李飞飞", "空间智能", items)
  assert.equal(rank.semantic, true)
  assert.deepEqual(rank.order[0], { index: 1, match: "标题匹配" })
  const fallback = createAssistant(async () => {
    throw Error("offline")
  })
  assert.equal((await fallback.plan("AI 行业")).mode, "rules")
  assert.equal((await fallback.rank("李飞飞", "", items)).semantic, false)
  assert.equal((await fallback.rank("李飞飞", "", items)).order[0]?.index, 1)
})

const embed = localEmbeddings()
test(
  "optional local model runs offline, with multilingual normalized embeddings",
  { skip: !embed },
  async () => {
    const [v] = await embed!(["query: 数据科学"])
    assert.equal(v!.length, 384)
    assert.ok(Math.abs(Math.hypot(...v!) - 1) < 0.001)
    const assistant = createAssistant(embed)
    assert.equal((await assistant.plan("李飞飞")).mode, "local")
    for (const [term, context, first, second] of [
      [
        "robotics",
        "humanoid robot",
        { title: "人形机器人", text: "走路和平衡" },
        { title: "Cooking", text: "bread recipes" },
      ],
      [
        "如何制作面包",
        "",
        { title: "Cooking", text: "bread recipes" },
        { title: "人形机器人", text: "走路和平衡" },
      ],
      [
        "自动驾驶",
        "行业热点和研究进展",
        { title: "Autonomous vehicles", text: "navigation and safety" },
        { title: "医学快报", text: "细胞研究" },
      ],
      [
        "半导体",
        "",
        { title: "Semiconductor industry", text: "Chip manufacturing" },
        { title: "烹饪", text: "西红柿炒鸡蛋" },
      ],
    ] as const) {
      const result = await assistant.rank(term, context, [second, first])
      assert.equal(result.semantic, true)
      assert.equal(result.order[0]?.index, 1, term)
    }
  },
)

test("preview and confirmation are isolated, atomic and preserve first-read exclusions", async (t) => {
  const db = await connect({ url: process.env.QUIETOWL_DISCOVERY_TEST_DATABASE_URL })
  t.after(() => db.close())
  await bootstrap(db)
  let time = Date.UTC(2026, 4, 2, 9)
  const clock = () => new Date(time)
  const item = (key: string, title: string): Observation => ({
    key,
    source: "example",
    title,
    text: "内容".repeat(300),
    url: "https://example.org/" + key,
    published: null,
  })
  let entries = [item("1", "未选"), item("2", "示例人物演讲")]
  let calls = 0
  const reader: Reader = async (q) => {
    calls++
    if (q.provider === "hn") throw Error("offline")
    return { coverage: "fixture", items: entries }
  }
  const discovery = createDiscovery(reader, undefined, clock)
  const state = () => readState(db, "personal", clock)
  const confirm = (c: Follow): Promise<Reply> => execute(db, "personal", c, reader, clock, discovery)
  const preview = async (provider: Provider) => {
    const result = await discovery.preview({ query: { provider, target: "示例人物" }, context: "私人目的" })
    assert.equal(result.status, "ok")
    return result
  }
  const base: Follow = {
    action: "follow",
    subject: { kind: "person", name: "示例人物" },
    goal: { name: "人物研究", objective: "记录发言" },
    minutes: 60,
    selections: [],
    withoutSources: true,
  }
  const pick = (previewId: string, watch = true, indices: number[] = [1]) => ({ previewId, watch, indices })
  const proposal = (...selections: Follow["selections"]): Follow => ({
    ...base,
    selections,
    withoutSources: false,
  })
  const empty = await state()
  assert.equal(empty.goals.length, 0)
  const news = await preview("news")
  const directory = await preview("accounts")
  assert.equal(news.items[0]?.text.length, 280)
  assert.equal(news.order[0]?.index, 1)
  assert.equal(await getCapture(db, "personal", news.id), undefined)
  assert.deepEqual(await discovery.preview({ query: { provider: "hn", target: "test" }, context: "" }), {
    status: "error",
    error: "offline",
  })
  assert.deepEqual(await state(), empty)
  await assert.rejects(execute(db, "sample", base, reader, clock, discovery), Conflict)
  await assert.rejects(confirm(proposal(pick(news.id), pick(directory.id))), /核对身份/)
  await assert.rejects(confirm(proposal(pick(news.id, true, [11]))), /条目/)
  await assert.rejects(confirm(proposal(pick(news.id), pick((await preview("news")).id))), /同一查询/)
  await assert.rejects(confirm(proposal(pick("unknown"))), /失效/)
  await assert.rejects(confirm({ ...base, withoutSources: false }))
  await assert.rejects(confirm({ ...base, goal: { id: "missing-goal", version: 1 } }), /目标已变化/)
  assert.deepEqual(await state(), empty)
  const command = proposal(pick(news.id))
  const before = calls
  const saved = await confirm(command)
  assert.equal(calls, before)
  assert.equal(saved.watchCount, 1)
  assert.ok(Array.isArray(saved.changed) && saved.changed.length === 1)
  await assert.rejects(confirm(command), /失效/)
  const first = await state()
  assert.equal(first.goals.length, 1)
  assert.equal(first.events, 1)
  assert.equal(first.briefs[0]!.event.title, "示例人物演讲")
  assert.equal(first.briefs[0]!.event.excerpt.length, 600)
  const snapshot = await getCapture(db, "personal", first.briefs[0]!.event.captureId!)
  assert.equal(snapshot?.status, "ok")
  assert.equal(snapshot.snapshot.items.length, 1)
  const watch = first.watches[0]!
  assert.equal(watch.lastCount, 2)
  assert.equal(watch.nextAt, new Date(time + 3600000).toISOString())
  assert.deepEqual(await monitor(db, reader, clock), [])
  assert.equal(calls, before)
  await assert.rejects(confirm(base), /同名/)
  const existing: Follow = { ...base, existingId: saved.entityId, goal: { id: saved.id!, version: 1 } }
  await assert.rejects(confirm({ ...existing, subject: { ...base.subject, kind: "topic" } }), /不一致/)
  const duplicate = await preview("news")
  const papers = await preview("papers")
  await assert.rejects(
    confirm({ ...proposal(pick(papers.id), pick(duplicate.id)), existingId: saved.entityId }),
    /相同监控/,
  )
  assert.deepEqual(
    await state(),
    first,
    "rolling back a duplicate watch also removes the goal, channel, earlier watch and changes",
  )
  const more = await confirm({ ...existing, withoutSources: false, selections: [pick(papers.id, false)] })
  assert.equal(more.watchCount, 0)
  assert.equal((await state()).goals.length, 1)
  assert.equal((await state()).events, 2)
  time += 3600000
  const [check] = await monitor(db, reader, clock)
  assert.deepEqual(check?.changed, [])
  const current = (await state()).watches[0]!
  const retained = await getCapture(db, "personal", current.cursor!)
  assert.equal(retained?.status, "ok")
  assert.deepEqual(
    retained.snapshot.items.map((x) => x.key),
    ["2"],
  )
  await assert.rejects(
    confirm({ ...existing, withoutSources: false, selections: [pick(duplicate.id, false)] }),
    /失效/,
  )
  entries = [item("2", "示例人物演讲"), item("3", "新材料")]
  time += 3600000
  assert.equal((await monitor(db, reader, clock))[0]?.changed.length, 1)
  entries = [item("1", "未选"), ...entries]
  time += 3600000
  assert.equal((await monitor(db, reader, clock))[0]?.changed.length, 0)
  entries = [item("1", "修订后的材料"), ...entries.slice(1)]
  time += 3600000
  assert.equal((await monitor(db, reader, clock))[0]?.changed.length, 1)
  assert.equal((await state()).events, 4)
  const another = await confirm({ ...base, separate: true, goal: existing.goal })
  assert.notEqual(another.entityId, saved.entityId)
  const linked = await state()
  assert.equal(linked.goals.length, 1)
  assert.equal(linked.goals[0]?.bindings.length, 2)
  await assert.rejects(confirm(existing), /目标已变化/)
  assert.equal((await readState(db, "sample")).events, 7)
})
