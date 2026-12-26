import { useState, type FormEvent } from "react"
import { ArrowUpRight, Plus, Trash2, Target, FilePenLine } from "lucide-react"
import {
  entityKinds,
  roles,
  questions,
  judgements,
  type Binding,
  type Entity,
  type Goal,
  type GoalInput,
} from "@quietowl/ontology"
import { issue, Modal, End, Empty, type Controller } from "./ui.tsx"
import { XProfiles } from "./XProfiles.tsx"

export function Goals({ app }: { app: Controller }) {
  const { goals, entities } = app.state
  if (!goals.length)
    return (
      <Empty
        title="从想关注的人或行业开始"
        detail="输入名字或一句话，QuietOwl 会帮你找来源、整理关注目标。"
        action="开始添加"
        onClick={() => app.navigate("discover")}
      />
    )
  return (
    <div className="sheet">
      <div className="sectionHead">
        <h2>正在关心的事</h2>
        <span>{goals.length} 个目标</span>
      </div>
      <div className="goalGrid">
        {goals.map((goal, i) => (
          <section className="goalCard" key={goal.id}>
            <div className="line">
              <h3>
                <span className={"goalDot c" + (i % 4)} />
                {goal.name}
              </h3>
              <button className="link" onClick={() => app.open({ type: "goal", goal })}>
                <FilePenLine />
                编辑
              </button>
            </div>
            <p>{goal.objective}</p>
            {goal.considerations.map((c) => (
              <div className="criterion" key={c.id}>
                <b>{questions[c.kind]}</b>
                {c.text}
                {app.state.briefs.flatMap((b) => {
                  const a = b.assessments.find((item) => item.goalId === goal.id)
                  const link = a?.links.find((item) => item.considerationId === c.id)
                  return a && link
                    ? [
                        <button
                          key={b.event.id}
                          className="evidenceLink"
                          onClick={() =>
                            app.focus(b.event.id, goal.id, ["archive", "later"].includes(a.route))
                          }
                        >
                          <span>{link.outdated ? "待复核" : judgements[link.effect]}</span>
                          {b.event.title}
                          <ArrowUpRight />
                        </button>,
                      ]
                    : []
                })}
              </div>
            ))}
            <div className="objects">
              {goal.bindings.map((b) => {
                const obj = entities.find((e) => e.id === b.entityId)!
                return (
                  <div key={obj.id}>
                    <span>{entityKinds[obj.kind]}</span>
                    <strong>
                      {app.labels.get(obj.id)} {b.scope}
                    </strong>
                    <em>{roles[b.role]}</em>
                    {app.state.space === "personal" && goal.active && (
                      <button className="link findMore" onClick={() => app.navigate("discover", obj.id)}>
                        找来源
                      </button>
                    )}
                    <XProfiles app={app} entityId={obj.id} />
                  </div>
                )
              })}
            </div>
            {goal.active ? (
              <button className="link" onClick={() => app.navigate("briefs", goal.id)}>
                查看这个视角
                <ArrowUpRight />
              </button>
            ) : (
              <span className="note">已暂停 · 仍保留历史记录</span>
            )}
          </section>
        ))}
      </div>
      <div className="sectionHead">
        <h2>观察对象</h2>
        <span>同一对象可以连接多个目标</span>
      </div>
      <div className="objectList">
        {entities.map((e) => {
          const links = goals.filter((g) => g.bindings.some((b) => b.entityId === e.id))
          return (
            <div key={e.id}>
              <span className="tag">{entityKinds[e.kind]}</span>
              <button
                className="objectLink"
                aria-label={"查看对象 " + app.labels.get(e.id)}
                onClick={() => app.inspect(e.id)}
              >
                <b>{app.labels.get(e.id)}</b>
                <ArrowUpRight />
              </button>
              <div>
                {links.map((g) => (
                  <button className="link" onClick={() => app.open({ type: "goal", goal: g })} key={g.id}>
                    {g.name}
                  </button>
                ))}
                {!links.length && (
                  <span className="note">{e.kind === "channel" ? "信源渠道" : "尚未关联"}</span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
type TargetDraft = Binding & { entity: Entity | null }
function blank(): TargetDraft {
  const entity: Entity = { id: crypto.randomUUID(), name: "", kind: "product" }
  return { entity, entityId: entity.id, scope: "", hours: 0, role: "follows" }
}

export function GoalForm({ app, goal, keepQuery }: { app: Controller; goal?: Goal; keepQuery: boolean }) {
  const [name, setName] = useState(goal?.name ?? "")
  const [objective, setObjective] = useState(goal?.objective ?? "")
  const [active, setActive] = useState(goal?.active ?? true)
  const [extra, setExtra] = useState<GoalInput["considerations"]>(goal?.considerations ?? [])
  const [targets, setTargets] = useState<TargetDraft[]>(
    () => goal?.bindings.map((b) => ({ ...b, entity: null })) ?? [blank()],
  )
  const [error, setError] = useState("")
  function update(i: number, partial: Partial<TargetDraft>) {
    setTargets((rows) => rows.map((r, n) => (n === i ? { ...r, ...partial } : r)))
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      const result = await app.save({
        action: "goal",
        goal: {
          name,
          objective,
          active,
          considerations: extra,
          bindings: targets.map(({ entityId, scope, role, hours }) => ({ entityId, scope, role, hours })),
        },
        created: targets.flatMap((b) => (b.entity ? [b.entity] : [])),
        ref: goal ? { id: goal.id, version: goal.version } : undefined,
      })
      app.open(null)
      app.notify(goal ? "目标已更新" : "目标已创建")
      if (!keepQuery && (!goal || !active))
        app.navigate(active ? "briefs" : "goals", active ? result.id : undefined)
    } catch (e) {
      setError(issue(e))
    }
  }
  return (
    <Modal title={goal ? "编辑目标" : "新建目标"} close={() => app.open(null)} busy={app.busy}>
      <form onSubmit={submit}>
        <div className="fields">
          <label>
            目标名称
            <input
              autoFocus
              required
              maxLength={60}
              placeholder="例如，发布我的第一个开源项目"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            你想达成什么？
            <textarea
              required
              maxLength={240}
              rows={2}
              placeholder="写下想解决的问题，或希望避免的情况"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
            />
          </label>
          <div className="formSection">
            <h3>
              <Target />
              关注哪些对象
            </h3>
            <p>每个对象可用于多个目标。对版本有要求时填写准确的范围，例如 v1 或 Pro。</p>
          </div>
          {targets.map((t, i) => (
            <div key={i} className="binding">
              <div className="line">
                <b>对象 {i + 1}</b>
                {targets.length > 1 && (
                  <button
                    type="button"
                    className="icon"
                    aria-label={"移除对象 " + (i + 1)}
                    onClick={() => setTargets(targets.filter((_, n) => n !== i))}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
              {!!app.state.entities.length && (
                <label>
                  从已有对象中选择
                  <select
                    value={t.entity ? "" : t.entityId}
                    onChange={(e) => {
                      const id = e.target.value
                      update(i, id ? { entityId: id, entity: null } : blank())
                    }}
                  >
                    <option value="">新建一个对象</option>
                    {app.state.entities.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} · {entityKinds[e.kind]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {t.entity && (
                <div className="two">
                  <label>
                    对象名称
                    <input
                      required
                      maxLength={80}
                      placeholder="如 Flow API"
                      value={t.entity.name}
                      onChange={(e) => update(i, { entity: { ...t.entity!, name: e.target.value } })}
                    />
                  </label>
                  <label>
                    对象类型
                    <select
                      value={t.entity.kind}
                      onChange={(e) =>
                        update(i, { entity: { ...t.entity!, kind: e.target.value as Entity["kind"] } })
                      }
                    >
                      {options(entityKinds)}
                    </select>
                  </label>
                </div>
              )}
              <div className="two">
                <label>
                  我和它的关系
                  <select
                    value={t.role}
                    onChange={(e) => update(i, { role: e.target.value as Binding["role"] })}
                  >
                    {options(roles)}
                  </select>
                </label>
                <label>
                  限定范围（可选）
                  <input
                    value={t.scope}
                    maxLength={80}
                    placeholder="留空则关注全部"
                    onChange={(e) => update(i, { scope: e.target.value })}
                  />
                </label>
              </div>
              <label>
                预计应对工时（含缓冲）
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={t.hours || ""}
                  placeholder="0 表示只比较截止时间"
                  onChange={(e) => update(i, { hours: Number(e.target.value) })}
                />
              </label>
            </div>
          ))}
          {targets.length < 32 && (
            <button type="button" className="link" onClick={() => setTargets([...targets, blank()])}>
              <Plus />
              再添加一个对象
            </button>
          )}
          {extra.map((item, i) => (
            <div className="clause" key={i}>
              <select
                aria-label="要点类型"
                value={item.kind}
                onChange={(e) =>
                  setExtra(
                    extra.map((c, n) => (n === i ? { ...c, kind: e.target.value as typeof c.kind } : c)),
                  )
                }
              >
                {options(questions)}
              </select>
              <input
                aria-label="具体内容"
                required
                maxLength={260}
                value={item.text}
                placeholder="写下具体内容"
                onChange={(e) =>
                  setExtra(extra.map((c, n) => (n === i ? { ...c, text: e.target.value } : c)))
                }
              />
              <button
                className="icon"
                type="button"
                aria-label="移除要点"
                onClick={() => setExtra(extra.filter((_, n) => i !== n))}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          {extra.length < 12 && (
            <button
              type="button"
              className="link"
              onClick={() => setExtra([...extra, { id: crypto.randomUUID(), kind: "problem", text: "" }])}
            >
              <Plus />
              添加问题、决策、假设或约束
            </button>
          )}
          {goal && (
            <>
              <label className="check">
                <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
                在简报中启用此目标
              </label>
              <p className="hint">
                修改目标后将重新评估相关动态。原反馈保留在处理记录中。暂停目标不会暂停独立的信源监控。
              </p>
            </>
          )}
        </div>
        <End label={goal ? "保存修改" : "创建目标"} app={app} message={error} />
      </form>
    </Modal>
  )
}
export const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([k, label]) => (
    <option key={k} value={k}>
      {label}
    </option>
  ))
