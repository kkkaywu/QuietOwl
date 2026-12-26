import { expect, test, type Page } from "@playwright/test"
import type { State } from "@quietowl/application"

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const sidebar = (page: Page) => page.getByRole("complementary", { name: "详情侧栏" })
const headers = { "X-QuietOwl": "local" }
async function personal(page: Page): Promise<State> {
  return (await page.request.get("/api/personal/state", { headers })).json()
}
async function save(page: Page, data: unknown) {
  const response = await page.request.post("/api/personal/action", { headers, data })
  expect(response.status(), await response.text()).toBe(200)
}
const follow = (entityId: string) => ({ entityId, role: "follows", scope: "", hours: 0 })
async function seed(page: Page) {
  await save(page, {
    action: "goal",
    created: [
      { id: "essay-lin", kind: "person", name: "林澈" },
      { id: "essay-harbor", kind: "organization", name: "海岬工作室" },
    ],
    goal: {
      name: "开发者体验",
      objective: "了解开发者怎样搭建环境，协作和审查变更。",
      active: true,
      considerations: [],
      bindings: [follow("essay-lin"), follow("essay-harbor")],
    },
  })
  for (const [kind, title, summary] of [
    [
      "update",
      "小团队的远程协作手记",
      "和来自三座城市的同事一起改进了工具链，整理了一份可复用的配置清单。",
    ],
    ["position", "哪些改动适合自动合并？", "测试用例和文档可以自动合并，权限变更仍然需要一位维护者复核。"],
    [
      "finding",
      "搭建测试环境，决定效率的是哪一步？",
      "我们记录了新成员加入项目的第一天。准备依赖和本地配置，占用了大部分等待时间。",
    ],
  ]) {
    await save(page, {
      action: "record",
      change: {
        entityId: "essay-lin",
        kind,
        title,
        summary,
        source: "林澈的开发手记",
        certainty: "reported",
        scope: "",
        excerpt: summary,
        url: "https://example.org/notes/" + kind,
        deadline: null,
      },
    })
  }
}

test("portrait claims lead to scoped evidence, toggling public notes leaves only the local workspace", async ({
  page,
}) => {
  await seed(page)
  const before = await personal(page)
  for (const path of ["personal/object?id=essay-lin", "sample/object?id=essay-lin&portrait=1"]) {
    const result = await page.request.get("/api/" + path, { headers })
    expect(result.status()).toBe(200)
    const history = await result.json()
    expect(history).not.toHaveProperty("notes")
    expect(history).not.toHaveProperty("notesUnavailable")
    expect(history.entries).toHaveLength(path.startsWith("personal") ? 3 : 0)
  }
  const external: string[] = []
  page.on("request", (r) => {
    if (r.method() !== "GET" || !r.url().startsWith("http://127.0.0.1:4328/"))
      external.push(r.method() + " " + r.url())
  })
  await page.setViewportSize({ width: 1450, height: 950 })
  await page.goto("/?space=personal")
  await button(page, "林澈").click()
  const panel = sidebar(page)
  const profile = panel.getByRole("region", { name: "对象情报 林澈" })
  await expect(profile.getByText("把哪部分开发工作移到云端？", { exact: true })).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByRole("region", { name: "动态列表" })).toBeVisible()
  const story = page.locator(".storyContent").filter({ hasText: "哪些改动适合自动合并？" })
  await story.click()
  await expect(panel.getByRole("heading", { name: "哪些改动适合自动合并？" })).toBeVisible()
  await panel.getByRole("tab", { name: "画像 · 林澈" }).click()
  await expect(profile.getByText("把哪部分开发工作移到云端？", { exact: true })).toBeVisible()
  await page.screenshot({ path: "test-results/portrait.png" })
  await button(page, "身份依据").click()
  await expect(panel.getByText("开场访谈 · 02:18")).toBeVisible()
  await expect(panel.getByRole("link", { name: "微光周刊" })).toHaveAttribute(
    "href",
    "https://example.org/interview",
  )
  await expect(panel.getByRole("button", { name: "查看当前影响" })).toHaveCount(0)
  await button(page, "返回人物画像").click()
  await button(page, "展开观点脉络").click()
  await button(page, "代码审查").click()
  await expect(profile.getByText("高风险变更需要复查")).toBeVisible()
  await panel.getByRole("button", { name: "海岬工作室 · 查看依据" }).click()
  await expect(panel.getByText("开场访谈 · 02:18")).toHaveCount(0)
  await expect(panel.getByText("开发日志 · 第二段")).toBeVisible()
  await button(page, "返回观点脉络").click()
  await expect(button(page, "代码审查")).toHaveAttribute("aria-pressed", "true")
  await button(page, "关系与经历").click()
  await expect(profile.getByText("五月的工作室手记将她列为开发者。")).toBeVisible()
  const toggle = panel.getByRole("switch", { name: "加入 2 份公开资料" })
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-checked", "false")
  await expect(profile.getByText(/五月的工作室/)).toHaveCount(0)
  await button(page, "观点脉络").click()
  await expect(profile.getByText("哪些改动适合自动合并？", { exact: true })).toBeVisible()
  await expect(profile.getByText(/工作室的开发者/)).toHaveCount(0)
  await profile.getByRole("button", { name: /查看第 1 版依据/ }).click()
  await expect(profile.getByText(/第 1 版/)).toBeVisible()
  await button(page, "查看当前影响").click()
  await expect(panel.getByRole("region", { name: "动态详情" })).toBeVisible()
  await expect(panel.getByRole("tab")).toHaveCount(2)
  await panel.getByRole("tab", { name: "画像 · 林澈" }).click()
  await expect(toggle).toHaveAttribute("aria-checked", "false")
  await expect(profile.getByText("材料时间线")).toBeVisible()
  await button(page, "海岬工作室").click()
  await expect(panel.getByText("还没有关于它的材料。")).toBeVisible()
  await expect(panel.getByText(/代码审查的边界/)).toHaveCount(0)
  expect(external).toEqual([])
  const after = await personal(page)
  expect({ events: after.events, goals: after.goals, watches: after.watches }).toEqual({
    events: before.events,
    goals: before.goals,
    watches: before.watches,
  })
})

test("right tabs preserve message and portrait state, resize, close and restore within one reading room", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 880 })
  await page.goto("/?space=sample")
  await button(page, "技术研究").click()
  const panel = sidebar(page)
  const feed = page.getByRole("region", { name: "动态列表" })
  const post = feed.locator(".storyContent").filter({ hasText: "Flow 将在明日" })
  await post.click()
  await panel.getByRole("button", { name: /来源与修订/ }).click()
  const message = panel.getByRole("tab", { name: /消息 · Flow 将在明日/ })
  await expect(message).toHaveAttribute("aria-selected", "true")
  await feed.getByRole("button", { name: "查看画像 沈清和", exact: true }).click()
  await button(page, "观点脉络").click()
  const person = panel.getByRole("tab", { name: "画像 · 沈清和" })
  await expect(person).toHaveAttribute("aria-selected", "true")
  await expect(panel.getByText(/沈清和为自动合并代码补充了前提/)).toBeVisible()
  await feed.locator(".storyContent").filter({ hasText: "北辰实验室开放" }).click()
  await expect(panel.getByRole("tab")).toHaveCount(3)
  await post.click()
  await expect(panel.getByRole("tab")).toHaveCount(3)
  await expect(panel.getByRole("button", { name: /来源与修订/ })).toHaveAttribute("aria-pressed", "true")
  await message.press("ArrowRight")
  await expect(person).toHaveAttribute("aria-selected", "true")
  await expect(button(page, "观点脉络")).toHaveAttribute("aria-pressed", "true")
  const separator = panel.getByRole("separator", { name: "调整右栏宽度" })
  const oldWidth = await panel.evaluate((e) => e.clientWidth)
  await separator.press("ArrowLeft")
  await expect.poll(() => panel.evaluate((e) => e.clientWidth)).toBeGreaterThan(oldWidth)
  await button(page, "QuietOwl 上线").click()
  await expect(panel).toHaveCount(0)
  await button(page, "切换到 技术研究").click()
  await expect(person).toHaveAttribute("aria-selected", "true")
  await expect.poll(() => panel.evaluate((e) => e.clientWidth)).toBeGreaterThan(oldWidth)
  await page.keyboard.press("Escape")
  await expect(panel).toHaveCount(0)
  await button(page, "展开右栏").click()
  await expect(person).toHaveAttribute("aria-selected", "true")
  await person.press("Delete")
  await expect(panel.getByRole("tab")).toHaveCount(2)
  await expect(message).toBeVisible()
  await expect(panel.getByRole("tab", { name: /北辰实验室开放/ })).toHaveAttribute("aria-selected", "true")
  await page.screenshot({ path: "test-results/side-tabs.png" })
  await button(page, "关闭标签 技术研究").click()
  await button(page, "技术研究").click()
  await expect(panel).toHaveCount(0)
})

test("returning to a long message preserves the reading position after revisions load", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1250, height: 640 })
  await page.goto("/?space=sample")
  const panel = sidebar(page)
  const feed = page.getByRole("region", { name: "动态列表" })
  await feed.locator(".storyContent").filter({ hasText: "Flow 将在明日" }).click()
  await panel.getByRole("button", { name: /来源与修订/ }).click()
  const previous = panel.getByText("Flow 计划停用 v1 接口", { exact: true })
  await expect(previous).toBeVisible()
  const scroll = panel.locator(".readScroll")
  const at = await scroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight
    return el.scrollTop
  })
  expect(at).toBeGreaterThan(100)
  await feed.getByRole("button", { name: "查看画像 沈清和", exact: true }).click()
  await expect(panel.getByText("已记录的观点")).toBeVisible()
  const message = panel.getByRole("tab", { name: /消息 · Flow 将在明日/ })
  const portrait = panel.getByRole("tab", { name: "画像 · 沈清和" })
  const history = "**/api/sample/history?*"
  for (const failed of [true, false]) {
    await page.route(
      history,
      (route) =>
        failed
          ? route.fulfill({ status: 503, json: { message: "历史暂不可用" } })
          : route.fulfill({ json: [] }),
      { times: 1 },
    )
    await message.click()
    await expect(panel.getByRole("alert")).toContainText(failed ? "历史暂不可用" : "未找到对应版本")
    await expect(panel.getByText("第 2 版 · 当前", { exact: true })).toBeVisible()
    await expect(previous).toHaveCount(0)
    await portrait.click()
  }
  for (const delay of [0, 60, 300]) {
    await page.route(
      history,
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, delay))
        await route.continue()
      },
      { times: 1 },
    )
    await message.click()
    await expect(previous).toBeVisible()
    await expect.poll(() => scroll.evaluate((el) => el.scrollTop), { timeout: 2000 }).toBe(at)
    await portrait.click()
  }
})

test("feedback belongs to the active message and goal, namesakes and superseded versions stay isolated", async ({
  page,
}) => {
  const a = "field-north",
    b = "field-south"
  for (const [index, name] of ["工作日志", "技术周报"].entries()) {
    await save(page, {
      action: "goal",
      created: index === 0 ? [a, b].map((id) => ({ id, kind: "person", name: "陈岚" })) : [],
      goal: {
        name,
        objective: "分别跟踪两位作者的开发记录",
        active: true,
        considerations: [],
        bindings: [follow(a), follow(b)],
      },
    })
  }
  const change = (entityId: string, title: string) => ({
    entityId,
    kind: "update",
    title,
    summary: title,
    source: "开发手记",
    certainty: "reported",
    scope: "",
    excerpt: "",
    url: "",
    deadline: null,
  })
  const one = change(a, "北区维护通知")
  const two = change(b, "南区开放计划")
  for (const item of [one, two]) await save(page, { action: "record", change: item })
  const snapshot = await personal(page)
  const first = snapshot.briefs.find((t) => t.event.entityId === a)!.event
  const second = snapshot.briefs.find((t) => t.event.entityId === b)!.event
  const goal = snapshot.goals.find((g) => g.name === "技术周报")!
  const responses = async (id: string) =>
    (await page.request.get("/api/personal/responses?id=" + id, { headers })).json()
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto("/?space=personal")
  await page.getByLabel("搜索简报").fill("陈岚")
  const feed = page.getByRole("region", { name: "动态列表" })
  const panel = sidebar(page)
  for (const suffix of ["north", "south"]) {
    const name = "陈岚 · 人物 " + suffix
    await feed.getByRole("button", { name: "查看画像 " + name, exact: true }).click()
    await expect(panel.getByRole("tab", { name: "画像 · " + name })).toHaveAttribute(
      "aria-selected",
      "true",
    )
    await expect(
      panel.getByRole("heading", { name: suffix === "north" ? one.title : two.title }),
    ).toBeVisible()
    await expect(
      panel.getByRole("heading", { name: suffix === "north" ? two.title : one.title }),
    ).toHaveCount(0)
  }
  await feed.locator(".storyContent").filter({ hasText: two.title }).click()
  await panel.getByLabel("切换观察视角").selectOption({ label: goal.name })
  await feed.locator(".storyContent").filter({ hasText: one.title }).click()
  await expect(panel.getByRole("tab")).toHaveCount(4)
  await panel.getByRole("tab", { name: "消息 · " + two.title }).click()
  await expect(panel.getByText("反馈给「技术周报」")).toBeVisible()
  await button(page, "我知道了").click()
  await expect
    .poll(() => responses(second.id))
    .toMatchObject([{ eventId: second.id, goalId: goal.id, revision: second.revision, action: "known" }])
  expect(await responses(first.id)).toEqual([])
  await panel.getByRole("tab", { name: "消息 · " + one.title }).click()
  await save(page, {
    action: "record",
    change: { ...one, summary: "日期已调整" },
    ref: { id: first.id, revision: first.revision },
  })
  await button(page, "我知道了").click()
  await expect(panel.getByRole("alert")).toContainText("信息已变化")
  expect(await responses(first.id)).toEqual([])
})

test("portrait on a phone opens on request, returns to the feed and fits small widths and dark mode", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto("/?space=sample")
  await button(page, "切换外观").click()
  await page.getByRole("menuitem", { name: "深色" }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  const feed = page.getByRole("region", { name: "动态列表" })
  await feed.getByRole("button", { name: "查看画像 沈清和", exact: true }).click()
  const panel = sidebar(page)
  await expect(panel.getByText("已记录的观点")).toBeVisible()
  await expect(feed).toBeHidden()
  await button(page, "观点脉络").click()
  for (const width of [320, 390, 768, 820, 1024, 1360]) {
    await page.setViewportSize({ width, height: 780 })
    await expect(button(page, "观点脉络")).toHaveAttribute("aria-pressed", "true")
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(
      await panel.locator(".portrait").evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1)
    await expect(panel.getByRole("button", { name: "材料与出处" })).toBeInViewport()
  }
  await page.setViewportSize({ width: 390, height: 780 })
  await page.screenshot({ path: "test-results/portrait-mobile.png" })
  await button(page, "返回列表").click()
  await expect(feed).toBeVisible()
  await button(page, "展开右栏").click()
  await expect(button(page, "观点脉络")).toHaveAttribute("aria-pressed", "true")
})
