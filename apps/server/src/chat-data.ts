import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { createServer, type Socket } from "node:net"
import { once } from "node:events"
import { join } from "node:path"
import { z } from "zod"
import { Conflict, readState, type Turn, type Reference, type Update } from "@quietowl/application"
import { revisionDocument, timeline, type Database } from "@quietowl/knowledge"

export async function context(db: Database, scope: string[]) {
  const { entities, goals, briefs } = await readState(db, "personal")
  const selected = new Set(scope)
  const all = !scope.length
  const targets = goals.filter((g) => all || selected.has("goal:" + g.id))
  const ids = new Set(targets.flatMap((g) => g.bindings.map((b) => b.entityId)))
  const included = (id: string) => all || ids.has(id) || selected.has("entity:" + id)
  const rows = briefs.filter((b) => included(b.entity.id) || selected.has("event:" + b.event.id))
  const mentioned = new Set(rows.map((b) => b.entity.id))
  const people = entities.filter((e) => included(e.id) || mentioned.has(e.id))
  const available = new Set([
    ...people.map((e) => "entity:" + e.id),
    ...targets.map((g) => "goal:" + g.id),
    ...rows.map((b) => "event:" + b.event.id),
  ])
  if (scope.some((key) => !available.has(key))) throw new Conflict("引用已失效，请新建对话并重新选择范围")
  return { rows, people, targets }
}

export function researchTools(
  db: Database,
  data: Awaited<ReturnType<typeof context>>,
  turn: Turn,
  emit: (update: Update) => void,
) {
  const { rows, people, targets } = data
  const server = new McpServer({ name: "quietowl", version: "1.0.0" })
  const reply = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] })
  const ref = (event: Reference) => {
    let index = turn.references.findIndex((r) => r.id === event.id && r.revision === event.revision)
    if (index < 0) {
      index = turn.references.length
      emit({ reference: { id: event.id, revision: event.revision, title: event.title } })
    }
    return "[" + (index + 1) + "]"
  }
  const annotations = { readOnlyHint: true, openWorldHint: false, destructiveHint: false }
  const page = { offset: z.number().int().nonnegative().default(0) }
  server.registerTool(
    "get_context",
    { description: "列出授权对象和目标。分页，每页 30 项。", inputSchema: page, annotations },
    ({ offset }) =>
      reply({
        entities: people.slice(offset, offset + 30),
        goals: targets.slice(offset, offset + 30).map(({ id, name, objective }) => ({ id, name, objective })),
      }),
  )
  server.registerTool(
    "search",
    {
      description: "按时间倒序查找授权动态和简报，省略查询可列出时间线，每页 10 条。回答时保留 citation。",
      inputSchema: { ...page, query: z.string().max(200).default(""), entityId: z.string().optional() },
      annotations,
    },
    ({ query, entityId, offset }) => {
      const matches = rows.filter(
        ({ event: e, entity }) =>
          (!entityId || e.entityId === entityId) &&
          [entity.name, e.title, e.summary, e.source, e.excerpt]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
      )
      return reply({
        total: matches.length,
        events: matches.slice(offset, offset + 10).map(({ event: e, entity, assessments }) => ({
          id: e.id,
          entity: entity.name,
          revision: e.revision,
          title: e.title,
          summary: e.summary.slice(0, 800),
          source: e.source,
          observedAt: e.observedAt,
          citation: ref(e),
          brief: assessments
            .filter((a) => targets.some((g) => g.id === a.goalId))
            .map((a) => ({ goal: a.goalName, route: a.route })),
        })),
      })
    },
  )
  server.registerTool(
    "get_evidence",
    {
      description: "读取动态原文或摘录。指定 revision 可对比历史版本。offset 为字符位置，每次最多 6000 字。",
      inputSchema: { ...page, id: z.string(), revision: z.number().int().positive().optional() },
      annotations,
    },
    async ({ id, revision, offset }) => {
      const row = rows.find((r) => r.event.id === id)
      if (!row) return reply({ error: "不在授权范围" })
      const versions = await timeline(db, "personal", id)
      const e = versions.find(
        (e) =>
          e.revision === (revision ?? row.event.revision) &&
          e.entityId === row.entity.id &&
          e.revision <= row.event.revision,
      )
      if (!e) return reply({ error: "没有可用版本" })
      const doc = await revisionDocument(db, "personal", id, e.revision)
      const text = doc?.body || doc?.summary || e.excerpt || e.summary
      return reply({
        citation: ref(e),
        title: e.title,
        source: e.source,
        revision: e.revision,
        observedAt: e.observedAt,
        length: text.length,
        text: text.slice(offset, offset + 6000),
      })
    },
  )
  return server
}

export async function openTools(cwd: string, create: () => McpServer) {
  const path = process.platform === "win32" ? "\\\\.\\pipe\\qo-" + crypto.randomUUID() : join(cwd, "mcp.sock")
  const sockets = new Set<Socket>()
  const listener = createServer((socket) => {
    sockets.add(socket)
    const server = create()
    socket.on("error", () => socket.destroy())
    socket.once("close", () => {
      sockets.delete(socket)
      void server.close()
    })
    void server.connect(new StdioServerTransport(socket, socket)).catch(() => socket.destroy())
  })
  listener.listen(path)
  await once(listener, "listening")
  return {
    config: {
      name: "quietowl",
      command: process.execPath,
      args: [
        "-e",
        "const s=require('node:net').connect(process.argv[1]);process.stdin.pipe(s).pipe(process.stdout);s.on('close',()=>process.exit())",
        path,
      ],
      env: [],
    },
    close() {
      listener.close()
      for (const s of sockets) s.destroy()
    },
  }
}
