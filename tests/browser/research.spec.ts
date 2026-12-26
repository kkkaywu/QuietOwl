import { expect, test, type Page } from "@playwright/test"
const headers = { "X-QuietOwl": "local" }
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
async function subject(page: Page, name: string) {
  const res = await page.request.post("/api/personal/action", {
    headers,
    data: {
      action: "follow",
      subject: { kind: "person", name },
      goal: { name: name + " 的公开动态", objective: "我的私密目标" },
      minutes: 60,
      selections: [],
      withoutSources: true,
    },
  })
  expect(res.status()).toBe(200)
  return (await res.json()).entityId as string
}
const view = async (page: Page, id: string) =>
  (await page.request.get("/api/personal/research?id=" + id, { headers })).json()

test("existing person starts public research, reviews a namesake, sees the corrected quote and pauses independently", async ({
  page,
}) => {
  const name = "顾晓泊"
  const id = await subject(page, name)
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto("/?space=personal")
  await button(page, name).click()
  await button(page, "开启自动调研").click()
  await expect(page.getByLabel("公开姓名")).toHaveValue(name)
  await expect(page.getByLabel(/公开线索/)).toHaveValue("")
  expect((await view(page, id)).job).toBeNull()
  await page.getByLabel(/公开线索/).fill("海岬工作室")
  await button(page, "开始调研").click()
  await expect(page.getByText("首次建档")).toBeVisible({ timeout: 12000 })
  await expect(page.getByText(/本机移到了云端/).first()).toBeVisible()
  expect((await view(page, id)).job.statements.length).toBe(2)
  await page.screenshot({ path: "test-results/research.png" })
  await button(page, "标为已读").click()
  await expect(button(page, "标为已读")).toHaveCount(0)
  await button(page, "有 1 份同名资料待确认").click()
  await expect(page.getByText("同名讲者介绍")).toBeVisible()
  await button(page, "确认是本人").click()
  await expect(page.getByText("你已确认此版")).toBeVisible()
  await page
    .getByRole("article")
    .filter({ hasText: "同名讲者介绍" })
    .getByRole("button", { name: "排除来源" })
    .click()
  await expect(button(page, "撤销排除")).toBeVisible()
  await button(page, "人物画像").click()
  await button(page, "立即更新").click()
  await expect(page.getByText(/只有长时间的构建/).first()).toBeVisible({ timeout: 12000 })
  await page.getByText(/画像变化 · 最近/).click()
  const history = page.locator(".researchLog article").first()
  await expect(history).toContainText("本机移到了云端")
  await expect(history).toContainText("只有长时间的构建")
  const prior = history.locator(".researchDiff").filter({ hasText: "当时撤下" })
  await prior.getByText("看当时的上下文").click()
  await expect(prior.locator("mark")).toContainText("本机移到了云端")
  await expect(prior.locator(".researchContext")).toContainText("00:02:15")
  await button(page, "暂停调研").click()
  await expect(button(page, "恢复调研")).toBeVisible()
  await page.reload()
  await button(page, name).click()
  await expect(button(page, "恢复调研")).toBeVisible()
  await button(page, "调研设置").click()
  await page.getByText(/全局额度 · 本月已读/).click()
  await expect(page.getByLabel("每月检索与读取上限")).toHaveValue("300")
  expect((await view(page, id)).job.status).toBe("paused")
  const sample = await page.request.get("/api/sample/research?id=" + id, { headers })
  expect(sample.ok()).toBe(false)
  expect(
    (await page.request.post("/api/sample/research", { headers, data: { action: "resume", id } })).ok(),
  ).toBe(false)
  expect(await (await page.request.get("/api/sample/state", { headers })).json()).not.toHaveProperty(
    "research",
  )
})

test("confirming a new person schedules only the public fields, without a watch, and the narrow panel stays usable", async ({
  page,
}) => {
  const name = "余镜程"
  await page.goto("/?add=1")
  await page.getByLabel("想关注的对象或一句话").fill("https://x.com/fixture_owl_12")
  await expect(page.getByLabel("关注对象名称")).toHaveValue("@fixture_owl_12")
  await page.getByLabel("关注对象名称").fill(name)
  await button(page, "仅保存 X 主页").click()
  const opt = page.getByLabel("自动调研公开资料")
  await expect(opt).not.toBeChecked()
  await opt.check()
  await page.getByLabel(/公开线索/).fill("海岬工作室")
  await expect(page.getByText(/search.example.org/)).toBeVisible()
  await button(page, "确认添加").click()
  await expect(page.getByText(/后台已安排公开资料调研/)).toBeVisible()
  const state = await (await page.request.get("/api/personal/state", { headers })).json()
  const id = state.entities.find((e: { name: string }) => e.name === name).id
  expect(state.watches.some((w: { entityId: string }) => w.entityId === id)).toBe(false)
  await button(page, "查看关注").click()
  await page.setViewportSize({ width: 375, height: 780 })
  await button(page, "切换外观").click()
  await page.getByRole("menuitem", { name: "深色" }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await button(page, "查看画像").click()
  await expect(page.getByText("首次建档")).toBeVisible({ timeout: 12000 })
  expect((await view(page, id)).job.config).toEqual({
    name,
    context: "海岬工作室",
    allowModel: false,
    useNotes: false,
  })
  const scroll = page.locator(".profileScroll")
  expect(await scroll.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await page.screenshot({ path: "test-results/research-mobile.png" })
  await button(page, "观点脉络").click()
  await expect(page.getByText(/本人发言摘录/)).toBeVisible()
  await button(page, "关系与经历").click()
  await expect(page.getByText(/公开职责与项目/)).toBeVisible()
  await button(page, "返回列表").click()
  await expect(button(page, "查看画像")).toBeVisible()
})
