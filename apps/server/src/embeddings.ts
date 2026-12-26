import { existsSync } from "node:fs"
import { join } from "node:path"
import { files, modelDirectory, loadFile } from "./model-files.ts"
import type { Vectorize } from "@quietowl/application"

async function loadModel() {
  const [{ Tokenizer }, { InferenceSession, Tensor }, tokenizerJson, tokenizerConfig, model] =
    await Promise.all([
      import("@huggingface/tokenizers"),
      import("onnxruntime-node"),
      loadFile("tokenizer.json"),
      loadFile("tokenizer_config.json"),
      loadFile("onnx/model_quantized.onnx"),
    ])
  const tokenizer = new Tokenizer(
    JSON.parse(tokenizerJson.toString()),
    JSON.parse(tokenizerConfig.toString()),
  )
  const session = await InferenceSession.create(model, {
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
    executionProviders: ["cpu"],
  })

  async function predict(batch: string[]) {
    const ids = batch.map((value) => {
      const tokens = tokenizer.encode(value.slice(0, 320)).ids
      return tokens.length <= 64 ? tokens : [...tokens.slice(0, 63), tokens.at(-1)!]
    })
    const width = Math.max(...ids.map((row) => row.length))
    const count = ids.length * width
    const input = new BigInt64Array(count).fill(1n)
    const mask = new BigInt64Array(count)
    for (const [i, row] of ids.entries())
      for (const [j, value] of row.entries()) {
        input[i * width + j] = BigInt(value)
        mask[i * width + j] = 1n
      }
    const tensor = (data: BigInt64Array) => new Tensor("int64", data, [ids.length, width])
    const result = await session.run({
      input_ids: tensor(input),
      attention_mask: tensor(mask),
      token_type_ids: tensor(new BigInt64Array(count)),
    })
    const output = result.last_hidden_state!
    const dims = output.dims[2]!
    const values = output.data as Float32Array
    // Mean pooling excludes padding. Normalizing each vector makes the dot product a cosine.
    return ids.map((row, i) => {
      const vector = new Float32Array(dims)
      for (let j = 0; j < row.length; j++) {
        const offset = (width * i + j) * dims
        for (let k = 0; k < dims; k++) vector[k] = vector[k]! + values[offset + k]!
      }
      const norm = Math.hypot(...vector) || 1
      return vector.map((v) => v / norm)
    })
  }
  return async (texts: string[]) => {
    const result: Float32Array[] = []
    for (let i = 0; i < texts.length; i += 8) result.push(...(await predict(texts.slice(i, i + 8))))
    return result
  }
}

export function localEmbeddings(): Vectorize | undefined {
  if (!Object.keys(files).every((name) => existsSync(join(modelDirectory, name)))) return undefined
  let instance: ReturnType<typeof loadModel> | undefined
  let queue = Promise.resolve()
  return (texts) => {
    const task = queue.then(async () => {
      instance ??= loadModel()
      return (await instance)(texts)
    })
    queue = task.then(
      () => {},
      () => {},
    )
    return task
  }
}
