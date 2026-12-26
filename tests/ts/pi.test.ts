import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, stat, writeFile, unlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { Conflict, type Turn } from "@quietowl/application"
import { modelSettings } from "../../apps/server/src/model-settings.ts"
import { runPi } from "../../apps/server/src/pi.ts"

test("provider keys are private, provider-specific and removable across restarts", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "qo-models-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, "profiles.json")
  const store = modelSettings(file)
  const initial = await store.read()
  const edit = {
    action: "save",
    provider: "openai",
    model: "gpt-4.1-mini",
    key: "fictional-key",
    revision: initial.revision,
  }
  const saved = await store.change(edit)
  assert.ok(!JSON.stringify(saved).includes("fictional-key"))
  if (process.platform !== "win32") assert.equal((await stat(file)).mode & 0o777, 0o600)
  const next = modelSettings(file)
  assert.equal((await next.current(saved.revision)).key, edit.key)
  await assert.rejects(next.change(edit), Conflict)
  await assert.rejects(
    next.change({
      ...edit,
      revision: saved.revision,
      key: "",
      provider: "anthropic",
      model: "claude-sonnet-4-6",
    }),
    Conflict,
  )
  await assert.rejects(
    next.change({ ...edit, revision: saved.revision, endpoint: "https://example.invalid" }),
  )
  const changed = await next.change({ ...edit, revision: saved.revision, model: "gpt-4o-mini", key: "" })
  assert.equal((await next.current(changed.revision)).key, edit.key)
  await assert.rejects(store.current(saved.revision), Conflict)
  const removed = await next.change({ action: "remove", provider: edit.provider, revision: changed.revision })
  assert.equal(removed.active, null)
  await assert.rejects(store.current(removed.revision), Conflict)
  const again = await next.change({ ...edit, revision: removed.revision })
  await unlink(file)
  await assert.rejects(next.current(again.revision), Conflict)
  await writeFile(file, "broken fictional-key")
  await assert.rejects(next.read(), (e: Error) => e instanceof Conflict && !e.message.includes(edit.key))
})

test("Pi cancellation during MCP suppresses late results and a second provider request", async () => {
  const store = modelSettings()
  const { revision } = await store.change({
    action: "save",
    provider: "ollama",
    model: "fixture",
    key: "",
    revision: (await store.read()).revision,
  })
  const server = new McpServer({ name: "test", version: "1" })
  const controller = new AbortController()
  let requests = 0,
    tools = 0,
    text = ""
  server.registerTool("search", { inputSchema: {} }, async () => {
    tools++
    controller.abort()
    return { content: [{ type: "text", text: "late" }] }
  })
  const turn: Turn = {
    agent: "Pi",
    conversation: crypto.randomUUID(),
    scope: [],
    question: "test",
    answer: "",
    references: [],
    actions: [],
  }
  await assert.rejects(
    runPi(
      await store.current(revision),
      server,
      turn,
      "research",
      "test",
      controller.signal,
      (u) => {
        if ("text" in u) text += u.text
      },
      async (url, init) => {
        requests++
        assert.equal(String(url), "http://127.0.0.1:11434/v1/chat/completions")
        assert.equal(init?.redirect, "error")
        const call = {
          id: "call1",
          type: "function",
          index: 0,
          function: { name: "search", arguments: "{}" },
        }
        const event = {
          id: "fixture",
          model: "fixture",
          choices: [
            { index: 0, delta: { role: "assistant", tool_calls: [call] }, finish_reason: "tool_calls" },
          ],
        }
        return new Response("data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n", {
          headers: { "content-type": "text/event-stream" },
        })
      },
    ),
    { name: "AbortError" },
  )
  assert.equal(requests, 1)
  assert.equal(tools, 1)
  assert.equal(text, "")
})
