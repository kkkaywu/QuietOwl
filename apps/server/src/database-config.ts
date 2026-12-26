import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { parseEnv } from "node:util"

const localFile = new URL("../../../.quietowl/database.env", import.meta.url)
const embeddedDir = fileURLToPath(new URL("../../../.quietowl/pg", import.meta.url))

// Load only the database setting, and only in the server or an explicit PostgreSQL test.
// Browser builds and normal tests must never inherit a developer's saved connection.
export async function databaseOptions(
  env: NodeJS.ProcessEnv = process.env,
  file: URL | string = localFile,
): Promise<{ url: string } | { directory: string }> {
  if (env.QUIETOWL_DATABASE_URL?.trim()) return { url: env.QUIETOWL_DATABASE_URL.trim() }
  if (env.QUIETOWL_DATA_DIR?.trim()) return { directory: env.QUIETOWL_DATA_DIR }
  let contents: string
  try {
    contents = await readFile(file, "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { directory: embeddedDir }
    throw error
  }
  // A broken configuration should not silently open a second, empty workspace.
  try {
    const url = parseEnv(contents).QUIETOWL_DATABASE_URL?.trim()
    if (url && /^postgres(?:ql)?:\/\//i.test(url) && new URL(url).pathname.length > 1) {
      return { url }
    }
  } catch {
    // Do not include a potentially sensitive URL in an error report.
  }
  throw new Error("请检查 .quietowl/database.env 中的 QUIETOWL_DATABASE_URL 和数据库名称")
}
