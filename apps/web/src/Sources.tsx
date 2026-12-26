import { useEffect, useState, type FormEvent } from "react"
import {
  Radio,
  AtSign,
  Search,
  Plus,
  RefreshCw,
  ExternalLink,
  AlertCircle,
  BookOpen,
  Check,
} from "lucide-react"
import {
  providers,
  queryProviders,
  rssHubXUrl,
  catalog,
  isXReference,
  xHandle,
  type Query,
  type Capture,
} from "@quietowl/observation"
import { options } from "./Goals.tsx"
import { WatchToggle } from "./WatchToggle.tsx"
import { WatchActivity } from "./WatchActivity.tsx"
import type { Reply } from "@quietowl/application"
import { Empty, format, issue, request, type Controller } from "./ui.tsx"

export function Sources({ app, onProgress }: { app: Controller; onProgress: (status: string) => void }) {
  const entities = app.state.entities.filter((e) =>
    app.state.goals.some((g) => g.active && g.bindings.some((b) => b.entityId === e.id)),
  )
  const [query, setQuery] = useState<Query>({ provider: "github", target: "" })
  const [selected, setSubject] = useState("")
  const subject = entities.find((e) => e.id === selected)?.id ?? entities[0]?.id ?? ""
  const [minutes, every] = useState(360)
  const [capture, setCapture] = useState<Capture>()
  const [indices, choose] = useState<number[]>([])
  const [msg, setMessage] = useState("")
  const [reading, setReading] = useState(false)
  const active = app.state.space === "personal"
  const xTarget = isXReference(query.target)
  useEffect(() => {
    onProgress(
      reading
        ? "查找中"
        : capture?.status === "error" || msg
          ? "需检查"
          : indices.length
            ? "已选 " + indices.length
            : capture?.status === "ok"
              ? capture.snapshot.items.length + " 条"
              : query.target.trim()
                ? "草稿"
                : "",
    )
  }, [reading, capture, msg, indices.length, query.target, onProgress])
  if (!active)
    return (
      <Empty
        title="示例空间保持离线"
        detail="想知道一个人或行业有哪些来源？进入「添加关注」跨平台查找。已知具体来源时，也可以在我的空间里单独查询或开启监控。"
        action="进入我的空间"
        onClick={() => app.switchSpace("personal")}
      />
    )
  async function perform(task: () => Promise<void>) {
    setMessage("")
    try {
      await task()
    } catch (err) {
      setMessage(issue(err))
    }
  }
  function search(e: FormEvent) {
    e.preventDefault()
    if (reading) return
    if (xTarget) {
      app.findX(xHandle(query.target))
      return
    }
    void perform(async () => {
      choose([])
      setCapture(undefined)
      setReading(true)
      try {
        // Only this form waits for a one-off capture. A slow platform must not
        // lock feedback, goal edits, or other work in a different room.
        const data = await request<Reply>(app.state.space, "action", { action: "query", query })
        setCapture(data.capture)
      } finally {
        setReading(false)
      }
    })
  }
  function saveWatch() {
    void perform(async () => {
      await app.save({ action: "watch", entityId: subject, query, minutes })
      app.notify("已加入监控，应用运行期间定时读取")
    })
  }
  function change(query: Query) {
    setQuery(query)
    setCapture(undefined)
    choose([])
    setMessage("")
  }
  const include = () =>
    void perform(async () => {
      if (capture?.status !== "ok") return
      const result = await app.save({
        action: "include",
        captureId: capture.id,
        entityId: subject,
        indices,
      })
      const ids = Array.isArray(result.changed) ? result.changed : []
      app.notify(ids.length ? "已新增或更新 " + ids.length + " 条动态" : "已存在相同内容")
      choose([])
      if (ids[0]) app.focus(ids[0])
    })
  const ready = !!subject
  return (
    <div className="sheet">
      <div className="sectionHead">
        <h2>查询公开来源</h2>
        <div className="rowActions">
          <button className="link" onClick={() => app.findX()}>
            <AtSign />
            添加 X 账号
          </button>
          <button className="link" onClick={() => app.navigate("discover")}>
            <Search />
            按人名或行业跨平台查找
          </button>
        </div>
      </div>
      <section className="searchBox">
        <form onSubmit={search}>
          <div className="sourceQuery">
            <select
              aria-label="选择平台"
              value={query.provider}
              disabled={app.busy || reading}
              onChange={(e) => change({ provider: e.target.value as Query["provider"], target: "" })}
            >
              {options(queryProviders)}
            </select>
            <input
              aria-label="查询内容"
              required
              disabled={app.busy || reading}
              maxLength={1024}
              placeholder={catalog[query.provider].placeholder}
              value={query.target}
              onChange={(e) => change({ ...query, target: e.target.value })}
            />
            <button className="primary" disabled={app.busy || reading}>
              <Search />
              {xTarget ? "添加 X 账号" : reading ? "读取中…" : "查询一次"}
            </button>
          </div>
          <p className="hint">
            {xTarget
              ? "这是 X 地址。进入「添加 X 账号」核对主页并选择跟踪方式。"
              : "查询会发送至所选平台，结果保存在本地。勾选并收录后才会进入简报。请勿填写密钥或私人链接。"}
          </p>
        </form>
        {entities.length ? (
          <div className="sourceBind">
            <label>
              关联对象
              <select value={subject} onChange={(e) => setSubject(e.target.value)}>
                {entities.map((e) => (
                  <option value={e.id} key={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              检查间隔
              <select value={minutes} onChange={(e) => every(Number(e.target.value))}>
                <option value="30">30 分钟</option>
                <option value="60">1 小时</option>
                <option value="360">6 小时</option>
                <option value="1440">每天</option>
              </select>
            </label>
            <button
              className="secondary"
              disabled={app.busy || reading || xTarget || !query.target.trim() || !ready}
              onClick={saveWatch}
            >
              <Radio />
              持续监控
            </button>
          </div>
        ) : (
          <button className="link" onClick={() => app.open({ type: "goal" })}>
            <Plus />
            先添加目标，保留这次查询的勾选
          </button>
        )}
        {msg && <p role="alert">{msg}</p>}
        {capture?.status === "error" && (
          <p role="alert">
            <AlertCircle />
            {capture.error}
          </p>
        )}
        {capture?.status === "ok" && (
          <div className="queryResults">
            <div className="line">
              <b>{capture.snapshot.items.length} 条结果</b>
              <span className="note">{capture.snapshot.coverage}</span>
            </div>
            {!capture.snapshot.items.length && <p>此次查询没有返回内容。可以调整关键词再试。</p>}
            {capture.snapshot.items.map((item, i) => (
              <div className="pick" key={item.key}>
                <label>
                  <input
                    type="checkbox"
                    checked={indices.includes(i)}
                    onChange={(e) =>
                      choose(e.target.checked ? [...indices, i] : indices.filter((n) => n !== i))
                    }
                  />
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.text.slice(0, 200) || item.source}</p>
                  </div>
                </label>
                {item.url && (
                  <a
                    href={item.url}
                    rel="noopener noreferrer"
                    target="_blank"
                    aria-label={"查看原文 " + item.title}
                  >
                    <ExternalLink />
                  </a>
                )}
              </div>
            ))}
            {!!capture.snapshot.items.length && (
              <div className="line">
                <button
                  className="link"
                  onClick={() =>
                    choose(
                      indices.length === capture.snapshot.items.length
                        ? []
                        : capture.snapshot.items.map((_, i) => i),
                    )
                  }
                >
                  <Check />
                  {indices.length === capture.snapshot.items.length ? "取消全选" : "全选"}
                </button>
                <button
                  className="primary"
                  disabled={!indices.length || !ready || app.busy}
                  onClick={include}
                >
                  <BookOpen />
                  收录到简报（{indices.length}）
                </button>
              </div>
            )}
          </div>
        )}
      </section>
      <div className="sectionHead">
        <h2>持续监控</h2>
        <span>仅在本地服务运行时检查</span>
      </div>
      {!app.state.watches.length && (
        <div className="watchPlaceholder">
          <Radio />
          还没有监控。保存查询后，将自动收录该来源的新增和修订内容。
        </div>
      )}
      {app.state.watches.map((w) => (
        <section className="watchItem" key={w.id}>
          <div className="line">
            <h3>
              {providers[w.query.provider]} · {app.state.entities.find((e) => e.id === w.entityId)?.name}
            </h3>
            <span className="tag">{w.active ? "监控中" : "已暂停"}</span>
          </div>
          <p>
            {w.query.provider === "rsshub"
              ? rssHubXUrl(w.query.target, app.state.rssHubBase)
              : w.query.target}
          </p>
          {w.query.provider === "rsshub" && (
            <p className="hint">按用户名跟踪 @{w.query.target}，账号改名后请重新核对。</p>
          )}
          {w.query.provider === "x" && (
            <p className="hint">
              {app.state.xAvailable
                ? "立即检查和定时跟踪会调用 X 官方 API 并按量计费，每次最多读取 10 条新帖。"
                : "未配置 X 官方 API，当前无法读取新帖。请在服务端设置 QUIETOWL_X_BEARER_TOKEN 后重启。"}
            </p>
          )}
          <small>
            每 {w.everyMinutes} 分钟{w.active ? " · 下次 " + format(w.nextAt) : ""}
          </small>
          <WatchActivity watch={w} />
          {!w.lastError && w.window && w.window.received > w.window.processed && (
            <p className="hint">
              本次来源返回 {w.window.received} 条，只解析了前 {w.window.processed}{" "}
              条。可缩短检查间隔，降低遗漏风险。
            </p>
          )}
          {w.lastError && <p role="alert">{w.lastError}</p>}
          <div className="rowActions">
            <button
              disabled={app.busy || !w.active || (w.query.provider === "x" && !app.state.xAvailable)}
              className="secondary"
              onClick={() =>
                void perform(async () => {
                  const report = await app.save({
                    action: "refresh",
                    id: w.id,
                    allowPaidXRead: w.query.provider === "x" ? true : undefined,
                  })
                  app.notify(
                    report.error ??
                      "检查完成，变化 " +
                        (Array.isArray(report.changed) ? report.changed.length : 0) +
                        " 条",
                  )
                })
              }
            >
              <RefreshCw />
              {w.query.provider === "x" ? "立即检查（按量计费）" : "立即检查"}
            </button>
            <WatchToggle app={app} watch={w} />
          </div>
        </section>
      ))}
    </div>
  )
}
