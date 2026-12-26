import { test } from "node:test"
import assert from "node:assert/strict"
import { canonicalLanguage, defaults, readingTarget, settingsSchema } from "@quietowl/ontology"
import {
  briefTranslationText,
  type BrowserModels,
  translateLocally,
} from "../../apps/web/src/lib/reading-language.ts"

test("reading preferences use explicit language tags, device order or original", () => {
  assert.equal(defaults.readingLanguage, "auto")
  assert.equal(readingTarget("auto", ["%%%", "fr-CA-u-ca-gregory", "en"]), "fr-CA")
  assert.equal(readingTarget("auto", ["und", ""]), null)
  assert.equal(readingTarget("original", ["zh-TW"]), null)
  assert.equal(readingTarget("sr-latn-rs", ["de"]), "sr-Latn-RS")
  assert.equal(canonicalLanguage("es-419"), "es-419")
  assert.equal(settingsSchema.parse({ ...defaults, readingLanguage: "pt-br" }).readingLanguage, "pt-BR")
  for (const bad of ["und", "mul", "x-private", "auto!", "xx--YY", "zh_Hans", "en:evil", "<script>", ""]) {
    assert.equal(canonicalLanguage(bad), null)
    assert.equal(settingsSchema.safeParse({ ...defaults, readingLanguage: bad }).success, false)
  }
})

const entry = {
  space: "personal" as const,
  text: "Starts tomorrow.",
  source: "en",
  target: "zh-Hans",
  range: "brief:abc",
  date: "2026-12-24T06:07:00Z",
}
const read = (
  models: BrowserModels,
  options: Partial<Parameters<typeof translateLocally>[0]> = {},
  signal = new AbortController().signal,
) => translateLocally({ ...entry, ...options }, signal, () => {}, models)

test("unsupported, missing, low-confidence and downloadable models cannot trigger silent downloads or send text elsewhere", async () => {
  await assert.rejects(read({}), /不支持本机翻译/)
  let installed = 0
  const models: BrowserModels = {
    Translator: {
      availability: async () => "downloadable",
      create: async () => {
        installed++
        return { translate: async () => "local" }
      },
    },
  }
  assert.equal((await read(models, { source: "en-US", target: "en" })).kind, "same")
  for (const text of ["OK", "GPT 5", "https://example.org/a-long-slug @somebody", "🚀", "OpenAI Codex"]) {
    assert.equal((await read(models, { text, source: "" })).kind, "choose")
  }
  assert.equal((await read(models)).kind, "setup")
  const text = "This new version of the editor is available today. https://example.org/works"
  assert.deepEqual(await read(models, { text, source: "" }), {
    kind: "setup",
    source: "en",
    downloading: false,
  })
  assert.equal(installed, 0)
  models.Translator!.availability = async () => "downloading"
  assert.deepEqual(await read(models), { kind: "setup", source: "en", downloading: true })
  models.Translator!.availability = async () => {
    throw Error("do not probe the device again on the setup click")
  }
  assert.equal((await read(models, { setup: true })).kind, "translated")
  assert.equal(installed, 1)
  models.Translator!.availability = async () => "unavailable"
  await assert.rejects(read(models, { target: "de" }), /不支持此语言对/)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(read(models, {}, controller.signal), { name: "AbortError" })
})

test("concurrent reads share a translation only for an identical device, language, day, input scope and text", async () => {
  let calls = 0
  const models: BrowserModels = {
    Translator: {
      availability: async () => "available",
      create: async ({ sourceLanguage, targetLanguage }) => ({
        translate: async (text) => {
          calls++
          return [sourceLanguage, targetLanguage, text].join(" ")
        },
      }),
    },
  }
  const [one, two] = await Promise.all([read(models), read(models)])
  assert.deepEqual(one, two)
  await read(models, { date: "2026-12-24T08:00:00Z" })
  assert.equal(calls, 1)
  await read(models, { date: "2026-12-25T00:00:00Z" })
  await read(models, { space: "sample" })
  await read(models, { range: "material:abc:0:20" })
  await read(models, { text: "Ends tomorrow." })
  await read(models, { target: "zh-Hant" })
  await read(models, { source: "fr" })
  await read(models, { source: "zh-Hant", target: "zh-CN" })
  assert.equal(calls, 8)
  assert.equal((await read(models, { source: "zh-Hant", target: "zh-TW" })).kind, "same")
  assert.equal(calls, 8)
})

test("closing one view does not cancel another reader and an abandoned translation is discarded", async () => {
  let release: () => void = () => {}
  let creations = 0
  const models: BrowserModels = {
    Translator: {
      availability: async () => "available",
      create: async () => ({
        translate: async () => {
          creations++
          await new Promise<void>((resolve) => {
            release = resolve
          })
          return "ready"
        },
      }),
    },
  }
  const c1 = new AbortController()
  const first = read(models, {}, c1.signal)
  const second = read(models)
  await new Promise((resolve) => setImmediate(resolve))
  c1.abort()
  await assert.rejects(first, { name: "AbortError" })
  release()
  assert.equal((await second).kind, "translated")
  assert.equal(creations, 1)
  const c2 = new AbortController()
  const dropped = read(models, { text: "drop" }, c2.signal)
  await new Promise((resolve) => setImmediate(resolve))
  c2.abort()
  await assert.rejects(dropped, { name: "AbortError" })
  release()
  await new Promise((resolve) => setImmediate(resolve))
  const retry = read(models, { text: "drop" })
  await new Promise((resolve) => setImmediate(resolve))
  release()
  assert.equal((await retry).kind, "translated")
  assert.equal(creations, 3)
})

test("local recognition works without a browser detector and never guesses between Chinese scripts", async () => {
  const engine: BrowserModels = {
    Translator: {
      availability: async () => "downloadable",
      create: async () => {
        throw Error("no setup requested")
      },
    },
  }
  const samples = [
    ["en", "Watch the whole talk about the new interface here. https://example.org/versión"],
    ["en", "My cat knows my sense of humor"],
    ["fr", "La nouvelle version du logiciel est disponible aujourd’hui."],
    ["es", "La nueva versión del software ya está disponible."],
    ["de", "Die neue Version ist jetzt für alle verfügbar."],
    ["ja", "本日から新バージョンが利用できます。"],
    ["ar", "يمكنك الآن استخدام الإصدار الجديد من هذا البرنامج."],
  ] as const
  for (const [source, text] of samples) {
    assert.deepEqual(await read(engine, { source: "", text }), {
      kind: "setup",
      source,
      downloading: false,
    })
  }
  const text = "今天正式發佈全新版本，歡迎大家試用。"
  assert.equal((await read(engine, { source: "", text })).kind, "choose")
  assert.equal((await read(engine, { source: "zh-Hant", text })).kind, "setup")
  assert.equal((await read(engine, { source: "", text, target: "en" })).kind, "setup")
})

const never = () => new Promise<never>(() => {})
const turn = () => new Promise<void>((resolve) => setImmediate(resolve))

test("a stalled status probe or translation times out even if the device ignores abort", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] })
  let destroyed = 0
  let deviceSignal: AbortSignal | undefined
  const engine: BrowserModels = {
    Translator: {
      availability: never,
      create: async () => ({
        translate: async (_text, { signal }) => {
          deviceSignal = signal
          return never()
        },
        destroy: () => {
          destroyed++
        },
      }),
    },
  }
  const checking = assert.rejects(read(engine), /检查语言包超时/)
  t.mock.timers.tick(8_001)
  await checking
  engine.Translator!.availability = async () => "available"
  const translating = assert.rejects(read(engine), /本机翻译超时/)
  await turn()
  t.mock.timers.tick(30_001)
  await translating
  assert.equal(deviceSignal?.aborted, true)
  assert.equal(destroyed, 1)
  engine.Translator!.create = async () => ({ translate: async () => "recovered" })
  assert.deepEqual(await read(engine), { kind: "translated", source: "en", text: "recovered" })
})

test("real progress extends setup, duplicate progress cannot stall it, and a late device is destroyed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] })
  const events = new EventTarget()
  let destroyed = 0
  let finish!: () => void
  let setupSignal: AbortSignal | undefined
  const engine: BrowserModels = {
    Translator: {
      availability: async () => "downloadable",
      create: async ({ signal, monitor }) => {
        setupSignal = signal
        monitor(events)
        await new Promise<void>((resolve) => {
          finish = resolve
        })
        return {
          translate: async () => "stale",
          destroy: () => {
            destroyed++
          },
        }
      },
    },
  }
  const reported: unknown[] = []
  const progress = () =>
    events.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: 128, total: 256 }))
  const failure = assert.rejects(
    translateLocally(
      { ...entry, setup: true },
      new AbortController().signal,
      (p) => reported.push(p),
      engine,
    ),
    /等待翻译语言包超时/,
  )
  t.mock.timers.tick(40_000)
  progress()
  assert.deepEqual(reported.at(-1), { phase: "prepare", source: "en", percent: 50 })
  t.mock.timers.tick(40_000)
  assert.equal(setupSignal?.aborted, false)
  progress()
  t.mock.timers.tick(5_001)
  await failure
  assert.equal(setupSignal?.aborted, true)
  const length = reported.length
  progress()
  assert.equal(reported.length, length)
  engine.Translator!.create = async () => ({ translate: async () => "recovered" })
  const retry = await read(engine, { setup: true })
  assert.deepEqual(retry, { kind: "translated", source: "en", text: "recovered" })
  finish()
  await turn()
  assert.equal(destroyed, 1)
  assert.deepEqual(await read(engine), retry)
})

test("an endless trickle of progress still releases the reader after three minutes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] })
  const events = new EventTarget()
  let stopped = false
  const engine: BrowserModels = {
    Translator: {
      availability: async () => "downloadable",
      create: ({ signal, monitor }) => {
        signal.addEventListener("abort", () => {
          stopped = true
        })
        monitor(events)
        return never()
      },
    },
  }
  const timedOut = assert.rejects(read(engine, { setup: true }), /等待翻译语言包超时/)
  for (const loaded of [1, 2, 3, 4]) {
    t.mock.timers.tick(40_000)
    events.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded, total: 100 }))
  }
  t.mock.timers.tick(19_999)
  assert.equal(stopped, false)
  t.mock.timers.tick(2)
  await timedOut
  assert.equal(stopped, true)
})

test("another reader keeps the download alive, sees progress, and can abandon a nonresponsive browser", async () => {
  const events = new EventTarget()
  let aborted = 0,
    creates = 0
  const engine: BrowserModels = {
    Translator: {
      availability: async () => "downloadable",
      create: ({ monitor, signal }) => {
        creates++
        signal.addEventListener("abort", () => {
          aborted++
        })
        monitor(events)
        return never()
      },
    },
  }
  const a = new AbortController(),
    b = new AbortController()
  const reports: unknown[] = []
  const one = assert.rejects(read(engine, { setup: true }, a.signal), { name: "AbortError" })
  const two = assert.rejects(
    translateLocally(entry, b.signal, (p) => reports.push(p), engine),
    { name: "AbortError" },
  )
  a.abort()
  await one
  assert.equal(aborted, 0)
  events.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: 0.25 }))
  assert.deepEqual(reports.at(-1), { phase: "prepare", source: "en", percent: 25 })
  events.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: 1 }))
  assert.deepEqual(reports.at(-1), { phase: "start", source: "en" })
  b.abort()
  await two
  assert.equal(aborted, 1)
  assert.equal(creates, 1)
  engine.Translator!.create = async () => ({ translate: async () => "ok" })
  assert.equal((await read(engine, { setup: true })).kind, "translated")
})

test("a legacy post's exact title separates it from the quoted author and links bypass translation", async () => {
  const title = "A new release"
  const first = "https://Example.org/CaseSensitive/"
  const second = "https://example.org/AbC?a=https://Other.org/More"
  const body = title + "Team One: Try it." + first + "Link: " + second
  const input = briefTranslationText(title, body, true)
  assert.equal(input, title + "\n\nTeam One: Try it.\n" + first + "\nLink: " + second)
  assert.equal(briefTranslationText(title, body, false), body)
  assert.equal(
    briefTranslationText("A new release…", "A new release has arrived.", true),
    "A new release has arrived.",
  )
  const received: string[] = []
  const models: BrowserModels = {
    Translator: {
      availability: async () => "available",
      create: async () => ({
        translate: async (s) => {
          received.push(s)
          return s.toUpperCase()
        },
      }),
    },
  }
  const result = await read(models, { text: input })
  assert.deepEqual(received, [title, "Team One: Try it.", "Link:"])
  assert.deepEqual(result, {
    kind: "translated",
    source: "en",
    text: "A NEW RELEASE\n\nTEAM ONE: TRY IT.\n" + first + "\nLINK: " + second,
  })
})
