import {
  ArrowUpRight,
  Clock3,
  CircleDot,
  Radio,
  Target,
  ArrowRight,
  TimerReset,
  Rss,
  Archive,
  X,
  ChevronRight,
} from "lucide-react"
import { entityKinds, type Entity, type Goal } from "@quietowl/ontology"
import { providers, xProfileUrl, defaultRssHub, type Watch } from "@quietowl/observation"
import type { Preview } from "@quietowl/application"
import { format, issue, request, type Controller } from "./ui.tsx"
import { useReadingScroll, type ReadingRoom, type ReadingTarget } from "./reading.ts"
import { Translation } from "./Translation.tsx"
import { Mentions } from "./Mentions.tsx"
import { watchStatus } from "./lib/watch-status.ts"
import { readLabel, WatchActivity } from "./WatchActivity.tsx"

export function SpaceInfo({ app, goal }: { app: Controller; goal: Goal }) {
  return (
    <section className="sideSection spaceInfo">
      <h2>
        <Target />
        关注目标<button onClick={() => app.open({ type: "goal", goal })}>编辑</button>
      </h2>
      <p>{goal.objective}</p>
      <div className="boundEntities">
        {goal.bindings.map((binding) => {
          const entity = app.state.entities.find((e) => e.id === binding.entityId)
          return (
            entity && (
              <button key={entity.id} onClick={() => app.inspect(entity.id)}>
                <CircleDot />
                <span className="clip">{app.labels.get(entity.id)}</span>
              </button>
            )
          )
        })}
      </div>
    </section>
  )
}

export function SubjectInfo({ app, subject }: { app: Controller; subject: Entity }) {
  const handles = app.state.xProfiles.filter((p) => p.entityId === subject.id)
  const goals = app.state.goals.filter(
    (g) => g.active && g.bindings.some((b) => b.entityId === subject.id && b.role === "follows"),
  )
  return (
    <section className="sideSection spaceInfo subjectInfo">
      <h2>
        <CircleDot />
        {entityKinds[subject.kind]}
      </h2>
      <strong>{subject.name}</strong>
      {handles.map(({ handle }) => (
        <a
          key={handle}
          className="xLink"
          href={xProfileUrl(handle)}
          target="_blank"
          rel="noopener noreferrer"
        >
          @{handle}
          <ArrowUpRight />
        </a>
      ))}
      {goals.map((g) => (
        <p key={g.id}>{g.objective}</p>
      ))}
    </section>
  )
}

function tracking(app: Controller, target?: ReadingTarget) {
  const { goals, watches, entities } = app.state
  if (target?.subject) {
    const subject = target.subject
    return { subjects: [subject], watched: watches.filter((w) => w.entityId === subject.id) }
  }
  const goal = target?.goal
  const bound = new Set(
    (goal ? [goal] : goals.filter((g) => g.active)).flatMap((g) => g.bindings.map((b) => b.entityId)),
  )
  return {
    watched: watches.filter((w) => bound.has(w.entityId)),
    subjects: entities.filter((e) => bound.has(e.id)),
  }
}

function nextCheck(w: Watch, now: string) {
  const { kind, label } = watchStatus([w], now)
  if (kind !== "current") return label
  return (
    "下次 " +
    format(w.nextAt, new Date(w.nextAt).toDateString() === new Date(now).toDateString() ? "time" : "short")
  )
}

export function TrackingSummary({ app, target }: { app: Controller; target?: ReadingTarget }) {
  const { watched, subjects } = tracking(app, target)
  if (!watched.length) return null
  const manage = () =>
    target?.subject ? app.inspect(target.subject.id, "manage") : app.navigate("sources")
  return (
    <section className="sideSection trackingSummary">
      <h2>
        <Radio />
        监控动态<button onClick={manage}>管理</button>
      </h2>
      {watched.slice(0, 3).map((w) => (
        <div key={w.id}>
          <span className="clip">
            {target?.subject
              ? providers[w.query.provider]
              : subjects.find((e) => e.id === w.entityId)?.name}
          </span>
          <small>{nextCheck(w, app.state.now)}</small>
        </div>
      ))}
      {watched.length > 3 && (
        <button className="link" onClick={manage}>
          全部 {watched.length} 条监控
          <ChevronRight />
        </button>
      )}
    </section>
  )
}

function RecentPosts({ app, room, watch }: { app: Controller; room: ReadingRoom; watch: Watch }) {
  const { query } = watch
  const peek = room.value.peek
  const current = peek?.watchId === watch.id ? peek : undefined
  const host = new URL(app.state.rssHubBase ?? defaultRssHub).host
  async function read() {
    if (query.provider !== "rsshub" || app.state.space !== "personal") return
    const ticket = { watchId: watch.id, at: Date.now() }
    room.update({ peek: ticket })
    try {
      const result = await request<Preview>("personal", "preview", { query, context: "" })
      room.update({ peek: { ...ticket, result } })
    } catch (e) {
      room.update({ peek: { ...ticket, result: { status: "error", error: issue(e) } } })
    }
  }
  const result = current?.result
  return (
    <div className="previewPosts">
      <div className="previewAction">
        <button className="secondary" disabled={!!current && !result} onClick={() => void read()}>
          <Rss />
          {current ? (result ? "重新预览" : "正在读取…") : "预览近期帖子"}
        </button>
        <span>
          将向 {host} 查询 @{query.target}，仅供预览。
        </span>
        {current && (
          <button
            className="icon"
            aria-label="收起帖子预览"
            onClick={() => room.update({ peek: undefined })}
          >
            <X />
          </button>
        )}
      </div>
      {result?.status === "error" && <p role="alert">{result.error}</p>}
      {result?.status === "ok" && (
        <section aria-label="近期帖子">
          <div className="postsTitle">
            <strong>近期帖子 · {result.items.length} 条</strong>
            <span>本次预览不会收录到简报，长帖仅展示片段</span>
          </div>
          {result.items.map((item) => (
            <div key={item.key} className="previewStory">
              <a className="postLink" href={item.url} target="_blank" rel="noopener noreferrer">
                <div>
                  <span>@{query.target}</span>
                  {item.published && <time dateTime={item.published}>{format(item.published)}</time>}
                  <ArrowUpRight />
                </div>
                {item.text && item.text.startsWith(item.title.replace(/[…\.]+$/, "")) ? (
                  <p>{item.text}</p>
                ) : (
                  <>
                    <strong>{item.title}</strong>
                    {item.text && <p>{item.text}</p>}
                  </>
                )}
              </a>
              <Translation
                app={app}
                date={item.published ?? app.state.now}
                text={item.text || item.title}
                range={"preview:" + result.id + ":" + item.key}
                label="帖子预览"
              />
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

function emptyMessage(status: ReturnType<typeof watchStatus>, previous: boolean, direct: boolean) {
  switch (status.kind) {
    case "partial":
      return {
        title: "部分来源读取失败",
        detail: status.failures + " 条来源最近一次读取失败，其他来源仍按计划检查。",
      }
    case "failed":
      return {
        title: "有 " + status.failures + " 条监控需要检查",
        detail: "最近一次读取未成功，已保留之前的记录。",
      }
    case "first":
      return { title: status.label, detail: "已开启跟踪。首次检查完成后，这里会显示读取结果。" }
    case "due":
      return { title: "等待下一次检查", detail: "已到检查时间，新的读取结果还没回来。" }
    case "current":
      return {
        title: "正在跟踪，暂时没有新动态",
        detail: "新内容和已跟踪内容的修订会出现在这里。首次预览时跳过的内容只有发生变化才会收录。",
      }
    case "paused":
      return { title: "监控已暂停", detail: "恢复监控后会继续检查信源。" }
    case "saved":
      return {
        title: previous ? "当前简报已读完" : direct ? "已保存，尚未开启跟踪" : "已添加关注，来找第一份材料",
        detail: "查找相关的报道、账号或订阅，也可以手动记录动态。",
      }
  }
}

export function Following({
  app,
  target,
  room,
  compact,
}: {
  app: Controller
  target?: ReadingTarget
  compact: boolean
  room: ReadingRoom
}) {
  const { watched, subjects } = tracking(app, target)
  const { state } = app
  const previous = state.briefs.some((b) =>
    target?.subject
      ? target.subject.id === b.entity.id
      : b.assessments.some((a) => !target?.goal || a.goalId === target.goal.id),
  )
  const hasResearch = target?.subject && state.research?.configured.includes(target.subject.id)
  const { title, detail } =
    hasResearch && !watched.length && !previous
      ? {
          title: "还没有订阅动态",
          detail: "已配置人物调研，成果可在画像中查看。要持续收取最新动态，请另外选择订阅来源。",
        }
      : emptyMessage(watchStatus(watched, state.now), previous, !!target?.subject)
  const scroll = useReadingScroll(room, "following")
  const subject = subjects.length === 1 ? subjects[0] : undefined
  return (
    <div className="following" ref={scroll}>
      <div className="followGrid">
        <div className="watchColumn">
          <Mentions app={app} target={target} />
          <div className="watchHeading">
            <h2>
              <Radio />
              {title}
            </h2>
            <p>{detail}</p>
          </div>
          {watched.map((w) => {
            const entity = subjects.find((e) => e.id === w.entityId)!
            const account = w.query.provider === "x" || w.query.provider === "rsshub"
            return (
              <section className="watchOverview" key={w.id} aria-label={entity.name + " 监控概况"}>
                <div className="watchTitle">
                  <button onClick={() => app.inspect(entity.id)}>
                    {app.labels.get(entity.id)}
                    <ChevronRight />
                  </button>
                  <span className={!w.active ? "paused" : w.lastError ? "failed" : ""}>
                    {watchStatus([w], state.now).label}
                  </span>
                </div>
                <div className="watchOrigin">
                  <span>{providers[w.query.provider]}</span>
                  {account ? (
                    <a href={xProfileUrl(w.query.target)} target="_blank" rel="noopener noreferrer">
                      @{w.query.target}
                      <ArrowUpRight />
                    </a>
                  ) : (
                    <span>{w.query.target}</span>
                  )}
                </div>
                <div className="checkLog">
                  <div>
                    <span>{readLabel(w)}</span>
                    <strong>{w.lastAt ? format(w.lastAt) : "尚未检查"}</strong>
                  </div>
                  <div>
                    <span>读取结果</span>
                    <strong>
                      {w.lastError ? "失败" : w.lastCount === null ? "—" : w.lastCount + " 条"}
                    </strong>
                  </div>
                  <div>
                    <span>下次检查</span>
                    <strong>
                      {!w.active ? "已暂停" : w.nextAt <= state.now ? "等待检查" : format(w.nextAt)}
                    </strong>
                  </div>
                </div>
                <WatchActivity watch={w} context="overview" />
                {w.active && w.lastError && <p className="watchError">{w.lastError}</p>}
                {w.query.provider === "rsshub" && state.space === "personal" && (
                  <RecentPosts app={app} watch={w} room={room} />
                )}
              </section>
            )
          })}
          <div className="followingActions">
            {watched.length > 0 && (
              <button
                className="link"
                onClick={() =>
                  target?.subject ? app.inspect(target.subject.id, "manage") : app.navigate("sources")
                }
              >
                <TimerReset />
                查看监控
              </button>
            )}
            {state.space === "personal" && (
              <button
                className="link"
                onClick={() => (subject ? app.navigate("discover", subject.id) : app.navigate("goals"))}
              >
                {subject ? "查找来源" : "选择关注对象"}
                <ArrowRight />
              </button>
            )}
            {previous && (
              <button className="link" onClick={() => app.navigate("archive", target?.id)}>
                <Archive />
                查看暂缓与归档
              </button>
            )}
          </div>
        </div>
        {!compact && (
          <aside className="contextRail" aria-label="观察空间概览">
            {target?.subject ? (
              <SubjectInfo app={app} subject={target.subject} />
            ) : target?.goal ? (
              <SpaceInfo app={app} goal={target.goal} />
            ) : (
              <section className="sideSection relatedRooms">
                <h2>
                  <Target />
                  正在关注
                </h2>
                {state.goals
                  .filter((g) => g.active)
                  .map((g) => (
                    <button
                      key={g.id}
                      aria-label={"进入空间 " + g.name}
                      onClick={() => app.navigate("briefs", g.id)}
                    >
                      <strong>
                        {g.name}
                        <ArrowUpRight />
                      </strong>
                      <p>{g.objective}</p>
                    </button>
                  ))}
              </section>
            )}
            <div className="digestSchedule">
              <Clock3 />
              下次简报 {format(state.digestAt)}
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
