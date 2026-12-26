import { useState, useEffect, useLayoutEffect, useRef } from "react"
import {
  ChevronDown,
  Check,
  CheckCheck,
  CircleAlert,
  Eye,
  BookOpenText,
  Timer,
  Clock,
  ExternalLink,
  ScrollText,
  History,
  ChevronRight,
  CircleHelp,
  GitBranch,
  Ellipsis,
  FilePenLine,
  Undo2,
  Sparkles,
  ChevronUp,
  Archive,
  Inbox as InboxIcon,
  Search,
} from "lucide-react"
import { levels, routes, readingHint, type Assessment, type View, type Route } from "@quietowl/attention"
import {
  feedbackActions,
  claims,
  roles,
  changeKinds,
  questions,
  judgements,
  type Feedback,
  type FeedbackInput,
  type Change,
  type Judgement,
} from "@quietowl/ontology"
import {
  type Feed,
  type MessageTab,
  rowKey,
  useReadingScroll,
  type Reading,
  type ReadingRoom,
  type ReadingTarget,
} from "./reading.ts"
import type { Panel } from "./panel.ts"
import { Timeline } from "./Timeline.tsx"
import { Following } from "./Following.tsx"
import { WatchActivity } from "./WatchActivity.tsx"
import { Mentions } from "./Mentions.tsx"
import { BriefTranslation } from "./Translation.tsx"
import { EvidenceLabel, SourceMaterial } from "./SourceMaterial.tsx"
import { format, issue, request, Empty, type Controller } from "./ui.tsx"

type Props = {
  app: Controller
  target?: ReadingTarget
  panel: Panel
  feed: Feed
  archive: boolean
  room: ReadingRoom
}
const kinds = {
  now: CircleAlert,
  digest: BookOpenText,
  check: CircleHelp,
  silent: Eye,
  later: Clock,
  archive: Archive,
}
const names: Record<Route, string> = { ...routes, now: "优先", digest: "简报", archive: "归档" }
function formatElapsed(when: string, now: string) {
  const diff = Math.round((+new Date(now) - +new Date(when)) / 60000)
  if (diff >= 0 && diff < 60) return diff ? diff + " 分钟前" : "刚刚"
  if (diff >= 60 && diff < 1440) return Math.floor(diff / 60) + " 小时前"
  return format(when, "date")
}

export function Inbox({ app, target, archive, room, feed, panel }: Props) {
  const { state } = app
  const goalId = target?.goal?.id
  const { search, filter, layout } = room.value
  const timeline = layout === "timeline"
  const { query, visible, matches, filtered } = feed
  const current = panel.row
  const keyOf = (row: View) => rowKey(row, archive)
  const tabs: Reading["filter"][] = archive
    ? ["all", "later", "archive"]
    : ["all", "now", "check", "unreviewed", "digest", "silent"]
  const list = useReadingScroll(room, layout)
  const opened = !!panel.current
  const wasOpen = useRef(opened)
  useLayoutEffect(() => {
    const before = layout + ":before"
    if (opened && !wasOpen.current && list.current) room.scroll.set(before, list.current.scrollTop)
    if (!opened && wasOpen.current) {
      const offset = room.scroll.get(before)
      if (offset !== undefined && list.current && !window.matchMedia("(min-width: 791px)").matches)
        list.current.scrollTop = offset
      room.scroll.delete(before)
    }
    wasOpen.current = opened
  }, [opened, layout, list, room.scroll])
  const wasFiltered = useRef({ search, filter })
  useLayoutEffect(() => {
    if (wasFiltered.current.search !== search || wasFiltered.current.filter !== filter) {
      list.current?.scrollTo(0, 0)
      wasFiltered.current = { search, filter }
    }
  }, [list, search, filter])
  function filterBy(filter: Reading["filter"]) {
    room.update({ filter })
  }
  if (!state.goals.some((g) => g.active))
    return (
      <Empty
        title="还没有启用的关注"
        detail="添加一个人、组织、产品或行业，也可以在目标与对象里恢复之前的目标。"
        action="开始添加"
        onClick={() => app.navigate("discover")}
      />
    )

  const filters = (
    <div className="filters" role="group" aria-label="筛选动态">
      {tabs.map((t) => {
        const count = filtered(t).length
        if (!count && t !== "all" && filter !== t) return null
        return (
          <button aria-pressed={t === filter} key={t} onClick={() => filterBy(t)}>
            {t === "all" ? "全部" : t === "unreviewed" ? "待细读" : names[t]}
            <span>{count}</span>
          </button>
        )
      })}
    </div>
  )
  const empty = (
    <div className="noMatch">
      {query ? <Search /> : <InboxIcon />}
      {query ? "找不到匹配的动态" : archive ? "还没有暂缓或归档的动态" : "当前分类暂无动态"}
      {(filter !== "all" || query) && (
        <button className="link" onClick={() => room.update({ search: "", filter: "all" })}>
          查看全部
        </button>
      )}
    </div>
  )

  if (!archive && !visible.length && !query && filter === "all")
    return <Following app={app} target={target} room={room} compact={opened} />

  const subjectId =
    target?.subject?.id ??
    (target?.goal?.bindings.length === 1 ? target.goal.bindings[0]?.entityId : undefined)
  const accountWatches = state.watches.filter(
    (w) => w.entityId === subjectId && w.query.provider === "rsshub",
  )
  return (
    <div className={"inbox" + (timeline ? " chronological" : "")}>
      <section className="stream" aria-label="动态列表">
        {filters}
        <div className="items" ref={list}>
          {!archive && !query && filter === "all" && accountWatches.length === 1 && (
            <WatchActivity watch={accountWatches[0]!} context="feed" />
          )}
          {!archive && !query && filter === "all" && <Mentions app={app} target={target} />}
          {filter === "unreviewed" && matches.length > 0 && (
            <p className="readingScope">
              这些材料仅做过初步分类或有来源修订。打开「来源与修订」核对，点「我知道了」可在当前目标下移出。
            </p>
          )}
          {timeline ? (
            <Timeline
              app={app}
              rows={matches}
              target={target}
              archive={archive}
              active={current}
              compact={opened}
              select={panel.open}
            />
          ) : (
            matches.map((row) => {
              const { event, primary } = row
              const Icon = kinds[primary.route]
              return (
                <button
                  key={keyOf(row)}
                  className={"item " + primary.route}
                  aria-pressed={current && keyOf(row) === keyOf(current) ? true : false}
                  onClick={() => panel.open(row)}
                >
                  <div className="itemTop">
                    <span className="route">
                      <Icon />
                      {names[primary.route]}
                    </span>
                    <span className="clip">{app.labels.get(row.entity.id)}</span>
                    <time>{formatElapsed(event.observedAt, state.now)}</time>
                  </div>
                  <h3>{event.title}</h3>
                  <div className="itemMeta">
                    <span className="clip">{primary.goalName}</span>
                    {readingHint(event, primary) && (
                      <span className="reviewHint">{readingHint(event, primary)}</span>
                    )}
                    {!goalId && !archive && row.assessments.length > 1 && (
                      <span>+{row.assessments.length - 1}</span>
                    )}
                    <span>·</span>
                    <span>{changeKinds[event.kind]}</span>
                    {event.revision > 1 && (
                      <span className="revision">
                        <History />
                        {event.revision} 版
                      </span>
                    )}
                  </div>
                </button>
              )
            })
          )}
          {!matches.length && empty}
        </div>
        {!timeline && (
          <div className="streamEnd">
            <Clock />
            下一次简报 {format(state.digestAt, "short")}
          </div>
        )}
      </section>
    </div>
  )
}

export function Article({
  row,
  app,
  room,
  back,
  tab: item,
  edit,
}: {
  row: View
  app: Controller
  room: ReadingRoom
  back: () => void
  tab: MessageTab
  edit: (next: MessageTab) => void
}) {
  const key = [row.event.id, row.event.revision, row.primary.goalId].join(":")
  const previous = item.article
  const article =
    previous?.key === key ? previous : { key, tab: "reason" as const, perspective: row.primary.goalId }
  const { tab, perspective: chosen } = article
  const setTab = (tab: "reason" | "evidence") => edit({ ...item, article: { ...article, tab } })
  const setChosen = (perspective: string) => edit({ ...item, article: { ...article, perspective } })
  const detail = useReadingScroll(room, "detail:" + key + ":" + tab, tab === "evidence")
  const [more, setMore] = useState(false)
  const [message, setMessage] = useState("")
  const { event, assessments } = row
  const a = assessments.find((x) => x.goalId === chosen) ?? row.primary
  const Icon = kinds[a.route]
  const send = async (action: FeedbackInput["action"]) => {
    setMessage("")
    try {
      await app.save({
        action: "feedback",
        entry: { eventId: event.id, goalId: a.goalId, revision: event.revision, action },
        stage: a.stage,
        goalVersion: a.goalVersion,
      })
      app.notify(action === "reset" ? "已恢复原判断" : a.goalName + " · " + feedbackActions[action])
      setMore(false)
      if (["resolved", "known", "later", "unrelated"].includes(action)) back()
    } catch (err) {
      setMessage(issue(err))
    }
  }
  return (
    <>
      <div className="readScroll" ref={detail}>
        <div className="articleMeta">
          <button
            className="articleSubject clip"
            onClick={() => app.inspect(row.entity.id)}
            title="查看画像"
          >
            {app.labels.get(row.entity.id)}
            <ChevronRight />
          </button>
          <span className={"label r-" + a.route}>
            <Icon />
            {routes[a.route]}
          </span>
          <span>{event.source}</span>
          <EvidenceLabel event={event} />
          <span>·</span>
          <time>{format(event.observedAt, "time")}</time>
        </div>
        <h2 className="storyTitle" dir="auto">
          {event.title}
        </h2>
        {readingHint(event, a) && (
          <p className="readingRationale">
            {readingHint(event, a)} · 原文中的限制或更正可能影响判断。
            <button className="link" onClick={() => setTab("evidence")}>
              核对来源
            </button>
          </p>
        )}
        {event.title !== event.summary && (
          <p className="abstract" dir="auto">
            {event.summary}
          </p>
        )}
        <BriefTranslation app={app} event={event} />
        <div className="tabs" role="group" aria-label="详情视图">
          <button aria-pressed={tab === "reason"} onClick={() => setTab("reason")}>
            <GitBranch />
            影响分析
          </button>
          <button aria-pressed={tab === "evidence"} onClick={() => setTab("evidence")}>
            <ScrollText />
            来源与修订 <span>{event.revision}</span>
          </button>
        </div>
        {tab === "reason" ? (
          <Analysis
            a={a}
            row={row}
            app={app}
            choose={(id) => {
              setChosen(id)
              setMessage("")
              setMore(false)
            }}
          />
        ) : (
          <Evidence app={app} event={event} />
        )}
      </div>
      <div className="respond">
        {message && <p role="alert">{message}</p>}
        <div className="respondTitle">
          <span className="clip">反馈给「{a.goalName}」</span>
          {a.feedback && (
            <button className="link" disabled={app.busy} onClick={() => void send("reset")}>
              <Undo2 />
              撤销反馈
            </button>
          )}
        </div>
        {more && (
          <div className="moreFeedback">
            {(["more", "less", "unrelated"] as const).map((k) => (
              <button className="secondary" key={k} disabled={app.busy} onClick={() => void send(k)}>
                {feedbackActions[k]}
              </button>
            ))}
          </div>
        )}
        <div className="feedback">
          <button className="primary" disabled={app.busy} onClick={() => void send("known")}>
            <Check />
            我知道了
          </button>
          <button className="secondary" disabled={app.busy} onClick={() => void send("later")}>
            <Timer />
            稍后提醒
          </button>
          <button className="secondary" disabled={app.busy} onClick={() => void send("resolved")}>
            <CheckCheck />
            已处理
          </button>
          <button
            aria-expanded={more}
            className="secondary"
            aria-label="更多反馈"
            onClick={() => setMore(!more)}
          >
            {more ? <ChevronUp /> : <Ellipsis />}
          </button>
        </div>
      </div>
    </>
  )
}

function Analysis({
  a,
  row,
  app,
  choose,
}: {
  a: Assessment
  row: View
  app: Controller
  choose: (id: string) => void
}) {
  const goal = app.state.goals.find((g) => g.id === a.goalId)!
  const { event } = row
  const t = a.timing
  const outdated = a.feedback?.action === "known" && a.feedback.stage !== a.stage
  const [error, setError] = useState("")
  async function relate(considerationId: string, effect: Judgement["effect"]) {
    setError("")
    try {
      await app.save({
        action: "judgement",
        entry: {
          goalId: a.goalId,
          goalVersion: a.goalVersion,
          eventId: event.id,
          revision: event.revision,
          considerationId,
          effect,
        },
      })
      app.notify(effect === "clear" ? "已取消关联" : "已在目标中记录判断依据")
    } catch (e) {
      setError(issue(e))
    }
  }
  return (
    <div className="analysis">
      <div className="perspective">
        <label>
          观察视角
          <span className="choice">
            <select value={a.goalId} aria-label="切换观察视角" onChange={(e) => choose(e.target.value)}>
              {row.assessments.map((item) => (
                <option key={item.goalId} value={item.goalId}>
                  {item.goalName}
                </option>
              ))}
            </select>
            <ChevronDown />
          </span>
        </label>
        <span className={"level p" + a.level}>
          {a.applicability === "no"
            ? "不适用"
            : a.level <= 1
              ? (a.requiresVerification ? "潜在" : "") + levels[a.level] + "影响"
              : levels[a.level]}
        </span>
      </div>
      <section className={"impactCard " + (a.route === "now" ? "hot" : "")}>
        <div className="path">
          <strong>{roles[a.binding.role]}</strong>
          {a.path.map((label, i) => (
            <span key={i}>
              {i > 0 && <ChevronRight />}
              {label}
            </span>
          ))}
        </div>
        <p>
          {a.reason}
          {a.applicability !== "no" && a.consequence}
        </p>
        <div className="why">
          <Sparkles />
          {a.explanation}
        </div>
        {a.applicability !== "no" && event.deadline && (
          <div className="budget">
            <div className="deadline">
              <span>行动期限</span>
              <strong>{format(event.deadline)}</strong>
            </div>
            {t.nowHours !== null && (
              <>
                <div className="deadline">
                  <span>所需工时（含缓冲）</span>
                  <strong>{a.binding.hours} 小时</strong>
                </div>
                {[t.nowHours, t.laterHours].map((n, i) => (
                  <div className="meter" key={i}>
                    <span>{i === 0 ? "现在开始" : "简报后开始"}</span>
                    <div>
                      <i
                        className={n < a.binding.hours ? "short" : ""}
                        style={{ width: (100 * n) / Math.max(t.nowHours!, a.binding.hours) + "%" }}
                      />
                    </div>
                    <b>{+n.toFixed(1)} 小时</b>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </section>
      <div className="goalNote">
        <div className="line">
          <button className="link" onClick={() => app.open({ type: "goal", goal })}>
            当前目标
            <FilePenLine />
          </button>
          <button className="link" onClick={() => app.inspect(row.entity.id, "proof")}>
            <History />
            对象历史
          </button>
        </div>
        <p>{goal.objective}</p>
        {error && <p role="alert">{error}</p>}
        {goal.considerations.map((c) => {
          const link = a.links.find((l) => l.considerationId === c.id)
          return (
            <section key={c.id} className="judgement">
              <p>
                <span>{questions[c.kind]}</span>
                {c.text}
              </p>
              {link?.outdated && (
                <p className="stale">
                  待复核 · 第 {link.revision} 版曾标为「{judgements[link.effect]}」
                  {link.consideration.text !== c.text && " · 原判断为“" + link.consideration.text + "”"}
                </p>
              )}
              <div className="judgementRow">
                <small>这条材料</small>
                {(["supports", "challenges", "context"] as const).map((k) => (
                  <button
                    key={k}
                    aria-pressed={!link?.outdated && link?.effect === k}
                    disabled={app.busy}
                    onClick={() => void relate(c.id, k)}
                  >
                    {judgements[k]}
                  </button>
                ))}
                {link && (
                  <button disabled={app.busy} onClick={() => void relate(c.id, "clear")}>
                    取消关联
                  </button>
                )}
              </div>
            </section>
          )
        })}
      </div>
      {a.feedback && (
        <p className="note">
          {outdated
            ? "处理阶段已变化，重新评估本次提醒。"
            : "上次反馈 · " + feedbackActions[a.feedback.action]}
        </p>
      )}
      {row.assessments.length > 1 && (
        <div className="related">
          <h4>其他视角</h4>
          {row.assessments
            .filter((o) => o.goalId !== a.goalId)
            .map((o) => (
              <button key={o.goalId} onClick={() => choose(o.goalId)}>
                {o.goalName}
                <span>{o.applicability === "no" ? "不适用" : routes[o.route]}</span>
                <ChevronRight />
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

function Evidence({ app, event }: { app: Controller; event: Change }) {
  const [history, setHistory] = useState<Change[]>([event])
  const [responses, showResponses] = useState<Feedback[]>([])
  const [error, setError] = useState("")
  useEffect(() => {
    if (app.busy) return
    let cancelled = false
    setError("")
    request<Change[]>(app.state.space, "history?id=" + encodeURIComponent(event.id))
      .then((data) => {
        if (cancelled) return
        if (data.some((entry) => entry.id === event.id && entry.revision === event.revision))
          setHistory(data)
        else setError("未找到对应版本，暂时保留正在阅读的内容。")
      })
      .catch((err) => {
        if (!cancelled) setError(issue(err))
      })
    request<Feedback[]>(app.state.space, "responses?id=" + encodeURIComponent(event.id))
      .then((data) => {
        if (!cancelled) showResponses(data)
      })
      .catch((err) => {
        if (!cancelled) setError(issue(err))
      })
    return () => {
      cancelled = true
    }
  }, [app.state.space, event.id, event.revision, app.busy])
  return (
    <div className="evidence">
      <div className="line">
        <span>
          {changeKinds[event.kind]} · {claims[event.certainty]}
        </span>
        <button className="link" onClick={() => app.open({ type: "record", event })}>
          <FilePenLine />
          补充或更正
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {history.map((c, i) => (
        <section key={c.revision}>
          <div className="line">
            <b>
              第 {c.revision} 版 {i === 0 ? "· 当前" : ""}
            </b>
            <time>{format(c.observedAt, "full")}</time>
          </div>
          <h3>{c.title}</h3>
          <div className="evidenceMeta">
            {c.source} · {claims[c.certainty]} · {c.scope === "*" ? "适用于全部" : c.scope || "范围未标注"}
          </div>
          <SourceMaterial key={c.id + ":" + c.revision} app={app} version={c} />
          {c.url && (
            <a href={c.url} target="_blank" rel="noopener noreferrer">
              打开原文 <ExternalLink />
            </a>
          )}
          {c.captureId && (
            <a
              href={"#" + c.captureId}
              onClick={(e) => {
                e.preventDefault()
                void request<unknown>(app.state.space, "capture?id=" + c.captureId)
                  .then((data) => {
                    const url = URL.createObjectURL(
                      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
                    )
                    const dl = document.createElement("a")
                    dl.href = url
                    dl.download = "quietowl-" + c.captureId + ".json"
                    dl.click()
                    window.setTimeout(() => URL.revokeObjectURL(url), 2000)
                  })
                  .catch((err) => setError(issue(err)))
              }}
            >
              下载采集记录
            </a>
          )}
        </section>
      ))}
      {!!responses.length && (
        <section>
          <h3>处理记录</h3>
          {responses.map(({ decision: d, revision, action, at }, i) => (
            <details className="feedbackHistory" key={i}>
              <summary>
                {d?.goalName ?? "当时的目标"} · {feedbackActions[action]} · 第 {revision} 版
              </summary>
              <p className="note">
                {format(at, "full")}
                {d && " · 目标第 " + d.goalVersion + " 版"}
              </p>
              {d && (
                <>
                  <p>
                    反馈时的判断为「{d.level}」 · {d.route}
                  </p>
                  <p>
                    {d.reason}
                    {d.explanation}
                  </p>
                  {d.nowHours !== null && d.laterHours !== null && (
                    <p className="note">
                      需要 {d.requiredHours} 小时，当时可用 {+d.nowHours.toFixed(1)} 小时，等到简报后可用{" "}
                      {+d.laterHours.toFixed(1)} 小时。
                    </p>
                  )}
                </>
              )}
            </details>
          ))}
        </section>
      )}
    </div>
  )
}
