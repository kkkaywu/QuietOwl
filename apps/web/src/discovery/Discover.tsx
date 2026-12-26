import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Radio } from "lucide-react"
import { catalog, xProfileUrl, type Query, type Provider } from "@quietowl/observation"
import type { Follow, Preview, Reply, Suggestion } from "@quietowl/application"
import { issue, request, type Controller } from "../ui.tsx"
import { defaultFollowName } from "../reading.ts"
import { Start } from "./Start.tsx"
import { Results } from "./Results.tsx"
import { Review } from "./Review.tsx"
import "./discovery.css"

export type SearchRow = {
  query: Query
  loading: boolean
  result?: Preview
  indices: number[]
  watch: boolean
}
export type Draft = Suggestion & { term: string; existingId?: string; separate: boolean }
export const queryKey = (q: Query) => q.provider + "\n" + q.target
// RSSHub and the official API are two readers for the same account panel.
export const panelFor = (id: Provider) => (id === "rsshub" ? "x" : id)
export const frequency: Record<number, string> = {
  30: "30 分钟",
  60: "1 小时",
  360: "6 小时",
  1440: "每天",
}
const steps = ["说说你想关注什么", "挑选来源", "确认添加"]

export function Discover({
  app,
  subjectId,
  xStart,
  onFinished,
  onProgress,
}: {
  onProgress: (progress: string) => void
  onFinished: (done: boolean) => void
  app: Controller
  subjectId: string
  xStart?: string
}) {
  const seed = app.state.entities.find((e) => e.id === subjectId)
  const [hasInput, setHasInput] = useState(false)
  const [stage, setStage] = useState(0)
  const [draft, setDraft] = useState<Draft>()
  const [rows, updateRows] = useState<Record<string, SearchRow>>({})
  const [selected, select] = useState<string>("news")
  const [error, setError] = useState("")
  const [saved, finish] = useState<Reply>()
  const added = app.targets.find((t) => t.subject && t.subject.id === saved?.entityId)
  const [sourceStep, setSourceStep] = useState(true)
  const [goal, editGoal] = useState({ id: "", version: 0, name: "", objective: "" })
  const [minutes, interval] = useState(360)
  const [profiles, setProfiles] = useState<string[]>([])
  const [paidWatch, allowPaidWatch] = useState(false)
  const [research, setResearch] = useState({ enabled: false, name: "", context: "" })
  const researchEdited = useRef(false)
  const binding = app.state.goals
    .find((g) => g.id === goal.id)
    ?.bindings.find((b) => b.entityId === draft?.existingId)
  const offerResearch =
    !!app.state.research &&
    draft?.kind === "person" &&
    (!binding || binding.role === "follows") &&
    !app.state.research.configured.includes(draft.existingId ?? "")
  const [requestedResearch, setRequestedResearch] = useState(false)
  const requests = useRef(new Map<string, AbortController>())
  const initialPlan = useRef(new Set<string>())
  const scroll = useRef<HTMLDivElement>(null)
  const chosen = Object.values(rows).filter((row) => row.watch || row.indices.length)
  const total = chosen.reduce((n, r) => n + r.indices.length, 0)
  const watches = chosen.filter((r) => r.watch).length
  const paid = chosen.some((r) => r.watch && r.query.provider === "x")
  const handles = [
    ...new Set([
      ...profiles,
      ...chosen.filter((r) => panelFor(r.query.provider) === "x").map((r) => r.query.target),
    ]),
  ]
  function changeProfile(handle: string, save: boolean) {
    setProfiles((old) => (save ? [...new Set([...old, handle])] : old.filter((h) => h !== handle)))
  }
  function stop() {
    requests.current.forEach((ctrl) => ctrl.abort())
    requests.current.clear()
  }
  useEffect(() => {
    const fetching = Object.values(rows).some((r) => r.loading)
    onProgress(
      stage === 3
        ? ""
        : stage === 2
          ? "待确认"
          : stage === 1
            ? fetching
              ? "查找中"
              : "待挑选"
            : hasInput
              ? "草稿"
              : "",
    )
  }, [hasInput, stage, rows, onProgress])
  useEffect(() => stop, [])
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
    setError("")
  }, [stage])
  function update(key: string, data: Partial<SearchRow>) {
    updateRows((old) => (old[key] ? { ...old, [key]: { ...old[key], ...data } } : old))
  }
  function read(
    spec: Query,
    context: string,
    options: { focus?: boolean; retry?: boolean; paidPreview?: boolean } = {},
  ) {
    const { focus, retry, paidPreview } = options
    const query = { ...spec, target: spec.target.trim() }
    const key = queryKey(query)
    if (focus) select(key)
    if (!retry && rows[key]) return
    // Visits to the X panel never make a paid request. Only the priced preview button opts in.
    if (query.provider === "x" && !paidPreview) {
      updateRows((old) => ({ ...old, [key]: { query, loading: false, indices: [], watch: false } }))
      return
    }
    requests.current.get(key)?.abort()
    const ctrl = new AbortController()
    requests.current.set(key, ctrl)
    updateRows((old) => ({ ...old, [key]: { query, loading: true, indices: [], watch: false } }))
    request<Preview>(
      "personal",
      "preview",
      { query, context, allowPaidXRead: query.provider === "x" && paidPreview ? true : undefined },
      ctrl.signal,
    )
      .then((result) => {
        if (!ctrl.signal.aborted) update(key, { loading: false, result })
      })
      .catch((e) => {
        if (!ctrl.signal.aborted)
          update(key, { loading: false, result: { status: "error", error: issue(e) } })
      })
      .finally(() => {
        if (requests.current.get(key) === ctrl) requests.current.delete(key)
      })
  }
  function begin(value: Draft, plans: Query[]) {
    const reuse =
      draft &&
      draft.name === value.name &&
      draft.kind === value.kind &&
      draft.term === value.term &&
      draft.url === value.url &&
      draft.xHandle === value.xHandle &&
      draft.xByName === value.xByName &&
      draft.existingId === value.existingId &&
      draft.objective === value.objective
    const planned = new Set(plans.map(queryKey))
    if (!reuse || !plans.length) {
      stop()
      updateRows({})
      setProfiles(value.xHandle ? [value.xHandle] : [])
    } else if (
      planned.size !== initialPlan.current.size ||
      [...initialPlan.current].some((k) => !planned.has(k))
    ) {
      for (const [key, ctrl] of requests.current) if (!planned.has(key)) ctrl.abort()
      updateRows((old) => Object.fromEntries(Object.entries(old).filter(([k]) => planned.has(k))))
      setProfiles(value.xHandle ? [value.xHandle] : [])
    }
    initialPlan.current = planned
    if (!reuse || !plans.length) {
      researchEdited.current = false
      setResearch({ enabled: false, name: value.name, context: "" })
    }
    allowPaidWatch(false)
    setDraft(value)
    const old = app.state.goals.find(
      (g) => g.active && g.bindings.some((b) => b.entityId === value.existingId && b.role === "follows"),
    )
    if (!reuse)
      editGoal({
        id: old?.id ?? "",
        version: old?.version ?? 0,
        name: defaultFollowName(value.name),
        objective: value.objective,
      })
    setSourceStep(!!plans.length)
    setStage(plans.length ? 1 : 2)
    if (!plans.length) return
    const direct = plans.find((q) => catalog[q.provider].input !== "keyword")
    select(value.xByName ? "x" : direct || plans.length === 1 ? queryKey(direct ?? plans[0]!) : "overview")
    for (const q of plans)
      read(q, value.objective, { retry: !reuse || rows[queryKey(q)]?.result?.status === "error" })
  }
  async function confirm() {
    if (!draft || (paid && !paidWatch)) return
    setError("")
    if (chosen.length > 20 || handles.length > 20) {
      setError("一次最多选择 20 条来源，请分批添加。")
      return
    }
    if (
      goal.id &&
      !app.state.goals.some((g) => g.id === goal.id && g.active && g.version === goal.version)
    ) {
      setError("目标已变化，请重新选择")
      return
    }
    try {
      const command: Follow = {
        action: "follow",
        research:
          offerResearch && research.enabled
            ? { name: research.name.trim(), context: research.context.trim() }
            : undefined,
        subject: { name: draft.name, kind: draft.kind },
        existingId: draft.existingId,
        separate: draft.separate,
        minutes,
        goal: goal.id
          ? { id: goal.id, version: goal.version }
          : { name: goal.name, objective: goal.objective },
        withoutSources: !chosen.length,
        xProfiles: handles,
        allowPaidXWatch: paid && paidWatch ? true : undefined,
        selections: chosen.map((r) => {
          if (r.result?.status !== "ok") throw Error("请核对选择的来源")
          return { previewId: r.result.id, watch: r.watch, indices: r.indices }
        }),
      }
      const result = await app.save(command)
      setRequestedResearch(!!command.research)
      stop()
      finish(result)
      onFinished(true)
      setStage(3)
    } catch (e) {
      const message = issue(e)
      if (e instanceof Error && "expired" in e && Array.isArray(e.expired)) {
        // Do not transfer item indexes or watch selections to a different public snapshot.
        const expired = new Set(e.expired)
        const keys = chosen
          .filter((row) => row.result?.status === "ok" && expired.has(row.result.id))
          .map((row) => queryKey(row.query))
        for (const key of keys)
          update(key, {
            indices: [],
            watch: false,
            result: { status: "error", error: "这项预览已过期，请重新查询并核对。其他有效选择已保留。" },
          })
        select(keys[0] ?? "overview")
        setStage(1)
      } else setError(message)
    }
  }
  const search = (q: Query, retry = false) => {
    if (draft) read(q, draft.objective, { focus: true, retry })
  }
  const view = (id: Provider) =>
    select(Object.keys(rows).find((k) => panelFor(rows[k]!.query.provider) === id) ?? id)
  const selectedId = panelFor(
    rows[selected]?.query.provider ?? (Object.hasOwn(catalog, selected) ? (selected as Provider) : "news"),
  )
  return (
    <div className="discover">
      <div className="discScroll" ref={scroll}>
        {stage < 3 && (
          <ol className="progressTrail" aria-label="添加步骤">
            {steps.map((label, i) => (
              <li
                key={label}
                aria-current={stage === i ? "step" : undefined}
                className={stage > i ? "passed" : ""}
              >
                <span>{stage > i ? <Check /> : i + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        )}
        {stage !== 3 && (
          <div hidden={stage !== 0}>
            <Start onDraft={setHasInput} app={app} seed={seed} xStart={xStart} begin={begin} />
          </div>
        )}
        {stage === 1 && draft && (
          <Results
            app={app}
            draft={draft}
            rows={rows}
            selected={selected}
            selectedId={selectedId}
            select={select}
            view={view}
            update={update}
            search={search}
            profiles={handles}
            changeProfile={changeProfile}
            previewX={(handle) =>
              read({ provider: "x", target: handle }, draft.objective, {
                focus: true,
                retry: true,
                paidPreview: true,
              })
            }
          />
        )}
        {stage === 2 && draft && (
          <Review
            app={app}
            research={offerResearch ? research : undefined}
            setResearch={(value) => {
              researchEdited.current = true
              setResearch(value)
            }}
            draft={draft}
            goal={goal}
            editGoal={editGoal}
            chosen={chosen}
            minutes={minutes}
            interval={interval}
            profiles={handles}
            paidWatch={paidWatch}
            allowPaidWatch={allowPaidWatch}
          />
        )}
        {stage === 3 && draft && saved && (
          <div className="discCard successCard">
            <CheckCircle2 className="successIcon" />
            <h2>已添加「{draft.name}」</h2>
            {requestedResearch && <p>后台已安排公开资料调研，进度和出处会显示在人物画像中。</p>}
            {!!handles.length && (
              <p className="xSummary">
                已保存 X 主页
                {handles.map((handle) => (
                  <a
                    className="xLink"
                    key={handle}
                    href={xProfileUrl(handle)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    @{handle} ↗
                  </a>
                ))}
              </p>
            )}
            <p>
              {saved.watchCount
                ? "新增 " +
                  saved.watchCount +
                  " 条监控，" +
                  (minutes === 1440 ? "每天" : "每 " + frequency[minutes]) +
                  " 检查一次。"
                : "没有新增定时监控。"}
              {Array.isArray(saved.changed) && saved.changed.length
                ? "已收录或更新 " + saved.changed.length + " 条动态。"
                : "暂时没有新增动态。"}
            </p>
            <div className="line">
              <button
                className="secondary"
                onClick={() => {
                  updateRows({})
                  setDraft(undefined)
                  setProfiles([])
                  allowPaidWatch(false)
                  finish(undefined)
                  onFinished(false)
                  setStage(0)
                  if (subjectId || xStart !== undefined) {
                    onFinished(true)
                    app.navigate("discover")
                  }
                }}
              >
                继续添加
              </button>
              <button
                className="primary"
                onClick={() => {
                  if (Array.isArray(saved.changed) && saved.changed[0])
                    app.focus(saved.changed[0], added?.id ?? saved.id)
                  else if (added) app.navigate("briefs", added.id)
                  else app.navigate(saved.watchCount ? "sources" : "goals")
                }}
              >
                {Array.isArray(saved.changed) && saved.changed.length
                  ? "查看简报"
                  : added
                    ? "查看关注"
                    : saved.watchCount
                      ? "管理监控"
                      : "查看目标与对象"}
                <ArrowRight />
              </button>
            </div>
          </div>
        )}
      </div>
      {(stage === 1 || stage === 2) && (
        <div className={"discoveryFoot" + (handles.length ? " withProfiles" : "")}>
          {error && <p role="alert">{error}</p>}
          <button
            className="secondary"
            disabled={app.busy}
            onClick={() => {
              allowPaidWatch(false)
              setStage(stage === 2 && sourceStep ? 1 : 0)
            }}
          >
            <ArrowLeft />
            {stage === 2 && sourceStep ? "返回挑选" : "修改对象"}
          </button>
          <span aria-live="polite">
            <Radio />
            {handles.length > 0 && handles.length + " 个主页 · "}
            {watches} 条监控 · {total} 篇材料
          </span>
          {stage === 1 ? (
            <button
              className={chosen.length || handles.length ? "primary" : "secondary"}
              onClick={() => {
                if (!researchEdited.current)
                  setResearch((r) => ({ ...r, enabled: !!app.state.research?.auto && chosen.length > 0 }))
                setStage(2)
              }}
            >
              {chosen.length ? "下一步" : handles.length ? "下一步 · 仅保存主页" : "只添加对象"}
              <ArrowRight />
            </button>
          ) : (
            <button
              className="primary"
              disabled={
                app.busy ||
                (offerResearch && research.enabled && !research.name.trim()) ||
                (paid && !paidWatch) ||
                (!goal.id && (!goal.name.trim() || !goal.objective.trim()))
              }
              onClick={() => void confirm()}
            >
              <Check />
              {app.busy ? "保存中…" : "确认添加"}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
