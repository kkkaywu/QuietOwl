import { useEffect, useRef, useState } from "react"
import {
  ArrowUpRight,
  BookOpenCheck,
  ChevronRight,
  History,
  LoaderCircle,
  Pause,
  Play,
  RefreshCw,
  Settings2,
} from "lucide-react"
import type { ResearchView, ResearchConfig, ResearchCommand, ResearchExcerpt } from "@quietowl/application"
import { format, issue, request, type Controller } from "./ui.tsx"
import { ResearchFields } from "./ResearchFields.tsx"
import { Translation } from "./Translation.tsx"
import type { PortraitPage } from "./reading.ts"

type Job = NonNullable<ResearchView["job"]>
type Source = Job["sources"][number]
type Finding = Source["findings"][number]
type Send = (command: ResearchCommand) => Promise<boolean>

export function useResearch(app: Controller, id: string, eligible: boolean) {
  const { refresh, state } = app
  const enabled = eligible && state.space === "personal" && !!state.research
  const [data, show] = useState<ResearchView>()
  const [busy, lock] = useState(false)
  const [failure, fail] = useState("")
  const [retry, reload] = useState(0)
  const waiting = useRef(false)
  const processing = useRef(false)
  useEffect(() => {
    if (!enabled) return
    const cancel = new AbortController()
    let timer: number | undefined
    async function load() {
      try {
        const value = await request<ResearchView>(
          "personal",
          "research?id=" + encodeURIComponent(id),
          undefined,
          cancel.signal,
        )
        if (cancel.signal.aborted) return
        show(value)
        const active = value.job?.status === "running" || value.job?.status === "queued"
        if (!active && processing.current) void refresh()
        processing.current = active
        if (active) timer = window.setTimeout(load, 1400)
      } catch (error) {
        if (!cancel.signal.aborted) fail(issue(error))
      }
    }
    void load()
    return () => {
      cancel.abort()
      clearTimeout(timer)
    }
  }, [enabled, id, retry, refresh, state.now])
  const retryRead = () => {
    fail("")
    reload((n) => n + 1)
  }
  const send: Send = async (command) => {
    if (waiting.current || !enabled) return false
    waiting.current = true
    lock(true)
    fail("")
    try {
      await request("personal", "research", command)
      reload((n) => n + 1)
      await refresh()
      return true
    } catch (error) {
      fail(issue(error))
      return false
    } finally {
      lock(false)
      waiting.current = false
    }
  }
  return { enabled, data, busy, failure, send, retryRead }
}

type Props = {
  id: string
  name: string
  app: Controller
  notesCount: number
  page: PortraitPage
  go: (next: PortraitPage) => void
  research: ReturnType<typeof useResearch>
}
export function Research({ id, name, page, go, research, notesCount, app }: Props) {
  const { data, busy, send, failure, retryRead } = research
  const [editing, edit] = useState(false)
  if (!research.enabled || (data && !data.direct)) return null
  const job = data?.job
  const top = page === "home"
  const error = failure && (
    <p role="alert">
      {failure}{" "}
      <button className="link" onClick={retryRead}>
        重新读取
      </button>
    </p>
  )
  if (!data) return top && error
  if (!job && !top) return null
  const active = job?.status === "running" || job?.status === "queued"
  const paused = job?.status === "paused"
  const included = job?.sources.filter((s) => s.included) ?? []
  const noteCount = included.filter((s) => s.via === "notes").length
  const pending =
    job?.sources.filter((s) => !s.included && !s.choice && s.reason !== "missing" && s.findings.length) ??
    []
  const highlights = job?.statements ?? []
  const remarks = highlights.filter((f) => f.kind === "speech")
  const roles = highlights.filter((f) => f.kind !== "speech")
  const report = job?.report
  const changes = job?.versions[0]
  const unseen = job && job.version > job.seen && changes?.delta.reason === "research"
  const showConfigure = () => edit(!editing)
  const settings = editing && (
    <Configure {...{ name, id, notesCount, data, busy, send }} close={() => edit(false)} />
  )
  if (!job)
    return (
      <section className="research researchStart">
        <div className="researchTitle">
          <h3>
            <BookOpenCheck />
            公开资料调研
          </h3>
          <button className="profileLink" onClick={showConfigure}>
            {editing ? "收起" : "开启自动调研"}
            <ChevronRight />
          </button>
        </div>
        {!editing && <p>查找本人的公开发言、项目与经历。每条摘录都能追溯到原文。</p>}
        {settings}
        {error}
      </section>
    )
  if (!top) {
    if (page === "proof")
      return (
        <section className="research">
          <h3>调研材料 · {job.sources.length}</h3>
          <p>姓名相同的材料需要你核对。确认只对当前版本生效，排除将停止读取这个来源。</p>
          {error}
          {!job.sources.length && <p>{active ? "正在核对原文…" : "暂未取得可核对的原文。"}</p>}
          {[...pending, ...job.sources.filter((s) => !pending.includes(s))].map((source) => (
            <Evidence key={source.key + ":" + source.revision} {...{ source, busy, id, send }} />
          ))}
        </section>
      )
    const rows = page === "views" ? remarks : roles
    if (!rows.length) return null
    return (
      <section className="research">
        <h3>
          {page === "views" ? "本人发言摘录" : "公开职责与项目"} · {rows.length}
        </h3>
        <p>
          {page === "views"
            ? "仅收录有明确发言人标记的原文，按资料发表日期排列。"
            : "以下是发布者在当时的记载。不同日期和说法分别列出，当前职务有待核实。"}
        </p>
        {[...rows]
          .sort((a, b) => published(job, b).localeCompare(published(job, a)))
          .map((row) => (
            <Excerpt key={row.key} {...{ row, job, app, id }} />
          ))}
      </section>
    )
  }
  const summary = [roles.find((f) => f.kind === "role") ?? roles[0], remarks[0]].filter((f) => !!f)
  const current = job.lastAt ? format(job.lastAt) : undefined
  return (
    <section className="research">
      <div className="researchTitle">
        <h3>
          <BookOpenCheck />
          自动调研{job.version > 0 && <span>第 {job.version} 版</span>}
        </h3>
        <button className="profileLink" aria-expanded={editing} onClick={showConfigure}>
          <Settings2 />
          {editing ? "收起" : "调研设置"}
        </button>
      </div>
      <div className="researchStatus" role="status">
        {active ? (
          <>
            <LoaderCircle className="researchSpin" />
            {job.progress ?? "已排队，准备调研…"}
          </>
        ) : paused ? (
          "已暂停调研，保留现有画像"
        ) : report?.budget ? (
          "读取额度已用完"
        ) : current ? (
          current + " 核对"
        ) : (
          "已安排"
        )}
        {!active && (
          <span>
            {included.length} 份材料 · {remarks.length} 条发言
          </span>
        )}
      </div>
      {error}
      {job.requiresConsent && <p>模型服务已更改。请在调研设置中重新选择是否启用模型。</p>}
      {settings}
      {unseen && (
        <div className="researchNotice">
          <div>
            <strong>{job.version === 1 ? "首次建档" : "画像有更新"}</strong> · 新增摘录{" "}
            {changes.delta.added} 条
            {changes.delta.removed > 0 ? "，撤下 " + changes.delta.removed + " 条" : ""}
          </div>
          <button
            className="profileLink"
            disabled={busy}
            onClick={() => void send({ action: "seen", id, version: job.version })}
          >
            标为已读
          </button>
        </div>
      )}
      {!!pending.length && (
        <button className="profileRow" onClick={() => go("proof")}>
          <span>有 {pending.length} 份同名资料待确认</span>
          <ChevronRight />
        </button>
      )}
      {!!summary.length && (
        <div className="researchHighlights">
          {summary.map((row) => (
            <Excerpt key={row.key} {...{ row, job, app, id }} />
          ))}
        </div>
      )}
      {included.length > 0 && (
        <p className="researchScope">
          {included.length - noteCount} 份独立发现
          {noteCount > 0 ? " · " + noteCount + " 份手工网址复核" : ""}
          {roles.length > 1 ? "。不同日期的记载不一定反映当前职务。" : ""}
        </p>
      )}
      {!summary.length && !active && (
        <p>
          {included.length
            ? "资料中有姓名提及，尚无可单独引用的发言或职责。"
            : "还没有可归属的原文。可在调研设置中补充全名、机构或产品线索。"}
        </p>
      )}
      <div className="researchActions">
        {!!job.sources.length && (
          <button className="profileLink" onClick={() => go("proof")}>
            查看调研材料
            <ChevronRight />
          </button>
        )}
        {!!remarks.length && (
          <button className="profileLink" onClick={() => go("views")}>
            全部发言 {remarks.length}
          </button>
        )}
        {!!roles.length && (
          <button className="profileLink" onClick={() => go("ties")}>
            职责与项目 {roles.length}
          </button>
        )}
      </div>
      {!!job.versions.length && (
        <details className="researchLog">
          <summary>
            <History />
            画像变化 · 最近 {job.versions.length} 版
          </summary>
          {job.versions.map((v) => (
            <article key={v.version}>
              <strong>
                第 {v.version} 版 ·{" "}
                {v.delta.reason === "identity"
                  ? "检索范围变化"
                  : v.delta.reason === "review"
                    ? "人工核对"
                    : "自动核对摘录"}
              </strong>
              <small>
                {format(v.at, "full")} · 新增 {v.delta.added} 条 · 撤下 {v.delta.removed} 条
              </small>
              {v.comparisons.map((c, i) => (
                <div key={i} className="researchDiff">
                  <small>
                    {c.added ? "当时新增" : "当时撤下"} · 原文第 {c.revision} 版 {c.time}
                  </small>
                  <blockquote dir="auto">{c.passage}</blockquote>
                  <Context id={id} locator={c} />
                  <Link title={c.title} url={c.url} />
                </div>
              ))}
              {v.comparisons.length < v.delta.added + v.delta.removed && (
                <small>仅展示当前范围内的部分变更。排除过的来源不展示原文。</small>
              )}
            </article>
          ))}
        </details>
      )}
      {report && (
        <details className="researchLog">
          <summary>
            上轮记录 · {report.queries} 次检索 · {report.pages} 次读取
            {report.failures > 0 ? " · " + report.failures + " 次失败" : ""}
          </summary>
          <p>
            新材料 {report.added} 份 · 修订 {report.changed} 份 · 未变化 {report.unchanged} 份
          </p>
          <p>
            {report.localRank ? "本机语义排序" : "按检索顺序核对"} · 模型调用 {report.modelCalls} 次
          </p>
          {report.problems.map((s) => (
            <p key={s}>{s}</p>
          ))}
        </details>
      )}
      {!active && !paused && <small>下次调研 · {format(job.nextAt, "full")}</small>}
      <div className="researchActions">
        {!paused && (
          <button
            className="profileLink"
            disabled={busy || active}
            onClick={() => void send({ action: "refresh", id })}
          >
            <RefreshCw />
            立即更新
          </button>
        )}
        <button
          className="profileLink"
          disabled={busy}
          onClick={() => void send({ action: paused ? "resume" : "pause", id })}
        >
          {paused ? (
            <>
              <Play />
              恢复调研
            </>
          ) : (
            <>
              <Pause />
              暂停调研
            </>
          )}
        </button>
      </div>
    </section>
  )
}
function published(job: Job, f: Job["statements"][number]) {
  return job.sources.find((s) => s.key === f.refs[0]?.key)?.published ?? ""
}
function Link({ title, url }: { title: string; url: string }) {
  return (
    <a className="researchLink" href={url} target="_blank" rel="noopener noreferrer">
      {title}
      <ArrowUpRight />
    </a>
  )
}
type Locator = { key: string; revision: number; index: number }
function Context({ id, locator }: { id: string; locator: Locator }) {
  const [open, toggle] = useState(false)
  const [original, show] = useState<ResearchExcerpt>()
  const [error, fail] = useState("")
  const params = new URLSearchParams({
    id,
    key: locator.key,
    revision: String(locator.revision),
    index: String(locator.index),
  }).toString()
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    fail("")
    show(undefined)
    request<ResearchExcerpt>("personal", "research?" + params, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) show(data)
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(issue(e))
      })
    return () => controller.abort()
  }, [open, params])
  return (
    <div className="researchContext">
      <button className="profileLink" aria-expanded={open} onClick={() => toggle(!open)}>
        {open ? "收起上下文" : "看当时的上下文"}
      </button>
      {open &&
        (error ? (
          <p role="alert">{error}</p>
        ) : original ? (
          <p dir="auto">
            {original.before}
            <mark>{original.passage}</mark>
            {original.after}
          </p>
        ) : (
          <small>正在读取已保存的版本…</small>
        ))}
    </div>
  )
}
function Excerpt({
  row,
  job,
  app,
  id,
}: {
  row: Job["statements"][number]
  job: Job
  app: Controller
  id: string
}) {
  const sources = row.refs
    .map((ref) => job.sources.find((s) => s.key === ref.key && s.revision === ref.revision)!)
    .filter(Boolean)
  const first = sources[0]
  if (!first) return null
  return (
    <article className="researchExcerpt">
      <small>
        {row.topic} · {byline(row)} · {first.published ?? "日期未知"}
        {row.time ? " · " + row.time : ""}
      </small>
      <Text finding={row} />
      {!row.summary && (
        <Translation
          app={app}
          text={row.passage}
          range={"research:" + row.key}
          date={first.observedAt}
          label="调研原文"
        />
      )}
      <Context id={id} locator={row.refs[0]!} />
      {sources.map((s) => (
        <Link key={s.key} title={new URL(s.url).hostname + " · 访问原站"} url={s.url} />
      ))}
    </article>
  )
}

function byline(f: Finding) {
  return f.attribution === "speaker" ? "本人发言" : f.attribution === "show" ? "节目说明" : "发布者记载"
}
function Text({ finding }: { finding: Finding }) {
  const text = <blockquote dir="auto">{finding.passage}</blockquote>
  return finding.summary ? (
    <>
      <p>AI 归纳 · {finding.summary}</p>
      <details>
        <summary>核对原文</summary>
        {text}
      </details>
    </>
  ) : (
    text
  )
}

function Evidence({
  source: s,
  busy,
  id,
  send,
}: {
  source: Source
  busy: boolean
  id: string
  send: Send
}) {
  const review = (choice: "exclude" | "approve" | "reset") =>
    send({ action: "review", id, key: s.key, revision: s.revision, choice })
  const excluded = s.choice === "excluded"
  return (
    <article className="researchEvidence">
      <small>
        {s.via === "notes" ? "手工资料网址复核" : s.via === "podcasts" ? "播客目录发现" : "网页检索发现"} ·{" "}
        {s.published ?? "日期未知"} · 第 {s.revision} 版
      </small>
      <h4>{s.title}</h4>
      <div className="researchStatus">
        {excluded
          ? "已排除"
          : s.choice === "approved"
            ? "你已确认此版"
            : s.included
              ? s.reason === "handle"
                ? "姓名和账号相符"
                : "姓名和公开线索相符"
              : s.findings.length
                ? "仅姓名相符 · 待确认"
                : "本版已无相符摘录"}
      </div>
      {!excluded &&
        s.findings.map((f, i) => (
          <div className="researchDiff" key={i}>
            <small>
              {byline(f)} · {f.time ?? "原文第 " + (f.offset + 1) + " 字符"}
            </small>
            <Text finding={f} />
            <Context id={id} locator={{ key: s.key, revision: s.revision, index: i }} />
          </div>
        ))}
      {!excluded && <Link url={s.url} title={new URL(s.url).hostname} />}
      <small>最近核对 · {format(s.checkedAt, "full")}</small>
      <div className="researchActions">
        {s.choice ? (
          <button className="profileLink" disabled={busy} onClick={() => void review("reset")}>
            {excluded ? "撤销排除" : "撤销确认"}
          </button>
        ) : (
          !s.included &&
          !!s.findings.length && (
            <button className="profileLink" disabled={busy} onClick={() => void review("approve")}>
              确认是本人
            </button>
          )
        )}
        {!excluded && (
          <button className="profileLink" disabled={busy} onClick={() => void review("exclude")}>
            排除来源
          </button>
        )}
      </div>
    </article>
  )
}

function Configure({
  id,
  name,
  notesCount,
  data,
  close,
  busy,
  send,
}: {
  id: string
  name: string
  notesCount: number
  data: ResearchView
  close: () => void
  busy: boolean
  send: Send
}) {
  const { prefs, job, model } = data
  const [value, set] = useState<ResearchConfig>(
    job
      ? { ...job.config, allowModel: job.config.allowModel && !job.requiresConsent }
      : { name, context: "", allowModel: false, useNotes: false },
  )
  const [options, update] = useState({
    auto: prefs.auto,
    readLimit: prefs.readLimit,
    modelLimit: prefs.modelLimit,
  })
  const [saved, report] = useState(false)
  const change = (c: Partial<ResearchConfig>) => set((v) => ({ ...v, ...c }))
  const modelReady = !!model && prefs.modelLimit > 0
  return (
    <div className="researchConfig">
      <ResearchFields engine={data.engine} value={value} change={change} />
      {(notesCount > 0 || value.useNotes) && (
        <label className="researchCheck">
          <input
            type="checkbox"
            checked={value.useNotes}
            onChange={(e) => change({ useNotes: e.target.checked })}
          />
          复核手工资料的公开网址，每轮最多 4 份
        </label>
      )}
      {(modelReady || value.allowModel) && (
        <label className="researchCheck">
          <input
            type="checkbox"
            checked={value.allowModel}
            onChange={(e) => change({ allowModel: e.target.checked })}
          />
          向 {model ?? "未配置的模型"} 发送姓名与公开摘录，按阅读语言归纳。自动模式默认使用中文。
        </label>
      )}
      {job && <p>修改姓名或线索会重新核对材料。旧版本仍在本机保存，新的画像只显示当前范围内的内容。</p>}
      <div className="researchActions">
        <button
          className="primary"
          disabled={busy || !value.name.trim() || (value.allowModel && !modelReady)}
          onClick={async () => {
            if (await send({ action: "start", id, config: value })) close()
          }}
        >
          {job ? (job.status === "paused" ? "保存并恢复" : "保存调研设置") : "开始调研"}
        </button>
        <button className="profileLink" disabled={busy} onClick={close}>
          取消
        </button>
      </div>
      <details className="researchLog">
        <summary>
          全局额度 · 本月已读 {prefs.reads} / {prefs.readLimit} 次
        </summary>
        <p>所有人物共用，按 UTC 自然月重置。超时和失败也计数。上限设为 0 可停止相应请求。</p>
        <div className="researchFields">
          <label>
            每月检索与读取上限
            <input
              type="number"
              min={0}
              max={50000}
              value={options.readLimit}
              onChange={(e) => update({ ...options, readLimit: Number(e.target.value) })}
            />
          </label>
          {model ? (
            <label>
              每月模型调用上限 · 已用 {prefs.calls} 次
              <input
                type="number"
                min={0}
                max={5000}
                value={options.modelLimit}
                onChange={(e) => update({ ...options, modelLimit: Number(e.target.value) })}
              />
            </label>
          ) : (
            <p>未配置生成模型，只使用本机整理与原文摘录。</p>
          )}
        </div>
        <label className="researchCheck">
          <input
            type="checkbox"
            checked={options.auto}
            onChange={(e) => update({ ...options, auto: e.target.checked })}
          />
          新增人物且选择来源时默认勾选调研
        </label>
        <button
          className="secondary"
          disabled={busy}
          onClick={async () => {
            if (await send({ action: "settings", ...options, modelLimit: model ? options.modelLimit : 0 }))
              report(true)
          }}
        >
          保存全局设置
        </button>
        {saved && <small role="status">全局设置已保存</small>}
      </details>
    </div>
  )
}
