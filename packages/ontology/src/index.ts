import { z } from "zod"
import { canonicalLanguage } from "./language.ts"
export { canonicalLanguage, readingTarget } from "./language.ts"

export const spaceSchema = z.enum(["sample", "personal"])
export type Space = z.infer<typeof spaceSchema>
export const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
export const dateSchema = z.iso.datetime({ offset: true }).refine((value) => {
  const year = new Date(value).getUTCFullYear()
  return year >= 1999 && year <= 2101
}, "请检查日期范围")
export const cleanText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => !v.includes("\0"))
export const required = (max: number) => cleanText(max).refine((v) => v.length > 0, "请填写内容")

export const entityKinds = {
  product: "产品",
  project: "项目",
  topic: "领域",
  person: "人物",
  organization: "组织",
  channel: "信息渠道",
} as const
export const roles = { depends: "依赖", follows: "关注", evaluates: "评估", tests: "检验假设" } as const
export const changeKinds = {
  sunset: "停用与中断",
  price: "价格与授权",
  release: "产品发布",
  position: "观点变化",
  finding: "研究发现",
  opportunity: "时限机会",
  update: "一般动态",
} as const
export const claims = { confirmed: "已核实", reported: "来源陈述", uncertain: "尚待核实" } as const
export const questions = {
  problem: "待解决的问题",
  decision: "决策",
  hypothesis: "待验证的假设",
  constraint: "约束",
} as const
export const judgements = {
  supports: "支持",
  challenges: "挑战",
  context: "补充",
  clear: "取消关联",
} as const
function keys<T extends Record<string, string>>(labels: T) {
  return z.enum(Object.keys(labels) as [keyof T & string, ...(keyof T & string)[]])
}

export const entityInput = z.object({ name: required(80), kind: keys(entityKinds) }).strict()
export type EntityInput = z.infer<typeof entityInput>
export type Entity = EntityInput & { id: string }
export const bindingSchema = z
  .object({
    entityId: idSchema,
    role: keys(roles),
    scope: cleanText(80),
    hours: z.number().int().min(0).max(2000),
  })
  .strict()
export type Binding = z.infer<typeof bindingSchema>
export const considerationSchema = z
  .object({ id: idSchema, kind: keys(questions), text: required(260) })
  .strict()
export type Consideration = z.infer<typeof considerationSchema>
export const goalInput = z
  .object({
    name: required(60),
    objective: required(240),
    active: z.boolean(),
    considerations: z
      .array(considerationSchema)
      .max(12)
      .refine((items) => new Set(items.map((c) => c.id)).size === items.length),
    bindings: z
      .array(bindingSchema)
      .min(1)
      .max(32)
      .refine(
        (rows) => new Set(rows.map((b) => b.entityId)).size === rows.length,
        "同一目标下请勿重复绑定对象",
      ),
  })
  .strict()
export type GoalInput = z.infer<typeof goalInput>
export type Goal = GoalInput & { id: string; version: number }

export const changeInput = z
  .object({
    entityId: idSchema,
    title: required(220),
    summary: required(4000),
    kind: keys(changeKinds),
    scope: cleanText(80),
    deadline: dateSchema.nullable(),
    certainty: keys(claims),
    source: required(160),
    url: z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(2000)]),
    excerpt: cleanText(12000),
  })
  .strict()
export type ChangeInput = z.infer<typeof changeInput>
// Only the ingestion path can attach a source. A user's correction creates
// its own revision, never overwriting the supporting material.
export type EvidenceDelta = {
  field: "title" | "body" | "summary"
  offset: number
  before: string
  after: string
}
export type Evidence = {
  documentId: string
  itemIndex: number
  form: "body" | "post" | "summary" | "headline" | "description"
  length: number
  hasSummary: boolean
  published: string | null
  namesScanned?: number
  delta?: EvidenceDelta
  previousDocumentId?: string
  followsManual?: boolean
}
export type Change = ChangeInput & {
  id: string
  revision: number
  observedAt: string
  captureId: string | null
  evidence?: Evidence
}

export const judgementInput = z
  .object({
    goalId: idSchema,
    goalVersion: z.number().int().positive(),
    considerationId: idSchema,
    eventId: idSchema,
    revision: z.number().int().positive(),
    effect: keys(judgements),
  })
  .strict()
export type Judgement = z.infer<typeof judgementInput> & { consideration: Consideration; at: string }

export const feedbackActions = {
  known: "我知道了",
  later: "稍后提醒",
  resolved: "已处理",
  unrelated: "与我无关",
  less: "没那么重要",
  more: "提高优先级",
  reset: "撤销反馈",
} as const
export const feedbackSchema = z
  .object({
    goalId: idSchema,
    eventId: idSchema,
    revision: z.number().int().positive(),
    action: keys(feedbackActions),
  })
  .strict()
export type FeedbackInput = z.infer<typeof feedbackSchema>
export type Feedback = FeedbackInput & {
  stage: string
  at: string
  until: string | null
  decision?: {
    goalVersion: number
    goalName: string
    level: string
    route: string
    reason: string
    explanation: string
    nowHours: number | null
    laterHours: number | null
    requiredHours: number
  }
}
export const settingsSchema = z
  .object({
    readingLanguage: z
      .string()
      .max(32)
      .transform((value) => (value === "auto" || value === "original" ? value : canonicalLanguage(value)))
      .refine((tag): tag is string => !!tag, "请使用有效的语言代码，例如 en、zh-Hans 或 pt-BR")
      .transform((tag) => tag!)
      .default("auto"),
    digestHour: z.number().int().min(0).max(23),
    quiet: z.boolean(),
    workStart: z.number().int().min(0).max(23),
    workEnd: z.number().int().min(1).max(24),
    weekdaysOnly: z.boolean(),
    interruptions: z.boolean(),
  })
  .strict()
  .refine((s) => s.workEnd > s.workStart, "结束时间需晚于开始时间")
export type Settings = z.infer<typeof settingsSchema>
export const defaults: Settings = {
  readingLanguage: "auto",
  digestHour: 14,
  quiet: false,
  workStart: 9,
  workEnd: 18,
  weekdaysOnly: true,
  interruptions: false,
}
