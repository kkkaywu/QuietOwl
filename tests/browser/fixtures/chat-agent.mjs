import { createInterface } from "node:readline"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import assert from "node:assert/strict"
const mcp = new Client({ name: "fixture", version: "1" })
const sessionId = "test"
const send = (message) => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }))
const text = (text) =>
  send({
    method: "session/update",
    params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } },
  })
let pending
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result: permission } = JSON.parse(line)
  if (id === "permission") {
    assert.equal(permission.outcome.outcome, "cancelled")
    send({ id: pending, result: { stopReason: "end_turn" } })
    continue
  }
  if (method === "initialize") send({ id, result: { protocolVersion: 1, agentCapabilities: {} } })
  if (method === "session/new") {
    assert.equal(process.env.QUIETOWL_DATABASE_URL, undefined)
    assert.equal(process.env.HOME, params.cwd)
    await mcp.connect(new StdioClientTransport(params.mcpServers[0]))
    send({ id, result: { sessionId } })
  }
  if (method === "session/prompt") {
    const { question, previous } = JSON.parse(params.prompt[0].text.split("\n").at(-1))
    if (question === "等待停止") {
      pending = id
      text("等待中")
      continue
    }
    const tools = await mcp.listTools()
    assert.ok(tools.tools.every((t) => t.annotations.readOnlyHint))
    const read = async (name, args) =>
      JSON.parse((await mcp.callTool({ name, arguments: args })).content[0].text)
    const result = await read("search", {})
    assert.equal(result.total, 1)
    const e = result.events[0]
    const proof = await read("get_evidence", { id: e.id })
    assert.ok((await read("get_evidence", { id: "other" })).error)
    assert.ok((await read("get_evidence", { id: e.id, revision: e.revision + 1 })).error)
    text(previous.length ? "追问结果" : "查询结果")
    text(proof.text + proof.citation)
    text("<img src=x onerror=alert(1)>")
    pending = id
    send({
      id: "permission",
      method: "session/request_permission",
      params: {
        sessionId,
        toolCall: { toolCallId: "denied", title: "mcp__quietowl__search" },
        options: [
          { optionId: "yes", name: "Allow", kind: "allow_once" },
          { optionId: "no", name: "Reject", kind: "reject_once" },
        ],
      },
    })
  }
  if (method === "session/cancel") send({ id: pending, result: { stopReason: "cancelled" } })
}
