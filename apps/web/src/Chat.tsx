import { useEffect, useRef, useState } from "react"
import { ArrowUp, Plus, Square, X, MessagesSquare, BookOpen, Settings2 } from "lucide-react"
import type { Change } from "@quietowl/ontology"
import type { Turn, Thread, Update, Reference, ModelSettings } from "@quietowl/application"
import { request, issue, type Controller } from "./ui.tsx"
import { SourceMaterial } from "./SourceMaterial.tsx"
import { ModelPanel } from "./ModelSettings.tsx"
import "./chat.css"

function Answer({ turn, open, complete }: { complete: boolean; turn: Turn; open: (r: Reference) => void }) {
  return (
    <div className="chatTurn">
      <p className="chatQuestion">{turn.question}</p>
      <strong>{turn.agent}</strong> {turn.model && <small>{turn.model}</small>}
      {!!turn.actions.length && (
        <details>
          <summary>工具与计划 · {turn.actions.length}</summary>
          {turn.actions.map((a, i) => (
            <p key={i}>{a}</p>
          ))}
        </details>
      )}
      <p>
        {turn.answer.split(/(\[\d+\])/g).map((part, i) => {
          const r = i % 2 ? turn.references[Number(part.slice(1, -1)) - 1] : undefined
          return r ? (
            <button className="link" key={i} onClick={() => open(r)} title={r.title}>
              {part}
            </button>
          ) : (
            part
          )
        })}
      </p>
      {!!turn.references.length && (
        <details>
          <summary>已查阅 {turn.references.length} 份材料</summary>
          {turn.references.map((r, i) => (
            <button className="link" key={i} onClick={() => open(r)}>
              [{i + 1}] {r.title} · v{r.revision}
            </button>
          ))}
        </details>
      )}
      {complete && !turn.error && !turn.references.length && <small>本轮没有可核对的材料引用。</small>}
      {turn.error && <p role="alert">{turn.error}</p>}
    </div>
  )
}

export function Chat({ app, initial, close }: { app: Controller; initial: string; close: () => void }) {
  const [turns, save] = useState<Turn[]>([])
  const [threads, list] = useState<Thread[]>([])
  const [id, select] = useState(() => crypto.randomUUID() as string)
  const [agent, choose] = useState<Turn["agent"]>("Pi")
  const [settings, configure] = useState<ModelSettings>()
  const [editing, edit] = useState(false)
  const provider = settings?.providers.find((p) => p.id === settings.active)
  const model = agent === "Pi" && provider ? provider.name + " · " + provider.model : undefined
  const mismatch = agent === "Pi" && turns.length > 0 && turns[0]?.model !== model
  const canChat = agent !== "Pi" || (!!model && !mismatch)
  const [scope, setScope] = useState(initial ? [initial] : [])
  const [question, draft] = useState("")
  const [running, setRunning] = useState(false)
  const [consent, agree] = useState(false)
  const [error, report] = useState("")
  const [version, show] = useState<Change>()
  const scroll = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const active = useRef<AbortController | null>(null)
  const [ready, setReady] = useState(false)
  const options = new Map([
    ...Array.from(app.labels, ([key, name]) => ["entity:" + key, "对象 · " + name] as const),
    ...app.state.goals.map((g) => ["goal:" + g.id, "目标 · " + g.name] as const),
    ...app.state.briefs.map(({ event }) => ["event:" + event.id, "动态 · " + event.title] as const),
  ])
  useEffect(() => {
    const controller = new AbortController()
    request<ModelSettings>("personal", "models", undefined, controller.signal)
      .then(configure)
      .catch((e) => {
        if (!controller.signal.aborted) report(issue(e))
      })
    request<Thread[]>("personal", "chat", undefined, controller.signal)
      .then((data) => {
        list(data)
        setReady(true)
      })
      .catch((e) => {
        if (!controller.signal.aborted) report(issue(e))
      })
    return () => {
      controller.abort()
      active.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (scroll.current && !version) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [turns, id, version])
  async function openSettings() {
    agree(false)
    try {
      configure(await request<ModelSettings>("personal", "models"))
      edit(true)
      report("")
    } catch (e) {
      report(issue(e))
    }
  }
  async function switchTo(t?: Thread) {
    if (t) {
      setReady(false)
      try {
        save(await request<Turn[]>("personal", "chat?id=" + t.conversation))
      } catch (e) {
        report(issue(e))
        return
      } finally {
        setReady(true)
      }
    } else save([])

    select(t?.conversation ?? crypto.randomUUID())
    choose(t?.agent ?? "Pi")
    setScope(t?.scope ?? (initial ? [initial] : []))
    agree(false)
    draft("")
    report("")
    show(undefined)
  }
  async function evidence(ref: Reference) {
    try {
      const changes = await request<Change[]>("personal", "history?id=" + encodeURIComponent(ref.id))
      const match = changes.find((c) => c.revision === ref.revision)
      if (!match) throw Error("找不到该证据版本")
      show(match)
    } catch (e) {
      report(issue(e))
    }
  }
  async function send() {
    if (!canChat || !question.trim() || !consent || active.current || !ready) return
    const controller = new AbortController()
    active.current = controller
    const turn: Turn = {
      agent,
      conversation: id,
      scope,
      model,
      question: question.trim(),
      answer: "",
      references: [],
      actions: [],
    }
    const before = turns
    function render() {
      save([...before, { ...turn }])
    }
    report("")
    setRunning(true)
    render()
    draft("")
    try {
      const response = await fetch("/api/personal/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-QuietOwl": "local" },
        body: JSON.stringify({
          agent,
          conversation: id,
          scope,
          question: turn.question,
          consent,
          configRevision: agent === "Pi" ? settings?.revision : undefined,
        }),
        signal: controller.signal,
      })
      if (!response.ok) throw Error((await response.json()).message)
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ""
      while (true) {
        const { value, done } = await reader.read()
        if (done) throw Error("对话连接中断，请重新打开历史记录")
        buffer += value
        const lines = buffer.split("\n")
        buffer = lines.pop()!
        for (const line of lines) {
          const update: Update = JSON.parse(line)
          if ("done" in update) {
            turn.error = update.error
            list((prev) => [
              prev.find((t) => t.conversation === id) ?? {
                agent,
                conversation: id,
                scope,
                question: turn.question,
              },
              ...prev.filter((t) => t.conversation !== id),
            ])
            render()
            return
          }
          if ("text" in update) turn.answer += update.text
          if ("action" in update) turn.actions = [...turn.actions, update.action]
          if ("reference" in update) turn.references = [...turn.references, update.reference]
        }
        render()
      }
    } catch (e) {
      save(before)
      draft(turn.question)
      report(issue(e))
    } finally {
      active.current = null
      setRunning(false)
      input.current?.focus()
    }
  }
  if (editing && settings)
    return (
      <aside className="inspector owlChat" aria-label="AI 对话">
        <ModelPanel settings={settings} back={() => edit(false)} update={configure} />
      </aside>
    )
  return (
    <aside className="inspector owlChat" aria-label="AI 对话">
      <div className="chatBar">
        <MessagesSquare />
        <select
          aria-label="历史对话"
          disabled={running || !ready}
          value={threads.some((t) => t.conversation === id) ? id : ""}
          onChange={(e) => switchTo(threads.find((t) => t.conversation === e.target.value))}
        >
          <option value="">新对话</option>
          {threads.map((t) => (
            <option key={t.conversation} value={t.conversation}>
              {t.agent} · {t.question.slice(0, 32)}
            </option>
          ))}
        </select>
        <button
          className="icon"
          disabled={running || !ready}
          aria-label="新建对话"
          onClick={() => switchTo()}
        >
          <Plus />
        </button>
        <button
          className="icon"
          disabled={running || !ready}
          aria-label="模型设置"
          title="模型设置"
          onClick={openSettings}
        >
          <Settings2 />
        </button>
        <button className="icon" aria-label="关闭对话" onClick={close}>
          <X />
        </button>
      </div>
      {version ? (
        <div className="chatBody">
          <button className="link" onClick={() => show(undefined)}>
            返回对话
          </button>
          <h3>{version.title}</h3>
          <small>
            {version.source} · 版本 {version.revision}
          </small>
          <SourceMaterial key={version.id + ":" + version.revision} app={app} version={version} />
        </div>
      ) : (
        <>
          <div className="chatBody" ref={scroll}>
            {!turns.length && (
              <div className="chatWelcome">
                <BookOpen />
                <h3>从已有材料开始</h3>
                <p>选择对象、目标或动态，回答中的引用可以打开原始记录。</p>
                {["最近有哪些值得关注的变化？", "哪些说法还缺少证据？", "按时间梳理主要进展并标明出处"].map(
                  (q) => (
                    <button
                      key={q}
                      onClick={() => {
                        draft(q)
                        input.current?.focus()
                      }}
                    >
                      {q}
                    </button>
                  ),
                )}
              </div>
            )}
            {turns.map((t, i) => (
              <Answer key={i} turn={t} complete={!running || i < turns.length - 1} open={evidence} />
            ))}
            {running && <small role="status">{turns.at(-1)?.actions.at(-1) ?? "正在研究…"} </small>}
          </div>
          {error && <p role="alert">{error}</p>}
          {mismatch && (
            <small className="chatConsent">该对话使用 {turns[0]?.model}。请恢复原模型或新建对话。</small>
          )}
          <div className="chatComposer">
            <div className="chatScope">
              {!scope.length && <small>全部个人简报、对象和目标</small>}
              {scope.map((key) => (
                <button
                  key={key}
                  disabled={!!turns.length}
                  onClick={() => {
                    setScope(scope.filter((k) => k !== key))
                    agree(false)
                  }}
                >
                  {options.get(key) ?? "已失效"}
                  {!turns.length && " ×"}
                </button>
              ))}
              {!turns.length && scope.length < 12 && (
                <select
                  value=""
                  aria-label="添加引用范围"
                  onChange={(e) => {
                    if (e.target.value) setScope([...scope, e.target.value])
                    agree(false)
                  }}
                >
                  <option value="">@ 添加范围</option>
                  {Array.from(
                    options,
                    ([key, label]) =>
                      !scope.includes(key) && (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ),
                  )}
                </select>
              )}
            </div>
            <textarea
              ref={input}
              aria-label="对话内容"
              placeholder="询问 QuietOwl…  Shift + Enter 换行"
              value={question}
              rows={3}
              maxLength={8000}
              onChange={(e) => draft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void send()
                }
              }}
            />
            <div className="chatBar">
              <select
                aria-label="选择助手"
                value={agent}
                disabled={!!turns.length}
                onChange={(e) => {
                  choose(e.target.value as Turn["agent"])
                  agree(false)
                }}
              >
                <option value="Pi">Pi · 内置</option>
                <option>Codex</option>
                <option>Claude</option>
              </select>
              {agent === "Pi" && (
                <button
                  className="chatModel"
                  title={model ?? "配置模型供应商"}
                  disabled={running}
                  onClick={openSettings}
                >
                  {model ?? "配置模型供应商"}
                </button>
              )}
              {running ? (
                <button
                  className="icon"
                  aria-label="停止生成"
                  onClick={() => void request("personal", "chat?id=" + id, {}).catch((e) => report(issue(e)))}
                >
                  <Square />
                </button>
              ) : (
                <button
                  className="icon chatSend"
                  aria-label="发送消息"
                  disabled={!canChat || !question.trim() || !ready || !consent}
                  onClick={send}
                >
                  <ArrowUp />
                </button>
              )}
            </div>
          </div>
          <label className="chatConsent">
            <input
              type="checkbox"
              checked={consent}
              disabled={running || !canChat}
              onChange={(e) => agree(e.target.checked)}
            />{" "}
            允许 {model ?? agent} 在本对话中处理问题、近期对话和上述范围的材料。
            {agent === "Pi" && provider?.local
              ? "请求发往本机模型服务。"
              : "数据会发送至模型服务商，可能产生费用。"}
          </label>
        </>
      )}
    </aside>
  )
}
