import { fileURLToPath } from "node:url"
import { modelSettings } from "./model-settings.ts"
import { once } from "node:events"
import { execFile } from "node:child_process"
import { connect } from "@quietowl/knowledge"
import { bootstrap, monitor } from "@quietowl/application"
import { createPublicReader, xConfigured, researchReader } from "@quietowl/public"
import { readPortrait } from "./portrait.ts"
import { researchSettings, researchWorker } from "./research.ts"
import { rssHubOptions } from "./rsshub-config.ts"
import { createApp } from "./http.ts"
import { localEmbeddings } from "./embeddings.ts"
import { databaseOptions } from "./database-config.ts"

const port = Number(process.env.QUIETOWL_PORT ?? 4317)
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error("QUIETOWL_PORT 需要 1024 至 65535 的端口")
const { reader, rssHubBase } = createPublicReader(await rssHubOptions())
const settings = await researchSettings()
const db = await connect(await databaseOptions())
const embed = localEmbeddings()
const portraits = new URL("../../../.quietowl/portraits/", import.meta.url)
const research = researchWorker(
  db,
  { engine: settings.engine, model: settings.model?.name },
  {
    reader: researchReader(settings.region),
    embed,
    model: settings.model,
    async notes(id) {
      const { notes } = await readPortrait(db, portraits, id)
      return notes?.sources.map(({ url, title }) => ({ url, title, via: "notes" as const })) ?? []
    },
  },
)
const server = createApp(
  db,
  reader,
  embed,
  xConfigured(),
  rssHubBase,
  undefined,
  portraits,
  research,
  undefined,
  modelSettings(fileURLToPath(new URL("../../../.quietowl/chat-models.json", import.meta.url))),
)
try {
  await bootstrap(db)
  server.listen(port, "127.0.0.1")
  await once(server, "listening")
} catch (err) {
  await db.close()
  throw err
}

let pending: Promise<void> | undefined
function run() {
  research.wake()
  if (pending) return
  pending = monitor(db, reader, () => new Date())
    .then(() => {})
    .catch(() => console.error("Monitor cycle failed"))
    .finally(() => {
      pending = undefined
    })
}
const worker = setInterval(run, 30000)
run()
console.log("QuietOwl · " + db.engine + " · http://127.0.0.1:" + port)
if (process.argv.includes("--open") && process.platform === "darwin") {
  execFile("/usr/bin/open", ["http://127.0.0.1:" + port + "/"], (error) => {
    if (error) console.warn("请使用上方地址打开 QuietOwl")
  })
}
let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  clearInterval(worker)
  const finishing = research.stop()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await Promise.all([pending, finishing])
  await db.close()
}
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(signal, () => void stop())
