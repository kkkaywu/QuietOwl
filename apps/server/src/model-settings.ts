import { mkdir, readFile, rename, writeFile, rm } from "node:fs/promises"
import { dirname } from "node:path"
import { z } from "zod"
import { createModels, type Api, type Model } from "@earendil-works/pi-ai"
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai"
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic"
import { googleProvider } from "@earendil-works/pi-ai/providers/google"
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek"
import { Conflict, type ModelSettings } from "@quietowl/application"

export const models = createModels()
models.setProvider(openaiProvider())
models.setProvider(anthropicProvider())
models.setProvider(googleProvider())
models.setProvider(deepseekProvider())

const provider = z.enum(["openai", "anthropic", "google", "deepseek", "ollama", "lmstudio"])
type Id = z.infer<typeof provider>
const names: Record<Id, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google Gemini",
  deepseek: "DeepSeek",
  ollama: "Ollama",
  lmstudio: "LM Studio",
}
const local: Partial<Record<Id, string>> = {
  ollama: "http://127.0.0.1:11434/v1",
  lmstudio: "http://127.0.0.1:1234/v1",
}
const defaults: Partial<Record<Id, string>> = {
  openai: "gpt-4.1-mini",
  anthropic: "claude-sonnet-4-6",
  google: "gemini-2.5-flash",
  deepseek: "deepseek-flash",
}
const profile = z.object({
  model: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[\w.:/@+-]+$/),
  key: z
    .string()
    .trim()
    .max(4096)
    .regex(/^[!-~]*$/),
})
const config = z.object({
  revision: z.uuid(),
  active: provider.nullable(),
  profiles: z.partialRecord(provider, profile),
})
const edit = z.discriminatedUnion("action", [
  profile.extend({ action: z.literal("save"), provider, revision: z.uuid() }).strict(),
  z.object({ action: z.literal("remove"), provider, revision: z.uuid() }).strict(),
])
function resolveModel(id: Id, model: string): Model<Api> {
  const baseUrl = local[id]
  if (baseUrl)
    return {
      provider: id,
      id: model,
      name: model,
      api: "openai-completions",
      baseUrl,
      input: ["text"],
      reasoning: false,
      contextWindow: 32768,
      maxTokens: 4096,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    }
  const found = models.getModel(id, model)
  if (!found) throw new Conflict("请从供应商列表选择模型")
  return found
}

export function modelSettings(file?: string) {
  let state: z.infer<typeof config> = { active: null, profiles: {}, revision: crypto.randomUUID() }
  let saving = false
  const load = async () => {
    if (!file) return
    try {
      state = config.parse(JSON.parse(await readFile(file, "utf8")))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        throw new Conflict("无法读取模型配置，请检查服务端配置文件")
      if (Object.keys(state.profiles).length)
        state = { revision: crypto.randomUUID(), profiles: {}, active: null }
    }
  }
  function view(): ModelSettings {
    return {
      revision: state.revision,
      active: state.active,
      providers: provider.options.map((id) => {
        const saved = state.profiles[id]
        const catalog = models.getModels(id)
        return {
          id,
          name: names[id],
          local: !!local[id],
          endpoint: local[id] ?? catalog[0]!.baseUrl,
          models: catalog.map((m) => m.id),
          model: saved?.model ?? defaults[id] ?? "",
          saved: !!saved,
        }
      }),
    }
  }
  function check(revision?: string) {
    if (revision !== state.revision) throw new Conflict("模型配置已变化，请重新打开对话并核对供应商")
  }
  return {
    async read() {
      await load()
      return view()
    },
    async change(raw: unknown) {
      if (saving) throw new Conflict("正在保存模型配置")
      saving = true
      try {
        await load()
        const input = edit.parse(raw)
        check(input.revision)
        const id = input.provider
        const next = { ...state, profiles: { ...state.profiles }, revision: crypto.randomUUID() }
        if (input.action === "remove") {
          delete next.profiles[id]
          if (next.active === id) next.active = null
        } else {
          resolveModel(id, input.model)
          const key = input.key || state.profiles[id]?.key || ""
          if (!local[id] && !key) throw new Conflict("请输入该供应商的 API 密钥")
          if (local[id] && key) throw new Conflict("本机模型不使用云端密钥")
          next.profiles[id] = { model: input.model, key }
          next.active = id
        }
        if (file) {
          const temp = file + "." + next.revision
          try {
            await mkdir(dirname(file), { recursive: true, mode: 0o700 })
            await writeFile(temp, JSON.stringify(next), { mode: 0o600, flag: "wx" })
            await rename(temp, file)
          } catch {
            await rm(temp, { force: true }).catch(() => {})
            throw new Conflict("无法写入模型配置，请检查服务端目录权限")
          }
        }
        state = next
        return view()
      } finally {
        saving = false
      }
    },
    async current(revision?: string) {
      await load()
      check(revision)
      const id = state.active
      const item = id && state.profiles[id]
      if (!id || !item || (!local[id] && !item.key)) throw new Conflict("请先配置 Pi 模型供应商")
      return {
        model: resolveModel(id, item.model),
        key: item.key || "local",
        label: names[id] + " · " + item.model,
        local: !!local[id],
      }
    },
  }
}
export type ModelStore = ReturnType<typeof modelSettings>
