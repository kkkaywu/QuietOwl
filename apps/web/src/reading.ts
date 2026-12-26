import { useLayoutEffect, useRef, useState } from "react"
import type { Preview, State } from "@quietowl/application"
import { entityKinds, type Entity, type Goal } from "@quietowl/ontology"
import { views, readingHint, type Assessment, type Route, type View } from "@quietowl/attention"

export type ReadingTarget = { id: string; name: string } & (
  { subject: Entity; goal?: never } | { goal: Goal; subject?: never; redundant: boolean }
)

export const defaultFollowName = (name: string) => ("关注" + name).slice(0, 60)

// Use the same label at the point of selection and in the open tab. Names
// are for display only. Even namesakes with a shared ID suffix keep unique labels.
export function entityLabels(state: State) {
  const counts = new Map<string, number>()
  for (const { name } of state.entities) counts.set(name, (counts.get(name) ?? 0) + 1)
  const handles = new Map(state.xProfiles.map((p) => [p.entityId, p.handle]))
  const labels = new Map<string, string>()
  const used = new Set<string>()
  for (const { id, name, kind } of state.entities) {
    let label = name
    if (counts.get(name)! > 1) {
      const handle = handles.get(id)
      label += " · " + (handle ? "@" + handle : entityKinds[kind] + " " + id.slice(-5))
      if (used.has(label) || counts.has(label)) label = name + " · " + id
    }
    used.add(label)
    labels.set(id, label)
  }
  return labels
}

// Personal follows are a view of explicit bindings. Never infer them from
// search results, source channels, name mentions or an object's popularity.
export function readingTargets(state: State, labels: ReadonlyMap<string, string>): ReadingTarget[] {
  const active = state.goals.filter((goal) => goal.active)
  const subjects = new Map(state.entities.map((e) => [e.id, e]))
  const targets: ReadingTarget[] = active.map((goal) => {
    const binding = goal.bindings[0]
    const subject = binding && subjects.get(binding.entityId)
    // Hide a redundant shortcut, never the actual goal or its assessments.
    const redundant =
      state.space === "personal" &&
      goal.bindings.length === 1 &&
      binding?.role === "follows" &&
      !binding.scope &&
      !goal.considerations.length &&
      !!subject &&
      goal.name === defaultFollowName(subject.name)
    return { id: goal.id, name: goal.name, goal, redundant }
  })
  if (state.space === "sample") return targets
  const following = new Map<string, Entity>()
  for (const goal of active) {
    for (const binding of goal.bindings) {
      if (binding.role !== "follows") continue
      const subject = subjects.get(binding.entityId)
      if (subject) following.set(subject.id, subject)
    }
  }
  for (const subject of following.values()) {
    const name = labels.get(subject.id)!
    // Stored goal IDs cannot contain a colon. Tabs for two namesakes stay separate.
    targets.push({ id: "follow:" + subject.id, name, subject })
  }
  return targets
}

export function includesSubject(target: ReadingTarget | undefined, id: string) {
  if (!target) return true
  if (target.subject) return target.subject.id === id
  return target.goal.bindings.some((b) => b.entityId === id)
}

export type PortraitPage = "home" | "views" | "ties" | "proof"
export type ProfileSelection = {
  page: PortraitPage
  topic?: string
  extra?: boolean
  evidence?: { ids: string[]; from: Exclude<PortraitPage, "proof"> }
}
export type ProfileTab = { kind: "profile"; entityId: string; selection: ProfileSelection }
export type SourceTab = { kind: "sources"; entityId: string }
export type MessageTab = {
  kind: "message"
  rowId: string
  article?: { key: string; tab: "reason" | "evidence"; perspective: string }
}
export type DetailTab = ProfileTab | SourceTab | MessageTab
export type Dock = { tabs: DetailTab[]; active: string; collapsed: boolean }
export type Reading = {
  layout: "timeline" | "split"
  search: string
  filter: "all" | "unreviewed" | Route
  dock?: Dock
  width?: number
  peek?: { watchId: string; at: number; result?: Preview }
}
export type ReadingRoom = {
  value: Reading
  update: (changes: Partial<Reading> | ((current: Reading) => Partial<Reading>)) => void
  scroll: Map<string, number>
}
export const archived = (a: Assessment) => a.route === "archive" || a.route === "later"
export const rowKey = (row: View, archive: boolean) =>
  archive ? row.event.id + ":" + row.primary.goalId : row.event.id

function initial(archive: boolean): Reading {
  return { layout: archive ? "split" : "timeline", search: "", filter: "all" }
}
const roomKey = (archive: boolean, id: string) => (archive ? "archive:" : "briefs:") + id

// Rooms retain UI state in this tab, never a copy of the workspace. The one
// optional, read-only preview per room stays in memory and never enters a brief.
export function useReadings() {
  const [rooms, setRooms] = useState(new Map<string, Reading>())
  const [open, setOpen] = useState<string[]>([])
  const positions = useRef(new Map<string, Map<string, number>>())

  function room(archive: boolean, id = ""): ReadingRoom {
    const key = roomKey(archive, id)
    let scroll = positions.current.get(key)
    if (!scroll) {
      scroll = new Map()
      positions.current.set(key, scroll)
    }
    return {
      value: rooms.get(key) ?? initial(archive),
      scroll,
      update(changes) {
        // A slow preview may finish after its tab was closed or reopened.
        if (positions.current.get(key) !== scroll) return
        setRooms((old) => {
          const existing = old.get(key) ?? initial(archive)
          const patch = typeof changes === "function" ? changes(existing) : changes
          if (patch.peek?.result && existing.peek?.at !== patch.peek.at) return old
          return new Map(old).set(key, { ...existing, ...patch })
        })
      },
    }
  }

  function visit(id: string) {
    if (id) setOpen((ids) => (ids.includes(id) ? ids : [...ids, id]))
  }
  function close(id: string) {
    const key = roomKey(false, id)
    setOpen((ids) => ids.filter((v) => v !== id))
    setRooms((old) => {
      const next = new Map(old)
      next.delete(key)
      return next
    })
    positions.current.delete(key)
  }
  return { open, visit, close, room }
}

// Read scrollTop before the old pane leaves the DOM, not on every scroll event.
export function useReadingScroll(room: ReadingRoom, pane: string, deferred = false) {
  const ref = useRef<HTMLDivElement>(null)
  const { scroll } = room
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const top = scroll.get(pane) ?? 0
    node.scrollTop = top
    // Earlier revisions can arrive after the first paint. The browser initially
    // clamps scrollTop to the height of the current version. Stop on user input.
    let cancel: (() => void) | undefined
    if (deferred && node.scrollTop + 1 < top) {
      const events = new AbortController()
      const observer = new MutationObserver(() => {
        node.scrollTop = top
        if (node.scrollTop + 1 >= top) cancel?.()
      })
      cancel = () => {
        observer.disconnect()
        events.abort()
        cancel = undefined
      }
      for (const type of ["pointerdown", "wheel", "keydown"]) {
        node.addEventListener(type, cancel, { passive: true, signal: events.signal })
      }
      observer.observe(node, { subtree: true, childList: true })
    }
    return () => {
      if (node.clientHeight && !cancel) scroll.set(pane, node.scrollTop)
      cancel?.()
    }
  }, [scroll, pane, deferred])
  return ref
}

const clean = (s: string) => s.trim().toLocaleLowerCase()
export function feedFor(
  state: State,
  target: ReadingTarget | undefined,
  archive: boolean,
  reading: Reading,
) {
  const goalId = target?.goal?.id
  const { search, filter } = reading
  const query = clean(search)
  const visible = views(state.briefs, goalId).flatMap((row) => {
    if (target?.subject && row.entity.id !== target.subject.id) return []
    if (!archive) return archived(row.primary) ? [] : [row]
    return row.assessments
      .filter((a) => archived(a) && (!goalId || a.goalId === goalId))
      .map((primary) => ({ ...row, primary }))
  })
  const all = visible.filter(
    (b) =>
      !query ||
      clean(
        [b.entity.name, b.event.source, b.event.title, b.event.summary, b.primary.goalName].join(" "),
      ).includes(query),
  )
  const filtered = (key: Reading["filter"]) => {
    if (key === "all") return all
    if (key !== "unreviewed") return all.filter((row) => row.primary.route === key)
    return all.flatMap((row) => {
      const primary = readingHint(row.event, row.primary)
        ? row.primary
        : row.assessments.find((a) => (!goalId || goalId === a.goalId) && !!readingHint(row.event, a))
      return primary ? [{ ...row, primary }] : []
    })
  }
  const matches = filtered(filter)
  return { visible, filtered, matches, query }
}
export type Feed = ReturnType<typeof feedFor>
