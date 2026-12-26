import { expect, test, type Page } from "@playwright/test"
import type { State } from "@quietowl/application"

const headers = { "X-QuietOwl": "local" }
async function run(page: Page, data: unknown) {
  const response = await page.request.post("/api/personal/action", { headers, data })
  expect(response.status(), await response.text()).toBe(200)
  return response.json()
}
async function state(page: Page): Promise<State> {
  return (await page.request.get("/api/personal/state", { headers })).json()
}
function follow(entityId: string, role = "follows") {
  return { entityId, role, scope: "", hours: 0 }
}
async function record(page: Page, entityId: string, title: string) {
  await run(page, {
    action: "record",
    change: {
      entityId,
      title,
      summary: "这是一条供阅读测试使用的动态。",
      scope: "",
      source: "观测记录",
      kind: "update",
      certainty: "reported",
      url: "",
      excerpt: "",
      deadline: null,
    },
  })
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })

test("direct follows are per object, even with shared goals and independent source controls", async ({
  page,
}) => {
  const a = "direct-author",
    b = "direct-product",
    c = "direct-dependency"
  await run(page, {
    action: "goal",
    created: [
      { id: a, kind: "person", name: "林溪" },
      { id: b, kind: "product", name: "晴空编辑器" },
      { id: c, kind: "project", name: "云端编译器" },
    ],
    goal: {
      name: "编辑器选型",
      objective: "评估编辑器对团队的影响",
      active: true,
      considerations: [],
      bindings: [follow(b), follow(a), follow(c, "depends")],
    },
  })
  await run(page, {
    action: "goal",
    created: [],
    goal: {
      name: "关注林溪",
      objective: "留意她对开发工具的公开看法",
      active: true,
      considerations: [],
      bindings: [follow(a)],
    },
  })
  const watch = async (entityId: string) =>
    run(page, {
      action: "watch",
      entityId,
      minutes: 60,
      query: { provider: "feed", target: "https://example.org/updates.xml" },
    })
  const first = await watch(a)
  const second = await watch(b)
  await record(page, a, "林溪谈代码审查的边界")
  await record(page, b, "晴空编辑器发布第二版")
  await record(page, c, "编译器发布新版本")
  const before = await state(page)
  const requests: string[] = []
  page.on("request", (r) => {
    if (r.method() === "POST") requests.push(r.postDataJSON()?.action ?? r.url())
  })
  await page.setViewportSize({ width: 1380, height: 890 })
  await page.goto("/?space=personal")
  const list = page.getByRole("group", { name: "我的关注" })
  const select = (name: string) => list.getByRole("button", { name, exact: true })
  await expect(select("林溪")).toHaveCount(1)
  await expect(select("云端编译器")).toHaveCount(0)
  await expect(list).not.toContainText("updates.xml")
  await select("林溪").click()
  await expect(select("林溪")).toBeInViewport()
  const feed = page.getByRole("region", { name: "动态列表" })
  await expect(feed.locator(".moment")).toHaveCount(1)
  await expect(feed).toContainText("林溪谈代码审查的边界")
  await expect(feed).not.toContainText("晴空编辑器发布第二版")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("林溪")
  await page.screenshot({ path: "test-results/direct-follow.png" })
  await page.getByLabel("搜索简报").fill("代码审查")
  await select("晴空编辑器").click()
  await expect(page.getByLabel("搜索简报")).toHaveValue("")
  await expect(feed).toContainText("晴空编辑器发布第二版")
  await expect(feed).not.toContainText("林溪谈代码审查的边界")
  await button(page, "编辑器选型").click()
  await expect(feed.locator(".moment")).toHaveCount(3)
  await button(page, "切换到 林溪").click()
  await expect(page.getByLabel("搜索简报")).toHaveValue("代码审查")
  await button(page, "记录动态").click()
  await expect(page.getByLabel("关联对象")).toHaveValue(a)
  await page.keyboard.press("Escape")
  await button(page, "管理关注").click()
  const dialog = page.getByRole("complementary", { name: "详情侧栏" })
  const sources = dialog.getByRole("region", { name: "关注来源" })
  await expect(sources).toContainText("updates.xml")
  await expect(sources.getByRole("button", { name: "暂停", exact: true })).toHaveCount(1)
  await page.screenshot({ path: "test-results/direct-sources.png" })
  await sources.getByRole("button", { name: "暂停", exact: true }).click()
  await expect(sources).toContainText("已暂停")
  const paused = await state(page)
  expect(paused.watches.find((w) => w.id === first.id)?.active).toBe(false)
  expect(paused.watches.find((w) => w.id === second.id)).toEqual(
    before.watches.find((w) => w.id === second.id),
  )
  expect(paused.events).toBe(before.events)
  await page.keyboard.press("Escape")
  await expect(select("林溪")).toContainText("已暂停")
  const checkBothGoals = async (status: string) => {
    for (const name of ["关注林溪", "编辑器选型"]) {
      await button(page, "目标与对象").click()
      const card = page.locator(".goalCard").filter({
        has: page.getByRole("heading", { name, exact: true }),
      })
      await card.getByRole("button", { name: "查看这个视角" }).click()
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(name)
      const monitors = page.locator(".trackingSummary > div")
      await expect(monitors.filter({ hasText: "林溪" })).toContainText(status)
      if (name === "编辑器选型")
        await expect(monitors.filter({ hasText: "晴空编辑器" })).toContainText("等待首次检查")
    }
  }
  await checkBothGoals("已暂停")
  await page.reload()
  await select("林溪").click()
  await expect(feed).toContainText("林溪谈代码审查的边界")
  await page.setViewportSize({ width: 360, height: 810 })
  await button(page, "管理关注").click()
  await sources.getByRole("button", { name: "恢复", exact: true }).click()
  await expect(sources).toContainText("等待首次检查")
  await page.screenshot({ path: "test-results/direct-mobile.png" })
  expect(
    await dialog.locator(".objectDetail").evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await page.keyboard.press("Escape")
  await button(page, "打开菜单").click()
  await expect(select("林溪")).toBeInViewport()
  await button(page, "关闭菜单").click()
  await expect(page.getByRole("dialog", { name: "主导航" })).toHaveCount(0)
  await page.setViewportSize({ width: 1380, height: 890 })
  await checkBothGoals("等待首次检查")
  const resumed = await state(page)
  expect(resumed.watches.find((w) => w.id === first.id)).toMatchObject({ active: true, everyMinutes: 60 })
  expect(resumed.goals).toEqual(before.goals)
  expect(requests).toEqual(["toggle", "toggle"])
})

test("a first check, scheduled checks and a partial failure remain distinct", async ({ page }) => {
  const entityId = "direct-journal"
  await run(page, {
    action: "goal",
    created: [{ id: entityId, kind: "organization", name: "晨光周刊" }],
    goal: {
      name: "关注晨光周刊",
      objective: "了解新内容",
      active: true,
      considerations: [],
      bindings: [follow(entityId)],
    },
  })
  for (const path of ["weekly", "daily"]) {
    await run(page, {
      action: "watch",
      entityId,
      minutes: 60,
      query: { provider: "feed", target: "https://example.org/" + path + ".xml" },
    })
  }
  await page.goto("/?space=personal")
  const entry = page.getByRole("group", { name: "我的关注" }).getByRole("button", { name: "晨光周刊" })
  await expect(entry).toContainText("等待首次检查")
  await entry.click()
  await expect(page.getByRole("heading", { name: "等待首次检查", exact: true })).toBeVisible()
  await expect(page.getByText(/暂时没有新动态/)).toHaveCount(0)
  let failed = false
  await page.route("**/api/personal/state", async (route) => {
    const response = await route.fetch()
    const data = (await response.json()) as State
    for (const watch of data.watches.filter((w) => w.entityId === entityId)) {
      watch.lastAt = new Date(Date.parse(data.now) - 3600000).toISOString()
      watch.nextAt = failed ? new Date(Date.parse(data.now) + 600000).toISOString() : data.now
      watch.lastError = failed && watch.query.target.endsWith("daily.xml") ? "日报暂时不可用" : null
      watch.lastCount = watch.lastError ? null : 3
    }
    await route.fulfill({ response, json: data })
  })
  await page.reload()
  await expect(entry).toContainText("等待检查")
  await entry.click()
  await expect(page.getByRole("heading", { name: "等待下一次检查" })).toBeVisible()
  failed = true
  await page.reload()
  await expect(entry).toContainText("部分读取失败")
  await entry.click()
  await expect(page.getByRole("heading", { name: "部分来源读取失败" })).toBeVisible()
  await expect(page.getByText("日报暂时不可用")).toBeVisible()
  await button(page, "管理关注").click()
  const sources = page.getByRole("region", { name: "关注来源" }).locator(".directSource")
  await expect(sources.filter({ hasText: "daily.xml" })).toContainText("读取失败")
  await expect(sources.filter({ hasText: "weekly.xml" })).toContainText("跟踪中")
})

test("two equal display names have separate tabs, and a read failure does not look like an empty feed", async ({
  page,
}) => {
  const create = (handle: string, separate: boolean) =>
    run(page, {
      action: "follow",
      subject: { kind: "person", name: "许安" },
      separate,
      goal: { name: "关注许安", objective: "查看公开发言" },
      xProfiles: [handle],
      minutes: 60,
      withoutSources: true,
      selections: [],
    })
  const one = await create("demo_amber", false)
  const two = await create("demo_snow", true)
  await record(page, one.entityId, "第一位作者的文章")
  await run(page, {
    action: "watch",
    entityId: two.entityId,
    query: { provider: "feed", target: "https://example.org/second.xml" },
    minutes: 60,
  })
  await page.route("**/api/personal/state", async (route) => {
    const response = await route.fetch()
    const data = (await response.json()) as State
    data.watches.find((w) => w.entityId === two.entityId)!.lastError = "来源暂时不可用"
    await route.fulfill({ response, json: data })
  })
  await page.goto("/?space=personal")
  const list = page.getByRole("group", { name: "我的关注" })
  const first = list.getByRole("button", { name: "许安 · @demo_amber" })
  const second = list.getByRole("button", { name: "许安 · @demo_snow" })
  await expect(first).toContainText("仅保存")
  await expect(second).toContainText("读取失败")
  await expect(first).toHaveAccessibleDescription("仅保存 · 人物")
  await expect(second).toHaveAccessibleDescription("读取失败 · 人物")
  await first.click()
  await expect(page.getByRole("region", { name: "动态列表" })).toContainText("第一位作者的文章")
  await second.click()
  await expect(page.getByRole("heading", { name: "有 1 条监控需要检查" })).toBeVisible()
  await expect(page.getByText("来源暂时不可用")).toBeVisible()
  await expect(page.getByText("第一位作者的文章")).toHaveCount(0)
  await button(page, "切换到 许安 · @demo_amber").click()
  await expect(page.getByRole("region", { name: "动态列表" })).toContainText("第一位作者的文章")
})
