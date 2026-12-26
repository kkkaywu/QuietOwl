import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  bootstrap,
  execute,
  monitor,
  readState,
  timeline,
  type Command,
  type Reply,
} from "@quietowl/application"
import { connect, Conflict, getCapture, objectHistory } from "@quietowl/knowledge"
import type { Query, Reader } from "@quietowl/observation"

test("the local store persists, two workspaces remain isolated and watch progress belongs to a monitor", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "quietowl-test-"))
  const options = { directory, url: process.env.QUIETOWL_TEST_DATABASE_URL }
  let db = await connect(options)
  t.after(async () => {
    await db.close()
    await rm(directory, { recursive: true, force: true })
  })
  await bootstrap(db)
  await bootstrap(db)
  let text = "draft"
  let calls = 0
  let fail = false
  let time = Date.UTC(2026, 4, 2, 9)
  const clock = () => new Date(time)
  const query: Query = { provider: "feed", target: "https://publisher.example/updates.xml" }
  const reader: Reader = async () => {
    calls++
    if (fail) throw Error("test timeout")
    return {
      coverage: "synthetic",
      items: [
        {
          source: "synthetic",
          key: "item",
          url: "https://publisher.example/story",
          title: "A change",
          text,
          published: null,
        },
      ],
    }
  }
  const cmd = async (c: Command): Promise<Reply> => execute(db, "personal", c, reader, clock)
  const state = () => readState(db, "personal", clock)
  assert.equal((await state()).goals.length, 0)
  assert.equal((await readState(db, "sample")).events, 7)
  await assert.rejects(execute(db, "sample", { action: "query", query }, reader), Conflict)
  assert.equal(calls, 0)

  for (const id of ["x", "y"]) {
    await cmd({
      action: "goal",
      created: [{ kind: "product", id, name: "same name" }],
      goal: {
        active: true,
        bindings: [{ entityId: id, scope: "", role: "follows", hours: 0 }],
        name: id,
        objective: "watch",
        considerations: [],
      },
    })
    await cmd({ action: "watch", entityId: id, query, minutes: 15 })
  }
  await assert.rejects(cmd({ action: "watch", entityId: "x", query, minutes: 15 }), Conflict)
  await assert.rejects(cmd({ action: "watch", entityId: "flow", query, minutes: 15 }), Conflict)
  const draft = (await cmd({ action: "query", query })).capture!
  assert.ok((await state()).watches.every((w) => !w.cursor))
  assert.equal((await state()).events, 0)
  time += 1000
  text = "initial"
  const runs = await Promise.all([monitor(db, reader, clock), monitor(db, reader, clock)])
  assert.equal(runs.flat().length, 2)
  assert.equal(calls, 2, "one manual request and one shared watch request")
  const first = await state()
  assert.equal(first.events, 2)
  assert.equal(first.entities.filter((e) => e.name === "same name").length, 2)
  assert.equal(first.entities.filter((e) => e.kind === "channel").length, 1)
  const watch = first.watches.find((w) => w.entityId === "x")!
  const row = first.briefs.find((b) => b.event.entityId === "x")!
  assert.ok(watch.cursor)
  assert.equal((await getCapture(db, "personal", watch.cursor))?.trigger, "monitor")
  assert.equal(await getCapture(db, "sample", watch.cursor), undefined)

  time += 1000
  const manual = (await cmd({ action: "query", query })).capture!
  assert.deepEqual(
    (await cmd({ action: "include", captureId: manual.id, entityId: "x", indices: [0, 0] })).changed,
    [],
  )
  assert.deepEqual((await state()).watches, first.watches)
  assert.deepEqual(await monitor(db, reader, clock), [])
  time += 16 * 60 * 1000
  fail = true
  const errors = await monitor(db, reader, clock)
  assert.ok(errors.every((e) => e.error === "test timeout"))
  assert.equal((await state()).watches.find((w) => w.id === watch.id)?.cursor, watch.cursor)

  fail = false
  time += 16 * 60 * 1000
  text = "correction"
  await monitor(db, reader, clock)
  await cmd({ action: "include", captureId: draft.id, entityId: "x", indices: [0] })
  const previous = await timeline(db, "personal", row.event.id)
  assert.deepEqual(
    previous.map((r) => r.excerpt),
    ["correction", "initial"],
  )
  assert.equal(previous[0]?.revision, 2)
  const revisions = await objectHistory(db, "personal", "x")
  assert.deepEqual(
    revisions.entries.map((item) => [item.revision, item.current]),
    [
      [2, true],
      [1, false],
    ],
  )
  const older = await objectHistory(db, "personal", "x", { eventId: row.event.id, revision: 2 })
  assert.deepEqual(older.entries, revisions.entries.slice(1))
  assert.deepEqual((await objectHistory(db, "sample", "x")).entries, [])
  const a = row.assessments[0]!
  await assert.rejects(
    cmd({
      action: "feedback",
      entry: { eventId: row.event.id, goalId: a.goalId, revision: 1, action: "known" },
      stage: a.stage,
      goalVersion: 1,
    }),
    Conflict,
  )

  const paused = await cmd({ action: "toggle", id: watch.id, active: false })
  assert.ok(paused)
  await assert.rejects(cmd({ action: "refresh", id: watch.id }), Conflict)
  await cmd({ action: "toggle", id: watch.id, active: true })
  const pending: Reader = async (q) => {
    await cmd({ action: "toggle", id: watch.id, active: false })
    text = "late response"
    return reader(q)
  }
  assert.deepEqual(await monitor(db, pending, clock, watch.id), [])
  assert.equal((await timeline(db, "personal", row.event.id)).length, 2)
  const before = await state()
  const old = before.goals[0]!
  await assert.rejects(
    cmd({
      action: "goal",
      goal: {
        name: old.name,
        objective: old.objective,
        bindings: [...old.bindings, { entityId: "not-saved", role: "follows", scope: "", hours: 0 }],
        considerations: [],
        active: true,
      },
      created: [{ id: "not-saved", kind: "person", name: "Temporary" }],
      ref: { id: old.id, version: 100 },
    }),
    Conflict,
  )
  assert.deepEqual(await state(), before)
  await db.close()
  db = await connect(options)
  await bootstrap(db)
  assert.deepEqual(await state(), before)
  assert.equal((await readState(db, "sample")).events, 7)
})
