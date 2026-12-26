import { Agent, type AgentTool } from "@earendil-works/pi-agent-core"
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { Turn, Update } from "@quietowl/application"
import { models, type ModelStore } from "./model-settings.ts"

export async function runPi(
  settings: Awaited<ReturnType<ModelStore["current"]>>,
  server: McpServer,
  turn: Turn,
  instructions: string,
  input: string,
  signal: AbortSignal,
  emit: (u: Update) => void,
  request: typeof fetch,
) {
  const [left, right] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "quietowl-pi", version: "1" })
  const { model, key } = settings
  let requests = 0,
    calls = 0
  try {
    await server.connect(left)
    await client.connect(right)
    const catalog = await client.listTools()
    const tools: AgentTool[] = catalog.tools.map(({ name, description, inputSchema }) => ({
      name,
      label: name,
      description: description ?? name,
      parameters: inputSchema,
      async execute(_, args, abort) {
        signal.throwIfAborted()
        abort?.throwIfAborted()
        const result = await client.callTool(
          { name, arguments: args as Record<string, unknown> },
          undefined,
          { signal },
        )
        signal.throwIfAborted()
        if (result.isError || !Array.isArray(result.content)) throw Error("无法读取材料")
        return {
          content: result.content
            .filter((c) => c.type === "text")
            .map((c) => ({ type: "text" as const, text: c.text })),
          details: {},
        }
      },
    }))
    const agent = new Agent({
      initialState: { model, systemPrompt: instructions, tools },
      toolExecution: "sequential",
      beforeToolCall: async () =>
        ++calls > 16 ? { block: true, terminate: true, reason: "已达工具调用上限" } : undefined,
      streamFn: (_, context, options) => {
        signal.throwIfAborted()
        options?.signal?.throwIfAborted()
        if (++requests > 8) throw Error("已达请求上限")
        const opts = {
          ...options,
          apiKey: key,
          signal,
          maxRetries: 0,
          timeoutMs: 90000,
          maxTokens: Math.min(4096, model.maxTokens),
          fetch: ((url, init) => {
            signal.throwIfAborted()
            const target = new URL(url instanceof Request ? url.url : String(url))
            if (target.origin !== new URL(model.baseUrl).origin) throw Error("unexpected provider")
            return request(url, {
              ...init,
              redirect: "error",
              signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]),
            })
          }) as typeof fetch,
        }
        return settings.local && model.api === "openai-completions"
          ? streamSimple({ ...model, api: "openai-completions" }, context, opts)
          : models.streamSimple(model, context, opts)
      },
    })
    const abort = () => agent.abort()
    const unsubscribe = agent.subscribe((event) => {
      if (signal.aborted) return
      if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta")
        emit({ text: event.assistantMessageEvent.delta })
      if (event.type === "tool_execution_start")
        emit({
          action:
            (
              { search: "查询动态", get_context: "读取对象与目标", get_evidence: "核对证据版本" } as Record<
                string,
                string
              >
            )[event.toolName] ?? "检查工具",
        })
    })
    signal.throwIfAborted()
    signal.addEventListener("abort", abort, { once: true })
    try {
      await agent.prompt(input)
      signal.throwIfAborted()
      const last = agent.state.messages.at(-1)
      if (requests > 8 || calls > 16) {
        turn.error = "已达本轮研究上限，请缩小查询范围"
        return
      }
      if (last?.role !== "assistant" || last.stopReason !== "stop" || !turn.answer) throw Error("incomplete")
    } finally {
      signal.removeEventListener("abort", abort)
      unsubscribe()
    }
  } finally {
    await Promise.allSettled([client.close(), server.close()])
  }
}
