import type { Settings } from "@quietowl/ontology"

export function nextDigest(now: Date, settings: Settings) {
  const next = new Date(now)
  next.setHours(settings.digestHour, 0, 0, 0)
  if (next <= now) next.setDate(next.getDate() + 1)
  return next
}

// Count local working windows rather than treating nights and weekends as free capacity.
export function capacity(start: Date, finish: Date, settings: Settings) {
  const day = new Date(start)
  day.setHours(0, 0, 0, 0)
  let ms = 0
  while (day < finish) {
    if (!settings.weekdaysOnly || (day.getDay() !== 0 && day.getDay() !== 6)) {
      const from = new Date(day),
        to = new Date(day)
      from.setHours(settings.workStart)
      to.setHours(settings.workEnd)
      ms += Math.max(0, Math.min(+finish, +to) - Math.max(+start, +from))
    }
    day.setDate(day.getDate() + 1)
  }
  return ms / 3600000
}

export type Timing =
  | { phase: "open" | "expired" | "estimate" | "digest" | "act"; nowHours: null; laterHours: null }
  | { phase: "digest" | "act" | "backup"; nowHours: number; laterHours: number }

export function timing(now: Date, deadline: string | null, hours: number, settings: Settings): Timing {
  const next = nextDigest(now, settings)
  if (!deadline) return { phase: hours ? "estimate" : "open", nowHours: null, laterHours: null }
  const due = new Date(deadline)
  if (due <= now) return { phase: "expired", nowHours: null, laterHours: null }
  if (!hours) return { phase: due <= next ? "act" : "digest", nowHours: null, laterHours: null }
  const nowHours = capacity(now, due, settings),
    laterHours = capacity(next, due, settings)
  return {
    phase: nowHours < hours ? "backup" : laterHours < hours ? "act" : "digest",
    nowHours,
    laterHours,
  }
}
