import { useLayoutEffect, useRef, useState } from "react"
import {
  ArrowRightLeft,
  Check,
  Layers3,
  Building2,
  Boxes,
  Hash,
  PanelTop,
  Radio,
  ChevronsUpDown,
  CircleHelp,
  FlaskConical,
  Menu,
  Plus,
  Settings2,
  UserRound,
  X,
} from "lucide-react"
import { sections, type Controller, type Page } from "../ui.tsx"
import { views } from "@quietowl/attention"
import { archived, type ReadingTarget } from "../reading.ts"
import { watchStatus } from "../lib/watch-status.ts"
import { entityKinds } from "@quietowl/ontology"
import { Button } from "./ui/button.tsx"
import { Separator } from "./ui/separator.tsx"
import { Sheet, SheetContent, SheetTitle, SheetClose, SheetTrigger } from "./ui/sheet.tsx"

type NavProps = {
  app: Controller
  page: Page
  targetId?: string
  tasks: Partial<Record<Page, string>>
  mobile?: boolean
}
const subjectIcons = {
  person: UserRound,
  organization: Building2,
  product: Boxes,
  project: Boxes,
  topic: Hash,
  channel: Radio,
}
export function Navigation({ app, page, targetId, mobile, tasks }: NavProps) {
  const [showSpace, setShow] = useState(false)
  const { state, open, navigate, switchSpace } = app
  const personal = state.space === "personal"
  const subjects = app.targets.filter((t) => t.subject)
  const active = app.targets.flatMap((t) => (t.goal && !t.redundant ? [t.goal] : []))
  const rail = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (targetId && page === "briefs")
      rail.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" })
  }, [targetId, page, app.targets.length])
  const visible = views(state.briefs).filter((b) => !archived(b.primary))
  const count = visible.length
  const bySubject = new Map<string, number>()
  for (const row of visible) bySubject.set(row.entity.id, (bySubject.get(row.entity.id) ?? 0) + 1)
  const label = personal ? "我的关注" : "观察空间"
  const activity = new Map<string, { count: number; title: string; time: string; urgent: boolean }>()
  for (const { event, assessments } of state.briefs) {
    for (const a of assessments) {
      if (archived(a)) continue
      const summary = activity.get(a.goalId) ?? { count: 0, title: "", time: "", urgent: false }
      summary.count++
      if (event.observedAt > summary.time) {
        summary.title = event.title
        summary.time = event.observedAt
      }
      if (a.route === "now") summary.urgent = true
      activity.set(a.goalId, summary)
    }
  }
  const watched = new Set(state.watches.filter((w) => w.active).map((w) => w.entityId))
  return (
    <div className="rail">
      <div className="brand">
        <button onClick={() => navigate("briefs")} aria-label="QuietOwl 首页">
          <img src="/favicon.svg" alt="" />
          <span>QuietOwl</span>
        </button>
        {mobile && (
          <SheetClose render={<Button variant="ghost" size="icon" aria-label="关闭菜单" />}>
            <X />
          </SheetClose>
        )}
      </div>
      <nav aria-label="主导航">
        {(Object.keys(sections) as Page[]).map((k) => {
          const { icon: Icon, name } = sections[k]
          const task = k === page ? "" : tasks[k]
          return (
            <button
              key={k}
              onClick={() => navigate(k)}
              title={task ? name + " · " + task : name}
              aria-label={name}
              aria-description={task || undefined}
              aria-current={k === page && (!targetId || page === "archive") ? "page" : undefined}
            >
              <Icon />
              <span>{name}</span>
              {task && (
                <span className="taskBadge" data-working={task === "查找中"}>
                  {task}
                </span>
              )}
              {k === "briefs" && count > 0 && <span className="counter">{count}</span>}
            </button>
          )
        })}
      </nav>
      <div className="railLabel">
        <span>{label}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          title="添加关注"
          aria-label="添加观察对象"
          onClick={() => navigate("discover")}
        >
          <Plus />
        </Button>
      </div>
      <div className="railTargets" ref={rail}>
        {personal && (
          <div className="goalLinks" role="group" aria-label="我的关注">
            {subjects.map(({ subject, id, name }, i) => {
              if (!subject) return null
              const sources = state.watches.filter((w) => w.entityId === subject.id)
              const pending = bySubject.get(subject.id)
              const { label: status, running, failures } = watchStatus(sources, state.now)
              const profile = state.xProfiles.find((p) => p.entityId === subject.id)
              const handle = profile && "@" + profile.handle
              const showHandle = handle && !name.toLowerCase().endsWith(handle.toLowerCase())
              const update = state.research?.alerts.find((a) => a.id === subject.id)
              const description =
                (update ? "画像有更新 · " : "") +
                status +
                " · " +
                (showHandle ? handle : entityKinds[subject.kind])
              const Icon = subjectIcons[subject.kind]
              return (
                <button
                  key={id}
                  aria-label={name}
                  aria-description={description}
                  title={name + " · " + description}
                  onClick={() => navigate("briefs", id)}
                  aria-current={page === "briefs" && targetId === id ? "page" : undefined}
                >
                  <span className={"roomMark c" + (i % 4)}>
                    <Icon />
                  </span>
                  <span className="roomLabel">
                    <span className="clip">{name}</span>
                    <small className="clip" data-failed={failures > 0}>
                      {description}
                    </small>
                  </span>
                  {pending ? (
                    <span className="roomCount">{pending}</span>
                  ) : running ? (
                    <Radio className="trackingMark" />
                  ) : null}
                </button>
              )
            })}
            {!subjects.length && <span className="hint emptyRail">添加关注后会显示在这里</span>}
          </div>
        )}
        {personal && active.length > 0 && <span className="railLabel extraTargets">目标视角</span>}
        <div className="goalLinks" role="group" aria-label={personal ? "目标视角" : label}>
          {active.map((g, i) => {
            const recent = activity.get(g.id)
            const tracking = g.bindings.some((b) => watched.has(b.entityId))
            const hint = recent?.title ?? (tracking ? "正在跟踪，暂无新动态" : g.objective)
            return (
              <button
                key={g.id}
                aria-label={g.name}
                aria-description={recent ? recent.count + " 条动态，最近收录 " + hint : hint}
                title={g.name + " · " + hint}
                onClick={() => navigate("briefs", g.id)}
                aria-current={page === "briefs" && targetId === g.id ? "page" : undefined}
              >
                <span className={"roomMark c" + (i % 4)}>
                  <Layers3 />
                </span>
                <span className="roomLabel">
                  <span className="clip">{g.name}</span>
                  <small className="clip">{hint}</small>
                </span>
                {recent ? (
                  <span className={"roomCount" + (recent.urgent ? " urgent" : "")}>{recent.count}</span>
                ) : tracking ? (
                  <Radio className="trackingMark" />
                ) : null}
              </button>
            )
          })}
          {!personal && !active.length && <span className="hint emptyRail">添加关注后会显示在这里</span>}
        </div>
      </div>
      <div className="railBottom">
        <button
          aria-label="阅读与提醒设置"
          title="阅读与提醒设置"
          onClick={() => open({ type: "settings" })}
        >
          <Settings2 />
          <span>阅读与提醒设置</span>
        </button>
        <button aria-label="使用指南" title="使用指南" onClick={() => open({ type: "help" })}>
          <CircleHelp />
          <span>使用指南</span>
        </button>
        <Separator className="my-2" />
        <div
          className="workspace"
          onKeyDown={(e) => {
            if (e.key === "Escape") setShow(false)
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setShow(false)
          }}
        >
          {showSpace && (
            <div className="spaceList">
              {(["sample", "personal"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    setShow(false)
                    switchSpace(k)
                  }}
                >
                  {k === "sample" ? "示例空间" : "我的空间"}
                  {k === state.space ? <Check /> : <ArrowRightLeft />}
                </button>
              ))}
            </div>
          )}
          <button
            className="spaceToggle"
            aria-label="切换空间"
            onClick={() => setShow(!showSpace)}
            aria-expanded={showSpace}
          >
            <span className="avatar">{state.space === "sample" ? <FlaskConical /> : <UserRound />}</span>
            <span>
              <strong>{state.space === "sample" ? "示例空间" : "我的空间"}</strong>
              <small>本地运行 · {state.engine}</small>
            </span>
            <ChevronsUpDown />
          </button>
        </div>
      </div>
    </div>
  )
}
export function MobileMenu({
  opened,
  onChange,
  ...nav
}: { opened: boolean; onChange: (value: boolean) => void } & NavProps) {
  return (
    <Sheet open={opened} onOpenChange={onChange}>
      <SheetTrigger
        render={<Button variant="ghost" size="icon" className="mobileMenu" aria-label="打开菜单" />}
      >
        <Menu />
      </SheetTrigger>
      <SheetContent side="left" showCloseButton={false} className="gap-0 p-0 max-w-[290px]">
        <SheetTitle className="sr-only">主导航</SheetTitle>
        <Navigation {...nav} mobile />
      </SheetContent>
    </Sheet>
  )
}

export function OpenRooms({
  goals,
  current,
  visit,
  close,
}: {
  goals: ReadingTarget[]
  current?: string
  visit: (id: string) => void
  close: (id: string) => void
}) {
  const rail = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (current === undefined) return
    rail.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [current, goals.length])
  return (
    <div className="roomTabs" ref={rail} role="navigation" aria-label="已打开的观察空间">
      <button
        className="homeRoom"
        aria-label="切换到全部简报"
        title="全部简报"
        aria-current={current === "" ? "page" : undefined}
        onClick={() => visit("")}
      >
        <PanelTop />
        <span>全部简报</span>
      </button>
      {goals.map((g) => (
        <div className="openRoom" key={g.id}>
          <button
            aria-label={"切换到 " + g.name}
            title={g.name}
            aria-current={current === g.id ? "page" : undefined}
            onClick={() => visit(g.id)}
          >
            <span className="clip">{g.name}</span>
          </button>
          <button
            className="closeRoom"
            aria-label={"关闭标签 " + g.name}
            title="关闭标签，保留关注和监控"
            onClick={() => close(g.id)}
          >
            <X />
          </button>
        </div>
      ))}
    </div>
  )
}
