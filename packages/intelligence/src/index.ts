import type { Binding, Change, Entity, Goal } from "@quietowl/ontology"
export { createAssistant, parseInterest, defaultObjective, type Vectorize } from "./discovery.ts"

export type Level = 0 | 1 | 2 | 3
export type Impact = {
  applicability: "yes" | "unknown" | "no"
  level: Level
  consequence: string
  reason: string
  path: string[]
  requiresVerification: boolean
}

const normalize = (s: string) => s.normalize("NFKC").trim().toLocaleLowerCase()

export function assessImpact(goal: Goal, binding: Binding, subject: Entity, event: Change): Impact {
  if (event.entityId !== binding.entityId || subject.id !== binding.entityId) throw Error("无效的关联路径")
  const wanted = normalize(binding.scope)
  const affected = normalize(event.scope)
  const path = [goal.name, subject.name, ...(wanted ? [binding.scope] : [])]
  const dependent = binding.role === "depends"
  const applies = !wanted || affected === "*" || affected === wanted
  const unknown = !!wanted && !affected
  if (!applies && !unknown) {
    return {
      applicability: "no",
      level: 3,
      reason: "目标范围为 " + binding.scope + "，本次仅涉及 " + event.scope + "。",
      consequence: "没有匹配的直接影响",
      path,
      requiresVerification: false,
    }
  }
  let level: Level = 2,
    consequence = "为当前关注的问题补充一条新信息。"
  if (dependent && event.kind === "sunset") {
    level = 0
    consequence = "依赖可能中断。需要确认迁移或备用方案。"
  } else if (event.kind === "opportunity" && binding.role === "evaluates") {
    level = 1
    consequence = "可能影响候选方案，需在机会结束前核对参与条件。"
  } else if (dependent && event.kind === "price") {
    level = 1
    consequence = "费用或授权条件可能变化，建议核对实际使用方案。"
  } else if (binding.role === "tests" && ["finding", "position", "sunset", "price"].includes(event.kind)) {
    level = 1
    consequence = "出现与假设有关的新材料，建议对照原有依据。"
  } else if (binding.role === "evaluates" && event.kind !== "update") {
    level = 1
    consequence = "可能改变当前选型，值得重新比较。"
  } else if (event.kind === "update" && !dependent) {
    level = 3
    consequence = "目前只发现对象关联，缺少明确的决策影响。"
  }
  const reason = unknown
    ? "目标限于 " + binding.scope + "，材料没有说明适用范围。"
    : (wanted
        ? affected === "*"
          ? "适用于全部范围，包含 " + binding.scope
          : "适用范围匹配 " + binding.scope
        : "目标关注 " + subject.name) + "。"
  return {
    applicability: unknown ? "unknown" : "yes",
    level,
    consequence,
    reason,
    path,
    requiresVerification:
      unknown || event.certainty === "uncertain" || (level <= 1 && event.certainty !== "confirmed"),
  }
}

// Connector labels help triage. They never prove attribution, applicability or effective dates.
export function suggestKind(title: string): Change["kind"] {
  if (
    /停用|停服|下线|取消支持|停止维护|停止服务|sunset|deprecat|end of (life|support)|shut(?:ting)? down/i.test(
      title,
    )
  )
    return "sunset"
  if (/价格|调价|涨价|降价|授权|许可证|pricing|license change/i.test(title)) return "price"
  if (/发布|版本|release[sd]?\b|launch/i.test(title)) return "release"
  if (/研究|论文|报告|study|research|paper/i.test(title)) return "finding"
  if (/报名|征集|截止|call for (papers|proposals)/i.test(title)) return "opportunity"
  return "update"
}
