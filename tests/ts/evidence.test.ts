import { test } from "node:test"
import assert from "node:assert/strict"
import { parse } from "@quietowl/public"
import { clipText, type Query, type Reader, type SourceDocument } from "@quietowl/observation"
import {
  bootstrap,
  createDiscovery,
  execute,
  monitor,
  readState,
  timeline,
  type Reply,
} from "@quietowl/application"
import {
  Conflict,
  compareDocuments,
  compareRevision,
  connect,
  contentFingerprint,
  digest,
  findNames,
  firstDifference,
  getCapture,
  legacyFingerprint,
  materialOf,
  nameIndex,
  revisionDocument,
} from "@quietowl/knowledge"

const feed: Query = { provider: "feed", target: "https://example.org/updates.xml" }
function atom(
  content: string,
  summary = "Public summary",
  title = "Window",
  modified = "2026-12-24T01:00:00Z",
) {
  return (
    "<feed><title>Source</title><entry><id>update-1</id><title>" +
    title +
    "</title><updated>" +
    modified +
    "</updated><summary>" +
    summary +
    "</summary><content>" +
    content +
    "</content></entry></feed>"
  )
}
function many(count: number, change = "", day = "") {
  return (
    "<rss><channel><title>Updates</title>" +
    Array.from(
      { length: count },
      (_, n) =>
        "<item><guid>" +
        n +
        "</guid><title>News " +
        n +
        "</title><description>Item " +
        n +
        (n === 13 ? change : "") +
        "</description>" +
        (day && n === 14 ? "<pubDate>" + day + "</pubDate>" : "") +
        "</item>",
    ).join("") +
    "</channel></rss>"
  )
}

test("feed and page retain separate summary and body, document identity precedes display limits", () => {
  const long = "序".repeat(11999) + "🦉 End"
  const xml = atom(long)
  const item = parse(feed, xml).items[0]!
  assert.equal(item.text.length, 11999)
  assert.equal(item.text.isWellFormed(), true)
  assert.equal(materialOf(item).body, long)
  assert.equal(materialOf(item).summary, "Public summary")
  const reversed = xml
    .replace("<summary>Public summary</summary>", "")
    .replace("</entry>", "<summary>Public summary</summary></entry>")
  assert.equal(contentFingerprint(parse(feed, reversed).items[0]!), contentFingerprint(item))
  assert.equal(item.previousExcerpt, "Public summary")
  assert.equal(
    contentFingerprint({ ...item, source: "New label", url: "https://new.example", published: "changed" }),
    contentFingerprint(item),
  )
  assert.notEqual(contentFingerprint(parse(feed, atom(long + "!")).items[0]!), contentFingerprint(item))
  assert.notEqual(
    contentFingerprint(parse(feed, atom(long, "Changed")).items[0]!),
    contentFingerprint(item),
  )
  const rss = parse(
    feed,
    "<rss><channel><item><title>Hello</title><description>Short</description><content:encoded><![CDATA[<p>Body</p><p>now.</p>]]></content:encoded></item></channel></rss>",
  )
  assert.deepEqual(materialOf(rss.items[0]!), { title: "Hello", body: "Body now.", summary: "Short" })
  const page = parse(
    { ...feed, provider: "page" },
    "<title>Hi</title><main><p>" + long + "</p><footer>skip</footer><p>end of page</p></main>",
  )
  assert.equal(materialOf(page.items[0]!).body, long + " end of page")
  assert.equal(clipText("👩a", 1), "")
  assert.deepEqual(parse(feed, many(65)).window, { received: 65, processed: 64 })
  assert.equal(parse(feed, many(65)).items[63]?.key, "63")
  assert.equal(parse(feed, many(13)).items.length, 13)
})

const doc = (body: string): SourceDocument => ({ title: "Title", body, summary: "" })
test("changed regions reconstruct both sides without hiding a second edit, splitting emoji, or dropping large rewrites", () => {
  const old = { ...doc("a😊 b old " + "p".repeat(13000) + " will retire."), title: "Old" }
  const next = {
    ...doc("a😉 b new " + "p".repeat(13000) + " will not retire."),
    title: "Now",
    summary: "Note",
  }
  assert.equal(firstDifference(old, next)?.offset, 1)
  const comparison = compareDocuments(old, next)
  assert.ok(comparison.ranges.filter((r) => r.field === "body").length >= 3)
  assert.deepEqual(new Set(comparison.ranges.map((r) => r.field)), new Set(["title", "body", "summary"]))
  for (const [before, after] of [
    [old, next],
    [next, old],
    [doc("abc"), doc("")],
    [doc(""), doc("45")],
    [doc(""), doc("")],
    [doc("z".repeat(70000)), doc("y".repeat(80000))],
  ] as const) {
    const { ranges } = compareDocuments(before, after)
    for (const field of ["title", "body", "summary"] as const) {
      let pos = 0,
        restored = ""
      for (const r of ranges.filter((r) => r.field === field)) {
        assert.ok(before[field].slice(r.oldStart, r.oldEnd).isWellFormed())
        const replacement = after[field].slice(r.newStart, r.newEnd)
        assert.ok(replacement.isWellFormed())
        restored += before[field].slice(pos, r.oldStart) + replacement
        pos = r.oldEnd
      }
      assert.equal(restored + before[field].slice(pos), after[field])
    }
  }
  assert.deepEqual(compareDocuments(doc("z".repeat(70000)), doc("y".repeat(80000))).ranges, [
    { field: "body", oldStart: 0, oldEnd: 70000, newStart: 0, newEnd: 80000, coarse: true },
  ])
})

test("names are literal, source-aware and tolerate mixed scripts without matching inside other words", () => {
  const names = nameIndex(
    ["Tibo", "tibo", "新星", "C++", "X", "OpenAI", "A.b", "Observatory"].map((name, index) => ({
      name,
      id: String(index),
    })),
  )
  assert.equal(names.find((n) => n.key === "tibo")?.ids.length, 2)
  const hits = findNames(
    names,
    "7",
    doc("X TiboLab microopenai Axb Observatory 与Tibo讨论新星、C++ 和 OpenAI工具"),
  )
  assert.deepEqual(
    hits.map((h) => h.key),
    ["tibo", "新星", "c++", "openai"],
  )
  assert.ok(hits[0]!.hit.offset > 26)
  assert.equal(findNames(names, "0", doc("Tibo says hello")).length, 0)
})

test("versioned originals, candidate confirmation, language and legacy monitor transitions share the real storage path", async (t) => {
  const db = await connect({ url: process.env.QUIETOWL_EVIDENCE_TEST_DATABASE_URL })
  t.after(() => db.close())
  await bootstrap(db)
  let time = Date.UTC(2026, 11, 24, 6)
  const clock = () => new Date(time)
  const prefix = "x".repeat(13000)
  let raw = atom(prefix + " Next: Tibo will retire v1.")
  const reader: Reader = async (query) => parse(query, raw)
  const discovery = createDiscovery(reader, undefined, clock)
  const cmd = async (command: unknown): Promise<Reply> =>
    execute(db, "personal", command, reader, clock, discovery)
  const state = () => readState(db, "personal", clock)
  const count = async () =>
    Number(
      (await db.rows<{ n: string }>("SELECT count(*) AS n FROM qo_document WHERE space='personal'"))[0]!.n,
    )
  for (const [id, name] of [
    ["source", "Source"],
    ["one", "Tibo"],
    ["two", "Tibo"],
    ["third", "Reader"],
  ] as const) {
    await cmd({
      action: "goal",
      created: [{ id, name, kind: "person" }],
      goal: {
        name: id,
        objective: "Research",
        active: true,
        considerations: [],
        bindings: [{ entityId: id, scope: "", role: "follows", hours: 0 }],
      },
    })
  }
  const watch = (await cmd({ action: "watch", entityId: "source", query: feed, minutes: 15 })).id!
  const refresh = async (id = watch) => {
    time += 60000
    return (await monitor(db, reader, clock, id))[0]!.changed
  }
  const [eventId] = await refresh()
  assert.ok(eventId)
  const first = await state()
  assert.equal(first.events, 1)
  assert.equal(first.mentions.pending.length, 1)
  const candidate = first.mentions.pending[0]!
  assert.equal(candidate.hit.field, "body")
  assert.ok(candidate.hit.offset > 12000)
  assert.deepEqual([...candidate.ids].sort(), ["one", "two"])
  assert.equal(
    first.briefs.some((b) => b.event.entityId === "one" || b.event.entityId === "two"),
    false,
  )
  const pick = { action: "mention", eventId, revision: 1, key: candidate.key, entityId: "one" }
  await assert.rejects(cmd({ ...pick, entityId: "third" }), Conflict)
  await assert.rejects(execute(db, "sample", pick, reader), Conflict)
  assert.equal(await revisionDocument(db, "sample", eventId, 1), undefined)
  assert.equal(await revisionDocument(db, "personal", eventId, 9), undefined)
  assert.equal(
    (await revisionDocument(db, "personal", eventId, 1))?.body,
    prefix + " Next: Tibo will retire v1.",
  )
  assert.equal(
    (await timeline(db, "personal", eventId))[0]!.evidence?.length,
    prefix.length + " Next: Tibo will retire v1.".length,
  )
  assert.equal(await count(), 1)
  raw = atom(prefix + " Next: Tibo will retire v1.", "Public summary", "Window", "different date")
  assert.deepEqual(await refresh(), [])
  assert.equal(await count(), 1)
  raw = atom(prefix + " Next: Tibo will NOT retire v1.")
  assert.deepEqual(await refresh(), [eventId])
  await assert.rejects(cmd(pick), Conflict)
  const second = (await state()).briefs[0]!
  assert.match(second.event.summary, /NOT/)
  assert.equal(second.event.revision, 2)
  assert.equal((await compareRevision(db, "personal", eventId, 2))?.ranges.length, 1)
  assert.equal(await compareRevision(db, "sample", eventId, 2), undefined)
  assert.equal(await compareRevision(db, "personal", eventId, 1), undefined)
  assert.equal(await count(), 2)
  await cmd({ ...pick, revision: 2 })
  const chosen = await state()
  assert.equal(chosen.events, 2)
  assert.equal(chosen.mentions.pending.length, 0)
  assert.equal(chosen.briefs.find((b) => b.entity.id === "one")?.event.captureId, second.event.captureId)
  // Reusing the same capture for another subject isn't a second change on this watch.
  assert.equal(chosen.watches.find((w) => w.id === watch)?.lastChangedCount, 1)
  assert.equal(
    chosen.briefs.some((b) => b.entity.id === "two"),
    false,
  )
  assert.equal(await count(), 2)
  await assert.rejects(cmd({ ...pick, revision: 2, entityId: "two" }), Conflict)
  const a = second.assessments[0]!
  await cmd({
    action: "feedback",
    entry: { eventId, revision: 2, action: "known", goalId: a.goalId },
    stage: a.stage,
    goalVersion: a.goalVersion,
  })
  const before = await state()
  for (const readingLanguage of ["zh-Hans", "ar", "pt-BR", "original", "zh-Hant"]) {
    await cmd({ action: "settings", settings: { ...before.settings, readingLanguage } })
    const after = await state()
    assert.equal(after.settings.readingLanguage, readingLanguage)
    assert.deepEqual({ ...after, settings: before.settings }, before)
  }
  const { readingLanguage: discarded, ...schedule } = before.settings
  assert.equal(discarded, "auto")
  await cmd({ action: "settings", settings: schedule })
  assert.equal((await state()).settings.readingLanguage, "zh-Hant")
  assert.equal((await readState(db, "sample")).settings.readingLanguage, "auto")
  const { entityId, title, kind, scope, deadline, source, url } = second.event
  await cmd({
    action: "record",
    ref: { id: eventId, revision: 2 },
    change: {
      entityId,
      title,
      kind,
      scope,
      deadline,
      source,
      url,
      certainty: "confirmed",
      summary: "Reviewed manually",
      excerpt: "note",
    },
  })
  assert.deepEqual(await refresh(), [])
  assert.equal((await timeline(db, "personal", eventId))[0]?.summary, "Reviewed manually")
  raw = atom(prefix + " Next: Tibo will NOT retire v1. Update tomorrow.")
  assert.deepEqual(await refresh(), [eventId])
  const [latest, manual] = await timeline(db, "personal", eventId)
  assert.equal(latest!.revision, 4)
  assert.equal(latest!.evidence?.followsManual, true)
  assert.equal(latest!.certainty, "uncertain")
  assert.equal(manual?.summary, "Reviewed manually")
  assert.equal(await revisionDocument(db, "personal", eventId, 3), undefined)
  assert.equal(
    (await compareRevision(db, "personal", eventId, 4))?.previous.body,
    prefix + " Next: Tibo will NOT retire v1.",
  )
  assert.equal((await state()).mentions.pending[0]?.lastChoice, "one")
  await cmd({ ...pick, revision: 4, entityId: null })
  assert.equal((await state()).mentions.pending.length, 0)
  assert.equal((await state()).events, 2)
  // Simulate an old event and a matching old excerpt. This upgrades the
  // baseline without replaying a historical revision or changing feedback.
  const old = legacyFingerprint(parse(feed, raw).items[0]!)
  await db.rows("UPDATE qo_event SET last_ingest=$1 WHERE space='personal' AND id=$2", [old, eventId])
  assert.deepEqual(await refresh(), [])
  assert.equal((await timeline(db, "personal", eventId)).length, 4)
  raw = atom(prefix + " Corrected again.")
  assert.deepEqual(await refresh(), [eventId])
  assert.equal((await timeline(db, "personal", eventId)).length, 5)

  const start = await count()
  raw = many(65)
  const preview = await discovery.preview({
    query: { ...feed, target: "https://example.org/follow.xml" },
    context: "",
  })
  assert.equal(preview.status, "ok")
  assert.equal(preview.items.length, 64)
  assert.equal(preview.items[0]?.document, undefined)
  assert.equal(await count(), start)
  const follow = await cmd({
    action: "follow",
    subject: { kind: "organization", name: "Reporting" },
    goal: { name: "Reports", objective: "Inspect releases" },
    minutes: 60,
    selections: [{ previewId: preview.id, watch: true, indices: [63] }],
    withoutSources: false,
  })
  assert.equal(await count(), start + 1)
  const followed = (await state()).watches.find((w) => w.entityId === follow.entityId)!
  assert.deepEqual(followed.window, { received: 65, processed: 64 })
  assert.deepEqual(await refresh(followed.id), [])
  const frozen = (await state()).watches.find((w) => w.id === followed.id)!
  const receipt = await getCapture(db, "personal", frozen.cursor!)
  assert.ok(receipt?.status === "ok" && receipt.snapshot.items.length === 1)
  assert.equal(receipt.snapshot.items[0]!.key, "63")
  assert.equal(await count(), start + 1)
  // The old watch had only 12 entries. It skipped all of those entries.
  // Only the dated new arrival at slot 14 should enter the expanded view.
  const baseline = parse(feed, many(12))
  const skipped = Object.fromEntries(
    baseline.items.map((item) => [digest(item.key), legacyFingerprint(item)]),
  )
  await db.rows("UPDATE qo_watch SET feed_limit=NULL,initial_omissions=$2 WHERE id=$1", [
    followed.id,
    JSON.stringify(skipped),
  ])
  raw = many(65, "", new Date(time + 1000).toISOString())
  assert.equal((await refresh(followed.id)).length, 1)
  assert.equal(await count(), start + 2)
  assert.deepEqual(await refresh(followed.id), [])
  raw = many(65, " changed", new Date(time).toISOString())
  assert.equal((await refresh(followed.id)).length, 1)
  assert.equal(await count(), start + 3)
})
