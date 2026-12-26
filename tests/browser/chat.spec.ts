import { test, expect } from "@playwright/test"

test("chat reads only the selected records via MCP and restores cited turns", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { "x-quietowl": "local", origin: baseURL! }
  const action = async (data: object) => {
    const result = await request.post("/api/personal/action", { headers, data })
    expect(result.ok(), await result.text()).toBeTruthy()
  }
  for (const id of ["chatA", "chatB"]) {
    await action({
      action: "goal",
      created: [{ id, name: id, kind: "person" }],
      goal: {
        name: id,
        objective: "Research",
        active: true,
        considerations: [],
        bindings: [{ entityId: id, scope: "", role: "follows", hours: 0 }],
      },
    })
    await action({
      action: "record",
      change: {
        entityId: id,
        title: id + " 发布",
        summary: "记录" + id,
        source: "记录",
        kind: "update",
        excerpt: "证据" + id,
        deadline: null,
        url: "",
        certainty: "confirmed",
        scope: "",
      },
    })
  }
  expect((await request.get("/api/personal/chat")).status()).toBe(403)
  expect(
    (await request.post("/api/personal/chat", { headers: { "x-quietowl": "local" }, data: {} })).status(),
  ).toBe(403)
  expect(
    (
      await request.post("/api/personal/chat", { headers: { ...headers, origin: "null" }, data: {} })
    ).status(),
  ).toBe(403)
  expect((await request.post("/api/sample/chat", { headers, data: {} })).status()).toBe(409)
  expect(
    (
      await request.post("/api/personal/chat", {
        headers,
        data: { conversation: crypto.randomUUID(), agent: "Claude", scope: [], question: "hello" },
      })
    ).status(),
  ).toBe(400)
  await page.goto("/?space=personal")
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  const open = () => button("AI 对话").click()
  await open()
  const chat = page.getByRole("complementary", { name: "AI 对话" })
  await chat.getByLabel("选择助手").selectOption("Codex")
  const ask = async (q: string) => {
    await chat.getByRole("textbox").fill(q)
    await button("发送消息").click()
  }
  await chat.getByLabel("添加引用范围").selectOption("entity:chatA")
  await chat.getByRole("textbox").fill("查看变化")
  await expect(button("发送消息")).toBeDisabled()
  await chat.getByRole("checkbox").check()
  await ask("查看变化")
  await expect(chat).toContainText("查询结果证据chatA")
  await expect(chat).not.toContainText("证据chatB")
  await expect(chat).toContainText("已拒绝额外权限")
  await expect(chat.locator("img")).toHaveCount(0)
  await button("[1]").click()
  await expect(chat).toContainText("版本 1")
  await button("返回对话").click()
  await ask("请继续")
  await expect(chat).toContainText("追问结果证据chatA")
  const [first] = await (await request.get("/api/personal/chat", { headers })).json()
  expect(
    (
      await request.post("/api/personal/chat", {
        headers,
        data: {
          conversation: first.conversation,
          agent: first.agent,
          scope: [],
          consent: true,
          question: "扩大范围",
        },
      })
    ).status(),
  ).toBe(409)
  await page.screenshot({ path: "test-results/chat.png" })
  await page.reload()
  await page.setViewportSize({ width: 390, height: 800 })
  await open()
  await chat.getByLabel("历史对话").selectOption({ index: 1 })
  await expect(chat).toContainText("追问结果证据chatA")
  await expect(chat).not.toContainText("未完成回复")
  await button("新建对话").click()
  await chat.getByLabel("选择助手").selectOption("Claude")
  await chat.getByRole("checkbox").check()
  await ask("等待停止")
  await expect(chat).toContainText("等待中")
  await button("停止生成").click()
  await expect(chat).toContainText("已停止")
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: "test-results/chat-mobile.png" })
  await ask("等待停止")
  await expect(chat.getByText("等待中", { exact: true })).toHaveCount(2)
  await button("关闭对话").click()
  await expect
    .poll(async () => {
      const threads = await (await request.get("/api/personal/chat", { headers })).json()
      const items = await (
        await request.get("/api/personal/chat?id=" + threads[0].conversation, { headers })
      ).json()
      return items.filter((item: { error?: string }) => item.error === "已停止").length
    })
    .toBe(2)
})

test("Pi is the default, configures a provider, reads through MCP and keeps keys out of chat", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { "x-quietowl": "local", origin: baseURL! }
  const id = "piBrief"
  for (const data of [
    {
      action: "goal",
      created: [{ id, name: "飞羽研究所", kind: "organization" }],
      goal: {
        name: "研究动态",
        objective: "Research",
        active: true,
        considerations: [],
        bindings: [{ entityId: id, scope: "", role: "follows", hours: 0 }],
      },
    },
    {
      action: "record",
      change: {
        entityId: id,
        title: "飞羽研究所发布年度报告",
        summary: "年度记录",
        source: "研究所",
        kind: "update",
        excerpt: "报告原文",
        deadline: null,
        url: "",
        certainty: "confirmed",
        scope: "",
      },
    },
  ])
    expect((await request.post("/api/personal/action", { headers, data })).ok()).toBeTruthy()
  const read = async () => await (await request.get("/api/personal/models", { headers })).json()
  const before = await read()
  for (const host of ["127.0.0.1.evil.example", "localhost.evil", "[::1]"]) {
    expect((await request.get("/api/personal/models", { headers: { ...headers, host } })).status()).toBe(403)
  }
  expect(
    (await request.post("/api/personal/models", { headers: { "x-quietowl": "local" }, data: {} })).status(),
  ).toBe(403)
  expect((await request.get("/api/personal/models")).status()).toBe(403)
  expect((await request.post("/api/sample/models", { headers, data: {} })).status()).toBe(409)
  await page.goto("/?space=personal")
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await button("AI 对话").click()
  const chat = page.getByRole("complementary", { name: "AI 对话" })
  await expect(chat.getByLabel("选择助手")).toHaveValue("Pi")
  await chat.getByLabel("添加引用范围").selectOption("entity:" + id)
  await chat.getByRole("textbox").fill("最近发布了什么？")
  await button("配置模型供应商").click()
  await chat.getByLabel("模型供应商").selectOption("deepseek")
  await chat.getByLabel("API 密钥", { exact: true }).fill("fictional-test-key")
  await page.screenshot({ path: "test-results/pi-settings.png" })
  await button("保存并使用").click()
  await expect(chat.getByRole("textbox")).toHaveValue("最近发布了什么？")
  const saved = await read()
  expect(saved.active).toBe("deepseek")
  expect(JSON.stringify(saved)).not.toContain("fictional-test-key")
  expect(
    (
      await request.post("/api/personal/chat", {
        headers,
        data: {
          conversation: crypto.randomUUID(),
          agent: "Pi",
          scope: [],
          consent: true,
          question: "old",
          configRevision: before.revision,
        },
      })
    ).status(),
  ).toBe(409)
  await chat.getByRole("checkbox").check()
  await button("发送消息").click()
  await expect(chat).toContainText("据记录，飞羽研究所发布年度报告", { timeout: 10000 })
  await expect(chat).toContainText("查询动态")
  await expect(button("发送消息")).toBeVisible()
  await page.screenshot({ path: "test-results/pi-chat.png" })
  await button("[1]").click()
  await expect(chat).toContainText("报告原文")
  await button("返回对话").click()
  await chat.getByRole("textbox").fill("模拟认证失败")
  await button("发送消息").click()
  await expect(chat).toContainText("Pi 未完成回复")
  await expect(chat).not.toContainText("fictional-test-key")
  const conversation = await chat.getByLabel("历史对话").inputValue()
  const history = async () =>
    await (await request.get("/api/personal/chat?id=" + conversation, { headers })).json()
  expect(JSON.stringify(await history())).not.toContain("fictional-test-key")
  await chat.getByRole("textbox").fill("中断查询")
  await button("发送消息").click()
  await expect(chat).toContainText("收到部分回复")
  await button("停止生成").click()
  await expect(chat).toContainText("已停止")
  await chat.getByRole("textbox").fill("继续查询")
  await button("发送消息").click()
  await expect(chat.getByText(/据记录，飞羽研究所发布年度报告/)).toHaveCount(2)
  await expect(button("发送消息")).toBeVisible()
  expect((await history()).filter((t: { error?: string }) => t.error === "已停止")).toHaveLength(1)
  await page.setViewportSize({ width: 390, height: 810 })
  await button("模型设置").click()
  await expect(chat.getByLabel("API 密钥", { exact: true })).toHaveValue("")
  await chat.getByLabel("模型供应商").selectOption("ollama")
  await chat.getByLabel("模型", { exact: true }).fill("local-model")
  await page.screenshot({ path: "test-results/pi-mobile.png" })
  await button("保存并使用").click()
  await expect(chat).toContainText("恢复原模型")
  await expect(button("发送消息")).toBeDisabled()
  await button("模型设置").click()
  await chat.getByLabel("模型供应商").selectOption("deepseek")
  await button("移除供应商配置").click()
  await button("确认移除此配置和密钥").click()
  await expect(button("移除供应商配置")).toHaveCount(0)
  expect((await read()).providers.find((p: { id: string }) => p.id === "deepseek").saved).toBe(false)
})
