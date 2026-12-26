import { test, expect, type Page } from "@playwright/test"
import type { State } from "@quietowl/application"

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const state = async (page: Page) =>
  (await (
    await page.request.get("/api/personal/state", { headers: { "X-QuietOwl": "local" } })
  ).json()) as State

test("the timeline orders by collection time and opens a detail without losing the other room", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1480, height: 920 })
  await page.goto("/")
  const feed = page.getByRole("region", { name: "动态列表" })
  await expect(feed.locator(".moment")).toHaveCount(7)
  const times = await feed
    .locator(".moment>time")
    .evaluateAll((nodes) => nodes.map((n) => Date.parse(n.getAttribute("datetime")!)))
  expect(times).toEqual([...times].sort((a, b) => b - a))
  await expect(feed.getByText("今天", { exact: true })).toBeVisible()
  await expect(feed.getByText(/v1 请求将在/)).toBeVisible()
  const search = page.getByLabel("搜索简报")
  await button(page, "QuietOwl 上线").click()
  await search.fill("Flow")
  await feed.getByRole("button", { name: /优先 1/ }).click()
  await feed.getByRole("button", { name: /Flow 将在明日/ }).click()
  const detail = page.getByRole("region", { name: "动态详情" })
  await detail.getByLabel("切换观察视角").selectOption({ label: "个人实验" })
  await detail.getByRole("button", { name: /来源与修订/ }).click()
  await expect(detail.getByText("第 1 版", { exact: true })).toBeVisible()
  await button(page, "技术研究").click()
  await expect(search).toHaveValue("")
  await expect(detail).toHaveCount(0)
  await expect(feed.locator(".moment")).toHaveCount(5)
  await page.screenshot({ path: "test-results/rooms.png" })
  await button(page, "分栏").click()
  await search.fill("沈清和")
  await expect(detail.getByRole("heading", { name: /自动合并代码/, level: 2 })).toBeVisible()
  await button(page, "切换到 QuietOwl 上线").click()
  await expect(search).toHaveValue("Flow")
  await expect(feed.getByRole("button", { name: /优先 1/ })).toHaveAttribute("aria-pressed", "true")
  await expect(detail.getByRole("button", { name: /来源与修订/ })).toHaveAttribute("aria-pressed", "true")
  await expect(detail.getByText("第 1 版", { exact: true })).toBeVisible()
  await button(page, "影响分析").click()
  await expect(detail.getByText("范围不符，仅保留原始记录。")).toBeVisible()
  await page.screenshot({ path: "test-results/read-room.png" })
  await button(page, "查询与监控").click()
  await button(page, "切换到 技术研究").click()
  await expect(button(page, "分栏")).toHaveAttribute("aria-pressed", "true")
  await expect(search).toHaveValue("沈清和")
  await button(page, "关闭标签 技术研究").click()
  await expect(button(page, "切换到 技术研究")).toHaveCount(0)
  await expect(button(page, "QuietOwl 上线")).toHaveAttribute("aria-current", "page")
  await button(page, "技术研究").click()
  await expect(search).toHaveValue("")
  await expect(button(page, "时间线")).toHaveAttribute("aria-pressed", "true")
  await button(page, "切换到全部简报").click()
  await expect(feed.locator(".moment")).toHaveCount(7)
})

test("scroll positions are separate across rooms, tools and the archive", async ({ page }) => {
  await page.setViewportSize({ width: 1220, height: 640 })
  await page.goto("/")
  const items = page.locator(".items")
  await expect(page.locator(".moment")).toHaveCount(7)
  const offset = await items.evaluate((el) => {
    el.scrollTop = 425
    return el.scrollTop
  })
  expect(offset).toBeGreaterThan(100)
  await button(page, "技术研究").click()
  await expect.poll(() => items.evaluate((el) => el.scrollTop)).toBe(0)
  await page.getByRole("button", { name: /沈清和为自动/ }).click()
  const article = page.locator(".readScroll")
  const scrolled = await article.evaluate((el) => {
    el.scrollTop = 132
    return el.scrollTop
  })
  expect(scrolled).toBeGreaterThan(60)
  await button(page, "暂缓与归档").click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("暂缓与归档")
  await button(page, "切换到全部简报").click()
  await expect.poll(() => items.evaluate((el) => el.scrollTop)).toBe(offset)
  await button(page, "切换到 技术研究").click()
  await expect.poll(() => article.evaluate((el) => el.scrollTop)).toBe(scrolled)
  await button(page, "目标与对象").click()
  await button(page, "情报简报").click()
  await expect.poll(() => items.evaluate((el) => el.scrollTop)).toBe(offset)
})

test("source lookup and discovery can be left running without losing draft selections", async ({
  page,
}) => {
  const outgoing: string[] = []
  page.on("request", (r) => {
    if (r.url().endsWith("/preview")) outgoing.push(r.postDataJSON().query.provider)
  })
  await page.goto("/?add=x")
  await page.getByLabel("X 用户名或主页链接").fill("owl_draft")
  await button(page, "查找订阅源").click()
  await expect(page.getByText("已找到 RSSHub 订阅 · 2 条帖子")).toBeVisible()
  const watch = page.getByLabel("持续跟踪 X · RSSHub owl_draft")
  await watch.check()
  await page.getByLabel("收录 新一期观鸟记录").check()
  await button(page, "查询与监控").click()
  await page.getByLabel("选择平台").selectOption("releases")
  await page.getByLabel("查询内容").fill("example/tool")
  let resume!: () => void
  const delay = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route("**/api/personal/action", async (route) => {
    if (route.request().postDataJSON().action === "query") await delay
    await route.continue()
  })
  await button(page, "查询一次").click()
  await expect(button(page, "读取中…")).toBeVisible()
  await button(page, "添加关注").click()
  await expect(button(page, "查询与监控")).toContainText("查找中")
  await expect(watch).toBeChecked()
  await expect(button(page, "下一步")).toBeEnabled()
  resume()
  await expect(button(page, "查询与监控")).toContainText("1 条")
  await expect(watch).toBeChecked()
  await button(page, "查询与监控").click()
  await expect(button(page, "添加关注")).toContainText("待挑选")
  const check = page.getByRole("checkbox", { name: /v1.2.0/ })
  await check.check()
  await button(page, "情报简报").click()
  await button(page, "添加关注").click()
  await expect(watch).toBeChecked()
  await expect(page.getByLabel("收录 新一期观鸟记录")).toBeChecked()
  await button(page, "查询与监控").click()
  await expect(page.getByLabel("查询内容")).toHaveValue("example/tool")
  await expect(check).toBeChecked()
  expect(outgoing).toEqual(["rsshub"])
})

test("a monitored room can preview RSSHub posts without including old material or running a paid query", async ({
  page,
}) => {
  const outgoing: string[] = []
  page.on("request", (r) => {
    if (r.url().endsWith("/preview")) outgoing.push(r.postDataJSON().query.provider)
  })
  await page.goto("/?add=x")
  await page.getByLabel("X 用户名或主页链接").fill("@owl_station")
  await page.getByLabel("关注对象名称").fill("林间笔记")
  await button(page, "查找订阅源").click()
  await page.getByLabel("持续跟踪 X · RSSHub owl_station").check()
  await button(page, "下一步").click()
  await button(page, "确认添加").click()
  await expect(page.getByText(/新增 1 条监控/)).toBeVisible()
  const before = await state(page)
  const who = before.xProfiles.find((p) => p.handle === "owl_station")!
  const person = before.entities.find((e) => e.id === who.entityId)!
  await button(page, "查看关注").click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(person.name)
  await expect(page.getByText("正在跟踪，暂时没有新动态", { exact: true })).toBeVisible()
  await expect(page.getByText("读取结果")).toBeVisible()
  await expect(page.getByText("订阅预览", { exact: true })).toBeVisible()
  await expect(page.getByText("新增或修订 0 条")).toHaveCount(0)
  await expect(page.getByRole("link", { name: "在 X 查看回复" })).toHaveAttribute(
    "href",
    "https://x.com/owl_station/with_replies",
  )
  expect(outgoing).toEqual(["rsshub"])
  await page.screenshot({ path: "test-results/waiting.png" })
  await button(page, "预览近期帖子").click()
  const posts = page.getByRole("region", { name: "近期帖子" })
  await expect(posts.getByRole("link")).toHaveCount(2)
  await expect(posts.getByRole("link").first()).toHaveAttribute(
    "href",
    "https://x.com/owl_station/status/902",
  )
  await page.screenshot({ path: "test-results/watch-room.png" })
  await button(page, "查询与监控").click()
  await button(page, "切换到 " + person.name).click()
  await expect(posts.getByRole("link")).toHaveCount(2)
  for (const width of [1024, 820, 720, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(await page.locator(".following").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await page.screenshot({ path: "test-results/watch-mobile.png" })
  await button(page, "收起帖子预览").click()
  await expect(posts).toHaveCount(0)
  await button(page, "关闭标签 " + person.name).click()
  const after = await state(page)
  expect(after.events).toBe(before.events)
  expect(after.watches).toEqual(before.watches)
  expect(outgoing).toEqual(["rsshub", "rsshub"])
})

test("a followed account separates repeated reads and failures from real updates", async ({ page }) => {
  await page.goto("/?add=x")
  await page.getByLabel("X 用户名或主页链接").fill("@owl_updates")
  await page.getByLabel("关注对象名称").fill("山野观察站")
  await button(page, "查找订阅源").click()
  await page.getByLabel("持续跟踪 X · RSSHub owl_updates").check()
  await button(page, "下一步").click()
  await button(page, "确认添加").click()
  await button(page, "查看关注").click()
  await button(page, "查询与监控").click()
  const row = page.locator(".watchItem").filter({ hasText: "/twitter/user/owl_updates" })
  const refresh = row.getByRole("button", { name: "立即检查", exact: true })
  await expect(row).toContainText("订阅预览")
  await refresh.click()
  await expect(row).toContainText("读取 3 条 · 新增或修订 1 条")
  const changed = async () =>
    (await state(page)).watches.find((w) => w.query.target === "owl_updates")!.lastChangeAt
  const since = await changed()
  expect(since).toBeTruthy()
  await refresh.click()
  await expect(row).toContainText("读取 3 条 · 新增或修订 0 条")
  expect(await changed()).toBe(since)
  await button(page, "切换到 山野观察站").click()
  const feed = page.getByRole("region", { name: "动态列表" })
  await expect(feed).toContainText("清晨的观测报告")
  await expect(feed).not.toContainText("新一期观鸟记录")
  await expect(feed).toContainText("新增或修订 0 条")
  await expect(feed).toContainText("最近自动收录或修订")
  await expect(feed).toContainText("可能遗漏回复和转发")
  await expect(feed.getByRole("link", { name: "在 X 查看回复" })).toHaveAttribute(
    "href",
    "https://x.com/owl_updates/with_replies",
  )
  await button(page, "管理关注").click()
  const sources = page.getByRole("region", { name: "关注来源" })
  await expect(sources).toContainText("读取 3 条 · 新增或修订 0 条")
  await page.screenshot({ path: "test-results/watch-activity.png" })
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 360, height: 780 })
  await expect(feed.getByRole("link", { name: "在 X 查看回复" })).toBeVisible()
  expect(await feed.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: "test-results/watch-activity-mobile.png" })
  await page.setViewportSize({ width: 1360, height: 960 })
  await button(page, "查询与监控").click()
  await refresh.click()
  await expect(row).toContainText("读取失败")
  await expect(row).not.toContainText("新增或修订 0 条")
  await expect(row).toContainText("最近自动收录或修订")
  expect(await changed()).toBe(since)
})

test("the demo link, local day groups and related objects do not change the active data preference", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 890 })
  await page.addInitScript(() => localStorage.setItem("quietowl-space", "personal"))
  await page.route("**/api/sample/state", async (route) => {
    const response = await route.fetch()
    const data = (await response.json()) as State
    const first = data.briefs.find((b) => b.event.title.includes("v1 接口"))!
    first.event.observedAt = new Date(+new Date(data.now) - 86400000).toISOString()
    await route.fulfill({ response, json: data })
  })
  await page.goto("/?space=sample")
  const groups = page.locator(".storyDay")
  await expect(groups).toHaveCount(2)
  await expect(groups.first()).toContainText("今天")
  await expect(groups.last()).toContainText("昨天")
  await expect(groups.last()).toContainText("Flow 将在明日")
  await expect(page.locator(".attentionList")).toContainText("Flow 将在明日")
  await button(page, "查看对象 Flow API").click()
  await expect(page.getByRole("region", { name: "对象情报 Flow API" })).toBeVisible()
  await button(page, "关闭右栏标签 画像 · Flow API").click()
  await button(page, "打开重点 1，Flow API").click()
  await expect(page.getByRole("heading", { level: 2, name: /Flow 将在明日/ })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("region", { name: "动态详情" })).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem("quietowl-space"))).toBe("personal")
})

test("on mobile the timeline, the open detail and space switcher preserve reading position", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await page.goto("/?space=sample")
  await button(page, "打开菜单").click()
  await button(page, "技术研究").click()
  // The closing sheet still intercepts pointers. Playwright scrolls on
  // retries, so take the baseline only once the list is interactive.
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(0)
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  const items = page.locator(".items")
  const row = page.locator(".storyContent").filter({ hasText: "北辰实验室开放" })
  await expect(row).toBeVisible()
  // Center the item in the scrolling pane before measuring. A partly visible
  // card is scrolled into view by Playwright itself when clicking it.
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await expect(row).toBeInViewport({ ratio: 1 })
  const top = await items.evaluate((el) => el.scrollTop)
  expect(top).toBeGreaterThan(0)
  await row.click()
  await expect(page.getByRole("heading", { level: 2, name: /北辰实验室开放/ })).toBeVisible()
  await button(page, "打开菜单").click()
  await button(page, "QuietOwl 上线").click()
  await expect(page.locator(".moment")).toHaveCount(3)
  await button(page, "切换到 技术研究").click()
  await expect(page.getByRole("heading", { level: 2, name: /北辰实验室开放/ })).toBeVisible()
  await button(page, "返回列表").click()
  await expect.poll(() => items.evaluate((el) => el.scrollTop)).toBe(top)
  for (const width of [320, 390, 768, 820, 1024, 1280]) {
    await page.setViewportSize({ width, height: 780 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(await items.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await page.setViewportSize({ width: 390, height: 790 })
  await page.screenshot({ path: "test-results/rooms-mobile.png" })
})

test("object history keeps the reading goal when one change has multiple assessments", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 915 })
  await page.goto("/?space=sample")
  await button(page, "技术研究").click()
  await page.locator(".storyContent").filter({ hasText: "Flow 将在明日" }).click()
  await button(page, "对象历史").click()
  const history = page.getByRole("region", { name: "对象情报 Flow API" })
  await history.getByRole("button", { name: "查看当前影响" }).last().click()
  await expect(page.getByRole("heading", { name: "技术研究", level: 1 })).toBeVisible()
  await expect(page.getByLabel("切换观察视角").locator("option:checked")).toHaveText("技术研究")
  await expect(button(page, "切换到 QuietOwl 上线")).toHaveCount(0)
  await button(page, "收起右栏").click()
  await button(page, "QuietOwl 上线").click()
  await button(page, "切换到全部简报").click()
  await expect(page.locator(".moment")).toHaveCount(7)
  await page.mouse.move(5, 10)
  await page.screenshot({ path: "test-results/parallel-timeline.png", animations: "disabled" })
})
