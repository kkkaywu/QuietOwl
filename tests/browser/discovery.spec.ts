import { test, expect, type Page } from "@playwright/test"
import type { State } from "@quietowl/application"

const getState = async (page: Page): Promise<State> => {
  const response = await page.request.get("/api/personal/state", { headers: { "x-quietowl": "local" } })
  expect(response.ok()).toBe(true)
  return response.json()
}

async function checkWidth(page: Page, width: number) {
  await page.setViewportSize({ width, height: 815 })
  for (const element of [
    page.locator("html"),
    page.locator(".discScroll"),
    page.locator(".discCard:visible").last(),
  ]) {
    await expect(element).toBeVisible()
    expect(
      await element.evaluate((node) => node.scrollWidth - node.clientWidth),
      "width " + width,
    ).toBeLessThanOrEqual(1)
  }
}

test("plan locally, preview supported providers, resolve an account and confirm exactly what was chosen", async ({
  page,
}) => {
  const lookups: { provider: string; target: string }[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) lookups.push(req.postDataJSON().query)
  })
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto("/")
  const start = await getState(page)
  await page.getByRole("button", { name: "添加关注", exact: true }).click()
  const field = page.getByLabel("想关注的对象或一句话")
  await expect(field).toBeVisible()
  await page.screenshot({ path: "test-results/empty-add.png" })
  await field.fill("我想关注李飞飞在空间智能上的观点")
  await expect(page.getByLabel("关注对象名称")).toHaveValue("李飞飞")
  await expect(page.getByLabel("对象类型")).toHaveValue("person")
  const choices = page.locator(".platformChoices")
  await expect(page.getByLabel("公开检索词")).toHaveValue("李飞飞")
  if (process.env.QUIETOWL_UI_LOCAL_MODEL === "1")
    await expect(page.getByText(/本地 AI 辅助 · 可修改/)).toBeVisible()
  await expect(choices.getByRole("checkbox", { checked: true })).toHaveCount(6)
  await page.screenshot({ path: "test-results/add.png" })
  expect(lookups).toHaveLength(0)
  await page.getByRole("button", { name: "查找来源" }).click()
  const directory = page.getByRole("region", { name: "全部来源" })
  await expect(directory.locator(".group button")).toHaveCount(11)
  await expect(directory).toContainText("查询失败")
  await expect(directory).toContainText("暂无结果")
  expect(lookups.map((q) => q.provider).sort()).toEqual([
    "accounts",
    "github",
    "hn",
    "news",
    "papers",
    "wikidata",
  ])
  expect(lookups.every((q) => q.target === "李飞飞")).toBe(true)
  await expect(page.getByRole("button", { name: "预览 lab-example" })).toBeVisible()
  await page.screenshot({ path: "test-results/prospects.png" })
  await page.getByRole("button", { name: "挑选内容 · 2" }).click()
  await page.getByLabel("收录 空间智能研究新进展").check()
  await directory.getByRole("button", { name: /Hacker News/ }).click()
  await page.getByRole("button", { name: "重试这个来源" }).click()
  await expect(page.getByText("社区讨论示例")).toBeVisible()
  await directory.getByRole("button", { name: /Wikidata/ }).click()
  await page.getByRole("button", { name: /用「Fei-Fei Li」扩搜/ }).click()
  await expect(page.getByLabel("Google 新闻 检索内容")).toHaveValue("Fei-Fei Li")
  await page.getByRole("button", { name: "李飞飞", exact: true }).click()
  await expect(page.getByLabel("收录 空间智能研究新进展")).toBeChecked()
  await directory.getByRole("button", { name: /GitHub 账号/ }).click()
  await expect(page.getByText(/同名账号可能/)).toBeVisible()
  await expect(page.getByLabel(/持续跟踪/)).toHaveCount(0)
  await page.getByRole("button", { name: "查看公开动态" }).click()
  await page.getByLabel("持续跟踪 GitHub 公开动态 lab-example").check()
  await page.getByRole("button", { name: "下一步" }).click()
  await expect(page.getByLabel("想了解什么")).toBeHidden()
  await page.getByText("自定义关注目标").click()
  await expect(page.getByLabel("想了解什么")).toHaveValue("我想关注李飞飞在空间智能上的观点")
  await expect(page.getByText("未选的新闻材料")).toHaveCount(0)
  await page.getByLabel("检查间隔").selectOption("60")
  await page.screenshot({ path: "test-results/review.png" })
  await page.getByRole("button", { name: "返回挑选" }).click()
  await expect(page.getByLabel("持续跟踪 GitHub 公开动态 lab-example")).toBeChecked()
  await page.getByRole("button", { name: "下一步" }).click()
  expect((await getState(page)).entities).toEqual(start.entities)
  await page.getByRole("button", { name: "确认添加" }).click()
  await expect(page.getByText("已添加「李飞飞」")).toBeVisible()
  const saved = await getState(page)
  const person = saved.entities.find((e) => e.name === "李飞飞")
  expect(person?.kind).toBe("person")
  expect(saved.watches.filter((w) => w.entityId === person?.id)).toMatchObject([
    { everyMinutes: 60, query: { provider: "activity", target: "lab-example" } },
  ])
  expect(saved.events).toBe(start.events + 1)
  await page.getByRole("button", { name: "查看简报" }).click()
  await expect(page.getByRole("heading", { name: "空间智能研究新进展", level: 2 })).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole("group", { name: "我的关注" }).getByRole("button", { name: "李飞飞", exact: true }),
  ).toBeVisible()
  await page.getByRole("button", { name: "添加关注", exact: true }).click()
  await field.fill("李飞飞")
  await expect(page.getByRole("button", { name: "查找来源" })).toBeDisabled()
  await page.getByLabel("同名对象").selectOption(person!.id)
  await page.getByRole("button", { name: /跳过检索/ }).click()
  await page.getByText("自定义关注目标").click()
  await expect(page.getByLabel("放在哪个目标下")).toHaveValue(
    saved.goals.find((g) => g.name === "关注李飞飞")!.id,
  )
})

test("returning to opt out drops related selections and expired previews require fresh choices", async ({
  page,
}) => {
  await page.goto("/?add=1")
  await page.getByLabel("想关注的对象或一句话").fill("工业机器人行业")
  await page.getByRole("button", { name: "查找来源" }).click()
  await page.getByLabel("持续跟踪 GitHub 仓库 工业机器人").check()
  await page.getByRole("button", { name: "预览 lab-example" }).click()
  await page.getByLabel("持续跟踪 GitHub 公开动态 lab-example").check()
  await page.getByRole("button", { name: "修改对象" }).click()
  await page.getByLabel("GitHub 仓库").uncheck()
  await page.getByLabel("GitHub 账号").uncheck()
  await page.getByRole("button", { name: "查找来源" }).click()
  await expect(page.getByText("0 条监控 · 0 篇材料")).toBeVisible()
  await expect(page.getByRole("button", { name: "预览 lab-example" })).toHaveCount(0)
  await page.getByLabel("持续跟踪 Google 新闻 工业机器人").check()
  await page.getByLabel("持续跟踪 Hacker News 工业机器人").check()
  await page.getByRole("button", { name: "下一步" }).click()
  await page.route(
    "**/api/personal/action",
    async (route) => {
      const command = route.request().postDataJSON()
      await route.fulfill({
        status: 409,
        json: { message: "请重试", expired: [command.selections[0].previewId] },
      })
    },
    { times: 1 },
  )
  await page.getByRole("button", { name: "确认添加" }).click()
  await expect(page.getByRole("alert")).toContainText("其他有效选择已保留")
  await expect(page.getByText("1 条监控 · 0 篇材料")).toBeVisible()
  await page.getByRole("button", { name: "重试这个来源" }).click()
  await expect(page.getByRole("checkbox", { name: /持续跟踪/ })).not.toBeChecked()
})

test("a direct URL goes only to its reader, and the declared feed is a separate choice", async ({
  page,
}) => {
  const lookups: string[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) lookups.push(req.postDataJSON().query.provider)
  })
  await page.goto("/?add=1")
  await page.getByLabel("想关注的对象或一句话").fill("https://example.org/news")
  await expect(page.getByText("将查询 1 项")).toBeVisible()
  await page.getByRole("button", { name: "查找来源" }).click()
  const feed = page.getByRole("button", { name: /查看订阅/ })
  await expect(feed).toBeVisible()
  expect(lookups).toEqual(["page"])
  await feed.click()
  await page.getByLabel("持续跟踪 RSS / Atom https://example.org/blog.xml").check()
  expect(lookups).toEqual(["page", "feed"])
  await page.getByRole("button", { name: "下一步" }).click()
  await expect(page.getByText("1 条监控 · 0 篇材料")).toBeVisible()
})

test("overview expands an alternate name only on the opted-in services and preserves selections", async ({
  page,
}) => {
  const calls: { provider: string; target: string }[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) calls.push(req.postDataJSON().query)
  })
  await page.goto("/?add=1")
  await page.getByRole("button", { name: "切换外观" }).click()
  await page.getByRole("menuitem", { name: "深色" }).click()
  await page.getByLabel("想关注的对象或一句话").fill("人物：示例学")
  await page.getByRole("button", { name: "取消全选" }).click()
  await page.getByLabel("Google 新闻").check()
  await page.getByLabel("Wikidata").check()
  await page.getByLabel("想关注的对象或一句话").fill("人物：示例学者")
  await expect(page.getByText("将查询 2 项")).toBeVisible()
  await page.getByRole("button", { name: "查找来源" }).click()
  await page.getByLabel("持续跟踪 Google 新闻 示例学者").check()
  await page.getByRole("button", { name: "用「Fei-Fei Li」扩搜 1 项" }).click()
  await expect(page.getByLabel("持续跟踪 Google 新闻 Fei-Fei Li")).toBeVisible()
  await expect(page.getByLabel("持续跟踪 Google 新闻 示例学者")).toBeChecked()
  expect(calls.filter((q) => q.target === "Fei-Fei Li")).toEqual([
    { provider: "news", target: "Fei-Fei Li" },
  ])
  await page.screenshot({ path: "test-results/prospects-dark.png" })
})

test("narrow screens show platform opt-outs, source previews, a linked page and its feed", async ({
  page,
}) => {
  const lookups: string[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) lookups.push(req.postDataJSON().query.provider)
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/?add=1")
  await page.getByRole("button", { name: "人形机器人行业" }).click()
  await expect(page.getByLabel("关注对象名称")).toHaveValue("人形机器人")
  await expect(page.getByLabel("对象类型")).toHaveValue("topic")
  await page.getByLabel("arXiv 论文").uncheck()
  await page.getByLabel("GitHub 账号").uncheck()
  for (const width of [320, 390, 768, 820, 1024, 390]) await checkWidth(page, width)
  await page.screenshot({ path: "test-results/add-mobile.png" })
  await page.getByRole("button", { name: "查找来源" }).click()
  await expect(page.getByText("4 种来源有结果")).toBeVisible()
  expect(lookups.sort()).toEqual(["github", "hn", "news", "wikidata"])
  for (const width of [320, 390, 768, 820, 1024, 390]) await checkWidth(page, width)
  await page.screenshot({ path: "test-results/results-mobile.png" })
  await page.getByRole("button", { name: /GitHub 仓库/ }).click()
  await page.getByRole("button", { name: "读取项目主页" }).click()
  await page.getByRole("button", { name: /查看订阅/ }).click()
  await page.getByLabel("持续跟踪 RSS / Atom https://example.org/blog.xml").check()
  await page.screenshot({ path: "test-results/feed-mobile.png" })
  await page.getByRole("button", { name: "下一步" }).click()
  await expect(page.getByText(/没有选择持续跟踪/)).toHaveCount(0)
  for (const width of [320, 390]) await checkWidth(page, width)
  await page.screenshot({ path: "test-results/review-mobile.png" })
})

test("skip all public queries and save a follow without any watch or current material", async ({
  page,
}) => {
  const before = await getState(page)
  let previews = 0
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) previews++
  })
  await page.goto("/?add=1")
  await page.getByLabel("想关注的对象或一句话").fill("新能源行业")
  await page.getByRole("button", { name: /跳过检索/ }).click()
  await expect(page.getByText(/不会新增定时查询/)).toBeVisible()
  await page.getByRole("button", { name: "确认添加" }).click()
  await expect(page.getByText("已添加「新能源」")).toBeVisible()
  expect(previews).toBe(0)
  const after = await getState(page)
  expect(after.entities).toHaveLength(before.entities.length + 1)
  expect(after.watches).toEqual(before.watches)
  expect(after.events).toEqual(before.events)
})

test("paste an X link, save locally and revisit the same person without making a public query", async ({
  page,
}) => {
  const before = await getState(page)
  const calls: string[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview") || !req.url().startsWith("http://127.0.0.1:")) calls.push(req.url())
  })
  await page.setViewportSize({ width: 1360, height: 920 })
  await page.goto("/?add=1")
  await page.getByLabel("想关注的对象或一句话").fill("https://twitter.com/Quiet_Demo/status/10002?s=20")
  await expect(page.getByLabel("关注对象名称")).toHaveValue("@quiet_demo")
  await expect(page.getByRole("link", { name: /打开 X 主页核对/ })).toHaveAttribute(
    "href",
    "https://x.com/quiet_demo",
  )
  await expect(page.getByLabel("公开检索词")).toHaveCount(0)
  await page.getByLabel("关注对象名称").fill("演示账号甲")
  await page.screenshot({ path: "test-results/x-start.png" })
  await page.getByRole("button", { name: "使用已有 RSS 或 X 官方 API" }).click()
  await expect(page.getByLabel("保存主页", { exact: true })).toBeChecked()
  await expect(
    page.getByRole("region", { name: "X 账号 查询详情" }).getByText(/尚未配置 X 官方 API/),
  ).toBeVisible()
  await expect(page.getByRole("button", { name: /预览公开帖子/ })).toHaveCount(0)
  await page.getByText("如何开启 X API 自动收帖").click()
  await expect(page.getByText("QUIETOWL_X_BEARER_TOKEN")).toBeVisible()
  await page.screenshot({ path: "test-results/x-setup.png" })
  await page.getByRole("button", { name: /下一步 · 仅保存主页/ }).click()
  await expect(page.getByText(/本次不会开启 X API 自动收帖/)).toBeVisible()
  await page.getByRole("button", { name: "确认添加" }).click()
  await expect(page.getByText("已添加「演示账号甲」")).toBeVisible()
  await page.getByRole("button", { name: "查看关注", exact: true }).click()
  await expect(page.getByRole("heading", { name: "已保存，尚未开启跟踪" })).toBeVisible()
  await page.getByRole("button", { name: "查看画像", exact: true }).click()
  await expect(page.getByRole("link", { name: /X · @quiet_demo/ })).toHaveAttribute(
    "href",
    "https://x.com/quiet_demo",
  )
  await page.reload()
  await page.getByRole("button", { name: "目标与对象", exact: true }).click()
  await page.getByRole("button", { name: "设置 X 跟踪" }).first().click()
  await expect(page.getByLabel("关注对象名称")).toHaveValue("演示账号甲")
  await expect(page.getByText(/该账号已保存/)).toBeVisible()
  const after = await getState(page)
  expect(after.xProfiles).toHaveLength(before.xProfiles.length + 1)
  expect(after.watches).toEqual(before.watches)
  expect(after.events).toEqual(before.events)
  expect(calls).toEqual([])
})

test("a bare handle offers X or GitHub and does not silently search both", async ({ page }) => {
  await page.goto("/?add=1")
  const input = page.getByLabel("想关注的对象或一句话")
  await input.fill("@OwlExample")
  await expect(page.getByText("这个用户名在哪个平台？")).toBeVisible()
  await input.press("Enter")
  await expect(page.getByRole("button", { name: "查找 GitHub 账号" })).toBeVisible()
  await page.getByRole("button", { name: "在 X 上关注" }).click()
  await expect(page.getByLabel("关注对象名称")).toHaveValue("@owlexample")
  await page.getByRole("button", { name: "仅保存 X 主页", exact: true }).click()
  await expect(page.getByText(/本次不会开启 X API 自动收帖/)).toBeVisible()
  await page.getByRole("button", { name: "修改对象" }).click()
  await page.getByRole("button", { name: "跨平台查找", exact: true }).click()
  await input.fill("@OwlExample")
  await page.getByRole("button", { name: "查找 GitHub 账号" }).click()
  await expect(page.getByLabel("GitHub 公开动态")).toBeChecked()
})

test("X direct entry on a narrow screen can use an existing public feed without the X API", async ({
  page,
}) => {
  const calls: string[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) calls.push(req.postDataJSON().query.provider)
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/?add=x")
  await page.getByRole("button", { name: "切换外观" }).click()
  await page.getByRole("menuitem", { name: "深色" }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  const input = page.getByLabel("X 用户名或主页链接")
  await input.fill("https://x.com/search?q=demo")
  await expect(page.getByRole("alert")).toContainText("请输入 X 用户名")
  await input.fill("Owl_Feed")
  await expect(page.getByLabel("关注对象名称")).toHaveValue("@owl_feed")
  await checkWidth(page, 320)
  await checkWidth(page, 390)
  await page.screenshot({ path: "test-results/x-narrow.png" })
  await page.getByRole("button", { name: "使用已有 RSS 或 X 官方 API" }).click()
  await page.getByText("使用已有的 RSS / Atom 订阅").click()
  await page.getByLabel("已有的公开订阅地址").fill("https://example.org/demo.xml")
  await checkWidth(page, 320)
  await checkWidth(page, 390)
  await page.screenshot({ path: "test-results/x-rss.png" })
  await page.getByRole("button", { name: "预览订阅" }).click()
  await page.getByLabel("持续跟踪 RSS / Atom https://example.org/demo.xml").check()
  await page.getByRole("button", { name: "下一步", exact: true }).click()
  await expect(page.getByText(/本次不会开启 X API 自动收帖/)).toBeVisible()
  await expect(page.getByRole("link", { name: /@owl_feed/ })).toBeVisible()
  await page.getByRole("button", { name: "确认添加" }).click()
  await expect(page.getByText("已添加「@owl_feed」")).toBeVisible()
  expect(calls).toEqual(["feed"])
  const state = await getState(page)
  const profile = state.xProfiles.find((p) => p.handle === "owl_feed")
  expect(profile?.accountId).toBeNull()
  expect(state.watches.some((w) => w.entityId === profile?.entityId && w.query.provider === "feed")).toBe(
    true,
  )
})

test("paid X preview and recurring watch require separate deliberate choices", async ({ page }) => {
  const calls: { allowPaidXRead?: boolean; query: { target: string; provider: string } }[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) calls.push(req.postDataJSON())
  })
  await page.route("**/api/personal/state", async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), xAvailable: true } })
  })
  await page.goto("/?add=x")
  await page.getByLabel("X 用户名或主页链接").fill("@OwlPaid")
  await page.getByRole("button", { name: "使用已有 RSS 或 X 官方 API" }).click()
  await expect(page.getByRole("button", { name: /预览公开帖子/ })).toBeVisible()
  expect(calls).toEqual([])
  await page.getByRole("button", { name: /预览公开帖子/ }).click()
  await expect(page.getByText(/示例账号 · @owlpaid/)).toBeVisible()
  expect(calls).toHaveLength(1)
  expect(calls[0]?.allowPaidXRead).toBe(true)
  expect(calls[0]?.query).toEqual({ target: "owlpaid", provider: "x" })
  await page.getByLabel("持续跟踪 X 账号 owlpaid").check()
  await page.getByLabel("收录 演示公开帖子").check()
  await page.screenshot({ path: "test-results/x-preview.png" })
  await page.getByRole("button", { name: "下一步", exact: true }).click()
  const confirm = page.getByRole("button", { name: "确认添加" })
  await expect(confirm).toBeDisabled()
  const agreement = page.getByLabel(/我同意按所选间隔/)
  await agreement.check()
  await page.getByLabel("检查间隔").selectOption("60")
  await expect(confirm).toBeDisabled()
  await agreement.check()
  await page.getByRole("button", { name: "返回挑选" }).click()
  await page.getByRole("button", { name: "下一步", exact: true }).click()
  await expect(confirm).toBeDisabled()
  await agreement.check()
  await page.screenshot({ path: "test-results/x-consent.png" })
  await confirm.click()
  await expect(page.getByText("已添加「@owlpaid」")).toBeVisible()
  const after = await getState(page)
  const profile = after.xProfiles.find((p) => p.handle === "owlpaid")!
  expect(profile.accountId).toBe("10001")
  expect(after.watches.find((w) => w.entityId === profile.entityId)?.everyMinutes).toBe(60)
  expect(after.briefs.some((b) => b.event.title === "演示公开帖子")).toBe(true)
  expect(calls).toHaveLength(1)
})

test("look up X by name using only Wikidata and resolve namesakes before choosing", async ({ page }) => {
  const calls: { provider: string; target: string }[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) calls.push(req.postDataJSON().query)
  })
  await page.setViewportSize({ width: 1330, height: 920 })
  await page.goto("/?add=x")
  await page.getByRole("button", { name: /按姓名找 X 账号/ }).click()
  await page.getByLabel("要查找 X 账号的人名").fill("示例研究员")
  await expect(page.getByText(/仅向.*Wikidata/)).toBeVisible()
  expect(calls).toHaveLength(0)
  await page.getByRole("button", { name: "查找 X 账号", exact: true }).click()
  const list = page.getByRole("region", { name: "候选 X 账号" })
  await expect(list.getByRole("article")).toHaveCount(2)
  await expect(list).toContainText("计算机科学家")
  await expect(list).toContainText("建筑师")
  await expect(list.getByRole("link", { name: "@owl_architect" })).toHaveAttribute(
    "href",
    "https://x.com/owl_architect",
  )
  await page.screenshot({ path: "test-results/x-names.png" })
  await list.getByRole("button", { name: "选择账号 @owl_architect" }).click()
  await list.getByRole("button", { name: "选择账号 @owl_scientist" }).click()
  await expect(page.getByLabel("保存主页", { exact: true })).toBeChecked()
  await page.getByRole("button", { name: /下一步 · 仅保存主页/ }).click()
  await expect(page.getByRole("link", { name: /@owl_scientist/ })).toBeVisible()
  await expect(page.getByText(/@owl_architect/)).toHaveCount(0)
  expect(calls).toEqual([{ provider: "wikidata", target: "示例研究员" }])
})

test("source management routes pasted X URLs to guided setup without reading them as pages", async ({
  page,
}) => {
  await page.goto("/?add=x")
  await page.getByRole("button", { name: "使用指南" }).click()
  await expect(page.getByRole("link", { name: "添加 X 账号", exact: true })).toHaveAttribute(
    "href",
    "/?add=x",
  )
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "查询与监控", exact: true }).click()
  let reads = 0
  page.on("request", (req) => {
    if (req.url().endsWith("/preview") || req.url().endsWith("/action")) reads++
  })
  await page.getByLabel("选择平台").selectOption("page")
  await page.getByLabel("查询内容").fill("https://x.com/TestOwl/status/123?s=20")
  await page.locator("form").getByRole("button", { name: "添加 X 账号" }).click()
  await expect(page.getByLabel("X 用户名或主页链接")).toHaveValue("@testowl")
  await expect(page.getByLabel("关注对象名称")).toHaveValue("@testowl")
  expect(reads).toBe(0)
})

test("RSSHub resolves a shared X URL with one preview, confirms a subscription and reuses the saved profile", async ({
  page,
}) => {
  const before = await getState(page)
  const lookups: { query: { provider: string; target: string }; allowPaidXRead?: boolean }[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) lookups.push(req.postDataJSON())
  })
  await page.setViewportSize({ width: 1360, height: 960 })
  await page.goto("/?add=x")
  await page.getByLabel("X 用户名或主页链接").fill("https://x.com/Owl_Hub?s=21#ignored")
  const plan = page.getByRole("region", { name: "X 跟踪说明" })
  await expect(plan.locator("code")).toHaveText(/^http:\/\/127\.0\.0\.1:\d+\/sub\/twitter\/user\/owl_hub$/)
  expect(lookups).toEqual([])
  await page.getByRole("button", { name: "查找订阅源", exact: true }).click()
  await expect(page.getByText("已找到 RSSHub 订阅 · 2 条帖子")).toBeVisible()
  await expect(page.getByText("林间笔记 · @owl_hub")).toBeVisible()
  expect(lookups.map((r) => r.query)).toEqual([{ provider: "rsshub", target: "owl_hub" }])
  expect(lookups[0]?.allowPaidXRead).toBeUndefined()
  expect((await getState(page)).watches).toEqual(before.watches)
  await expect(page.getByText(/按量计费/)).toHaveCount(0)
  const watch = page.getByLabel("持续跟踪 X · RSSHub owl_hub")
  await expect(watch).not.toBeChecked()
  await watch.check()
  await page.getByLabel("收录 新一期观鸟记录").check()
  await page.screenshot({ path: "test-results/rsshub.png" })
  await checkWidth(page, 320)
  await checkWidth(page, 390)
  await page.screenshot({ path: "test-results/rsshub-narrow.png" })
  await page.getByRole("button", { name: "下一步", exact: true }).click()
  await expect(page.getByText(/将通过 RSSHub 收集/)).toBeVisible()
  await expect(page.getByLabel(/我同意按所选间隔/)).toHaveCount(0)
  await page.getByLabel("检查间隔").selectOption("60")
  await checkWidth(page, 320)
  await page.getByRole("button", { name: "确认添加" }).click()
  await expect(page.getByText(/新增 1 条监控/)).toBeVisible()
  const state = await getState(page)
  const profile = state.xProfiles.find((p) => p.handle === "owl_hub")
  expect(profile?.accountId).toBeNull()
  expect(state.watches).toHaveLength(before.watches.length + 1)
  expect(state.watches.find((w) => w.entityId === profile!.entityId)).toMatchObject({
    query: { provider: "rsshub", target: "owl_hub" },
    everyMinutes: 60,
    active: true,
  })
  expect(
    state.briefs.filter((b) => b.event.entityId === profile!.entityId).map((b) => b.event.title),
  ).toEqual(["新一期观鸟记录"])
  expect(JSON.stringify(state)).not.toMatch(/test-only-hub-secret|[?]code=/)
  await page.setViewportSize({ width: 1360, height: 960 })
  await page.goto("/?add=x")
  await page.getByLabel("X 用户名或主页链接").fill("@OWL_HUB")
  await expect(page.getByText(/该账号已保存/)).toBeVisible()
  await page.getByRole("button", { name: "查找订阅源" }).click()
  await expect(watch).toBeDisabled()
  await expect(page.getByText("已在持续跟踪")).toBeVisible()
  await page.getByRole("button", { name: "查询与监控", exact: true }).click()
  const row = page.locator(".watchItem").filter({ hasText: "/twitter/user/owl_hub" })
  await expect(row).toContainText("RSSHub")
  await expect(row).not.toContainText("计费")
  await row.getByRole("button", { name: "立即检查", exact: true }).click()
  await expect(row).toContainText("读取 2 条 · 新增或修订 0 条")
  await expect(row).not.toContainText("最近自动收录或修订")
  await row.getByRole("button", { name: "暂停", exact: true }).click()
  await expect(row.getByText("已暂停")).toBeVisible()
  await row.getByRole("button", { name: "恢复", exact: true }).click()
  await expect(row.getByText("监控中")).toBeVisible()
  expect((await getState(page)).events).toBe(before.events + 1)
  expect(lookups.every((l) => l.query.provider === "rsshub")).toBe(true)
})

test("RSSHub failures are actionable, never follow a redirect and never invoke the paid reader", async ({
  page,
}) => {
  const lookups: string[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) lookups.push(req.postDataJSON().query.provider)
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/?add=x")
  await page.getByLabel("X 用户名或主页链接").fill("Owl_Busy")
  await page.getByRole("button", { name: "查找订阅源" }).click()
  await expect(page.getByRole("alert")).toContainText("限流")
  await page.getByText("如何更换 RSSHub 实例").click()
  await expect(page.getByText("QUIETOWL_RSSHUB_URL", { exact: true })).toBeVisible()
  await checkWidth(page, 320)
  await page.getByRole("button", { name: "重试这个来源" }).click()
  await expect(page.getByRole("alert")).toContainText("限流")
  await expect(page.getByLabel(/持续跟踪 X · RSSHub/)).toHaveCount(0)
  await page.getByRole("button", { name: "修改对象" }).click()
  await page.getByRole("button", { name: "查找订阅源", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("限流")
  await page.getByRole("button", { name: "修改对象" }).click()
  await page.getByLabel("X 用户名或主页链接").fill("Owl_Redirect")
  await page.getByRole("button", { name: "查找订阅源" }).click()
  await expect(page.getByRole("alert")).toContainText("重定向")
  await page.getByRole("button", { name: "使用已有 RSS 或 X 官方 API" }).click()
  await page.getByText("使用已有的 RSS / Atom 订阅").click()
  await expect(page.getByLabel("已有的公开订阅地址")).toBeVisible()
  expect(lookups).toEqual(["rsshub", "rsshub", "rsshub", "rsshub"])
})

test("selecting a namesake requires an explicit RSSHub preview and clears the prior selection", async ({
  page,
}) => {
  const lookups: string[] = []
  page.on("request", (req) => {
    if (req.url().endsWith("/preview")) lookups.push(req.postDataJSON().query.provider)
  })
  await page.goto("/?add=x")
  await page.getByLabel("X 用户名或主页链接").fill("示例研究员")
  await page.getByRole("button", { name: "查找 X 账号", exact: true }).click()
  await page.getByRole("button", { name: "选择账号 @owl_architect" }).click()
  expect(lookups).toEqual(["wikidata"])
  await page.getByRole("button", { name: "查找订阅源", exact: true }).click()
  await page.getByLabel("持续跟踪 X · RSSHub owl_architect").check()
  await page.getByLabel("收录 迁徙季的观察方法").check()
  await page.getByRole("button", { name: "选择账号 @owl_scientist" }).click()
  await page.getByRole("button", { name: "查找订阅源", exact: true }).click()
  await page.getByLabel("持续跟踪 X · RSSHub owl_scientist").check()
  await page.getByRole("button", { name: "下一步", exact: true }).click()
  const review = page.locator(".reviewCard")
  await expect(review).toContainText("/twitter/user/owl_scientist")
  await expect(review).not.toContainText("owl_architect")
  await expect(review).not.toContainText("迁徙季的观察方法")
  expect(lookups).toEqual(["wikidata", "rsshub", "rsshub"])
})
