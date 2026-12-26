import { readFile } from "node:fs/promises"
import { parseEnv } from "node:util"
import type { RssHubOptions } from "@quietowl/public"

const localFile = new URL("../../../.quietowl/rsshub.env", import.meta.url)

export async function rssHubOptions(
  env: NodeJS.ProcessEnv = process.env,
  file: URL | string = localFile,
): Promise<RssHubOptions> {
  // Do not combine an instance override with credentials for a different host.
  if (env.QUIETOWL_RSSHUB_URL !== undefined || env.QUIETOWL_RSSHUB_ACCESS_KEY !== undefined)
    return options(env)
  let contents: string
  try {
    contents = await readFile(file, "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {}
    throw error
  }
  return options(parseEnv(contents))
}

function options(env: NodeJS.ProcessEnv): RssHubOptions {
  const base = env.QUIETOWL_RSSHUB_URL?.trim()
  if (!base) throw Error("请配置 QUIETOWL_RSSHUB_URL，或移除自定义 RSSHub 配置以使用默认实例。")
  return { base, accessKey: env.QUIETOWL_RSSHUB_ACCESS_KEY?.trim() || undefined }
}
