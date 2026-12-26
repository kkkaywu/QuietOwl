import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import { join } from "node:path"
import { readFile } from "node:fs/promises"

export const modelDirectory =
  process.env.QUIETOWL_MODEL_DIR ||
  fileURLToPath(new URL("../../../.quietowl/models/multilingual-e5-small/", import.meta.url))
export const revision = "761b726dd34fb83930e26aab4e9ac3899aa1fa78"
export const files = {
  "tokenizer.json": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
  "tokenizer_config.json": "a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b",
  "onnx/model_quantized.onnx": "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193",
} as const
export type ModelFile = keyof typeof files
export function verify(file: ModelFile, bytes: Uint8Array) {
  if (createHash("sha256").update(bytes).digest("hex") !== files[file])
    throw Error("模型文件校验失败 " + file)
}
export async function loadFile(file: ModelFile) {
  const data = await readFile(join(modelDirectory, file))
  verify(file, data)
  return data
}
