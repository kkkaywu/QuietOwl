import { useState, type FormEvent } from "react"
import { changeKinds, claims, type Change, type ChangeInput, type Settings } from "@quietowl/ontology"
import { End, Modal, issue, type Controller } from "./ui.tsx"
import { includesSubject, type ReadingTarget } from "./reading.ts"
import { ReadingPreference } from "./Translation.tsx"
import { options } from "./Goals.tsx"
export { Goals, GoalForm } from "./Goals.tsx"

function localDate(iso: string | null) {
  if (!iso) return ""
  const d = new Date(iso)
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function ChangeForm({
  app,
  event,
  target,
}: {
  app: Controller
  event?: Change
  target?: ReadingTarget
}) {
  const entities = app.state.entities.filter((e) =>
    app.state.goals.some((g) => g.active && g.bindings.some((b) => b.entityId === e.id)),
  )
  const [change, changeTo] = useState<ChangeInput>(() => {
    if (!event)
      return {
        entityId: target?.subject?.id ?? target?.goal?.bindings[0]?.entityId ?? entities[0]!.id,
        title: "",
        summary: "",
        source: "个人记录",
        excerpt: "",
        url: "",
        kind: "update",
        certainty: "reported",
        scope: "",
        deadline: null,
      }
    const { entityId, title, summary, source, excerpt, url, kind, certainty, scope, deadline } = event
    return { entityId, title, summary, source, excerpt, url, kind, certainty, scope, deadline }
  })
  const update = (patch: Partial<ChangeInput>) => changeTo((old) => ({ ...old, ...patch }))
  const [msg, setMsg] = useState("")
  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      const { id } = await app.save({
        action: "record",
        change,
        ref: event ? { id: event.id, revision: event.revision } : undefined,
      })
      app.open(null)
      if (id) {
        app.focus(id, includesSubject(target, change.entityId) ? target?.id : undefined)
      }
      app.notify(event ? "更正已保存，旧版本已保留" : "动态已收录")
    } catch (e) {
      setMsg(issue(e))
    }
  }
  return (
    <Modal title={event ? "补充或更正材料" : "记录动态"} close={() => app.open(null)} busy={app.busy}>
      <form onSubmit={submit}>
        <div className="fields">
          <div className="two">
            <label>
              关联对象
              <select
                disabled={!!event}
                value={change.entityId}
                onChange={(e) => update({ entityId: e.target.value })}
              >
                {entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              变化类型
              <select
                value={change.kind}
                onChange={(e) => update({ kind: e.target.value as Change["kind"] })}
              >
                {options(changeKinds)}
              </select>
            </label>
          </div>
          <label>
            动态标题
            <input
              required
              autoFocus
              maxLength={220}
              value={change.title}
              onChange={(e) => update({ title: e.target.value })}
              placeholder="发生了什么？"
            />
          </label>
          <label>
            内容摘要
            <textarea
              rows={3}
              required
              maxLength={4000}
              placeholder="简述变化和可能的影响"
              value={change.summary}
              onChange={(e) => update({ summary: e.target.value })}
            />
          </label>
          <div className="two">
            <label>
              涉及范围（可选）
              <input
                maxLength={80}
                value={change.scope}
                placeholder="如 v1，全部填 *"
                onChange={(e) => update({ scope: e.target.value })}
              />
            </label>
            <label>
              行动期限（可选）
              <input
                type="datetime-local"
                min="2000-01-01T00:00"
                max="2100-01-01T00:00"
                value={localDate(change.deadline)}
                onChange={(e) =>
                  update({ deadline: e.target.value ? new Date(e.target.value).toISOString() : null })
                }
              />
            </label>
          </div>
          <p className="hint">范围留空表示未知。行动期限应填写你必须完成应对的时间。</p>
          <div className="two">
            <label>
              信息来源
              <input
                required
                maxLength={160}
                value={change.source}
                onChange={(e) => update({ source: e.target.value })}
              />
            </label>
            <label>
              证据状态
              <select
                value={change.certainty}
                onChange={(e) => update({ certainty: e.target.value as Change["certainty"] })}
              >
                {options(claims)}
              </select>
            </label>
          </div>
          <label>
            来源网址（可选）
            <input
              maxLength={2000}
              type="url"
              placeholder="https://"
              value={change.url}
              onChange={(e) => update({ url: e.target.value })}
            />
          </label>
          <label>
            原文摘录（可选）
            <textarea
              rows={3}
              maxLength={12000}
              value={change.excerpt}
              onChange={(e) => update({ excerpt: e.target.value })}
            />
          </label>
          {event && <p className="hint">将创建一个新版本并重新评估，之前的反馈仅保留在旧版本上。</p>}
        </div>
        <End label={event ? "保存新版本" : "收录并分析"} message={msg} app={app} />
      </form>
    </Modal>
  )
}

export function SettingsForm({ app }: { app: Controller }) {
  const [settings, update] = useState<Settings>(app.state.settings)
  const [msg, setMsg] = useState("")
  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      await app.save({ action: "settings", settings })
      app.notify("阅读与提醒设置已保存")
      app.open(null)
    } catch (e) {
      setMsg(issue(e))
    }
  }
  function time(key: "digestHour" | "workStart" | "workEnd", title: string) {
    return (
      <label>
        {title}
        <select
          value={settings[key]}
          onChange={(e) => update({ ...settings, [key]: Number(e.target.value) })}
        >
          {Array.from({ length: 24 }, (_, i) => i + (key === "workEnd" ? 1 : 0)).map((h) => (
            <option key={h} value={h}>
              {String(h).padStart(2, "0")}:00
            </option>
          ))}
        </select>
      </label>
    )
  }
  function toggle(key: "quiet" | "interruptions" | "weekdaysOnly", title: string) {
    return (
      <label className="check">
        <input
          type="checkbox"
          checked={settings[key]}
          onChange={(e) => update({ ...settings, [key]: e.target.checked })}
        />
        {title}
      </label>
    )
  }
  return (
    <Modal title="阅读与提醒设置" close={() => app.open(null)} busy={app.busy}>
      <form onSubmit={submit}>
        <div className="fields">
          <p className="hint">
            只影响{app.state.space === "sample" ? "示例空间" : "我的空间"}
            。提醒显示在应用内，不向系统、邮件或聊天软件发送消息。
          </p>
          <ReadingPreference
            value={settings.readingLanguage}
            change={(readingLanguage) => update({ ...settings, readingLanguage })}
          />
          {toggle("interruptions", "来不及等到简报时，优先提醒我")}
          {toggle("quiet", "免打扰，暂停优先提醒")}
          {time("digestHour", "每天通常查看简报的时间")}
          <div className="two">
            {time("workStart", "可投入工作的开始时间")}
            {time("workEnd", "结束时间")}
          </div>
          {toggle("weekdaysOnly", "只计算周一到周五的工时")}
          <p className="hint">按本机时间估算剩余工时。如果有额外测试或审批时间，请在目标里增加应对工时。</p>
        </div>
        <End label="保存设置" app={app} message={msg} />
      </form>
    </Modal>
  )
}
