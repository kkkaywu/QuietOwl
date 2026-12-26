import { z } from "zod"

export const chatInput = z
  .object({
    conversation: z.uuid(),
    agent: z.enum(["Pi", "Codex", "Claude"]),
    configRevision: z.uuid().optional(),
    scope: z.array(z.string().regex(/^(entity|goal|event):[\w-]{1,80}$/)).max(12),
    question: z.string().trim().min(1).max(8000),
    consent: z.literal(true),
  })
  .strict()
type ChatInput = z.infer<typeof chatInput>
export type Reference = { id: string; revision: number; title: string }
export type Turn = Omit<ChatInput, "consent" | "configRevision"> & {
  model?: string
  answer: string
  references: Reference[]
  actions: string[]
  error?: string
}
export type Thread = Pick<Turn, "agent" | "conversation" | "question" | "scope">
export type Update =
  { text: string } | { action: string } | { reference: Reference } | { done: true; error?: string }

export type ModelSettings = {
  revision: string
  active: string | null
  providers: {
    id: string
    name: string
    endpoint: string
    models: string[]
    model: string
    saved: boolean
    local: boolean
  }[]
}
