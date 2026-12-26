import { z } from "zod"
import { providerIds, accountPattern, repositoryPattern, catalog } from "./catalog.ts"
import { xHandle, isXReference, type XProgress } from "./x.ts"
export * from "./catalog.ts"
export * from "./x.ts"
export type * from "./research.ts"

export const querySchema = z
  .object({
    provider: z.enum(providerIds),
    target: z
      .string()
      .trim()
      .min(1)
      .max(1024)
      .refine((t) => !t.includes("\0")),
  })
  .strict()
  .superRefine(({ provider, target }, ctx) => {
    if (catalog[provider].input === "keyword" && (target.includes("://") || /[\r\n]/.test(target)))
      ctx.addIssue({ code: "custom", message: "请使用检索词。公开网址可以在网页正文或 RSS 中单独读取。" })
    if (provider === "releases" && !repositoryPattern.test(target))
      ctx.addIssue({ code: "custom", message: "请使用 owner/repo 格式" })
    if (provider === "activity" && !accountPattern.test(target))
      ctx.addIssue({ code: "custom", message: "请填写有效的 GitHub 用户名" })
    if (catalog[provider].input === "xAccount" && xHandle(target) !== target)
      ctx.addIssue({ code: "custom", message: "请使用规范的 X 用户名" })
    if (provider === "page" || provider === "feed") {
      if (isXReference(target)) {
        ctx.addIssue({
          code: "custom",
          message: "请用「添加 X 账号」核对主页。订阅需要真正的 RSS 或 Atom 地址。",
        })
        return
      }
      try {
        const u = new URL(target)
        if (
          u.protocol !== "https:" ||
          u.port ||
          u.username ||
          u.password ||
          u.hash ||
          /\s/.test(target) ||
          Array.from(u.searchParams.keys()).some((k) =>
            /^(access[_-]?token|token|auth|key|api[_-]?key|password|secret|signature|x-amz-signature)$/i.test(
              k,
            ),
          )
        )
          throw Error()
      } catch {
        ctx.addIssue({ code: "custom", message: "需要不带凭据和片段的公开 HTTPS 地址" })
      }
    }
  })
export type Query = z.infer<typeof querySchema>
// A document is the plain text actually supplied by the source. An RSS
// description or an Atom summary does not imply access to the linked article.
export type SourceDocument = { title: string; body: string; summary: string }
export const feedLimit = 64
export const excerptLimit = 12000

// Keep DB JSON valid even when a display limit would split a surrogate pair.
export function clipText(value: string, limit: number) {
  if (value.length <= limit) return value
  const last = value.charCodeAt(limit - 1)
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit)
}

export type Observation = {
  key: string
  title: string
  text: string
  url: string
  source: string
  published: string | null
  related?: Query[]
  alias?: string
  // Reader-only fields. Full material never travels in the preview DTO.
  document?: SourceDocument
  previousExcerpt?: string
  // Stored captures use a reference instead of repeating long documents.
  documentId?: string
  legacyFingerprint?: string
}
export type Snapshot = {
  items: Observation[]
  coverage: string
  window?: { received: number; processed: number }
  xProgress?: XProgress
  accountName?: string
}
export type Reader = (query: Query, progress?: XProgress) => Promise<Snapshot>
export type Capture = {
  id: string
  observedAt: string
  query: Query
  trigger: "query" | "monitor"
  sourceId: string | null
} & ({ status: "ok"; snapshot: Snapshot } | { status: "error"; error: string })
export type Watch = {
  id: string
  entityId: string
  query: Query
  everyMinutes: number
  active: boolean
  nextAt: string
  lastAt: string | null
  lastError: string | null
  lastCount: number | null
  // Monitor revisions only. A failed read or an initial preview has no change count.
  lastChangedCount: number | null
  lastChangeAt: string | null
  cursor: string | null
  window?: Snapshot["window"]
}
