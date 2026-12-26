import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import { ArrowLeft, ContactRound, FileText, SlidersHorizontal, X } from "lucide-react"
import type { Controller } from "./ui.tsx"
import type { ReadingRoom, ReadingTarget } from "./reading.ts"
import type { Panel } from "./panel.ts"
import { Article } from "./Inbox.tsx"
import { Portrait } from "./Portrait.tsx"
import { FollowSettings } from "./FollowSettings.tsx"

const tabs = {
  profile: { label: "画像", icon: ContactRound },
  message: { label: "消息", icon: FileText },
  sources: { label: "关注设置", icon: SlidersHorizontal },
}
function RailTabs({ panel, wide }: { panel: Panel; wide: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const active = panel.current!.id
  useLayoutEffect(() => {
    ref.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [active, panel.tabs.length])
  function keydown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const items = panel.tabs
    const next =
      e.key === "ArrowRight"
        ? (index + 1) % items.length
        : e.key === "ArrowLeft"
          ? (index + items.length - 1) % items.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? items.length - 1
              : -1
    if (next >= 0) {
      e.preventDefault()
      panel.select(items[next]!.id)
      ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
    } else if (e.key === "Delete") {
      e.preventDefault()
      panel.close(active)
      ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index + 1]?.focus()
      if (index === items.length - 1)
        ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index - 1]?.focus()
    }
  }
  return (
    <div className="railHeader">
      {!wide && (
        <button className="icon railBack" aria-label="返回列表" onClick={panel.toggle}>
          <ArrowLeft />
        </button>
      )}
      <div className="railTabList" role="tablist" aria-label="右栏标签" ref={ref}>
        {panel.tabs.map(({ id, name, tab }, i) => {
          const item = tabs[tab.kind]
          const Icon = item.icon
          const label = item.label + " · " + name
          return (
            <div className="railTab" key={id} data-active={id === active} role="presentation">
              <button
                role="tab"
                className="railTabName"
                id={"detail-" + id}
                title={label}
                aria-label={label}
                aria-controls={active === id ? "detail-content" : undefined}
                aria-selected={active === id}
                tabIndex={id === active ? 0 : -1}
                onClick={() => panel.select(id)}
                onKeyDown={(e) => keydown(e, i)}
              >
                <Icon />
                <span className="clip">{tab.kind === "sources" ? "管理关注 · " + name : name}</span>
              </button>
              <button
                className="railTabClose"
                title="关闭此标签"
                aria-label={"关闭右栏标签 " + label}
                onClick={() => panel.close(id)}
              >
                <X />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

type InspectorProps = {
  app: Controller
  panel: Panel
  room: ReadingRoom
  wide: boolean
  target?: ReadingTarget
  archive: boolean
}

export function Inspector({ app, panel, room, wide, target, archive }: InspectorProps) {
  const { tab, id } = panel.current!
  const row = panel.row
  const aside = useRef<HTMLElement>(null)
  const [drag, resize] = useState<number>()
  const width = drag ?? room.value.width ?? (room.value.layout === "split" ? 55 : 43)
  const clamp = (p: number) => Math.min(65, Math.max(30, Math.round(p)))
  useEffect(() => {
    function escape(e: globalThis.KeyboardEvent) {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        document.querySelector('dialog[open], [role="dialog"], [role="menu"], [role="listbox"]') ||
        (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]"))
      )
        return
      e.preventDefault()
      panel.toggle()
    }
    document.addEventListener("keydown", escape)
    return () => document.removeEventListener("keydown", escape)
  }, [panel])
  useLayoutEffect(() => {
    if (!wide)
      aside.current
        ?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
        ?.focus({ preventScroll: true })
  }, [wide, id])
  return (
    <aside
      ref={aside}
      aria-label="详情侧栏"
      className="inspector"
      style={wide ? { width: width + "%" } : undefined}
    >
      {wide && (
        <div
          className="railResize"
          role="separator"
          aria-label="调整右栏宽度"
          tabIndex={0}
          aria-orientation="vertical"
          aria-valuemin={30}
          aria-valuemax={65}
          aria-valuenow={width}
          aria-valuetext={width + "%"}
          title="拖动调整宽度，双击还原"
          onPointerDown={(e) => {
            if (e.button === 0) {
              e.currentTarget.setPointerCapture(e.pointerId)
              resize(width)
            }
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const area = aside.current!.parentElement!.getBoundingClientRect()
            resize(clamp(((area.right - e.clientX) / area.width) * 100))
          }}
          onPointerUp={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId)
              room.update({ width })
              resize(undefined)
            }
          }}
          onPointerCancel={() => resize(undefined)}
          onDoubleClick={() => room.update({ width: undefined })}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault()
              room.update({ width: clamp(width + (e.key === "ArrowLeft" ? 3 : -3)) })
            } else if (e.key === "Home") room.update({ width: undefined })
          }}
        />
      )}
      <RailTabs panel={panel} wide={wide} />
      <div role="tabpanel" id="detail-content" aria-labelledby={"detail-" + id} className="detailContent">
        {tab.kind === "message" && row && (
          <section className="reading" aria-label="动态详情">
            <Article
              key={[id, row.event.revision, row.primary.goalId].join(":")}
              row={row}
              tab={tab}
              app={app}
              room={room}
              edit={panel.edit}
              back={() => panel.close(id)}
            />
          </section>
        )}
        {tab.kind === "profile" && (
          <Portrait
            key={id}
            tab={tab}
            app={app}
            room={room}
            target={target}
            archive={archive}
            edit={panel.edit}
            open={panel.open}
          />
        )}
        {tab.kind === "sources" && <FollowSettings key={id} app={app} id={tab.entityId} room={room} />}
      </div>
    </aside>
  )
}
