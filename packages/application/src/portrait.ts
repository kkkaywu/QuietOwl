import { z } from "zod"
import { idSchema, required } from "@quietowl/ontology"

const references = z.array(idSchema).min(1).max(32)
const statement = z.object({ text: required(800), refs: references })
const source = z.object({
  id: idSchema,
  date: z.iso.date(),
  type: required(60),
  publisher: required(120),
  title: required(240),
  location: required(240),
  summary: required(2000),
  url: z
    .url({ protocol: /^https$/ })
    .max(2000)
    .refine((s) => {
      try {
        const u = new URL(s)
        return !u.username && !u.password
      } catch {
        return false
      }
    }),
})
const point = z.object({ ref: idSchema, title: required(160), text: required(800) })
const topic = z.object({
  name: required(40),
  title: required(160),
  summary: required(800),
  limit: required(400),
  points: z.array(point).min(1).max(32),
})

// A reading aid for an existing person. Notes never participate in ingestion or scoring.
export const portraitNotes = z
  .object({
    entityId: idSchema,
    account: z
      .string()
      .regex(/^[a-z0-9_]{1,15}$/)
      .optional(),
    sources: z.array(source).min(1).max(32),
    intro: statement,
    topics: z.array(topic).max(12),
    relationships: z.array(statement.extend({ name: required(100), role: required(80) })).max(24),
    limit: required(400),
  })
  .refine((data) => {
    const ids = new Set(data.sources.map((s) => s.id))
    const referenced = [
      ...data.intro.refs,
      ...data.topics.flatMap((t) => t.points.map((p) => p.ref)),
      ...data.relationships.flatMap((r) => r.refs),
    ]
    return (
      ids.size === data.sources.length &&
      referenced.every((r) => ids.has(r)) &&
      new Set(data.topics.map((t) => t.name)).size === data.topics.length
    )
  })
export type PortraitNotes = z.infer<typeof portraitNotes>
