import { canonicalLanguage, readingTarget, type Space } from "@quietowl/ontology"
import {
  bounded,
  forEngine,
  startTranslation,
  subscribe,
  type Translator,
  type Report,
} from "./local-translation.ts"

export const languages = [
  "zh-Hans",
  "zh-Hant",
  "en",
  "ja",
  "ko",
  "fr",
  "de",
  "es",
  "pt",
  "it",
  "nl",
  "sv",
  "ru",
  "uk",
  "pl",
  "tr",
  "ar",
  "he",
  "hi",
  "id",
  "vi",
  "th",
]
const names = new Intl.DisplayNames(["zh-CN"], { type: "language" })
export function languageName(tag: string) {
  return tag === "zh-Hans" ? "简体中文" : tag === "zh-Hant" ? "繁體中文" : (names.of(tag) ?? tag)
}
const deviceLanguages =
  typeof navigator === "undefined"
    ? []
    : navigator.languages?.length
      ? [...navigator.languages]
      : [navigator.language]
export function targetLanguage(preference: string) {
  return readingTarget(preference, deviceLanguages)
}

// The browser engine takes a language pair. Keep the user's complete locale
// in the preference and cache even if the device has only a generic pack.
export function engineLanguage(tag: string) {
  const locale = new Intl.Locale(tag)
  if (locale.language === "zh") return locale.maximize().script === "Hant" ? "zh-Hant" : "zh"
  return locale.baseName
}

function sameWritingSystem(a: string, b: string) {
  const source = new Intl.Locale(a).maximize(),
    target = new Intl.Locale(b).maximize()
  return source.language === target.language && source.script === target.script
}

export type BrowserModels = { Translator?: Translator }
const localModels = () => window as unknown as BrowserModels
export const localTranslationAvailable = () =>
  !!localModels().Translator?.create && !!localModels().Translator?.availability

export type LocalResult =
  | { kind: "choose" }
  | { kind: "setup"; source: string; downloading: boolean }
  | { kind: "same"; source: string }
  | { kind: "translated"; source: string; text: string }

// Some older captures joined the post and the quoted author without a
// separator. Only restore a boundary when the full title and attribution
// are both present. This is display input; the stored version is untouched.
export function briefTranslationText(title: string, summary: string, legacy: boolean) {
  let text = summary.startsWith(title.replace(/[…\.]+$/, "")) ? summary : title + "\n" + summary
  if (legacy) {
    const rest = text.slice(title.length)
    if (title && text.startsWith(title) && /^[\p{Lu}][\p{L}\d_. -]{0,48}:\s/u.test(rest)) {
      text = title + "\n\n" + rest
    }
    text = text
      .replace(/(?<=\S)Link:(?= https?:\/\/)/gu, "\nLink:")
      .replace(/(?<=[.!?。！？])(?=https?:\/\/)/gu, "\n")
  }
  return text
}

// Load the small detector from the local app only when automatic recognition
// is requested. It needs neither a Chrome model download nor a network service.
async function detectSource(text: string, target: string, signal: AbortSignal) {
  const sample = text
    .slice(0, 4000)
    .replace(/https?:\/\/\S+|@[\w-]+/giu, " ")
    .slice(0, 1800)
  const letters = sample.match(/\p{L}/gu)?.length ?? 0
  if (letters < 5 || (letters < 12 && /\p{Script=Latin}/u.test(sample))) return null
  try {
    const { eld } = await bounded(signal, 6_000, "原文语言识别超时。", () => import("eld/extrasmall"))
    signal.throwIfAborted()
    const result = eld.detect(sample)
    if (!result.isReliable()) return null
    // The detector reports Chinese without a script. Never silently treat a
    // Traditional/Simplified conversion request as an identical language.
    if (result.language === "zh" && new Intl.Locale(target).language === "zh") return null
    return canonicalLanguage(result.language)
  } catch {
    signal.throwIfAborted()
    return null
  }
}

export async function translateLocally(
  request: {
    space: Space
    text: string
    range: string
    source: string
    target: string
    date: string
    setup?: boolean
  },
  signal: AbortSignal,
  report: Report,
  engines: BrowserModels = localModels(),
): Promise<LocalResult> {
  signal.throwIfAborted()
  const { Translator } = engines
  if (!Translator?.create || !Translator.availability) throw Error("当前浏览器不支持本机翻译，已保留原文。")
  const { space, text, range, date } = request
  const target = canonicalLanguage(request.target)
  if (!text.trim() || !target) throw Error("请检查原文和阅读语言。")
  let source = canonicalLanguage(request.source)
  // Consent to prepare a pack is specific to a known language pair.
  const approved = !!source && request.setup
  if (!source) {
    report({ phase: "detect" })
    source = await detectSource(text, target, signal)
    signal.throwIfAborted()
    if (!source) return { kind: "choose" }
  }
  if (sameWritingSystem(source, target)) return { kind: "same", source }
  const pair = { sourceLanguage: engineLanguage(source), targetLanguage: engineLanguage(target) }
  const day = /^\d{4}-\d\d-\d\d(?:T|$)/.test(date) ? date.slice(0, 10) : date
  const key = JSON.stringify(["local-translator-v1", space, source, target, day, range, text])
  const { cache, tasks } = forEngine(Translator)
  const cached = cache.get(key)
  if (cached) return { kind: "translated", text: cached, source }
  const running = () => {
    const job = tasks.get(key)
    return job?.controller.signal.aborted ? undefined : job
  }
  if (!approved && !running()) {
    report({ phase: "check", source })
    const status = await bounded(signal, 8_000, "检查语言包超时。请重试或更改原文语言。", () =>
      Translator.availability(pair),
    )
    signal.throwIfAborted()
    const ready = cache.get(key)
    if (ready) return { kind: "translated", source, text: ready }
    if (!running()) {
      if (status === "unavailable")
        throw Error("这台设备暂不支持此语言对。请核对原文语言，或直接阅读原文。")
      if (status !== "available") return { kind: "setup", source, downloading: status === "downloading" }
    }
  }
  const job =
    running() ??
    startTranslation(Translator, pair, key, text, { phase: approved ? "prepare" : "start", source })
  return { kind: "translated", source, text: await subscribe(job, signal, report) }
}
