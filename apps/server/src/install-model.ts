import { join, dirname } from "node:path"
import * as http from "node:http"
import { mkdir, writeFile, rename, unlink } from "node:fs/promises"
import { files, modelDirectory, revision, loadFile, verify, type ModelFile } from "./model-files.ts"

// Apply the operator's proxy only in this standalone installer process.
if (process.env.HTTPS_PROXY || process.env.https_proxy) http.setGlobalProxyFromEnv?.()

for (const file of Object.keys(files) as ModelFile[]) {
  const path = join(modelDirectory, file)
  try {
    await loadFile(file)
    console.log("已校验", file)
    continue
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error
  }
  console.log("下载本地语义模型", file)
  const response = await fetch(
    "https://huggingface.co/Xenova/multilingual-e5-small/resolve/" + revision + "/" + file,
    { signal: AbortSignal.timeout(360000) },
  )
  if (!response.ok) throw Error("下载失败 HTTP " + response.status)
  const bytes = new Uint8Array(await response.arrayBuffer())
  verify(file, bytes)
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = path + "." + process.pid + ".tmp"
  try {
    await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 })
    await rename(temporary, path)
  } finally {
    await unlink(temporary).catch(() => {})
  }
}
console.log("本地模型已就绪，重启 QuietOwl 后可用")
