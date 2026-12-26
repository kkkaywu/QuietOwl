import { useLayoutEffect, useRef } from "react"
import { ArrowUpRight, ChevronRight, History, Compass, Clock3, ListOrdered, Users } from "lucide-react"
import { routes, readingHint, type View } from "@quietowl/attention"
import { changeKinds, entityKinds } from "@quietowl/ontology"
import { rowKey, type ReadingTarget } from "./reading.ts"
import { format, type Controller } from "./ui.tsx"
import { TrackingSummary, SpaceInfo, SubjectInfo } from "./Following.tsx"
import { BriefTranslation } from "./Translation.tsx"

type Props = {
  rows: View[]
  target?: ReadingTarget
  app: Controller
  archive: boolean
  active?: View
  compact: boolean
  select: (row: View) => void
}

// Brief timestamps record when QuietOwl observed the item, not when it was published.
function byDay(rows: View[]) {
  const days = new Map<string, View[]>()
  for (const row of [...rows].sort(
    (a, b) => +new Date(b.event.observedAt) - +new Date(a.event.observedAt),
  )) {
    const date = new Date(row.event.observedAt).toDateString()
    const list = days.get(date) ?? []
    list.push(row)
    days.set(date, list)
  }
  return days
}

function dayName(first: View, now: string) {
  const observed = new Date(first.event.observedAt)
  const today = new Date(now)
  const yesterday = new Date(now)
  yesterday.setDate(today.getDate() - 1)
  const pretty =
    observed.toDateString() === today.toDateString()
      ? "今天"
      : observed.toDateString() === yesterday.toDateString()
        ? "昨天"
        : ""
  const date = observed.toLocaleDateString("zh-CN", {
    year: observed.getFullYear() !== today.getFullYear() ? "numeric" : undefined,
    month: "long",
    day: "numeric",
  })
  return { pretty, date, weekday: observed.toLocaleDateString("zh-CN", { weekday: "short" }) }
}

function Story({
  app,
  row,
  selected,
  select,
  multi,
}: {
  app: Controller
  row: View
  selected: boolean
  select: () => void
  multi: boolean
}) {
  const { event, primary, assessments } = row
  const label = app.labels.get(row.entity.id)!
  const hint =
    readingHint(event, primary) ??
    (multi && assessments.some((a) => readingHint(event, a)) ? "另有目标待细读" : null)
  const shown = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = shown.current
    if (selected && node && node.clientHeight) node.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [selected])
  const reason =
    primary.route === "now" || primary.route === "archive" || primary.route === "later"
      ? primary.explanation
      : primary.consequence
  const summary = event.summary.trim()
  const title = event.title.trim()
  const post = summary !== title && summary.startsWith(title.replace(/[…\.]+$/, ""))
  return (
    <article ref={shown} className={"moment status-" + primary.route} data-current={selected}>
      <time dateTime={event.observedAt} title={"收录于 " + format(event.observedAt, "full")}>
        {format(event.observedAt, "time")}
      </time>
      <div className="storyCard">
        <div className="storyMeta">
          <button
            className="storySource clip"
            title={"查看画像 · " + label}
            aria-label={"查看画像 " + label}
            onClick={() => app.inspect(row.entity.id)}
          >
            <span className="clip">{label}</span>
          </button>
          {event.source !== row.entity.name && (
            <span className="storyOrigin clip" title={event.source}>
              {event.source}
            </span>
          )}
          <span className="storyKind">{changeKinds[event.kind]}</span>
          {hint && <span className="reviewHint">{hint}</span>}
          {event.revision > 1 && (
            <span className="storyVersion" title="修订版本">
              <History />第 {event.revision} 版
            </span>
          )}
          <span className={"storyRoute r-" + primary.route}>{routes[primary.route]}</span>
          {event.url && (
            <a
              href={event.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={"打开原文 " + event.title}
              title="打开原文"
            >
              <ArrowUpRight />
            </a>
          )}
        </div>
        <button className="storyContent" aria-pressed={selected} onClick={select}>
          <span className="storyHeadline" dir="auto">
            {post ? summary : title}
          </span>
          {summary && summary !== title && !post && (
            <span className="storySummary" dir="auto">
              {summary}
            </span>
          )}
          <span className="storyWhy">
            <Compass />
            <span className="storyContext clip">
              {primary.goalName}
              {multi && assessments.length > 1 && " +" + (assessments.length - 1)}
            </span>
            <span className="storyReason">{reason}</span>
            <ChevronRight />
          </span>
        </button>
        {event.captureId && <BriefTranslation app={app} event={event} />}
      </div>
    </article>
  )
}

function Priorities({ rows, select }: Pick<Props, "rows" | "select">) {
  const important = rows
    .filter((r) => ["now", "check"].includes(r.primary.route))
    .sort(
      (a, b) =>
        Number(b.primary.route === "now") - Number(a.primary.route === "now") ||
        (a.event.deadline ? Date.parse(a.event.deadline) : Infinity) -
          (b.event.deadline ? Date.parse(b.event.deadline) : Infinity),
    )
    .slice(0, 3)
  if (!important.length) return null
  return (
    <section className="sideSection attentionList">
      <h2>
        <ListOrdered />
        建议先看
      </h2>
      {important.map((r, i) => (
        <button
          key={r.event.id}
          onClick={() => select(r)}
          aria-label={"打开重点 " + (i + 1) + "，" + r.entity.name}
        >
          <span className={"rank rank-" + r.primary.route}>{String(i + 1).padStart(2, "0")}</span>
          <span>
            <strong>{r.event.title}</strong>
            <small>
              {r.event.deadline ? "期限 " + format(r.event.deadline) + " · " : ""}
              {r.primary.explanation}
            </small>
          </span>
        </button>
      ))}
    </section>
  )
}

function RelatedObjects({ rows, app }: Pick<Props, "rows" | "app">) {
  const bySubject = new Map<string, { entity: View["entity"]; count: number }>()
  for (const { entity } of rows) {
    const match = bySubject.get(entity.id)
    if (match) match.count++
    else bySubject.set(entity.id, { entity, count: 1 })
  }
  const matches = [...bySubject.values()].sort((a, b) => b.count - a.count)
  return (
    <section className="sideSection connections">
      <h2>
        <Users />
        相关对象
      </h2>
      {matches.slice(0, 5).map(({ entity, count }) => (
        <button
          key={entity.id}
          onClick={() => app.inspect(entity.id)}
          aria-label={"查看对象 " + app.labels.get(entity.id)}
          title={app.labels.get(entity.id) + " · " + count + " 条动态"}
        >
          <span className="subjectKind">{entityKinds[entity.kind]}</span>
          <span className="clip">{app.labels.get(entity.id)}</span>
          <small>{count} 条</small>
          <ChevronRight />
        </button>
      ))}
      {matches.length > 5 && (
        <button className="link" onClick={() => app.navigate("goals")}>
          查看全部对象
          <ChevronRight />
        </button>
      )}
    </section>
  )
}

export function Timeline({ app, rows, target, active, archive, select, compact }: Props) {
  const days = byDay(rows)
  if (!rows.length) return null
  return (
    <div className="timeGrid">
      <div className="dayGroups">
        {[...days].map(([key, entries]) => {
          const { pretty, date, weekday } = dayName(entries[0]!, app.state.now)
          return (
            <section className="storyDay" key={key}>
              <div className="dateLine">
                <h2>
                  {pretty && <span>{pretty}</span>}
                  {date}
                </h2>
                <span>
                  {weekday} · {entries.length} 条
                </span>
                <span className="timeOrder">按收录时间</span>
              </div>
              {entries.map((row) => (
                <Story
                  app={app}
                  key={rowKey(row, archive)}
                  row={row}
                  selected={active === row}
                  multi={!target?.goal && !archive}
                  select={() => select(row)}
                />
              ))}
            </section>
          )
        })}
      </div>
      {!compact && !archive && (
        <aside className="contextRail" aria-label="本栏概览">
          <Priorities rows={rows} select={select} />
          {target?.goal && <SpaceInfo app={app} goal={target.goal} />}
          {target?.subject && <SubjectInfo app={app} subject={target.subject} />}
          <TrackingSummary app={app} target={target} />
          {!target && <RelatedObjects app={app} rows={rows} />}
          <div className="digestSchedule">
            <Clock3 />
            下次简报 {format(app.state.digestAt)}
          </div>
        </aside>
      )}
    </div>
  )
}
