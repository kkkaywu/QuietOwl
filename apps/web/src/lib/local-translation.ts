// Browser model APIs can remain pending even after abort. Bound the UI wait,
// pass cancellation to the device and dispose of any late translator.
type Pair = { sourceLanguage: string; targetLanguage: string }
type Device = {
  destroy?: () => void
  translate(text: string, options: { signal: AbortSignal }): Promise<string>
}
export type Translator = {
  availability(options: Pair): Promise<"available" | "unavailable" | "downloading" | "downloadable">
  create(options: Pair & { signal: AbortSignal; monitor: (events: EventTarget) => void }): Promise<Device>
}

export type TranslationProgress =
  | { phase: "detect" }
  | { phase: "check" | "start" | "translate"; source: string }
  | { phase: "prepare"; source: string; percent?: number }

export type Report = (progress: TranslationProgress) => void

export async function bounded<T>(
  parent: AbortSignal,
  milliseconds: number,
  message: string,
  start: (signal: AbortSignal, advance: () => void) => Promise<T>,
  onLate?: (value: T) => void,
): Promise<T> {
  parent.throwIfAborted()
  const controller = new AbortController()
  const { signal } = controller
  const cancel = () => controller.abort(parent.reason)
  const timeout = () => controller.abort(Error(message))
  const expired = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
  )
  parent.addEventListener("abort", cancel, { once: true })
  // Only real download progress can extend the idle timeout. A series of
  // tiny updates must not keep the panel pending forever.
  const deadline = Date.now() + 180_000
  let timer: ReturnType<typeof setTimeout>
  const advance = () => {
    clearTimeout(timer)
    timer = setTimeout(timeout, Math.min(milliseconds, Math.max(0, deadline - Date.now())))
  }
  advance()
  try {
    const value = start(signal, advance).then((value) => {
      if (signal.aborted) onLate?.(value)
      signal.throwIfAborted()
      return value
    })
    return await Promise.race([value, expired])
  } finally {
    clearTimeout(timer!)
    parent.removeEventListener("abort", cancel)
  }
}

// The browser may join paragraphs and turn a quoted author into the subject
// of the preceding sentence. Keep paragraph breaks and URLs out of the model.
async function translateText(device: Device, text: string, signal: AbortSignal) {
  const parts = text.split(/(https?:\/\/[^\s<>]+|(?:\r?\n){2,})/giu)
  for (let i = 0; i < parts.length; i += 2) {
    signal.throwIfAborted()
    const part = parts[i]!
    const passage = part.trim()
    if (!/\p{L}/u.test(passage)) continue
    const output = (await device.translate(passage, { signal })).trim()
    signal.throwIfAborted()
    if (!output) throw Error("未返回译文，已保留原文。")
    parts[i] = part.replace(passage, () => output)
  }
  return parts.join("").trim()
}

async function run(
  engine: Translator,
  pair: Pair,
  source: string,
  text: string,
  parent: AbortSignal,
  report: Report,
) {
  let last = 0
  let detach: (() => void) | undefined
  const device = await bounded(
    parent,
    45_000,
    "等待翻译语言包超时。请检查网络后重试，浏览器可能仍在后台下载。",
    (signal, advance) =>
      engine.create({
        ...pair,
        signal,
        monitor(events) {
          if (signal.aborted) return
          const progress = (event: Event) => {
            if (signal.aborted) return
            const { loaded, total } = event as ProgressEvent
            const fraction = total > 0 ? loaded / total : loaded
            if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1 || fraction < last) return
            if (fraction > last) advance()
            last = fraction
            report(
              fraction === 1
                ? { phase: "start", source }
                : { phase: "prepare", source, percent: Math.floor(fraction * 100) },
            )
          }
          events.addEventListener("downloadprogress", progress)
          detach = () => events.removeEventListener("downloadprogress", progress)
        },
      }),
    (late) => late.destroy?.(),
  ).finally(() => detach?.())
  try {
    parent.throwIfAborted()
    report({ phase: "translate", source })
    return await bounded(parent, 30_000, "本机翻译超时。请重试或选择较短的片段。", (signal) =>
      translateText(device, text, signal),
    )
  } finally {
    device.destroy?.()
  }
}

type Job = {
  controller: AbortController
  listeners: Set<Report>
  current: TranslationProgress
  result: Promise<string>
}
type EngineState = { cache: Map<string, string>; tasks: Map<string, Job> }
const engines = new WeakMap<Translator, EngineState>()
export function forEngine(engine: Translator) {
  let state = engines.get(engine)
  if (!state) {
    state = { cache: new Map(), tasks: new Map() }
    engines.set(engine, state)
  }
  return state
}

export function startTranslation(
  engine: Translator,
  pair: Pair,
  key: string,
  text: string,
  initial: Extract<TranslationProgress, { source: string }>,
): Job {
  const { cache, tasks } = forEngine(engine)
  const controller = new AbortController()
  const listeners = new Set<Report>()
  let current: TranslationProgress = initial
  const report = (progress: TranslationProgress) => {
    if (controller.signal.aborted) return
    current = progress
    for (const listener of listeners) listener(progress)
  }
  // Start synchronously in the user's click when a model download was approved.
  const result = run(engine, pair, initial.source, text, controller.signal, report)
    .then((translated) => {
      controller.signal.throwIfAborted()
      if (cache.size >= 120) cache.delete(cache.keys().next().value!)
      cache.set(key, translated)
      return translated
    })
    .finally(() => {
      if (tasks.get(key) === job) tasks.delete(key)
    })
  const job: Job = {
    controller,
    listeners,
    get current() {
      return current
    },
    result,
  }
  tasks.set(key, job)
  return job
}

// The timeline and the detail panel can subscribe to the same translation.
// Closing a view cancels work only once there are no readers left.
export function subscribe(job: Job, signal: AbortSignal, report: Report) {
  return new Promise<string>((resolve, reject) => {
    const listener: Report = (progress) => report(progress)
    const release = () => {
      job.listeners.delete(listener)
      signal.removeEventListener("abort", cancel)
    }
    const cancel = () => {
      release()
      if (!job.listeners.size) job.controller.abort()
      reject(signal.reason)
    }
    job.listeners.add(listener)
    signal.addEventListener("abort", cancel, { once: true })
    job.result.then(resolve, reject).finally(release)
    if (signal.aborted) cancel()
    else listener(job.current)
  })
}
