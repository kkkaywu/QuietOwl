import { useEffect, useRef, useState } from "react"
import { Languages, X } from "lucide-react"
import { canonicalLanguage, type Change } from "@quietowl/ontology"
import {
  briefTranslationText,
  languageName,
  languages,
  localTranslationAvailable,
  targetLanguage,
  translateLocally,
  type LocalResult,
} from "./lib/reading-language.ts"
import type { TranslationProgress } from "./lib/local-translation.ts"
import type { Controller } from "./ui.tsx"

export function ReadingPreference({ value, change }: { value: string; change: (value: string) => void }) {
  const [custom, setCustom] = useState(!["auto", "original", ...languages].includes(value))
  const automatic = targetLanguage("auto")
  const invalid = custom && !canonicalLanguage(value)
  return (
    <div className="languageChoice">
      <label>
        阅读语言
        <select
          value={custom ? "custom" : value}
          onChange={(event) => {
            const next = event.target.value
            setCustom(next === "custom")
            change(next === "custom" ? "" : next)
          }}
        >
          <option value="auto">
            跟随浏览器{automatic ? " · " + languageName(automatic) : " · 未识别，显示原文"}
          </option>
          <option value="original">只看原文</option>
          {languages.map((lang) => (
            <option value={lang} key={lang}>
              {languageName(lang)} · {lang}
            </option>
          ))}
          <option value="custom">其他语言…</option>
        </select>
      </label>
      {custom && (
        <label>
          语言代码
          <input
            required
            value={value}
            maxLength={32}
            aria-invalid={!!invalid}
            ref={(node) => {
              node?.setCustomValidity(invalid ? "请输入有效的语言代码" : "")
            }}
            onChange={(e) => change(e.target.value)}
            placeholder="例如 pt-BR 或 sr-Latn"
          />
          <span className="hint">
            {invalid ? "请输入有效的语言代码" : languageName(canonicalLanguage(value)!)}
          </span>
        </label>
      )}
      <p className="hint">
        用于阅读译文。界面、检索范围和原始材料保持不变。
        {value !== "original" &&
          (localTranslationAvailable()
            ? "翻译在浏览器内按需运行，首次使用某个语言对可能需要下载语言包。"
            : "当前浏览器不支持本机翻译，将显示原文并保留偏好。")}
      </p>
    </div>
  )
}

export function BriefTranslation({ app, event }: { app: Controller; event: Change }) {
  const text = briefTranslationText(event.title, event.summary, !event.evidence)
  const range = "brief:" + (event.evidence?.documentId ?? event.id + "-" + event.revision)
  return (
    <Translation
      app={app}
      date={event.evidence?.published ?? event.observedAt}
      range={range}
      text={text}
      label="简报片段"
    />
  )
}
type Props = { app: Controller; text: string; range: string; label: string; date: string }
export function Translation({ app, text, range, label, date }: Props) {
  const target = targetLanguage(app.state.settings.readingLanguage)
  if (!target || !text.trim()) return null
  return (
    <LocalTranslation
      key={JSON.stringify([app.state.space, range, target, date, text])}
      app={app}
      target={target}
      text={text}
      range={range}
      label={label}
      date={date}
    />
  )
}

function TranslationStatus({ step }: { step: TranslationProgress }) {
  const [seconds, elapsed] = useState(0)
  useEffect(() => {
    const since = Date.now()
    const timer = window.setInterval(() => elapsed(Math.floor((Date.now() - since) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const percent = step.phase === "prepare" ? step.percent : undefined
  const phase = {
    detect: "正在本地识别原文语言",
    check: "正在检查翻译语言包",
    prepare: percent === undefined ? "正在准备翻译语言包" : "正在下载翻译语言包",
    start: "正在启动本机翻译",
    translate: "正在翻译",
  }[step.phase]
  return (
    <div className="translationStatus">
      <div>
        <span>
          {phase}
          {percent !== undefined ? " · " + percent + "%" : "…"}
        </span>
        {seconds > 0 && <span aria-hidden="true">{seconds} 秒</span>}
      </div>
      {step.phase === "prepare" && (
        <>
          <progress max={100} value={percent} aria-label="翻译语言包下载进度" />
          {seconds >= 8 && (percent === undefined || percent === 0) && (
            <p>浏览器还没有报告下载进度。你可以取消等待，稍后重试。</p>
          )}
        </>
      )}
    </div>
  )
}

function translationError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError") return "浏览器未允许启动本机翻译。请检查权限后重试。"
    if (error.name === "NotSupportedError") return "本机暂不支持此语言对。请核对原文语言。"
    if (error.name === "NetworkError") return "语言包下载失败。请检查网络后重试。"
    return "浏览器未能完成翻译，请检查本机语言包后重试。"
  }
  return error instanceof Error ? error.message : "翻译未完成，已保留原文。"
}

function LocalTranslation({ app, text, range, target, label, date }: Props & { target: string }) {
  const available = localTranslationAvailable()
  const [open, show] = useState(false)
  const [source, setSource] = useState("")
  const [result, setResult] = useState<LocalResult>()
  const [message, setMessage] = useState("")
  const [step, setStep] = useState<TranslationProgress>()
  const pending = useRef<AbortController | null>(null)
  const approved = useRef(false)
  useEffect(() => () => pending.current?.abort(), [])
  const cancel = () => {
    pending.current?.abort()
    pending.current = null
    setStep(undefined)
    setMessage("已取消等待，原文仍可阅读。")
  }
  const action = async (origin: string, setup = false) => {
    show(true)
    if (!available) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    approved.current = setup
    setMessage("")
    setResult(undefined)
    try {
      const next = await translateLocally(
        { space: app.state.space, text, range, date, source: origin, target, setup },
        controller.signal,
        (progress) => {
          if (controller.signal.aborted) return
          setStep(progress)
          if ("source" in progress) setSource(progress.source)
        },
      )
      if (controller.signal.aborted) return
      setResult(next)
      if ("source" in next) setSource(next.source)
    } catch (err) {
      if (!controller.signal.aborted) setMessage(translationError(err))
    } finally {
      if (pending.current === controller) {
        pending.current = null
        setStep(undefined)
      }
    }
  }
  const options = source && !languages.includes(source) ? [source, ...languages] : languages
  return (
    <div className="translation">
      {!open ? (
        <button
          className="link"
          onClick={() => void action(source)}
          aria-label={label + "译为" + languageName(target)}
          title={"译为" + languageName(target)}
        >
          <Languages /> <span>译为{languageName(target)}</span>
        </button>
      ) : (
        <div className="translationBody">
          <div className="translatorTop">
            <span>
              <Languages />
              {label} · {languageName(target)}
            </span>
            <button
              aria-label="收起翻译"
              className="icon"
              onClick={() => {
                cancel()
                show(false)
              }}
            >
              <X />
            </button>
          </div>
          {!available ? (
            <p>当前浏览器不支持本机翻译。已保留原文，不会发送给云端。</p>
          ) : (
            <>
              <div className="translatorControls">
                <label>
                  原文语言
                  <select
                    aria-label="原文语言"
                    value={source}
                    onChange={(e) => {
                      cancel()
                      approved.current = false
                      setSource(e.target.value)
                      setResult(undefined)
                      setMessage("")
                    }}
                  >
                    <option value="">自动识别</option>
                    {options.map((tag) => (
                      <option value={tag} key={tag}>
                        {languageName(tag)}
                      </option>
                    ))}
                  </select>
                </label>
                {step ? (
                  <button className="link" onClick={cancel}>
                    取消等待
                  </button>
                ) : (
                  <button
                    className="link"
                    onClick={() =>
                      void action(source, result?.kind === "setup" || (!!message && approved.current))
                    }
                  >
                    {message
                      ? "重试"
                      : result?.kind === "setup"
                        ? result.downloading
                          ? "继续翻译"
                          : "准备翻译语言包"
                        : "翻译"}
                  </button>
                )}
              </div>
              <div role="status">
                {step && <TranslationStatus key={step.phase} step={step} />}
                {result?.kind === "choose" && <p>无法可靠识别原文语言，请手动选择。</p>}
                {result?.kind === "same" && <p>原文与阅读语言相同。</p>}
                {result?.kind === "setup" && (
                  <p>
                    {languageName(result.source)} → {languageName(target)} ·{" "}
                    {result.downloading
                      ? "浏览器已在下载语言包。点击「继续翻译」可等待完成。"
                      : "首次使用可能需要浏览器下载语言包。译文在本机生成。"}
                  </p>
                )}
                {result?.kind === "translated" && (
                  <>
                    <p lang={target} dir="auto" className="translatedCopy">
                      {result.text}
                    </p>
                    <small>浏览器本机译文 · 以原文为准</small>
                  </>
                )}
                {message && <p>{message}</p>}
              </div>
            </>
          )}
          <button className="link" onClick={() => app.open({ type: "settings" })}>
            更改阅读语言
          </button>
        </div>
      )}
    </div>
  )
}
