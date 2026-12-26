import { useState } from "react"
import { ArrowLeft, Check, KeyRound, Server, Trash2 } from "lucide-react"
import type { ModelSettings } from "@quietowl/application"
import { issue, request } from "./ui.tsx"

export function ModelPanel({
  settings,
  back,
  update,
}: {
  settings: ModelSettings
  back: () => void
  update: (settings: ModelSettings) => void
}) {
  const [id, select] = useState(settings.active ?? "openai")
  const provider = settings.providers.find((p) => p.id === id)!
  const [model, choose] = useState(provider.model)
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, report] = useState("")
  const [confirm, ask] = useState(false)
  async function change(remove = false) {
    if (busy) return
    setBusy(true)
    report("")
    try {
      const result = await request<ModelSettings>("personal", "models", {
        provider: id,
        revision: settings.revision,
        ...(remove ? { action: "remove" } : { action: "save", model: model.trim(), key: key.trim() }),
      })
      setKey("")
      update(result)
      if (!remove) back()
      else {
        ask(false)
        choose(result.providers.find((p) => p.id === id)!.model)
      }
    } catch (e) {
      report(issue(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="chatBar">
        <button className="icon" disabled={busy} onClick={back} aria-label="返回对话">
          <ArrowLeft />
        </button>
        <strong>Pi 模型设置</strong>
      </div>
      <form
        className="chatBody modelPanel"
        onSubmit={(e) => {
          e.preventDefault()
          void change()
        }}
      >
        <p>选择内置助手使用的模型。保存设置不会向供应商发出请求。</p>
        <label>
          模型供应商
          <select
            value={id}
            disabled={busy}
            onChange={(e) => {
              const next = settings.providers.find((p) => p.id === e.target.value)!
              select(next.id)
              choose(next.model)
              setKey("")
              ask(false)
              report("")
            }}
          >
            {settings.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.id === settings.active ? " · 当前" : p.saved ? " · 已保存" : ""}
              </option>
            ))}
          </select>
        </label>
        <small>
          <Server />
          {provider.endpoint}
        </small>
        <label>
          模型
          {provider.local ? (
            <input
              required
              maxLength={160}
              disabled={busy}
              value={model}
              onChange={(e) => choose(e.target.value)}
              placeholder="填写本机已加载的模型 ID"
            />
          ) : (
            <select value={model} disabled={busy} onChange={(e) => choose(e.target.value)}>
              {provider.models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          )}
        </label>
        {provider.local ? (
          <p>请在 QuietOwl 服务器所在的设备启动 {provider.name}，选择支持工具调用的模型。</p>
        ) : (
          <>
            <label>
              API 密钥
              <input
                type="password"
                autoComplete="new-password"
                maxLength={4096}
                required={!provider.saved}
                disabled={busy}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={
                  provider.saved ? "已保存，留空沿用原密钥" : "输入 " + provider.name + " API 密钥"
                }
              />
            </label>
            <small>
              <KeyRound />
              密钥以明文保存在服务器私有配置文件中，不会回传到浏览器。可用模型及费用取决于供应商账户。
            </small>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          className="modelSave"
          disabled={busy || !model.trim() || (!provider.local && !provider.saved && !key.trim())}
        >
          <Check />
          保存并使用
        </button>
        {provider.saved && (
          <button
            type="button"
            disabled={busy}
            className="modelRemove"
            onClick={() => (confirm ? void change(true) : ask(true))}
          >
            <Trash2 />
            {confirm ? "确认移除此配置和密钥" : "移除供应商配置"}
          </button>
        )}
      </form>
    </>
  )
}
