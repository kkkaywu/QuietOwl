import { createRoot } from "react-dom/client"
import { useState, useEffect, useCallback, useRef } from "react"
import {
  Plus,
  Search,
  ChevronRight,
  FlaskConical,
  NotebookPen,
  RefreshCw,
  PanelLeft,
  MessagesSquare,
  PanelRight,
  SlidersHorizontal,
  ContactRound,
  X,
  CheckCheck,
  ListTree,
  Columns2,
} from "lucide-react"
import { Button } from "./components/ui/button.tsx"
import { Kbd } from "./components/ui/kbd.tsx"
import { Input } from "./components/ui/input.tsx"
import { Appearance } from "./components/appearance.tsx"
import { Navigation, MobileMenu, OpenRooms } from "./components/navigation.tsx"
import "./index.css"
import type { State, Reply, Command } from "@quietowl/application"
import type { Space } from "@quietowl/ontology"
import {
  sections,
  format,
  request,
  issue,
  Empty,
  Help,
  type Page,
  type Controller,
  type Dialog,
} from "./ui.tsx"
import { useReadings, readingTargets, entityLabels, feedFor } from "./reading.ts"
import { Inbox } from "./Inbox.tsx"
import { Goals, GoalForm, ChangeForm, SettingsForm } from "./Forms.tsx"
import { Sources } from "./Sources.tsx"
import { Chat } from "./Chat.tsx"
import { Inspector } from "./Inspector.tsx"
import { panelFor, focusMessage, useDesktop } from "./panel.ts"
import { Discover } from "./discovery/Discover.tsx"
import "./style.css"
import "./article.css"
import "./responsive.css"
import "./workspace.css"
import "./timeline.css"
import "./inspector.css"

const launch = new URLSearchParams(location.search)
const startSpace = launch.get("space")
const addMode = launch.get("add")
const adding = addMode === "1" || addMode === "x"
if (adding) history.replaceState(null, "", location.pathname)
function App() {
  const [startAdding, setStartAdding] = useState(adding ? addMode : null)
  const [space, setSpace] = useState<Space>(() => {
    if (adding) return "personal"
    if (startSpace === "sample" || startSpace === "personal") return startSpace
    return localStorage.getItem("quietowl-space") === "personal" ? "personal" : "sample"
  })
  return (
    <Workspace
      key={space}
      space={space}
      startAdding={startAdding}
      switchSpace={(s, add = false) => {
        if (startSpace && s !== space) history.replaceState(null, "", location.pathname)
        localStorage.setItem("quietowl-space", s)
        setStartAdding(add ? "1" : null)
        setSpace(s)
      }}
    />
  )
}
function Workspace({
  space,
  switchSpace,
  startAdding,
}: {
  space: Space
  switchSpace: Controller["switchSpace"]
  startAdding: string | null
}) {
  const [chat, setChat] = useState(false)
  const [state, setState] = useState<State>()
  const [failure, setFailure] = useState("")
  const [locationPage, setPage] = useState<Page>(startAdding ? "discover" : "briefs")
  const [discovery, setDiscovery] = useState<{ subjectId: string; xStart?: string } | null>(
    startAdding ? { subjectId: "", xStart: startAdding === "x" ? "" : undefined } : null,
  )
  const finished = useRef(false)
  const [draftNumber, newDraft] = useState(0)
  const [discoveryTask, setDiscoveryTask] = useState("")
  const [queryTask, setQueryTask] = useState("")
  const [hasQuery, setHasQuery] = useState(false)
  const [targetId, setTargetId] = useState("")
  const readings = useReadings()
  const wide = useDesktop()
  const [dialog, setDialog] = useState<Dialog | null>(() =>
    !startAdding && new URLSearchParams(location.search).get("settings") === "reading"
      ? { type: "settings" }
      : null,
  )
  useEffect(() => {
    const url = new URL(location.href)
    if (url.searchParams.get("settings") !== "reading") return
    url.searchParams.delete("settings")
    history.replaceState(null, "", url.pathname + url.search + url.hash)
  }, [])
  const [toast, say] = useState("")
  const [busy, setBusy] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [compact, collapse] = useState(() => localStorage.getItem("quietowl-rail") === "compact")
  const searchBox = useRef<HTMLInputElement>(null)
  const revision = useRef(0)
  const saving = useRef(false)
  const opened = useRef(false)
  const notify = useCallback((text: string) => say(text), [])
  const refresh = useCallback(async () => {
    const r = ++revision.current
    try {
      const next = await request<State>(space, "state")
      if (revision.current === r) {
        if (!opened.current && space === "personal" && !next.goals.length) {
          setPage("discover")
          setDiscovery((d) => d ?? { subjectId: "" })
        }
        opened.current = true
        setState(next)
        setFailure("")
      }
    } catch (e) {
      if (revision.current === r) setFailure(issue(e))
    }
  }, [space])
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => {
      if (!document.hidden && !saving.current) void refresh()
    }, 30000)
    return () => {
      clearInterval(timer)
      revision.current++
    }
  }, [refresh])
  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => say(""), 3500)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setDrawer(false)
        if (!dialog) setChat(false)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "k" && !dialog) {
        e.preventDefault()
        searchBox.current?.focus()
      }
    }
    document.addEventListener("keydown", key)
    return () => document.removeEventListener("keydown", key)
  }, [dialog])
  async function save(command: Command) {
    if (saving.current) throw Error("请稍候")
    setBusy(true)
    saving.current = true
    try {
      const result = await request<Reply>(space, "action", command)
      if (command.action === "follow") localStorage.setItem("quietowl-space", space)
      await refresh()
      return result
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  if (!state)
    return (
      <main className="starting">
        <Empty
          title={failure ? "暂时无法连接" : "QuietOwl"}
          detail={failure || "正在整理本地简报…"}
          action={failure ? "重新连接" : undefined}
          onClick={() => void refresh()}
        />
      </main>
    )
  function navigate(p: Page, id = "") {
    if (p === "discover" && space === "sample") {
      switchSpace("personal", true)
      return
    }
    if (p === "discover") {
      if (id || !discovery || finished.current) {
        if (finished.current) newDraft((n) => n + 1)
        setDiscovery({ subjectId: id })
        finished.current = false
      }
    } else if (finished.current) {
      setDiscovery(null)
      finished.current = false
    }
    if (p === "sources") setHasQuery(true)
    if (p === "briefs") readings.visit(id)
    setPage(p)
    setTargetId(p === "briefs" || p === "archive" ? id : "")
    setDrawer(false)
  }
  const open = (d: Dialog | null) => {
    setDialog(d)
    setDrawer(false)
  }
  const page = locationPage
  const inbox = page === "briefs" || page === "archive"
  const archive = page === "archive"
  const labels = entityLabels(state)
  const targets = readingTargets(state, labels)
  const current = inbox ? targets.find((t) => t.id === targetId) : undefined
  const room = readings.room(archive, inbox ? current?.id : "tool:" + page)
  const feed = feedFor(state, current, archive, room.value)
  const panel = panelFor(room, labels, current, feed, archive, wide, inbox)
  const app: Controller = {
    state,
    refresh,
    labels,
    targets,
    inspect: (id, page) => {
      setChat(false)
      panel.inspect(id, page)
    },
    busy,
    save,
    notify,
    open,
    navigate,
    findX: (handle = "", entityId = "") => {
      navigate("discover", entityId)
      setDiscovery({ subjectId: entityId, xStart: handle })
    },
    switchSpace,
    focus: (id, g, archived) => {
      navigate(archived ? "archive" : "briefs", g)
      const target = readings.room(!!archived, g)
      target.scroll.clear()
      focusMessage(target, archived ? id + ":" + g : id)
    },
  }
  const sample = space === "sample"
  const active = state.goals.filter((g) => g.active)
  const { search, layout } = room.value
  const canRead = inbox && feed.visible.length > 0
  const tasks = { discover: discovery ? discoveryTask : "", sources: queryTask }
  const openGoals = readings.open.flatMap((id) => app.targets.filter((t) => t.id === id))
  function searchFor(search: string) {
    room.update({ search })
  }
  return (
    <div className="layout" data-compact={compact}>
      <aside className="sidebar">
        <Navigation app={app} page={page} targetId={current?.id} tasks={tasks} />
      </aside>
      <main className="main">
        <header className="top">
          <MobileMenu
            app={app}
            page={page}
            targetId={current?.id}
            tasks={tasks}
            opened={drawer}
            onChange={setDrawer}
          />
          <Button
            className="collapseRail"
            variant="ghost"
            size="icon"
            aria-label={compact ? "展开侧栏" : "折叠侧栏"}
            aria-pressed={compact}
            onClick={() => {
              localStorage.setItem("quietowl-rail", compact ? "expanded" : "compact")
              collapse(!compact)
            }}
          >
            <PanelLeft />
          </Button>
          {openGoals.length ? (
            <OpenRooms
              goals={openGoals}
              current={page === "briefs" ? (current?.id ?? "") : undefined}
              visit={(id) => navigate("briefs", id)}
              close={(id) => {
                readings.close(id)
                if (page === "briefs" && current?.id === id) {
                  const index = openGoals.findIndex((g) => g.id === id)
                  navigate("briefs", (openGoals[index + 1] ?? openGoals[index - 1])?.id)
                }
              }}
            />
          ) : (
            <div className="crumb">
              <span>{sample ? "示例空间" : "我的空间"}</span>
              <ChevronRight />
              <strong>{sections[page].name}</strong>
            </div>
          )}
          <div className="toolSpace" />
          {inbox && (
            <div className="search">
              <Search />
              <Input
                aria-label="搜索简报"
                value={search}
                onChange={(e) => searchFor(e.target.value)}
                ref={searchBox}
                placeholder="搜索简报…"
              />
              {search ? (
                <button className="icon" aria-label="清空搜索" onClick={() => searchFor("")}>
                  <X />
                </button>
              ) : (
                <Kbd>⌘ K</Kbd>
              )}
            </div>
          )}
          {!sample && (
            <button
              className="icon panelToggle"
              title="AI 对话"
              aria-label="AI 对话"
              aria-expanded={chat}
              onClick={() => setChat(!chat)}
            >
              <MessagesSquare />
            </button>
          )}
          <Appearance />
          {page !== "discover" && (
            <Button
              size="lg"
              className="topAction"
              aria-label={page === "goals" || !active.length ? "添加新的关注" : "记录动态"}
              onClick={() =>
                page === "goals" || !active.length ? navigate("discover") : open({ type: "record" })
              }
            >
              {page === "goals" || !active.length ? <Plus /> : <NotebookPen />}
              <span>{page === "goals" || !active.length ? "添加关注" : "记录动态"}</span>
            </Button>
          )}
          {!chat && panel.tabs.length > 0 && (
            <button
              className="icon panelToggle"
              onClick={panel.toggle}
              title={panel.current ? "收起右栏" : "展开右栏"}
              aria-expanded={!!panel.current}
              aria-label={panel.current ? "收起右栏" : "展开右栏"}
            >
              <PanelRight />
            </button>
          )}
        </header>
        <div className="workArea" data-inspecting={chat || !!panel.current}>
          <div className="workCenter" inert={!wide && (chat || !!panel.current)}>
            <div className="pageTitle">
              <h1>{current?.name ?? sections[page].name}</h1>
              {current?.subject ? (
                <div className="personTools">
                  <button
                    className="followDetails"
                    onClick={() => app.inspect(current.subject.id, "home")}
                    title="查看画像"
                    aria-label="查看画像"
                  >
                    <ContactRound /> <span>查看画像</span>
                  </button>
                  <button
                    className="followDetails"
                    onClick={() => app.inspect(current.subject.id, "manage")}
                    title="管理关注"
                    aria-label="管理关注"
                  >
                    <SlidersHorizontal /> <span>管理关注</span>
                  </button>
                </div>
              ) : (
                !(canRead && layout === "timeline") && (
                  <span className="today">
                    {format(state.now, "date")} ·{" "}
                    {new Date(state.now).toLocaleDateString("zh-CN", { weekday: "long" })}
                  </span>
                )
              )}
              {canRead && (
                <div role="group" aria-label="阅读布局" className="readingModes">
                  <button
                    aria-label="时间线"
                    title="按收录时间浏览"
                    aria-pressed={layout === "timeline"}
                    onClick={() => room.update({ layout: "timeline" })}
                  >
                    <ListTree />
                    <span>时间线</span>
                  </button>
                  <button
                    aria-label="分栏"
                    title="按关注优先级排列，分栏阅读"
                    aria-pressed={layout === "split"}
                    onClick={() => room.update({ layout: "split" })}
                  >
                    <Columns2 />
                    <span>分栏</span>
                  </button>
                </div>
              )}
              {sample && (
                <div className="notice">
                  <FlaskConical />
                  <span>
                    虚构数据<span className="extra"> · {format(state.now, "time")} 模拟时间</span>
                  </span>
                  <button onClick={() => switchSpace("personal")}>
                    进入我的空间
                    <ChevronRight />
                  </button>
                </div>
              )}
            </div>
            {failure && (
              <div className="notice warning" role="alert">
                连接异常，当前显示上一次结果
                <button onClick={() => void refresh()}>
                  <RefreshCw />
                  重新连接
                </button>
              </div>
            )}
            {inbox && (
              <Inbox
                key={page + (current?.id ?? "")}
                app={app}
                archive={archive}
                feed={feed}
                panel={
                  chat
                    ? {
                        ...panel,
                        open: (row) => {
                          setChat(false)
                          panel.open(row)
                        },
                      }
                    : panel
                }
                target={current}
                room={room}
              />
            )}
            {page === "goals" && <Goals app={app} />}
            {discovery && (
              <div className="workPane" hidden={page !== "discover"}>
                <Discover
                  key={draftNumber + JSON.stringify(discovery)}
                  app={app}
                  subjectId={discovery.subjectId}
                  xStart={discovery.xStart}
                  onProgress={setDiscoveryTask}
                  onFinished={(done) => {
                    finished.current = done
                  }}
                />
              </div>
            )}
            {hasQuery && (
              <div className="workPane" hidden={page !== "sources"}>
                <Sources app={app} onProgress={setQueryTask} />
              </div>
            )}
          </div>
          {chat ? (
            <Chat
              app={app}
              initial={
                panel.row
                  ? "event:" + panel.row.event.id
                  : panel.current && panel.current.tab.kind !== "message"
                    ? "entity:" + panel.current.tab.entityId
                    : current?.subject
                      ? "entity:" + current.subject.id
                      : current?.goal
                        ? "goal:" + current.goal.id
                        : ""
              }
              close={() => setChat(false)}
            />
          ) : (
            panel.current && (
              <Inspector
                key={page + ":" + (current?.id ?? "")}
                app={app}
                panel={panel}
                room={room}
                wide={wide}
                target={current}
                archive={archive}
              />
            )
          )}
        </div>
      </main>
      {dialog?.type === "goal" && <GoalForm app={app} goal={dialog.goal} keepQuery={page === "sources"} />}
      {dialog?.type === "record" && <ChangeForm app={app} event={dialog.event} target={current} />}
      {dialog?.type === "settings" && <SettingsForm app={app} />}
      {dialog?.type === "help" && <Help app={app} />}
      {toast && (
        <div className="toast" role="status">
          <CheckCheck />
          {toast}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById("root")!).render(<App />)
