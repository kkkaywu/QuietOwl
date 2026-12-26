import type { Binding, Change, Entity, Feedback, Goal, Settings, Judgement } from "@quietowl/ontology"
import { assessImpact, type Impact, type Level } from "@quietowl/intelligence"
import { timing, type Timing } from "./time.ts"
export { timing, capacity, nextDigest } from "./time.ts"

export const levels = ["关键", "重要", "值得了解", "背景"] as const
export const routes = {
  now: "优先提醒",
  check: "待核实",
  digest: "简报",
  silent: "静默",
  later: "已暂缓",
  archive: "已归档",
} as const
export type Route = keyof typeof routes
export type Assessment = Impact & {
  links: (Judgement & { outdated: boolean })[]
  goalId: string
  goalName: string
  goalVersion: number
  binding: Binding
  timing: Timing
  stage: string
  route: Route
  explanation: string
  feedback: Feedback | null
}
export type Brief = { event: Change; entity: Entity; assessments: Assessment[] }

// A reading queue is an overlay on existing delivery decisions. This
// signal never changes impact, confirms an assertion or schedules an alert.
export function readingHint(event: Change, assessment: Assessment): string | null {
  if (
    !event.captureId ||
    event.certainty === "confirmed" ||
    assessment.route === "archive" ||
    assessment.route === "later" ||
    assessment.route === "now"
  )
    return null
  if (event.evidence?.delta || event.revision > 1) return "来源有修订，待核读"
  if (assessment.route === "check" || assessment.level < 2 || event.kind !== "update") return null
  if (!event.evidence) return "仅存旧版摘录"
  if (event.evidence.form === "headline") return "仅收到标题"
  if (event.evidence.form === "summary") return "仅收到来源摘要"
  return "仅按标题初判"
}
export type View = Brief & { primary: Assessment }
export interface Preferences {
  settings: Settings
  now: Date
}

type Output = { route: Route; explanation: string }
function route(
  impact: Impact,
  t: Timing,
  stage: string,
  preference: Preferences,
  feedback: Feedback | null,
): Output {
  const { settings, now } = preference
  if (impact.applicability === "no") return { route: "archive", explanation: "范围不符，仅保留原始记录。" }
  if (feedback) {
    switch (feedback.action) {
      case "unrelated":
        return { route: "archive", explanation: "你已把这条变化标记为与当前目标无关。" }
      case "resolved":
        return { route: "archive", explanation: "你已在这个目标下完成处理。" }
      case "known":
        if (feedback.stage === stage)
          return { route: "archive", explanation: "本阶段已知晓。发生实质修订或进入下一阶段时会重新评估。" }
        break
      case "later":
        if (feedback.until && +new Date(feedback.until) > +now)
          return { route: "later", explanation: "按你的选择暂缓至下次简报。" }
    }
  }
  if (t.phase === "expired") return { route: "check", explanation: "计划生效时间已过，需要核实实际结果。" }
  if (impact.requiresVerification)
    return {
      route: "check",
      explanation:
        impact.applicability === "unknown"
          ? "先核实是否适用，暂不判定为受影响。"
          : "目前的证据不足以确认影响，请先核对来源。",
    }
  if (impact.level === 3) return { route: "silent", explanation: "保留供检索，不占用优先提醒。" }
  if (impact.level <= 1 && (t.phase === "act" || t.phase === "backup")) {
    const why =
      t.phase === "backup"
        ? "现有工时已不足，需考虑备用方案。"
        : t.laterHours === null
          ? "下次简报前将到期。"
          : "等到下次简报，剩余工时将不足。"
    if (!settings.interruptions || settings.quiet)
      return {
        route: "silent",
        explanation: why + (settings.quiet ? "免打扰已开启，结束后重新评估。" : "优先提醒已关闭。"),
      }
    return { route: "now", explanation: why }
  }
  if (impact.level === 0 && !["act", "backup", "digest"].includes(t.phase)) {
    return { route: "check", explanation: "关键依赖可能受影响，尚缺明确的行动期限。" }
  }
  return {
    route: "digest",
    explanation:
      t.phase === "digest" && t.nowHours !== null
        ? "下次简报后仍有足够的处理时间。"
        : "值得了解，目前没有必须立刻行动的依据。",
  }
}

export function assess(
  goal: Goal,
  entity: Entity,
  binding: Binding,
  event: Change,
  prefs: Preferences,
  feedback: Feedback | null,
  judgements: Judgement[] = [],
): Assessment {
  const result = assessImpact(goal, binding, entity, event)
  const links = judgements.flatMap((link) => {
    const item = goal.considerations.find((c) => c.id === link.considerationId)
    if (!item || link.goalId !== goal.id || link.eventId !== event.id) return []
    return [
      {
        ...link,
        outdated:
          item.kind !== link.consideration.kind ||
          item.text !== link.consideration.text ||
          link.revision !== event.revision,
      },
    ]
  })
  const needsReview = links.some((l) => l.outdated)
  if (needsReview) {
    result.requiresVerification = true
    result.consequence = "作为判断依据的材料或问题已修改，旧判断需要复核。"
  } else if (links.some((l) => l.effect === "challenges") && result.applicability === "yes") {
    result.level = Math.min(result.level, 1) as Level
    result.consequence = "你将这条材料标为对既有判断的挑战，建议复核相关依据。"
    if (event.certainty !== "confirmed") result.requiresVerification = true
  }
  const clock = timing(prefs.now, event.deadline, binding.hours, prefs.settings)
  const stage = [
    clock.phase,
    binding.role,
    binding.scope,
    binding.hours,
    needsReview ? "review" : "current",
  ].join("/")
  const current =
    feedback &&
    feedback.action !== "reset" &&
    feedback.revision === event.revision &&
    feedback.goalId === goal.id &&
    feedback.eventId === event.id &&
    (!feedback.decision || feedback.decision.goalVersion === goal.version)
      ? feedback
      : null
  const nudge = current?.action === "less" ? 1 : current?.action === "more" ? -1 : 0
  const adjusted: Impact = { ...result, level: Math.min(3, Math.max(0, result.level + nudge)) as Level }
  // A manual priority boost cannot confirm a source's claim.
  if (adjusted.level <= 1 && event.certainty !== "confirmed") adjusted.requiresVerification = true
  const decision = route(adjusted, clock, stage, prefs, current)
  if (needsReview && adjusted.applicability === "no" && !current) {
    decision.route = "check"
    decision.explanation = "新范围已不匹配，请复核先前的判断依据。"
  } else if (needsReview && decision.route === "check") {
    decision.explanation = "旧关联保留在历史中，请查看修订后重新标注。"
  }
  return {
    ...adjusted,
    links,
    goalId: goal.id,
    goalName: goal.name,
    goalVersion: goal.version,
    binding,
    timing: clock,
    stage,
    feedback: current,
    ...decision,
  }
}

export function buildBriefs(
  data: { entities: Entity[]; goals: Goal[]; events: Change[]; feedback: Feedback[]; links?: Judgement[] },
  prefs: Preferences,
): Brief[] {
  const entities = new Map(data.entities.map((e) => [e.id, e]))
  const goalsByEntity = new Map<string, { goal: Goal; binding: Binding }[]>()
  for (const goal of data.goals.filter((g) => g.active)) {
    for (const binding of goal.bindings) {
      const rows = goalsByEntity.get(binding.entityId) ?? []
      rows.push({ goal, binding })
      goalsByEntity.set(binding.entityId, rows)
    }
  }
  const responses = new Map(data.feedback.map((f) => [f.eventId + "#" + f.revision + "#" + f.goalId, f]))
  const indexed = new Map<string, Judgement[]>()
  for (const link of data.links ?? []) {
    const key = link.goalId + "#" + link.eventId
    const rows = indexed.get(key) ?? []
    rows.push(link)
    indexed.set(key, rows)
  }
  return data.events.flatMap((event) => {
    const entity = entities.get(event.entityId)
    if (!entity) return []
    const assessments = (goalsByEntity.get(event.entityId) ?? []).map(({ goal, binding }) =>
      assess(
        goal,
        entity,
        binding,
        event,
        prefs,
        responses.get(event.id + "#" + event.revision + "#" + goal.id) ?? null,
        indexed.get(goal.id + "#" + event.id),
      ),
    )
    return assessments.length ? [{ event, entity, assessments }] : []
  })
}

const priority: Record<Route, number> = { now: 0, check: 1, digest: 2, silent: 3, later: 4, archive: 5 }
function compare(a: Assessment, b: Assessment) {
  if (
    a.route === "now" ||
    b.route === "now" ||
    a.route === "archive" ||
    b.route === "archive" ||
    a.route === "later" ||
    b.route === "later"
  )
    return priority[a.route] - priority[b.route] || a.level - b.level
  return a.level - b.level || priority[a.route] - priority[b.route]
}
export function views(briefs: Brief[], goalId?: string): View[] {
  return briefs
    .flatMap((b) => {
      const matches = goalId ? b.assessments.filter((a) => a.goalId === goalId) : [...b.assessments]
      const primary = matches.sort(compare)[0]
      return primary ? [{ ...b, primary }] : []
    })
    .sort(
      (a, b) =>
        compare(a.primary, b.primary) ||
        (a.event.deadline ?? "9999").localeCompare(b.event.deadline ?? "9999") ||
        b.event.observedAt.localeCompare(a.event.observedAt),
    )
}
