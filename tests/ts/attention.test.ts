import test from "node:test"
import assert from "node:assert/strict"
import { assess, buildBriefs, capacity, timing, views, readingHint } from "@quietowl/attention"
import { defaults, type Change, type Entity, type Binding, type Goal } from "@quietowl/ontology"

const entity: Entity = { id: "api", name: "External API", kind: "product" }
const binding: Binding = { entityId: entity.id, role: "depends", scope: "v1", hours: 10 }
const goal: Goal = {
  id: "owner",
  version: 1,
  name: "上线",
  active: true,
  objective: "服务不中断",
  bindings: [binding],
  considerations: [],
}
const now = new Date(2026, 5, 29, 10)
const settings = { ...defaults, interruptions: true }
const event: Change = {
  id: "notice",
  entityId: entity.id,
  revision: 1,
  title: "停止服务",
  kind: "sunset",
  scope: "v1",
  summary: "v1 停用",
  excerpt: "",
  url: "",
  source: "官方",
  certainty: "confirmed",
  observedAt: now.toISOString(),
  deadline: new Date(2026, 5, 30, 13).toISOString(),
  captureId: null,
}
const reading = (
  change: Partial<Change> = {},
  b: Partial<Binding> = {},
  personal: Partial<typeof settings> = {},
) =>
  assess(
    goal,
    entity,
    { ...binding, ...b },
    { ...event, ...change },
    { settings: { ...settings, ...personal }, now },
    null,
  )

test("limited title classification and subsequent edits stay discoverable without creating new alert routes", () => {
  const low: Change = {
    ...event,
    title: "An update",
    kind: "update",
    summary: "They will withdraw the release.",
    excerpt: "They will withdraw the release.",
    scope: "",
    deadline: null,
    captureId: "capture",
    certainty: "reported",
    evidence: {
      documentId: "v1",
      form: "body",
      length: 36,
      published: null,
      hasSummary: false,
      itemIndex: 0,
    },
  }
  const follow = { ...binding, role: "follows" as const, scope: "" }
  const first = reading(low, follow)
  assert.equal(first.route, "silent")
  assert.equal(readingHint(low, first), "仅按标题初判")
  const typo = { ...low, revision: 2, summary: "They will withdraw the release!" }
  const next = reading(typo, follow)
  assert.equal(next.level, first.level)
  assert.equal(next.route, first.route)
  assert.equal(readingHint(typo, next), "来源有修订，待核读")
  assert.equal(readingHint(typo, { ...next, route: "archive" }), null)
  const corrected: Change = { ...typo, title: "Release announcement", kind: "release" }
  assert.equal(reading(corrected, { role: "evaluates", scope: "" }).route, "check")
  assert.equal(readingHint({ ...corrected, certainty: "confirmed" }, next), null)
  assert.equal(
    readingHint({ ...low, evidence: { ...low.evidence!, form: "headline" } }, first),
    "仅收到标题",
  )
})

test("one event retains three perspectives with a single recommendation", () => {
  const briefs = buildBriefs(
    {
      events: [event],
      feedback: [],
      entities: [entity],
      goals: [
        goal,
        { ...goal, id: "lab", bindings: [{ ...binding, scope: "v2" }] },
        { ...goal, id: "research", bindings: [{ ...binding, role: "follows", scope: "", hours: 0 }] },
        { ...goal, id: "off", active: false },
      ],
    },
    { settings, now },
  )
  assert.equal(briefs.length, 1)
  assert.equal(views(briefs).length, 1)
  assert.equal(views(briefs)[0]?.primary.route, "now")
  assert.equal(views(briefs, "lab")[0]?.primary.applicability, "no")
  assert.equal(views(briefs, "research")[0]?.primary.route, "digest")
  assert.equal(views(briefs, "off").length, 0)
})

test("a claim can be potentially critical without being confirmed or applicable", () => {
  assert.equal(reading({ scope: "" }).route, "check")
  assert.equal(reading({ scope: "" }).applicability, "unknown")
  assert.equal(reading({ scope: "*" }).applicability, "yes")
  assert.equal(reading({ scope: "V1" }).route, "now")
  assert.equal(reading({ scope: "v10" }).applicability, "no")
  assert.equal(reading({ certainty: "reported" }).level, 0)
  assert.equal(reading({ certainty: "reported" }).route, "check")
  assert.equal(reading({ deadline: null }).route, "check")
  assert.equal(reading({ deadline: now.toISOString() }).route, "check")
  assert.equal(reading({}, {}, { quiet: true }).route, "silent")
  assert.equal(reading({}, {}, { interruptions: false }).route, "silent")
})

test("time to act excludes the weekend, preserves the exact start boundary, and distinguishes contingency", () => {
  assert.equal(capacity(new Date(2026, 5, 26, 16), new Date(2026, 5, 29, 10), settings), 3)
  assert.deepEqual(reading().timing, { phase: "act", nowHours: 12, laterHours: 8 })
  assert.equal(timing(now, new Date(2026, 5, 30, 15).toISOString(), 10, settings).phase, "digest")
  assert.equal(reading({ deadline: new Date(2026, 5, 30, 10).toISOString() }).timing.phase, "backup")
})

test("explicitly known applies to a phase and version, including the transition without new evidence", () => {
  const current = reading()
  const feedback = {
    eventId: event.id,
    revision: 1,
    goalId: goal.id,
    action: "known" as const,
    at: now.toISOString(),
    until: null,
    stage: current.stage,
  }
  const check = (at: Date, revision = 1) =>
    assess(goal, entity, binding, { ...event, revision }, { settings, now: at }, feedback)
  assert.equal(check(now).route, "archive")
  assert.equal(check(now, 2).route, "now")
  assert.equal(check(new Date(2026, 5, 29, 13)).route, "now")
})

test("feedback cannot verify a source or silently transfer to a new goal version", () => {
  const feedback = {
    eventId: event.id,
    revision: event.revision,
    goalId: goal.id,
    action: "more" as const,
    at: now.toISOString(),
    until: null,
    stage: "act",
    decision: {
      goalVersion: goal.version,
      goalName: goal.name,
      level: "值得了解",
      route: "简报",
      reason: "关注",
      explanation: "说明",
      nowHours: null,
      laterHours: null,
      requiredHours: 0,
    },
  }
  const raised = assess(
    goal,
    entity,
    { ...binding, role: "follows" },
    { ...event, certainty: "reported" },
    { settings, now },
    feedback,
  )
  assert.equal(raised.level, 1)
  assert.equal(raised.route, "check")
  const resolved = { ...feedback, action: "resolved" as const }
  assert.equal(assess(goal, entity, binding, event, { settings, now }, resolved).route, "archive")
  assert.equal(
    assess({ ...goal, version: 2 }, entity, binding, event, { settings, now }, resolved).route,
    "now",
  )
})
