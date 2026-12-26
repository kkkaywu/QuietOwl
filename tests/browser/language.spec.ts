import { test, expect, type Page } from "@playwright/test"
import type { State } from "@quietowl/application"

const headers = { "X-QuietOwl": "local" }
test.beforeEach(({ page }) => {
  page.setDefaultTimeout(8500)
})
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
async function action(page: Page, data: unknown) {
  const response = await page.request.post("/api/personal/action", { data, headers })
  expect(response.status(), await response.text()).toBe(200)
  return response.json()
}
async function state(page: Page, space = "personal"): Promise<State> {
  return (await page.request.get("/api/" + space + "/state", { headers })).json()
}
async function create(page: Page, id: string, name: string, goal: string, kind = "project") {
  return action(page, {
    action: "goal",
    created: [{ kind, name, id }],
    goal: {
      name: goal,
      objective: "Read update notes",
      active: true,
      considerations: [],
      bindings: [{ entityId: id, role: "follows", scope: "", hours: 0 }],
    },
  })
}
async function watch(page: Page, entityId: string, pathname: string) {
  const reply = await action(page, {
    action: "watch",
    entityId,
    query: { provider: "feed", target: "https://example.org/read-language/" + pathname },
    minutes: 60,
  })
  await action(page, { action: "refresh", id: reply.id })
  return reply.id
}
async function settings(page: Page, language: string, custom = false) {
  await button(page, "阅读与提醒设置").click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("combobox", { name: "阅读语言" }).selectOption(custom ? "custom" : language)
  if (custom) await dialog.getByPlaceholder("例如 pt-BR 或 sr-Latn").fill(language)
  await page.getByRole("button", { name: "保存设置" }).click()
  await expect(dialog).toHaveCount(0)
}
test("reading language survives reload, stays local to the workspace and unsupported browsers leave the original accessible", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "Translator", { configurable: true, value: undefined })
  })
  await page.setViewportSize({ width: 1340, height: 900 })
  const personal = (await state(page)).settings.readingLanguage
  await page.goto("/?space=sample&settings=reading")
  await expect(page.getByRole("dialog", { name: "阅读与提醒设置" })).toBeVisible()
  await expect(page).toHaveURL(/\?space=sample$/)
  await page.keyboard.press("Escape")
  await settings(page, "pt-br", true)
  await page.reload()
  await button(page, "阅读与提醒设置").click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByPlaceholder("例如 pt-BR 或 sr-Latn")).toHaveValue("pt-BR")
  await expect(dialog.getByText(/当前浏览器不支持本机翻译/)).toBeVisible()
  await dialog.getByPlaceholder("例如 pt-BR 或 sr-Latn").fill("auto")
  await button(page, "保存设置").click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole("combobox", { name: "阅读语言" }).selectOption("fr")
  await button(page, "保存设置").click()
  await page.locator(".storyContent").first().click()
  const detail = page.getByRole("region", { name: "动态详情" })
  const title = await detail.locator("h2.storyTitle").innerText()
  await detail.getByRole("button", { name: /简报片段译为法语/ }).click()
  await expect(detail.getByText(/当前浏览器不支持本机翻译/)).toBeVisible()
  await expect(detail.locator("h2.storyTitle")).toHaveText(title)
  await settings(page, "original")
  await expect(detail.getByRole("button", { name: /简报片段译为/ })).toHaveCount(0)
  expect((await state(page)).settings.readingLanguage).toBe(personal)
  await settings(page, "auto")
})

test("reading is opt-in and a single device translation can be reused from timeline to details, with revision comparison on demand", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 950 })
  await create(page, "language-source", "Boreal", "版本核对")
  const id = await watch(page, "language-source", "changes")
  await action(page, { action: "refresh", id })
  const before = await state(page)
  const event = before.briefs.find((b) => b.event.entityId === "language-source")!.event
  expect(event.revision).toBe(2)
  expect(
    (await page.request.get("/api/sample/document?id=" + event.id + "&revision=2", { headers })).status(),
  ).toBe(404)
  expect(
    (await page.request.get("/api/personal/document?id=" + event.id + "&revision=0", { headers })).status(),
  ).toBe(400)
  let comparisons = 0
  const outside: string[] = []
  page.on("request", (r) => {
    if (r.url().includes("compare=1")) comparisons++
    if (!r.url().startsWith("http://127.0.0.1:4328/")) outside.push(r.url())
  })
  // A test double exercises browser capability detection. It never
  // downloads a real language pack or sends fixture text to a service.
  await page.addInitScript(() => {
    const count = () =>
      (document.documentElement.dataset.modelCalls = String(
        Number(document.documentElement.dataset.modelCalls ?? 0) + 1,
      ))
    Object.defineProperty(window, "LanguageDetector", {
      configurable: true,
      get() {
        throw Error("Do not depend on the browser's separate detection model")
      },
    })
    Object.defineProperty(window, "Translator", {
      configurable: true,
      value: {
        availability: async () => "available",
        create: async ({ targetLanguage }: { targetLanguage: string }) => ({
          translate: async () => {
            count()
            return "测试译文 " + targetLanguage
          },
        }),
      },
    })
  })
  await page.goto("/?space=personal")
  await button(page, "版本核对").click()
  await settings(page, "zh-Hans")
  await expect(page.locator(".storyContent")).toHaveCount(1)
  await page.getByRole("button", { name: /待细读 1/ }).click()
  await expect(page.locator(".readingScope")).toContainText("仅做过初步分类或有来源修订")
  await expect(page.locator(".reviewHint")).toHaveText("来源有修订，待核读")
  await expect(page.locator("html")).not.toHaveAttribute("data-model-calls", /./)
  await page
    .locator(".storyCard")
    .getByRole("button", { name: /简报片段译为简体中文/ })
    .click()
  await expect(page.locator(".storyCard .translatedCopy")).toHaveText("测试译文 zh")
  await page.locator(".storyContent").click()
  const detail = page.getByRole("region", { name: "动态详情" })
  await detail.getByRole("button", { name: /简报片段译为简体中文/ }).click()
  await expect(detail.locator(".translatedCopy")).toHaveText("测试译文 zh")
  await expect(page.locator("html")).toHaveAttribute("data-model-calls", "1")
  await settings(page, "ja")
  await expect(detail.locator(".translatedCopy")).toHaveCount(0)
  await expect(page.locator("html")).toHaveAttribute("data-model-calls", "1")
  await detail.getByRole("button", { name: /来源与修订/ }).click()
  await expect(detail.getByText(/正文的首处变化/)).toBeVisible()
  expect(comparisons).toBe(0)
  await button(page, "对比全部变化范围").click()
  await expect(detail.locator(".rangeList")).toContainText("NOT")
  await button(page, "下一处变化").click()
  await expect(detail.locator(".rangeList")).toContainText("June")
  expect(comparisons).toBe(1)
  await detail.locator(".rangeList").scrollIntoViewIfNeeded()
  await page.screenshot({ path: "test-results/read-changes.png" })
  await detail.getByRole("button", { name: "查看本次实收材料" }).first().click()
  await expect(detail.locator(".sourcePages blockquote")).toContainText("NOT")
  await button(page, "开头").click()
  await expect(detail.locator(".sourcePages blockquote")).not.toContainText("NOT")
  await button(page, "首处变化").click()
  await expect(detail.locator(".sourcePages blockquote")).toContainText("NOT")
  await button(page, "来源摘要").click()
  await expect(detail.locator(".sourcePages blockquote")).toHaveText("Short note.")
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(detail).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  expect(await detail.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1)
  expect((await state(page)).briefs).toEqual(before.briefs)
  expect(outside).toEqual([])
  await action(page, { action: "settings", settings: before.settings })
})

test("a name in the last paragraph can be reviewed in the empty goal without automatic assignment", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 })
  await create(page, "river-a", "Riverstone", "关注河谷作者", "person")
  await create(page, "river-b", "Riverstone", "关注河谷项目", "project")
  await create(page, "river-reporter", "Field notes", "追踪观察周刊", "organization")
  await watch(page, "river-reporter", "mentions")
  const before = await state(page)
  const found = before.mentions.pending.find((m) => m.key === "riverstone")!
  expect(found.hit.offset).toBeGreaterThan(12000)
  expect(found.ids).toHaveLength(2)
  await page.goto("/?space=personal")
  await button(page, "关注河谷作者").click()
  const block = page.locator(".mentions")
  await block.locator(":scope>summary").click()
  await expect(block).toContainText("1 条提及待核对")
  await expect(block.getByRole("combobox")).toHaveValue("")
  await expect(block.getByRole("button", { name: "确认收录" })).toBeDisabled()
  await expect(block.locator(".mention mark")).toHaveText("Riverstone")
  await block.getByRole("combobox").selectOption("river-a")
  await expect(block.getByRole("combobox").locator("option:checked")).toContainText("关注河谷作者")
  await page.screenshot({ path: "test-results/read-mentions.png" })
  await page.setViewportSize({ width: 375, height: 810 })
  expect(await block.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1)
  await block.getByRole("button", { name: "收录到 Riverstone" }).click()
  await expect(block).toHaveCount(0)
  await expect(page.locator(".storyContent")).toContainText("Research weekly")
  const after = await state(page)
  expect(after.events).toBe(before.events + 1)
  expect(after.briefs.find((b) => b.entity.id === "river-a")?.event.certainty).toBe("reported")
  expect(after.briefs.some((b) => b.entity.id === "river-b")).toBe(false)
  expect(after.watches).toEqual(before.watches)
})
test("a stalled language pack keeps the original readable, supports cancellation, times out and retries", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 900 })
  await create(page, "language-pack", "Boreal Tools", "语言包检查")
  await watch(page, "language-pack", "stalled-pack")
  const before = await state(page)
  await action(page, { action: "settings", settings: { ...before.settings, readingLanguage: "zh-Hans" } })
  await page.addInitScript(() => {
    const hang = () => new Promise<never>(() => {})
    Object.defineProperty(window, "LanguageDetector", {
      configurable: true,
      value: { availability: async () => "downloadable", create: hang },
    })
    let tries = 0
    Object.defineProperty(window, "Translator", {
      configurable: true,
      value: {
        availability: async () => (tries ? hang() : "downloadable"),
        create: async ({
          monitor,
          signal,
          sourceLanguage,
          targetLanguage,
        }: {
          monitor: (events: EventTarget) => void
          signal: AbortSignal
          sourceLanguage: string
          targetLanguage: string
        }) => {
          if (!navigator.userActivation.isActive) throw Error("missing user activation")
          const html = document.documentElement.dataset
          html.tried = String(++tries)
          html.pair = sourceLanguage + "-" + targetLanguage
          signal.addEventListener("abort", () => {
            html.cancelled = String(Number(html.cancelled ?? 0) + 1)
          })
          const events = new EventTarget()
          monitor(events)
          if (tries === 1) return hang()
          events.dispatchEvent(
            new ProgressEvent("downloadprogress", { loaded: tries === 2 ? 50 : 100, total: 100 }),
          )
          if (tries === 2) return hang()
          return { translate: async () => "已经恢复翻译。" }
        },
      },
    })
  })
  await page.clock.install()
  await page.goto("/?space=personal")
  await button(page, "语言包检查").click()
  const story = page.locator(".storyCard")
  const html = page.locator("html")
  await story.getByRole("button", { name: "简报片段译为简体中文" }).click()
  const source = story.getByRole("combobox", { name: "原文语言" })
  await expect(source).toHaveValue("en")
  await expect(story.getByText(/英语 → 简体中文/)).toBeVisible()
  await expect(html).not.toHaveAttribute("data-tried", /./)
  await button(page, "准备翻译语言包").click()
  await expect(story.getByText(/正在准备翻译语言包/)).toBeVisible()
  await expect(html).toHaveAttribute("data-pair", "en-zh")
  await page.clock.fastForward(9_000)
  await expect(story.getByText(/浏览器还没有报告下载进度/)).toBeVisible()
  await expect(story.locator(".storyContent")).toContainText("Boreal release notes")
  await expect(source).toBeEnabled()
  await expect(story.getByRole("progressbar")).not.toHaveAttribute("value", /./)
  await button(page, "取消等待").click()
  await expect(story.getByText(/已取消等待/)).toBeVisible()
  await expect(html).toHaveAttribute("data-cancelled", "1")
  await button(page, "重试").click()
  await expect(story.getByText(/正在下载翻译语言包 · 50%/)).toBeVisible()
  await expect(story.getByRole("progressbar")).toHaveAttribute("value", "50")
  await page.setViewportSize({ width: 375, height: 812 })
  const panel = story.locator(".translationBody")
  await panel.scrollIntoViewIfNeeded()
  expect(await panel.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: "test-results/pack-progress.png" })
  await page.clock.fastForward(45_001)
  await expect(story.getByText(/等待翻译语言包超时/)).toBeVisible()
  await expect(html).toHaveAttribute("data-cancelled", "2")
  await button(page, "重试").click()
  await expect(panel.locator(".translatedCopy")).toHaveText("已经恢复翻译。")
  await expect(html).toHaveAttribute("data-tried", "3")
  await expect(story.getByRole("progressbar")).toHaveCount(0)
  await expect(story.getByText(/处理中|下载 100%/)).toHaveCount(0)
  await source.selectOption("fr")
  await button(page, "翻译").click()
  await expect(story.getByText(/正在检查翻译语言包/)).toBeVisible()
  await source.selectOption("en")
  await button(page, "翻译").click()
  await expect(panel.locator(".translatedCopy")).toHaveText("已经恢复翻译。")
  await page.clock.fastForward(8_001)
  await expect(panel.getByText(/超时/)).toHaveCount(0)
  await expect(html).toHaveAttribute("data-tried", "3")
  expect((await state(page)).briefs).toEqual(before.briefs)
  await action(page, { action: "settings", settings: before.settings })
})
