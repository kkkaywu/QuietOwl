import { expect, test } from "@playwright/test"

test("the app refuses untrusted API origins, and example mode cannot fetch", async ({ request }) => {
  const route = "/api/sample/action"
  const data = { action: "query", query: { provider: "github", target: "test" } }
  expect((await request.post(route, { data })).status()).toBe(403)
  expect(
    (
      await request.post(route, {
        headers: { "x-quietowl": "local", origin: "https://example.invalid" },
        data,
      })
    ).status(),
  ).toBe(403)
  expect((await request.post(route, { headers: { "x-quietowl": "local" }, data })).status()).toBe(409)
  expect(
    (await request.post("/api/sample/preview", { headers: { "x-quietowl": "local" }, data })).status(),
  ).toBe(409)
  expect(
    (
      await request.get("/api/personal/state", {
        headers: { "x-quietowl": "local", host: "example.invalid" },
      })
    ).status(),
  ).toBe(403)
})

test("appearance and compact navigation survive a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.goto("/")
  await page.getByRole("button", { name: "切换外观" }).click()
  await page.getByRole("menuitem", { name: "深色" }).click()
  await page.getByRole("button", { name: "折叠侧栏" }).click()
  await page.reload()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await expect(page.getByRole("button", { name: "展开侧栏" })).toBeVisible()
  await expect(page.getByRole("button", { name: "时间线", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await page.screenshot({ path: "test-results/timeline-dark.png" })
  await page.getByRole("button", { name: "分栏", exact: true }).click()
  await expect(page.getByText("12 小时", { exact: true })).toBeVisible()
  expect(await page.locator(".respond").evaluate((node) => getComputedStyle(node).backgroundColor)).toEqual(
    await page.locator(".reading").evaluate((node) => getComputedStyle(node).backgroundColor),
  )
  await page.screenshot({ path: "test-results/dark.png" })
  await page.getByRole("button", { name: "目标与对象" }).click()
  await expect(page.getByText("正在关心的事")).toBeVisible()
  await page.screenshot({ path: "test-results/goals.png" })
})

test("same evidence, three views, feedback isolated by goal", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto("/")
  await expect(page.getByRole("button", { name: "时间线", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await page.screenshot({ path: "test-results/timeline.png" })
  await page.getByRole("button", { name: "分栏", exact: true }).click()
  const detail = page.getByRole("region", { name: "动态详情" })
  await expect(detail.getByText("12 小时", { exact: true })).toBeVisible()
  await expect(detail.getByText("8 小时", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "返回列表" })).toBeHidden()
  expect(
    await page
      .locator(".item")
      .first()
      .evaluate((node) => node.clientHeight),
  ).toBeGreaterThan(90)
  await page.screenshot({ path: "test-results/desktop.png" })
  await detail.getByLabel("切换观察视角").selectOption({ label: "个人实验" })
  await expect(detail.getByText("范围不符，仅保留原始记录。")).toBeVisible()
  await detail.getByLabel("切换观察视角").selectOption({ label: "技术研究" })
  await expect(detail.getByText("值得了解", { exact: true })).toBeVisible()
  await detail.getByRole("button", { name: "我知道了" }).click()
  await expect(page.getByRole("status")).toContainText("技术研究")
  await page.reload()
  await page.getByRole("button", { name: "分栏", exact: true }).click()
  await expect(detail.getByText("优先提醒", { exact: true })).toBeVisible()
  await detail.getByRole("button", { name: /来源与修订/ }).click()
  await expect(detail.getByText("第 1 版", { exact: true })).toBeVisible()
  await detail.getByText("技术研究 · 我知道了 · 第 2 版").click()
  await expect(detail.getByText("反馈时的判断为「值得了解」 · 简报")).toBeVisible()
  await page.getByRole("button", { name: "暂缓与归档" }).click()
  await page.locator(".item").filter({ hasText: "技术研究" }).first().click()
  await page.getByRole("button", { name: "撤销反馈" }).click()
  await expect(page.getByRole("status")).toContainText("已恢复")
})

test("inspect an object across goals and jump from an old revision to its current impact", async ({
  page,
}) => {
  await page.goto("/")
  await page.getByRole("button", { name: /Flow 将在明日/ }).click()
  await page.getByRole("button", { name: "对象历史" }).click()
  const detail = page.getByRole("region", { name: "对象情报 Flow API" })
  await expect(detail.getByText("Flow 计划停用 v1 接口", { exact: true })).toBeVisible()
  await expect(detail.getByRole("button", { name: "材料与出处" })).toHaveAttribute("aria-pressed", "true")
  await expect(detail.getByText(/已修订/)).toBeVisible()
  await page.screenshot({ path: "test-results/object.png" })
  await detail.getByRole("button", { name: "关联对象" }).click()
  const goals = detail.getByRole("region", { name: "关联目标" })
  await expect(goals.getByRole("button")).toHaveCount(3)
  await expect(goals.getByRole("button", { name: /技术研究/ })).toBeVisible()
  await detail.getByRole("button", { name: "材料与出处" }).click()
  await detail.getByRole("button", { name: "查看当前影响" }).last().click()
  await expect(page.getByRole("heading", { name: "Flow 将在明日停用 v1 接口", level: 2 })).toBeVisible()
})

test("changing the briefing time re-evaluates the action window independently of importance", async ({
  page,
}) => {
  await page.goto("/")
  const detail = page.getByRole("region", { name: "动态详情" })
  await page.getByRole("button", { name: /Flow 将在明日/ }).click()
  const configure = async (hour: string) => {
    await page.getByRole("button", { name: "提醒设置" }).click()
    await page.getByLabel("每天通常查看简报的时间").selectOption(hour)
    await page.getByRole("button", { name: "保存设置" }).click()
    await expect(page.getByRole("dialog")).toHaveCount(0)
  }
  await configure("11")
  await expect(detail.getByText("关键影响", { exact: true })).toBeVisible()
  await expect(detail.getByText("11 小时", { exact: true })).toBeVisible()
  await expect(detail.getByText("下次简报后仍有足够的处理时间。", { exact: true })).toBeVisible()
  await configure("14")
  await expect(detail.getByText("优先提醒", { exact: true })).toBeVisible()
})

test("create a personal goal, correct evidence, keep history, revert a response", async ({ page }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "进入我的空间" }).click()
  await expect(page.getByLabel("想关注的对象或一句话")).toBeVisible()
  await page.getByRole("button", { name: "查询与监控" }).click()
  await page.getByLabel("选择平台").selectOption("releases")
  await page.getByLabel("查询内容").fill("example/tool")
  await page.getByRole("button", { name: "查询一次" }).click()
  await page.getByRole("checkbox", { name: /v1.2.0/ }).check()
  await page.getByRole("button", { name: /先添加目标/ }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("目标名称").fill("试运行")
  await dialog.getByLabel("你想达成什么").fill("追踪个人开发工具的变化")
  await dialog.getByLabel("对象名称").fill("Example API")
  await dialog.getByLabel("我和它的关系").selectOption("depends")
  await dialog.getByLabel("限定范围").fill("v1")
  await dialog.getByLabel("预计应对工时").fill("10")
  await dialog.getByRole("button", { name: /添加问题/ }).click()
  await dialog.getByLabel("要点类型").selectOption("hypothesis")
  await dialog.getByLabel("具体内容").fill("服务将继续支持 v1")
  await dialog.getByRole("button", { name: "创建目标" }).click()
  await expect(page.getByRole("checkbox", { name: /v1.2.0/ })).toBeChecked()
  await page.getByRole("button", { name: /收录到简报/ }).click()
  await expect(page.getByRole("heading", { name: "v1.2.0", level: 2 })).toBeVisible()
  await page.getByRole("button", { name: "记录动态" }).click()
  await dialog.getByLabel("动态标题").fill("测试服务调整")
  await dialog.getByLabel("变化类型").selectOption("sunset")
  await dialog.getByLabel("内容摘要").fill("部分版本下线")
  await dialog.getByRole("button", { name: "收录并分析" }).click()
  await expect(page.getByText("先核实是否适用，暂不判定为受影响。")).toBeVisible()
  await page.getByRole("button", { name: "挑战", exact: true }).click()
  await expect(page.getByRole("button", { name: "取消关联" })).toBeVisible()
  await page.getByRole("button", { name: /来源与修订/ }).click()
  await page.getByRole("button", { name: "补充或更正" }).click()
  await dialog.getByLabel("涉及范围").fill("v1")
  await dialog.getByLabel("证据状态").selectOption("confirmed")
  await dialog.getByRole("button", { name: "保存新版本" }).click()
  await expect(page.getByText(/待复核 · 第 1 版/)).toBeVisible()
  await page.getByRole("button", { name: "目标与对象" }).click()
  await page.locator(".evidenceLink").click()
  await page.getByRole("button", { name: "挑战", exact: true }).click()
  await expect(page.getByText("关键依赖可能受影响，尚缺明确的行动期限。")).toBeVisible()
  await page.getByRole("button", { name: "已处理", exact: true }).click()
  await expect(page.getByRole("status")).toContainText("已处理")
  await page.reload()
  await page.getByRole("button", { name: "暂缓与归档" }).click()
  await page.getByRole("button", { name: "撤销反馈" }).click()
  await expect(page.getByRole("status")).toContainText("已恢复")
  await page.getByRole("button", { name: /情报简报/ }).click()
  await page.getByRole("button", { name: /测试服务调整/ }).click()
  await page.getByRole("button", { name: /来源与修订/ }).click()
  await expect(page.getByText("第 1 版", { exact: true })).toBeVisible()
  await expect(page.getByText("Flow 将在明日停用 v1 接口")).toHaveCount(0)
})

test("the same query can become a watch with independent progress", async ({ page, request }) => {
  const response = await request.post("/api/personal/action", {
    headers: { "x-quietowl": "local" },
    data: {
      action: "goal",
      created: [{ id: "release-tool", kind: "project", name: "Example Tool" }],
      goal: {
        name: "关注版本",
        objective: "关注工具发布",
        active: true,
        considerations: [],
        bindings: [{ entityId: "release-tool", role: "follows", scope: "", hours: 0 }],
      },
    },
  })
  expect(response.ok()).toBe(true)
  await page.goto("/")
  await page.getByRole("button", { name: "进入我的空间" }).click()
  await page.getByRole("button", { name: "查询与监控" }).click()
  await page.getByLabel("选择平台").selectOption("releases")
  await page.getByLabel("查询内容").fill("example/tool")
  await page.getByLabel("关联对象").selectOption("release-tool")
  await page.getByRole("button", { name: "持续监控", exact: true }).click()
  await expect(page.getByText("尚未读取", { exact: false })).toBeVisible()
  await page.getByRole("button", { name: "立即检查" }).click()
  await expect(page.getByRole("status")).toContainText("变化 1 条")
  await page.getByRole("button", { name: "立即检查" }).click()
  await expect(page.getByRole("status")).toContainText("变化 0 条")
  await page.getByRole("button", { name: "暂停", exact: true }).click()
  await expect(page.getByRole("button", { name: "立即检查" })).toBeDisabled()
  await page.getByRole("button", { name: "恢复", exact: true }).click()
  await expect(page.getByText("监控中", { exact: true })).toBeVisible()
  await page.screenshot({ path: "test-results/sources.png" })
  await page.getByRole("button", { name: "目标与对象" }).click()
  await page.getByRole("button", { name: "查看对象 Example Tool", exact: true }).click()
  const detail = page.getByRole("complementary", { name: "详情侧栏" })
  await expect(detail.getByText("v1.2.0", { exact: true })).toBeVisible()
  await detail.getByRole("button", { name: "关联对象", exact: true }).click()
  await detail.getByRole("button", { name: /从这里收集材料/ }).click()
  await expect(detail.getByText(/为此对象提供材料/)).toBeVisible()
  await expect(detail.getByText("还没有关于它的材料。")).toBeVisible()
})

test("narrow screens keep list, text, forms and controls inside viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/")
  await expect(page.getByRole("button", { name: /Flow 将在明日/ })).toBeVisible()
  await page.screenshot({ path: "test-results/mobile.png" })
  await page.getByRole("button", { name: /Flow 将在明日/ }).click()
  await expect(page.getByRole("button", { name: "我知道了" })).toBeVisible()
  await page.screenshot({ path: "test-results/detail.png" })
  for (const width of [320, 375, 768, 820, 1024, 1280]) {
    await page.setViewportSize({ width, height: 820 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(await page.locator(".reading").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await page.setViewportSize({ width: 375, height: 750 })
  await page.getByRole("button", { name: "返回列表" }).click()
  await page.getByRole("button", { name: "打开菜单" }).click()
  await page.getByRole("button", { name: "添加关注", exact: true }).click()
  await page.getByRole("button", { name: /手动创建目标/ }).click()
  const dialog = page.getByRole("dialog", { name: "新建目标" })
  await expect(page.getByRole("dialog", { name: "主导航" })).toBeHidden()
  await expect(dialog).toBeVisible()
  await dialog.getByLabel("目标名称").fill("手机测试")
  await expect(dialog.getByLabel("目标名称")).toHaveValue("手机测试")
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: "test-results/form.png" })
})
