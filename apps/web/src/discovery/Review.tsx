import { AtSign, Bookmark, Radio, Target } from "lucide-react"
import { useState } from "react"
import { providers, xProfileUrl, rssHubXUrl } from "@quietowl/observation"
import { Pricing } from "./XSource.tsx"
import { ResearchFields } from "../ResearchFields.tsx"
import type { Controller } from "../ui.tsx"
import { kindLabel } from "./Start.tsx"
import { frequency, queryKey, type Draft, type SearchRow } from "./Discover.tsx"

type GoalDraft = { id: string; version: number; name: string; objective: string }
type ResearchDraft = { enabled: boolean; name: string; context: string }

export function Review({
  research,
  setResearch,
  app,
  draft,
  goal,
  editGoal,
  chosen,
  minutes,
  interval,
  profiles,
  paidWatch,
  allowPaidWatch,
}: {
  research?: ResearchDraft
  setResearch: (next: ResearchDraft) => void
  app: Controller
  draft: Draft
  goal: GoalDraft
  editGoal: (value: GoalDraft) => void
  chosen: SearchRow[]
  minutes: number
  interval: (minutes: number) => void
  profiles: string[]
  paidWatch: boolean
  allowPaidWatch: (allowed: boolean) => void
}) {
  const goals = app.state.goals.filter((g) => g.active)
  const existing = goals.find((g) => g.id === goal.id)
  const bound = existing?.bindings.find((b) => b.entityId === draft.existingId)
  const [editing, setEditing] = useState(false)
  const needsEdit = goal.id
    ? existing?.version !== goal.version
    : !goal.name.trim() || !goal.objective.trim()
  const watching = chosen.filter((r) => r.watch)
  const paid = watching.some((r) => r.query.provider === "x")
  const hub = watching.some((r) => r.query.provider === "rsshub")
  return (
    <div className="reviewWrap">
      <section className="discCard reviewCard">
        <div className="line">
          <h2>{draft.name}</h2>
          <span className="tag">
            {draft.existingId ? "沿用已有对象" : "新建对象"} · {kindLabel[draft.kind]}
          </span>
        </div>
        <p className="hint">
          {bound && bound.role !== "follows"
            ? "保留现有目标中的角色。新建一个目标即可把该对象加入「我的关注」。"
            : "确认后可在侧栏「我的关注」中查看动态和来源。"}
        </p>
        {!!profiles.length && (
          <section className="profileReview">
            <h3>
              <AtSign />
              保存 X 主页
            </h3>
            {profiles.map((handle) => (
              <a
                key={handle}
                className="xLink"
                href={xProfileUrl(handle)}
                target="_blank"
                rel="noopener noreferrer"
              >
                @{handle} ↗
              </a>
            ))}
            <p className="hint">
              {paid
                ? "会为下方选中的账号开启 X 官方 API 跟踪。"
                : hub
                  ? "将通过 RSSHub 收集公开帖子，无需配置 X 官方 API。"
                  : "本次不会开启 X API 自动收帖。"}
              不会操作你的 X 账号。
            </p>
          </section>
        )}
        {research && app.state.research && (
          <section className="researchOpt">
            <label className="researchCheck">
              <input
                type="checkbox"
                checked={research.enabled}
                onChange={(e) => setResearch({ ...research, enabled: e.target.checked })}
              />
              自动调研公开资料
            </label>
            {research.enabled ? (
              <ResearchFields
                engine={app.state.research.engine}
                value={research}
                change={(c) => setResearch({ ...research, ...c })}
              />
            ) : (
              <p className="hint">在后台查找公开经历和本人发言，保留原文出处。也可以稍后在画像里开启。</p>
            )}
          </section>
        )}
        <details
          className="optionalGoal"
          open={editing || needsEdit}
          onToggle={(e) => setEditing(e.currentTarget.open)}
        >
          <summary>
            <Target /> 自定义关注目标
            <span className="clip">{existing?.name ?? goal.name}</span>
          </summary>
          <div className="reviewFields">
            {!!goal.id && existing?.version !== goal.version && (
              <p role="alert">该目标已变更，请重新选择要关联的目标。</p>
            )}
            {(!!goals.length || !!goal.id) && (
              <label>
                放在哪个目标下
                <select
                  aria-label="放在哪个目标下"
                  value={goal.id && existing?.version !== goal.version ? "pending" : goal.id}
                  onChange={(e) =>
                    editGoal({
                      ...goal,
                      id: e.target.value,
                      version: goals.find((g) => g.id === e.target.value)?.version ?? 0,
                    })
                  }
                >
                  {!!goal.id && existing?.version !== goal.version && (
                    <option value="pending" disabled>
                      请重新选择
                    </option>
                  )}
                  <option value="">新建一个目标</option>
                  {goals.map((g) => (
                    <option value={g.id} key={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {existing ? (
              <p>
                {existing.objective}
                <br />
                {bound
                  ? "保留已有的对象关系和范围。"
                  : "将该对象加入这个目标，已有动态会按新范围重新评估。"}
              </p>
            ) : (
              <>
                <label>
                  目标名称
                  <input
                    maxLength={60}
                    value={goal.name}
                    onChange={(e) => editGoal({ ...goal, name: e.target.value })}
                  />
                </label>
                <label>
                  想了解什么
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={goal.objective}
                    onChange={(e) => editGoal({ ...goal, objective: e.target.value })}
                  />
                </label>
                <small>直接确认即可使用默认目标，之后可在「目标与对象」里调整。</small>
              </>
            )}
          </div>
        </details>
        <h3>
          <Radio />
          持续跟踪
        </h3>
        {watching.length ? (
          <>
            <ul>
              {watching.map((r) => (
                <li key={queryKey(r.query)}>
                  <b>{providers[r.query.provider]}</b>{" "}
                  {r.query.provider === "rsshub"
                    ? rssHubXUrl(r.query.target, app.state.rssHubBase)
                    : r.query.target}
                </li>
              ))}
            </ul>
            <label className="frequency">
              检查间隔
              <select
                value={minutes}
                onChange={(e) => {
                  allowPaidWatch(false)
                  interval(Number(e.target.value))
                }}
              >
                {Object.entries(frequency).map(([n, text]) => (
                  <option value={n} key={n}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
            <p className="hint">
              服务运行期间，{minutes === 1440 ? "每天" : "每隔 " + frequency[minutes]} 检查一次。
              {paid
                ? "X 每轮只取最新 10 条公开帖子和回复，可能漏掉更早的内容。"
                : "仅收录之后的新增和修订。"}
            </p>
            {hub && (
              <p className="hint">
                RSSHub
                按用户名读取近期公开帖子，可能漏掉回复、转发和两次检查之间的更新。账号改名后请重新核对。
              </p>
            )}
            {paid && (
              <div className="xTerms">
                <label>
                  <input
                    type="checkbox"
                    checked={paidWatch}
                    onChange={(e) => allowPaidWatch(e.target.checked)}
                  />
                  我同意按所选间隔调用 X 官方 API，费用由我的 X 开发者账号承担。
                </label>
                <Pricing />
              </div>
            )}
          </>
        ) : (
          <p className="hint">没有选择持续跟踪，不会新增定时查询。</p>
        )}
        <h3>
          <Bookmark />
          现在收录
        </h3>
        {chosen.some((c) => c.indices.length) ? (
          <ul>
            {chosen.flatMap((row) => {
              const result = row.result
              return result?.status === "ok"
                ? row.indices.map((index) => (
                    <li key={result.id + "-" + index}>
                      <b>{providers[row.query.provider]}</b> {result.items[index]?.title}
                    </li>
                  ))
                : []
            })}
          </ul>
        ) : (
          <p className="hint">这次不收录当前的搜索结果。</p>
        )}
      </section>
    </div>
  )
}
