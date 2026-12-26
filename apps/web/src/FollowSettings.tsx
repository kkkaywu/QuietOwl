import { ArrowUpRight, Radio, Target } from "lucide-react"
import { roles } from "@quietowl/ontology"
import { providers, catalog } from "@quietowl/observation"
import { format, type Controller } from "./ui.tsx"
import { WatchToggle } from "./WatchToggle.tsx"
import { WatchActivity } from "./WatchActivity.tsx"
import { watchStatus } from "./lib/watch-status.ts"
import { useReadingScroll, type ReadingRoom } from "./reading.ts"
import "./object.css"

export function FollowSettings({ app, id, room }: { app: Controller; id: string; room: ReadingRoom }) {
  const { watches, xProfiles } = app.state
  const ownSources = watches.filter((w) => w.entityId === id)
  const direct = app.targets.some((t) => t.subject?.id === id)
  const saved = xProfiles.filter(
    (p) =>
      p.entityId === id &&
      !ownSources.some(
        (w) => catalog[w.query.provider].input === "xAccount" && w.query.target === p.handle,
      ),
  )
  const scroll = useReadingScroll(room, "manage:" + id)
  return (
    <section aria-label="管理关注" className="objectDetail" ref={scroll}>
      <h2>{app.labels.get(id)}</h2>
      {direct && (
        <section aria-label="关注来源" className="directSources">
          <h3>
            <Radio /> 关注来源
            <button
              className="link"
              onClick={() => {
                app.navigate("discover", id)
              }}
            >
              添加来源
            </button>
          </h3>
          {saved.map((p) => (
            <div className="line savedAccount" key={p.handle}>
              <span>X · @{p.handle}</span>
              <button className="link" onClick={() => app.findX(p.handle, id)}>
                设置 X 跟踪
              </button>
            </div>
          ))}
          {!ownSources.length && <p className="note">未开启自动跟踪。添加来源时可选择持续跟踪。</p>}
          {ownSources.map((w) => (
            <div key={w.id} className="directSource">
              <div className="line">
                <button
                  className="objectLink"
                  aria-label={"从这里收集材料 " + providers[w.query.provider] + " · " + w.query.target}
                  onClick={() => app.inspect(w.channelId, "ties")}
                >
                  {providers[w.query.provider]} · {w.query.target}
                  <ArrowUpRight />
                </button>
                <WatchToggle app={app} watch={w} />
              </div>
              <p className="note">
                {watchStatus([w], app.state.now).label} · 每 {w.everyMinutes} 分钟
                {w.active && w.nextAt > app.state.now && " · 下次 " + format(w.nextAt)}
              </p>
              <WatchActivity watch={w} />
              {w.query.provider === "x" && (
                <p className="note">
                  {app.state.xAvailable
                    ? "跟踪期间按所示间隔调用 X 官方 API，按量计费。"
                    : "未配置 X 官方 API，暂时无法读取。"}
                </p>
              )}
              {w.active && w.lastError && <p role="alert">{w.lastError}</p>}
            </div>
          ))}
          {ownSources.length > 0 && (
            <p className="note">暂停后保留历史材料。此来源在该对象的所有目标下都会暂停。</p>
          )}
        </section>
      )}
      <GoalLinks app={app} id={id} />
    </section>
  )
}

export function GoalLinks({ app, id }: { app: Controller; id: string }) {
  const related = app.state.goals.flatMap((goal) =>
    goal.bindings.filter((b) => b.entityId === id).map((binding) => ({ goal, binding })),
  )
  if (!related.length) return null
  return (
    <section className="goalLinks" aria-label="关联目标">
      <h3>
        <Target />
        关联目标
      </h3>
      {related.map(({ goal, binding }) => (
        <button className="relationship" key={goal.id} onClick={() => app.open({ type: "goal", goal })}>
          <span>
            {goal.name}
            {!goal.active && " · 已暂停"}
          </span>
          <span>
            {roles[binding.role]}
            {binding.scope && " · " + binding.scope}
          </span>
          <ArrowUpRight />
        </button>
      ))}
    </section>
  )
}
