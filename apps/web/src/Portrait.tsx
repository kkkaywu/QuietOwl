import { useEffect, useState, type ReactNode } from "react"
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  CircleHelp,
  Link2,
  Quote,
  Radio,
  SlidersHorizontal,
} from "lucide-react"
import type { ObjectHistory, PortraitNotes } from "@quietowl/application"
import { views, type View } from "@quietowl/attention"
import { changeKinds, claims, entityKinds } from "@quietowl/ontology"
import { providers, xProfileUrl } from "@quietowl/observation"
import {
  archived,
  includesSubject,
  useReadingScroll,
  type ProfileTab,
  type PortraitPage,
  type ReadingRoom,
  type ReadingTarget,
} from "./reading.ts"
import { format, issue, request, type Controller } from "./ui.tsx"
import { GoalLinks } from "./FollowSettings.tsx"
import { Research, useResearch } from "./Research.tsx"
import "./portrait.css"

type Entry = ObjectHistory["entries"][number]
type History = ObjectHistory & { notes?: PortraitNotes; notesUnavailable?: boolean }
type Props = {
  tab: ProfileTab
  app: Controller
  room: ReadingRoom
  target?: ReadingTarget
  archive: boolean
  edit: (next: ProfileTab) => void
  open: (row: View) => void
}
const refId = (entry: Entry) => "record:" + entry.id + ":" + entry.revision
const reference = (id: string) => "source:" + id
function initials(name: string) {
  const parts = (name.match(/[（(](.+?)[）)]/)?.[1] ?? name).replace(/^@/, "").split(/\s+/)
  return parts.length > 1
    ? parts
        .slice(0, 2)
        .map((t) => Array.from(t)[0])
        .join("")
        .toUpperCase()
    : (Array.from(parts[0] ?? "")[0] ?? "").toUpperCase()
}

export function Portrait(props: Props) {
  const { app, tab } = props
  const { entityId: id } = tab
  const { briefs } = app.state
  const version = briefs
    .filter((b) => b.entity.id === id)
    .map((b) => b.event.id + ":" + b.event.revision)
    .sort()
    .join(",")
  return <PortraitLoader key={version} {...props} />
}

function PortraitLoader(props: Props) {
  const { space } = props.app.state
  const id = props.tab.entityId
  const [history, setHistory] = useState<History>()
  const [after, more] = useState("")
  const [attempt, retry] = useState(0)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    const abort = new AbortController()
    setError("")
    setBusy(true)
    const params = new URLSearchParams({ id, portrait: "1" })
    if (after) params.set("after", after)
    request<History>(space, "object?" + params, undefined, abort.signal)
      .then((data) => {
        if (abort.signal.aborted) return
        setHistory((prev) =>
          after && prev ? { ...prev, entries: [...prev.entries, ...data.entries], next: data.next } : data,
        )
      })
      .catch((err) => {
        if (!abort.signal.aborted) setError(issue(err))
      })
      .finally(() => {
        if (!abort.signal.aborted) setBusy(false)
      })
    return () => abort.abort()
  }, [space, id, after, attempt])
  const status = busy ? (
    <p className="portraitWait" role="status">
      正在读取资料…
    </p>
  ) : error ? (
    <p role="alert" className="portraitWait">
      {error}{" "}
      <button className="link" onClick={() => retry((t) => t + 1)}>
        重试
      </button>
    </p>
  ) : (
    history?.next && (
      <button className="link moreHistory" onClick={() => more(history.next!)}>
        查看更早的记录
      </button>
    )
  )
  return history ? <Profile {...props} data={history} status={status} /> : status
}

function Profile({
  tab,
  app,
  room,
  archive,
  target,
  open,
  edit,
  data,
  status,
}: Props & { data: History; status: ReactNode }) {
  const { entityId: id, selection } = tab
  const { page, evidence } = selection
  const { entities, watches, xProfiles } = app.state
  const entity = entities.find((e) => e.id === id)!
  const person = entity.kind === "person"
  const direct = app.targets.some((t) => t.subject?.id === id)
  const research = useResearch(app, id, person && direct)
  const researched = research.data?.job
  const profiles = xProfiles.filter((p) => p.entityId === id)
  const relations = watches.filter((w) => w.entityId === id || w.channelId === id)
  const headings: Record<PortraitPage, string> = {
    home: person ? "人物画像" : entityKinds[entity.kind] + "概览",
    views: person ? "观点脉络" : "变化脉络",
    ties: person ? "关系与经历" : "关联对象",
    proof: "材料与出处",
  }
  const entries = data.entries.filter((e) => e.current)
  const local = entries.filter((e) => !person || e.kind === "position")
  const latest = local[0] ?? entries[0]
  const supplement = data.notes
  const notes = selection.extra === false ? undefined : supplement
  const topics = notes?.topics ?? []
  const recent = entries.filter((e) => topics.length > 0 || e !== latest).slice(0, 3)
  const topic = topics.find((t) => t.name === selection.topic) ?? topics[0]
  const update = (changes: Partial<ProfileTab["selection"]>) =>
    edit({ ...tab, selection: { ...selection, ...changes } })
  function go(page: PortraitPage, topic = selection.topic) {
    update({ page, topic, evidence: undefined })
  }
  const scroll = useReadingScroll(
    room,
    ["profile", id, page, selection.topic ?? "", evidence?.ids.join(",") ?? "", !!notes].join(":"),
  )
  function see(ids: string[], label = "查看依据") {
    return (
      <button
        className="profileLink"
        onClick={() =>
          update({
            page: "proof",
            evidence: { ids, from: page === "proof" ? (evidence?.from ?? "home") : page },
          })
        }
      >
        {label}
        <ChevronRight />
      </button>
    )
  }
  const empty = (
    <div className="profileEmpty">
      <BookOpen />
      还没有关于它的材料。
    </div>
  )
  const channel = (
    <div className="portraitAccounts">
      {profiles.map((p) => (
        <a key={p.handle} href={xProfileUrl(p.handle)} target="_blank" rel="noreferrer noopener">
          X · @{p.handle}
          <ArrowUpRight />
        </a>
      ))}
    </div>
  )
  const localCount = (data.next ? "已加载 " : "本地收录 ") + entries.length + " 条"
  return (
    <section className="portrait" aria-label={"对象情报 " + app.labels.get(id)}>
      <div className="profileHeader">
        <div className="identityLine">
          <div aria-hidden="true" className="profileAvatar">
            {initials(entity.name)}
          </div>
          <div className="identityNames">
            <h2>{app.labels.get(id)}</h2>
            {profiles.length ? channel : <small>{entityKinds[entity.kind]}</small>}
          </div>
          {direct && (
            <button
              className="icon profileSettings"
              aria-label="打开关注设置"
              title="管理关注"
              onClick={() => app.inspect(id, "manage")}
            >
              <SlidersHorizontal />
            </button>
          )}
        </div>
        {notes && (
          <p className="portraitIntro">
            {researched && <small>手工资料 · </small>}
            {notes.intro.text} {see(notes.intro.refs.map(reference), "身份依据")}
          </p>
        )}
        <div className="profileScope">
          <span>{localCount}</span>
          {supplement && (
            <button
              role="switch"
              aria-checked={!!notes}
              aria-label={
                researched
                  ? "显示 " + supplement.sources.length + " 份手工资料"
                  : "加入 " + supplement.sources.length + " 份公开资料"
              }
              onClick={() => update({ extra: !notes, topic: undefined, evidence: undefined })}
            >
              <i aria-hidden="true" />
              {researched
                ? "显示 " + supplement.sources.length + " 份手工资料"
                : "加入 " + supplement.sources.length + " 份公开资料"}
            </button>
          )}
        </div>
        {data.notesUnavailable && <p className="note">补充资料暂不可用，当前只展示已收录的记录。</p>}
      </div>
      <div role="group" className="profilePages" aria-label="画像视图">
        {(Object.keys(headings) as PortraitPage[]).map((key) => (
          <button key={key} aria-pressed={page === key} onClick={() => go(key)}>
            {headings[key]}
          </button>
        ))}
      </div>
      <div ref={scroll} className="profileScroll" key={page}>
        {!evidence && (
          <Research
            {...{
              id,
              app,
              page,
              go,
              research,
              name: entity.name,
              notesCount: supplement?.sources.length ?? 0,
            }}
          />
        )}
        {page === "home" && (
          <>
            {topics[0] ? (
              <section>
                <h3>{researched ? "手工整理的议题" : "核心议题"}</h3>
                <div className="profileFeature">
                  <small>{topics[0].name}</small>
                  <h4>{topics[0].title}</h4>
                  <p>{topics[0].summary}</p>
                  <div className="profileActions">
                    <button className="profileLink" onClick={() => go("views", topics[0]!.name)}>
                      展开观点脉络
                      <ChevronRight />
                    </button>
                    {see(
                      topics[0].points.map((p) => reference(p.ref)),
                      topics[0].points.length + " 份依据",
                    )}
                  </div>
                </div>
                {topics.slice(1).map((t) => (
                  <button className="profileRow" key={t.name} onClick={() => go("views", t.name)}>
                    <span>
                      <small>{t.name}</small>
                      <strong>{t.title}</strong>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              </section>
            ) : latest ? (
              <section>
                <h3>{latest.kind === "position" ? "已记录的观点" : "最近收录"}</h3>
                <div className="profileFeature">
                  <small>
                    {latest.source} · {format(latest.observedAt, "date")}
                  </small>
                  <h4 dir="auto">{latest.title}</h4>
                  {latest.title !== latest.summary && <p dir="auto">{latest.summary}</p>}
                  {see([refId(latest)])}
                </div>
              </section>
            ) : (
              !researched && empty
            )}
            {notes?.relationships.length ? (
              <section>
                <div className="profileActions">
                  <h3>关系与经历</h3>
                  <button className="profileLink" onClick={() => go("ties")}>
                    查看全部
                    <ChevronRight />
                  </button>
                </div>
                {notes.relationships.slice(0, 2).map((r, i) => (
                  <div className="profileRelation" key={i}>
                    <strong>{r.name}</strong>
                    <p>{r.text}</p>
                    {see(r.refs.map(reference))}
                  </div>
                ))}
              </section>
            ) : null}
            {recent.length > 0 && (
              <section>
                <div className="profileActions">
                  <h3>本地材料</h3>
                  <button className="profileLink" onClick={() => go("proof")}>
                    查看出处
                    <ChevronRight />
                  </button>
                </div>
                {recent.map((e) => (
                  <button
                    key={refId(e)}
                    className="profileRow"
                    onClick={() => update({ page: "proof", evidence: { ids: [refId(e)], from: "home" } })}
                  >
                    <span>
                      <small>
                        {format(e.observedAt, "date")} · {e.source}
                      </small>
                      <strong dir="auto">{e.title}</strong>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              </section>
            )}
            {person && (
              <div className="caution">
                <CircleHelp />
                <span>{notes?.limit ?? "单条记录无法确认完整履历或长期立场。"}</span>
              </div>
            )}
          </>
        )}
        {page === "views" && (
          <>
            {topic && (
              <section>
                <div role="group" aria-label="选择议题" className="topicPicker">
                  {topics.map((t) => (
                    <button key={t.name} aria-pressed={topic === t} onClick={() => go("views", t.name)}>
                      {t.name}
                    </button>
                  ))}
                </div>
                <div className="profileFeature">
                  <small>资料归纳</small>
                  <h4>{topic.title}</h4>
                  <p>{topic.summary}</p>
                  <p className="topicLimit">{topic.limit}</p>
                </div>
                <div className="profilePath">
                  {topic.points.map((p, i) => {
                    const s = notes!.sources.find((s) => s.id === p.ref)!
                    return (
                      <div key={i}>
                        <small>
                          {s.date} · {s.type}
                        </small>
                        <h4>{p.title}</h4>
                        <p>{p.text}</p>
                        {see([reference(p.ref)], s.publisher + " · 查看依据")}
                      </div>
                    )
                  })}
                </div>
              </section>
            )}
            {local.length ? (
              <section>
                <h3>{person ? "本地观点记录" : "本地记录"} · 按收录时间</h3>
                <div className="profilePath">
                  {[...local].reverse().map((e) => (
                    <div key={refId(e)}>
                      <small>
                        {format(e.observedAt, "date")} · {claims[e.certainty]}
                      </small>
                      <h4 dir="auto">{e.title}</h4>
                      {e.title !== e.summary && <p dir="auto">{e.summary}</p>}
                      {see([refId(e)], "查看第 " + e.revision + " 版依据")}
                    </div>
                  ))}
                </div>
              </section>
            ) : (
              !topic &&
              !researched?.statements.some((f) => f.kind === "speech") && (
                <div className="profileEmpty">
                  <Quote />
                  {person ? "还没有明确记录的观点。查看原始材料可以了解上下文。" : "暂无变化记录。"}
                  <button className="profileLink" onClick={() => go("proof")}>
                    材料与出处
                    <ChevronRight />
                  </button>
                </div>
              )
            )}
          </>
        )}
        {page === "ties" && (
          <>
            {notes?.relationships.map((r, i) => (
              <section className="profileRelation" key={i}>
                <small>{r.role}</small>
                <h3>{r.name}</h3>
                <p>{r.text}</p>
                {see(r.refs.map(reference), r.refs.length + " 份依据")}
              </section>
            ))}
            {relations.length > 0 && (
              <section>
                <h3>关联来源</h3>
                {relations.map((w) => {
                  const source = w.channelId === id
                  const other = entities.find((e) => e.id === (source ? w.entityId : w.channelId))!
                  return (
                    <button
                      key={w.id}
                      className="profileRow"
                      onClick={() => app.inspect(other.id, source ? "home" : "ties")}
                    >
                      <span>
                        <small>
                          {source ? "为此对象提供材料" : "从这里收集材料"} · {providers[w.query.provider]}
                        </small>
                        <strong>{other.name}</strong>
                      </span>
                      <ChevronRight />
                    </button>
                  )
                })}
              </section>
            )}
            {!notes?.relationships.length && !relations.length && (
              <div className="profileEmpty">
                <Link2 />
                暂无有出处的关系记录。
              </div>
            )}
            {entity.kind === "channel" && !entries.length && empty}
            {person && (
              <div className="caution">
                <CircleHelp />
                {notes?.limit ?? "仅凭提及、引用或共同出现，无法确认任职或合作关系。"}
              </div>
            )}
            <GoalLinks app={app} id={id} />
          </>
        )}
        {page === "proof" && (
          <Materials {...{ data, notes, app, target, archive, open, evidence, go, headings, status }} />
        )}
        {supplement && notes && (
          <footer className="profileDate">
            补充资料截至{" "}
            {notes.sources
              .map((s) => s.date)
              .sort()
              .at(-1)}{" "}
            · 本机资料
          </footer>
        )}
      </div>
    </section>
  )
}

function Materials({
  data,
  notes,
  app,
  target,
  archive,
  open,
  evidence,
  go,
  headings,
  status,
}: Pick<Props, "app" | "target" | "archive" | "open"> & {
  data: History
  notes?: PortraitNotes
  evidence: ProfileTab["selection"]["evidence"]
  go: (page: PortraitPage) => void
  headings: Record<PortraitPage, string>
  status: ReactNode
}) {
  const rows = new Map(views(app.state.briefs).map((row) => [row.event.id, row]))
  const local = data.entries.filter((e) => !evidence || evidence.ids.includes(refId(e)))
  const additional = notes?.sources.filter((s) => !evidence || evidence.ids.includes(reference(s.id))) ?? []
  return (
    <>
      {evidence && (
        <div className="profileActions">
          <button className="profileLink" onClick={() => go(evidence.from)}>
            <ArrowLeft />
            返回{headings[evidence.from]}
          </button>
          <button className="profileLink" onClick={() => go("proof")}>
            全部材料
          </button>
        </div>
      )}
      {!!additional.length && (
        <section>
          <h3>补充的公开资料</h3>
          {additional.map((s) => (
            <article className="sourceRecord" key={s.id}>
              <small>
                {s.date} · {s.type}
              </small>
              <h4>{s.title}</h4>
              <p>{s.summary}</p>
              <small>{s.location}</small>
              <a href={s.url} target="_blank" rel="noopener noreferrer">
                {s.publisher}
                <ArrowUpRight />
              </a>
            </article>
          ))}
        </section>
      )}
      {!!local.length && (
        <section>
          <h3>材料时间线</h3>
          {local.map((e) => {
            const row = rows.get(e.id)
            const goal = target?.goal
            const inGoal = row?.assessments.find((a) => a.goalId === goal?.id)
            const a = inGoal ?? row?.primary
            const sameView =
              row &&
              a &&
              includesSubject(target, row.entity.id) &&
              (!goal || inGoal) &&
              archive === archived(a)
            return (
              <article className="sourceRecord" key={refId(e)}>
                <small>
                  {format(e.observedAt, "full")} 收录 · 第 {e.revision} 版{!e.current && " · 已修订"}
                  {a && archived(a) ? " · " + (a.route === "later" ? "已暂缓" : "已归档") : ""}
                </small>
                <h4 dir="auto">{e.title}</h4>
                {e.title !== e.summary && <p dir="auto">{e.summary}</p>}
                <small>
                  {e.source} · {claims[e.certainty]} · {changeKinds[e.kind]}
                  {e.scope && " · " + (e.scope === "*" ? "适用于全部" : e.scope)}
                </small>
                <div className="profileActions">
                  {row && a && (
                    <button
                      className="profileLink"
                      onClick={() => {
                        if (sameView) open({ ...row, primary: a })
                        else app.focus(e.id, a.goalId, archived(a))
                      }}
                    >
                      查看当前影响
                      <ChevronRight />
                    </button>
                  )}
                  {e.url && (
                    <a href={e.url} target="_blank" rel="noreferrer noopener">
                      打开原文
                      <ArrowUpRight />
                    </a>
                  )}
                </div>
              </article>
            )
          })}
        </section>
      )}
      {!local.length && !additional.length && (
        <p className="profileEmpty">
          <Radio />
          {evidence ? "当前记录中未找到所引用的版本。" : "还没有关于它的材料。"}
        </p>
      )}
      {(!evidence || (!local.length && !additional.length)) && status}
    </>
  )
}
