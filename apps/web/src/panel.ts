import { useSyncExternalStore } from "react"
import type { View } from "@quietowl/attention"
import {
  rowKey,
  type DetailTab,
  type Dock,
  type Feed,
  type PortraitPage,
  type ReadingRoom,
  type ReadingTarget,
} from "./reading.ts"

const desktop = () => window.matchMedia("(min-width: 791px)")
function subscribe(listener: () => void) {
  const media = desktop()
  media.addEventListener("change", listener)
  return () => media.removeEventListener("change", listener)
}
export const useDesktop = () => useSyncExternalStore(subscribe, () => desktop().matches)
export const tabId = (tab: DetailTab) =>
  tab.kind + ":" + (tab.kind === "message" ? tab.rowId : tab.entityId)

function profile(id: string, page: PortraitPage = "home"): DetailTab {
  return { kind: "profile", entityId: id, selection: { page } }
}
function message(rowId: string): DetailTab {
  return { kind: "message", rowId }
}
const none: Dock = { tabs: [], active: "", collapsed: true }

function show(dock: Dock, item: DetailTab, replace = false): Dock {
  const active = tabId(item)
  const exists = dock.tabs.some((t) => tabId(t) === active)
  const tabs = exists
    ? dock.tabs.map((t) => (replace && tabId(t) === active ? item : t))
    : [...dock.tabs, item]
  return { active, tabs, collapsed: false }
}

export function focusMessage(room: ReadingRoom, rowId: string) {
  room.update((prev) => ({
    search: "",
    filter: "all",
    dock: show(prev.dock ?? none, message(rowId), true),
  }))
}

function without(dock: Dock, id: string): Dock {
  const i = dock.tabs.findIndex((tab) => tabId(tab) === id)
  if (i < 0) return dock
  const tabs = dock.tabs.filter((tab) => tabId(tab) !== id)
  const next = tabs[i] ?? tabs[i - 1]
  if (!next) return none
  return { ...dock, tabs, active: dock.active === id ? tabId(next) : dock.active }
}

export function panelFor(
  room: ReadingRoom,
  labels: ReadonlyMap<string, string>,
  target: ReadingTarget | undefined,
  feed: Feed,
  archive: boolean,
  wide: boolean,
  reading: boolean,
) {
  const rows = new Map(feed.visible.map((row) => [rowKey(row, archive), row]))
  for (const row of feed.matches) rows.set(rowKey(row, archive), row)
  const first = feed.matches[0]
  const subject = target?.subject
  // Until the reader chooses a tab, split mode previews its first match.
  const initial =
    !wide || !reading
      ? none
      : room.value.layout === "split" && first
        ? show(none, message(rowKey(first, archive)))
        : subject && !archive
          ? show(none, profile(subject.id))
          : none
  let dock = room.value.dock ?? initial
  const tabs = []
  for (const tab of dock.tabs) {
    const name = tab.kind === "message" ? rows.get(tab.rowId)?.event.title : labels.get(tab.entityId)
    const id = tabId(tab)
    if (name) tabs.push({ tab, id, name })
    else dock = without(dock, id)
  }
  const current = dock.collapsed ? undefined : tabs.find((item) => item.id === dock.active)
  const row = current?.tab.kind === "message" ? rows.get(current.tab.rowId) : undefined
  const set = (next: Dock) => room.update({ dock: next })
  function inspect(id: string, page?: PortraitPage | "manage") {
    if (page === "manage") return set(show(dock, { kind: "sources", entityId: id }))
    const existing = dock.tabs.find((t) => t.kind === "profile" && t.entityId === id)
    if (existing?.kind === "profile" && page) {
      set(
        show(dock, { ...existing, selection: { ...existing.selection, page, evidence: undefined } }, true),
      )
    } else set(show(dock, profile(id, page)))
  }
  function close(id: string) {
    room.update((prev) => ({ dock: without(prev.dock ?? dock, id) }))
  }
  return {
    current,
    tabs,
    row,
    inspect,
    close,
    collapsed: dock.collapsed,
    select: (id: string) => set({ ...dock, active: id, collapsed: false }),
    toggle: () => set({ ...dock, collapsed: !dock.collapsed }),
    open: (row: View) => set(show(dock, message(rowKey(row, archive)))),
    edit(tab: DetailTab) {
      const id = tabId(tab)
      room.update((prev) => {
        const data = prev.dock ?? dock
        return { dock: { ...data, tabs: data.tabs.map((t) => (tabId(t) === id ? tab : t)) } }
      })
    },
  }
}
export type Panel = ReturnType<typeof panelFor>
