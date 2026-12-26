import { test } from "node:test"
import assert from "node:assert/strict"
import {
  bootstrap,
  createDiscovery,
  execute,
  monitor,
  readState,
  runResearch,
  readResearch,
  researchOverview,
  changeResearch,
  type ResearchModel,
  type ResearchCommand,
  type Follow,
  type Reply,
} from "@quietowl/application"
import { researchModel, researchSettings } from "../../apps/server/src/research.ts"
import { readResearchExcerpt } from "@quietowl/application"
import { connect, Conflict } from "@quietowl/knowledge"
import type { Reader, ResearchReader, ResearchLead, ResearchPage } from "@quietowl/observation"
import { analyze, assessIdentity, passages } from "../../packages/application/src/research/evidence.ts"
import { searchHits, researchPage, researchReader } from "../../connectors/public/src/research.ts"

const person = { name: "Jun Lin", context: "Nightjar Labs", useNotes: false, allowModel: false }
const lead = (key: string): ResearchLead => ({
  url: "https://example.org/" + key,
  title: "Jun Lin at Nightjar Labs",
  via: "web",
})
const edition = (l: ResearchLead, text: string): ResearchPage => ({
  title: "Roundtable",
  url: l.url,
  body: text,
  format: "page",
  published: "2026-01-04",
})
const speech = "We built the cloud workspace to let teams test safely before merging changes."
const intro = "Jun Lin leads Nightjar Labs."
const transcript =
  intro +
  " [00:30] Rei Moe: Jun Lin was on my show last year. [00:42] Jun Lin: " +
  speech +
  " [00:50] Rei Moe: I disagree with what you just said."
const noRead: Reader = async () => {
  throw Error("unexpected monitor")
}

test("directory titles cannot establish identity, podcast GUIDs select the exact episode, and speakers stay separate", async () => {
  const raw =
    "<rss><channel><item><title>Jun Lin</title><link>https://example.org/1?utm_medium=test#section</link></item><item><title>blocked</title><link>https://test:user@example.org/secret</link></item></channel></rss>"
  const hits = searchHits(raw, "web")
  assert.equal(hits.length, 1)
  assert.equal(hits[0]?.url, "https://example.org/1")
  const unrelated = researchPage(lead("a"), "<p>Jun Lin leads a baseball team.</p>")
  const question = researchPage(
    lead("a"),
    "<article>Posted May 14, 2026 · Who is Jun Lin, Director of Nightjar Labs?</article>",
  )
  assert.equal(question.published, "2026-05-14")
  assert.equal(
    researchPage(
      lead("utc"),
      '<meta property="article:published_time" content="2026-05-14T01:00:00+08:00"><p>Jun Lin</p>',
    ).published,
    "2026-05-14",
  )
  assert.ok(passages(person, question).every((f) => f.kind === "mention"))
  assert.equal(assessIdentity(person, unrelated, []), "name")
  for (const text of [
    "Jun Lin works at unrelated labs.",
    "Jun Lin had a site at fakex.com/jun_example",
    "Jun Lin used contact@jun_example.com",
  ]) {
    assert.equal(assessIdentity(person, edition(lead("other"), text), ["jun_example"]), "name")
  }
  assert.equal(assessIdentity(person, edition(lead("b"), "Jun Linson leads Nightjar Labs."), []), "missing")
  assert.equal(
    assessIdentity(person, edition(lead("c"), "Jun Lin leads a team. @jun_example"), ["jun_example"]),
    "handle",
  )
  assert.throws(() => searchHits("<!DOCTYPE rss>" + raw, "web"))
  const [podcast] = searchHits(
    JSON.stringify({
      results: [
        {
          trackViewUrl: "https://example.org/track",
          feedUrl: "https://example.org/podcast",
          episodeGuid: "two",
          trackName: "Jun Lin",
        },
      ],
    }),
    "podcasts",
  )
  const xml =
    "<rss><channel><item><title>Wrong</title><guid>one</guid></item><item><guid>two</guid><link>https://example.org/episode2</link><title>Correct</title><description>" +
    transcript +
    "</description></item></channel></rss>"
  const show = researchPage(podcast!, xml)
  assert.equal(show.title, "Correct")
  assert.equal(show.url, "https://example.org/episode2")
  assert.equal(
    passages(person, show).some((f) => f.kind === "speech"),
    false,
  )
  assert.throws(() => researchPage(podcast!, xml.replace("two", "three")))
  const page = edition(lead("c"), transcript)
  const findings = (await analyze(person, page, lead("c"), [])).findings
  assert.deepEqual(
    findings.map((f) => f.kind),
    ["role", "speech"],
  )
  assert.equal(findings[1]?.passage, speech)
  assert.equal(findings[1]?.time, "00:42")
  for (const f of findings) assert.equal(page.body.slice(f.offset, f.offset + f.passage.length), f.passage)
  const urls: URL[] = []
  const cn = researchReader("cn", async (url) => {
    urls.push(url)
    return raw
  })
  await cn.search({ kind: "web", term: person.name })
  assert.equal(urls[0]?.host, "cn.bing.com")
  assert.equal(urls[0]?.searchParams.get("q"), person.name)
  await assert.rejects(cn.read({ ...lead("x"), url: "http://localhost/private" }))
  assert.equal(urls.length, 1)
})

test("personal research queues once, preserves evidence, handles corrections and cancels late results without altering watches", async (t) => {
  const db = await connect({ url: process.env.QUIETOWL_RESEARCH_TEST_DATABASE_URL })
  t.after(() => db.close())
  await bootstrap(db)
  let now = new Date("2026-01-02T12:00:00Z")
  const clock = () => now
  const discovery = createDiscovery(noRead, undefined, clock)
  const base: Follow = {
    action: "follow",
    subject: { kind: "person", name: person.name },
    goal: { name: "Public updates", objective: "private focus" },
    withoutSources: true,
    selections: [],
    minutes: 60,
  }
  const follow = (c: Follow): Promise<Reply> => execute(db, "personal", c, noRead, clock, discovery)
  const opts = { engine: "test" }
  const start = { name: person.name, context: person.context }
  await assert.rejects(
    follow({ ...base, subject: { kind: "product", name: "Nightjar" }, research: start }),
    Conflict,
  )
  assert.equal((await readState(db, "personal", clock)).goals.length, 0)
  const { entityId: id } = await follow({ ...base, research: start })
  assert.ok(id)
  const change = (action: ResearchCommand) => changeResearch(db, action, opts, now)
  const retry = () => change({ action: "refresh", id })
  const view = async () => (await readResearch(db, id, now, opts)).job!
  const overview = () => researchOverview(db, now, opts)
  assert.equal((await view()).status, "queued")
  assert.equal((await overview()).reads, 0)
  await assert.rejects(change({ action: "start", id, config: { name: "person@example.org" } }))
  await assert.rejects(change({ action: "start", id, config: { ...start, allowModel: true } }), Conflict)
  await assert.rejects(change({ action: "start", id: "missing", config: start }), Conflict)
  let body = transcript
  let block = false,
    failed = false
  const queries: string[] = []
  const readKeys: string[] = []
  function signal() {
    let resolve!: () => void
    const promise = new Promise<void>((r) => {
      resolve = r
    })
    return { promise, resolve }
  }
  const waiting = signal()
  const release = signal()
  let leads = [lead("post"), lead("other")]
  const reader: ResearchReader = {
    async search(q) {
      queries.push(q.term)
      if (block) {
        waiting.resolve()
        await release.promise
      }
      if (failed) throw Error("network and private diagnostics")
      return q.kind === "web" ? leads : []
    },
    async read(l) {
      readKeys.push(l.url)
      if (failed) throw Error("timeout")
      return edition(l, l.url.endsWith("/other") ? "Jun Lin leads another organization." : body)
    },
  }
  const run = () => runResearch(db, { reader, clock })
  const first = await Promise.all([run(), run()])
  assert.equal(first.filter(Boolean).length, 1)
  assert.equal(readKeys.length, 2)
  assert.equal(
    queries.some((q) => q.includes("private")),
    false,
  )
  const v1 = await view()
  assert.equal(v1.status, "idle")
  assert.equal(v1.version, 1)
  assert.equal(v1.statements.length, 2)
  assert.equal(v1.report?.modelCalls, 0)
  assert.equal(v1.sources.filter((s) => s.included).length, 1)
  assert.equal((await overview()).alerts.length, 1)
  await change({ action: "seen", id, version: 1 })
  assert.equal((await overview()).alerts.length, 0)
  assert.equal(await run(), undefined)
  const other = v1.sources.find((s) => !s.included)!
  const review = (choice: "exclude" | "reset" | "approve", revision = other.revision) =>
    change({ action: "review", id, key: other.key, revision, choice })
  await assert.rejects(review("approve", 2), Conflict)
  await review("approve")
  assert.equal((await view()).statements.length, 3)
  await review("exclude")
  assert.equal(await readResearchExcerpt(db, { id, key: other.key, revision: 1, index: 0 }), undefined)
  const before = (await view()).version
  readKeys.length = 0
  leads.push(lead("mirror"))
  now = new Date(+now + 86400000)
  await run()
  assert.ok(readKeys.every((k) => !k.endsWith("other")))
  assert.equal((await view()).version, before)
  assert.equal((await view()).statements[0]?.refs.length, 2)
  body = "Jun Lin joined Nightjar Labs as an engineer."
  await retry()
  await run()
  const updated = await view()
  assert.equal(updated.version, before + 1)
  assert.equal(updated.statements.length, 1)
  assert.equal(updated.versions[0]?.delta.removed, 2)
  assert.equal(updated.versions[0]?.delta.added, 1)
  assert.equal(updated.versions[0]?.comparisons.find((c) => c.passage === speech)?.revision, 1)
  const old = updated.versions[0]?.comparisons.find((c) => c.passage === speech)!
  const snapshot = await readResearchExcerpt(db, { id, ...old })
  assert.equal(snapshot?.passage, speech)
  assert.match(snapshot!.before, /00:42/)
  assert.match(snapshot!.after, /00:50/)
  assert.equal(updated.versions[0]?.comparisons.find((c) => c.passage === body)?.revision, 2)
  assert.equal(updated.sources.find((s) => s.url.endsWith("post"))?.revision, 2)
  failed = true
  await retry()
  await run()
  assert.equal((await view()).version, updated.version)
  assert.ok((await view()).report?.failures)
  assert.doesNotMatch(JSON.stringify(await view()), /private diagnostics/)
  failed = false
  block = true
  await retry()
  const late = run()
  await waiting.promise
  assert.equal((await view()).status, "running")
  await change({ action: "pause", id })
  release.resolve()
  await late
  assert.equal((await view()).status, "paused")
  assert.equal((await view()).version, updated.version)
  await assert.rejects(retry(), Conflict)
  block = false
  await change({ action: "settings", auto: false, readLimit: 0, modelLimit: 0 })
  await change({ action: "resume", id })
  const count = queries.length
  await run()
  assert.equal(queries.length, count)
  assert.equal((await view()).report?.budget, true)
  assert.equal((await view()).nextAt, "2026-02-01T00:00:00.000Z")
  const state = await readState(db, "personal", clock)
  assert.equal(state.watches.length, 0)
  assert.equal(state.events, 0)
  let calls = 0
  const model: ResearchModel = {
    name: "fake",
    async summarize(name, parts) {
      calls++
      assert.equal(name, person.name)
      assert.deepEqual(Object.keys(parts[0]!).sort(), ["attribution", "passage"])
      return { items: [{ index: 0, text: "归纳示例" }] }
    },
  }
  const modelOpts = { ...opts, model: model.name }
  await changeResearch(
    db,
    { action: "settings", auto: false, readLimit: 300, modelLimit: 1 },
    modelOpts,
    now,
  )
  await changeResearch(db, { action: "start", id, config: { ...start, allowModel: true } }, modelOpts, now)
  await runResearch(db, { reader, model, clock })
  assert.equal(calls, 1)
  assert.equal((await overview()).calls, 1)
  assert.equal(
    (await readResearch(db, id, now, modelOpts)).job?.sources.filter((s) =>
      s.findings.some((f) => f.summary),
    ).length,
    2,
  )
  await retry()
  await runResearch(db, { reader, model, clock })
  assert.equal(calls, 1)
  assert.equal((await view()).report?.modelCalls, 0)
  await changeResearch(
    db,
    { action: "settings", auto: false, readLimit: 300, modelLimit: 10 },
    modelOpts,
    now,
  )
  await retry()
  const replacement = { ...model, name: "another model" }
  await runResearch(db, { reader, model: replacement, clock })
  assert.equal(calls, 1)
  const consent = (await readResearch(db, id, now, { ...opts, model: replacement.name })).job
  assert.equal(consent?.requiresConsent, true)
  assert.doesNotMatch(JSON.stringify(consent), /归纳示例/)
  await change({ action: "start", id, config: { ...start, allowModel: false } })
  assert.doesNotMatch(JSON.stringify(await view()), /归纳示例/)
  await change({ action: "start", id, config: { name: "Another Person" } })
  assert.equal(await readResearchExcerpt(db, { id, ...old }), undefined)
  assert.equal((await view()).statements.length, 0)
  assert.equal((await view()).sources.length, 0)
  await change({ action: "start", id, config: person })
  await run()
  now = new Date(+now + 3600000)
  let article = "Correction: private article contents"
  const watchReader: Reader = async () => ({
    coverage: "example",
    items: [
      {
        title: article,
        key: "update",
        source: "Example",
        url: "https://example.org/status",
        text: article,
        published: null,
      },
    ],
  })
  await execute(
    db,
    "personal",
    {
      action: "watch",
      entityId: id,
      minutes: 15,
      query: { provider: "feed", target: "https://example.org/feed" },
    },
    watchReader,
    clock,
  )
  await monitor(db, watchReader, clock)
  assert.equal((await view()).nextAt, new Date(+now + 300000).toISOString())
  now = new Date(+now + 300001)
  assert.ok(await run())
  assert.equal(
    queries.some((q) => q.includes("private article")),
    false,
  )
  assert.ok(queries.some((q) => q.endsWith("announcement role correction")))
  const later = (await view()).nextAt
  now = new Date(+now + 1000000)
  article = "Correction: revised private text"
  await monitor(db, watchReader, clock)
  assert.equal((await view()).nextAt, later)
  assert.equal((await readState(db, "personal", clock)).watches.length, 1)
  await db.rows("UPDATE qo_goal SET active=false WHERE space='personal'")
  assert.equal((await view()).status, "paused")
  assert.deepEqual((await overview()).alerts, [])
  now = new Date(later)
  assert.equal(await run(), undefined)
})

test("model integration uses one explicit endpoint, bounded responses and a separate grant", async () => {
  assert.equal(researchModel({}), undefined)
  const cfg = {
    QUIETOWL_RESEARCH_MODEL_URL: "http://127.0.0.1:8090/v1/chat/completions",
    QUIETOWL_RESEARCH_MODEL: "fixture",
    QUIETOWL_RESEARCH_API_KEY: "test-key",
  }
  for (const url of [
    "http://example.org/",
    "https://a:b@example.org/",
    "https://example.org/?token=test",
    "broken",
  ]) {
    assert.throws(() => researchModel({ ...cfg, QUIETOWL_RESEARCH_MODEL_URL: url }), /核对人物调研模型配置/)
  }
  const stub = researchModel(cfg, async (target, init) => {
    assert.equal(String(target), cfg.QUIETOWL_RESEARCH_MODEL_URL)
    assert.equal(init?.redirect, "error")
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-key")
    const payload = JSON.parse(String(init?.body))
    assert.equal(payload.model, "fixture")
    assert.deepEqual(JSON.parse(payload.messages[1].content), {
      subject: person.name,
      passages: [{ attribution: "speaker", passage: speech }],
    })
    return Response.json({ choices: [{ message: { content: '{"items":[]}' } }] })
  })
  assert.ok(stub)
  assert.doesNotMatch(stub.name, /test-key/)
  assert.deepEqual(await stub.summarize(person.name, [{ attribution: "speaker", passage: speech }]), {
    items: [],
  })
  const oversized = researchModel(cfg, async () => new Response("a".repeat(70000)))!
  await assert.rejects(oversized.summarize(person.name, []), /过大/)
  await assert.rejects(
    researchSettings({ QUIETOWL_RESEARCH_BING_REGION: "elsewhere" }, "./nonexistent-config-file"),
    /global/,
  )
})
