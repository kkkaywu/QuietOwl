import type { Entity } from "@quietowl/ontology"

export type Vectorize = (texts: string[]) => Promise<Float32Array[]>
export type Kind = Entity["kind"]
const prompts: Record<Kind, string[]> = {
  person: [
    "人物 研究员 作者 企业家",
    "王小明 李明 张伟 刘慈欣 雷军",
    "Richard Feynman Alan Turing Andrew Ng",
    "科学家 记者 博主 个人",
  ],
  topic: [
    "行业 领域 趋势 产业 市场",
    "人工智能 机器人 半导体 新能源 生物医药 金融科技",
    "machine learning clean energy autonomous driving",
    "智能制造 消费电子 互联网 技术研究",
  ],
  organization: [
    "公司 团队 机构 实验室 研究院",
    "英伟达 微软 苹果公司 谷歌 阿里巴巴",
    "OpenAI Google NVIDIA Anthropic Microsoft Meta",
    "foundation corporation startup university",
  ],
  project: [
    "开源项目 开发框架 代码仓库",
    "Linux PostgreSQL Kubernetes React Vue.js",
    "open source project library framework",
  ],
  product: [
    "产品 软件 工具 手机 服务",
    "iPhone MacBook ChatGPT Claude Code",
    "software product application platform",
  ],
  channel: ["博客 新闻 网站 频道 订阅", "newsletter news website podcast RSS"],
}
const defaults: Record<Kind, string> = {
  person: "公开发言、文章与观点变化",
  organization: "公告、产品发布和组织变化",
  topic: "行业热点、研究进展和重要事件",
  project: "版本发布、维护进展与重要讨论",
  product: "版本、价格及服务变化",
  channel: "新内容与原文修订",
}
export const defaultObjective = (name: string, kind: Kind) => "关注" + name + "的" + defaults[kind]

export function parseInterest(text: string) {
  const input = text.trim().normalize("NFKC")
  const link = input.match(/^https:\/\/\S+$/i)?.[0]
  if (link) {
    const u = new URL(link)
    if (u.hostname === "github.com" && !u.search && /^\/[\w-]+(?:\/[\w.-]+)?\/?$/.test(u.pathname)) {
      const [owner, repo] = u.pathname.split("/").filter(Boolean)
      if (owner && repo)
        return { name: owner + "/" + repo.replace(/\.git$/i, ""), hint: "project" as const }
      if (owner) return { name: "@" + owner, hint: "person" as const }
    }
    return { name: u.hostname, hint: "channel" as const, url: u.href }
  }
  const cleaned = input
    .replace(
      /^(?:(?:请|麻烦|帮我|我想要?|我要|我希望|我需要|想要?|可以|帮忙|把|持续|长期|一直|重点|密切|新增|添加|跟踪|关注|追踪|观察|监控|了解|看看|留意|查找|搜索|订阅)(?:一下|下(?=\s|.{3,}))?|the latest on |follow |track |\s)+/i,
      "",
    )
    .replace(/^这[个位](?:人物|行业|领域|产品|组织|公司|项目|机构)\s+/, "")
    .replace(/^(?:(?:一[个位]|这[个位])?叫(?:做|作)?|名为)\s*/, "")
    .replace(
      /^(?:一[个位]|这[个位])?(?:(?:人物|行业|领域|产品|组织|公司|项目|机构)\s*[:：]\s*|(?:博主|研究员|作者|科学家|教授)\s*[:：]?\s*)/,
      "",
    )
    .replace(/[。!！?？]+$/, "")
    .trim()
  const first = cleaned.split(
    /[,，;；\n]|(?:在|关于|对于|对)(?=.{1,48}(?:方面|上的|发表|的观点|的看法|的发言|的动态|的文章|的言论))|(?:的|最近|最新|近期)(?=.{0,36}(?:动态|消息|新闻|观点|看法|发言|文章|演讲|论文|博客|言论|进展|发布|变化|更新|价格|趋势|热点|热门|事件|版本|研究|访谈|活动|blog))|的(?:公开|最新|新|博主|作者|教授)|(?:这个|这一|这位)(?:行业|领域|公司|人|博主|作者|产品|项目|教授)/iu,
  )[0]!
  const name = (
    first
      .replace(/(?:行业|领域|产业)(?:热点|趋势|动态|发展|热门事件)?$/, "")
      .replace(/[「」“”"]/g, "")
      .trim() ||
    cleaned ||
    input
  ).slice(0, 80)
  const checks: [Kind, RegExp][] = [
    ["project", /^[\w-]+\/[\w.-]+$|开源项目|代码仓库|项目[:：]/i],
    ["person", /^@|博主|这位|这个人|个人博客|公开发言|的观点|的言论|人物[:：]|教授|科学家|研究员/u],
    [
      "organization",
      /公司|研究院|机构|实验室|大学|组织[:：]|^(?:OpenAI|NVIDIA|Anthropic|Google|Meta|Microsoft|DeepMind|Tesla|SpaceX|Apple|微软|英伟达|特斯拉|阿里巴巴|小米|字节跳动|腾讯|百度|华为|美团|深度求索)$/i,
    ],
    [
      "topic",
      /行业|领域|产业|赛道|机器人|技术趋势|智能体|人工智能|机器学习|新能源|半导体|大模型|量子计算|新能源汽车|金融科技|robotics|machine learning|artificial intelligence|AI agents?/i,
    ],
    ["product", /产品|手机|^(?:ChatGPT|iPhone|MacBook|Claude Code|Cursor|GitHub Copilot|VS Code)$/i],
    ["person", /^[A-Z][a-z]+(?:[- ]+[A-Z][a-z]+){1,3}$|^[\p{Script=Han}]{1,6}·[\p{Script=Han}]{1,9}$/u],
  ]
  const explicit = input.match(/^(人物|行业|领域|产品|组织|公司|项目|机构)\s*:/)?.[1]
  const kinds: Record<string, Kind> = {
    人物: "person",
    行业: "topic",
    领域: "topic",
    产品: "product",
    组织: "organization",
    公司: "organization",
    机构: "organization",
    项目: "project",
  }
  const hint = explicit
    ? kinds[explicit]
    : (checks.find(([, re]) => re.test(name))?.[0] ?? checks.find(([, re]) => re.test(input))?.[0])
  return { name, hint }
}

function cosine(a: Float32Array, b: Float32Array) {
  let value = 0
  for (let i = 0; i < a.length; i++) value += a[i]! * b[i]!
  return value
}

// Short names and headlines often match the query's language even when they're
// unrelated. Project out the common and contrasting directions of neutral pairs.
const background = [
  ["新闻 最新进展", "News and recent developments"],
  ["介绍文档", "Introduction"],
  ["资料和信息", "Information"],
  ["其他内容", "General topics"],
  ["人物 公司 技术 产品 行业", "People organizations technology products markets"],
  ["公开研究", "Public research"],
]
function unit(v: Float32Array) {
  const norm = Math.hypot(...v)
  return norm < 1e-6 ? new Float32Array(v.length) : v.map((n) => n / norm)
}
function residual(v: Float32Array, axis: Float32Array) {
  const scale = cosine(v, axis)
  return unit(v.map((n, i) => n - scale * axis[i]!))
}
async function calibrate(embed: Vectorize) {
  const vectors = await embed(background.flatMap((pair) => pair.map((value) => "query: " + value)))
  const mean = (offset: number) =>
    vectors.reduce<Float32Array>((out, v, index) => {
      if (index % 2 === offset)
        for (let i = 0; i < out.length; i++) out[i] = out[i]! + v[i]! / background.length
      return out
    }, new Float32Array(vectors[0]!.length))
  const zh = mean(0),
    en = mean(1)
  const language = unit(zh.map((n, i) => n - en[i]!))
  const common = residual(
    zh.map((n, i) => n + en[i]!),
    language,
  )
  return (v: Float32Array) => residual(residual(v, language), common)
}

export function createAssistant(embed?: Vectorize) {
  const examples = (Object.keys(prompts) as Kind[]).flatMap((kind) =>
    prompts[kind].map((text) => ({ kind, text })),
  )
  let anchors: Promise<Float32Array[]> | undefined
  let normalize: ReturnType<typeof calibrate> | undefined
  async function plan(input: string) {
    const parsed = parseInterest(input)
    let kind: Kind = parsed.hint ?? "topic"
    let mode: "local" | "rules" = "rules"
    let uncertain = !parsed.hint
    if (embed) {
      try {
        anchors ??= embed(examples.map((row) => "query: " + row.text))
        const vectors = await anchors
        const [subject] = await embed(["query: " + parsed.name])
        const best = Object.keys(prompts)
          .map((key) => {
            const kind = key as Kind
            const scores = examples
              .flatMap((row, i) => (row.kind === kind ? [cosine(vectors[i]!, subject!)] : []))
              .sort((a, b) => b - a)
            return { kind, score: 0.7 * scores[0]! + 0.3 * scores[1]! }
          })
          .sort((a, b) => b.score - a.score)
        kind = parsed.hint ?? best[0]!.kind
        uncertain = !parsed.hint && best[0]!.score - best[1]!.score < 0.012
        mode = "local"
      } catch {
        /* Absence of a working model never prevents a manual search. */
      }
    }
    const { name } = parsed
    const specific =
      !parsed.url &&
      !/^https:\/\//i.test(input) &&
      /(?:[，,；;]|在.{1,48}上|对.{1,48}的|(?:的|最新|近期|最近).{0,36}(?:动态|消息|新闻|观点|发言|文章|演讲|论文|博客|言论|进展|发布|变化|更新|价格|趋势|热点|版本|研究|访谈|活动|事件|看法|blog))/iu.test(
        input,
      )
    const objective = specific ? input : defaultObjective(name, kind)
    return { name, kind, mode, uncertain, objective, specific, url: parsed.url }
  }
  async function rank(
    term: string,
    context: string,
    items: { title: string; text: string; alias?: string }[],
  ) {
    const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s@]/g, "")
    const needle = norm(term)
    let scores: number[] = []
    if (embed && items.length) {
      try {
        normalize ??= calibrate(embed)
        const project = await normalize
        const inputs = ["query: " + term + " " + context]
        const pairs = items.map((item) => {
          const headline = inputs.push("query: " + item.title) - 1
          const passage =
            item.text && item.text !== item.title
              ? inputs.push("passage: " + item.title + " " + item.text.slice(0, 150)) - 1
              : headline
          return { headline, passage }
        })
        const vectors = (await embed(inputs)).map(project)
        scores = pairs.map(
          ({ headline, passage }) =>
            0.55 * cosine(vectors[0]!, vectors[headline]!) + 0.45 * cosine(vectors[0]!, vectors[passage]!),
        )
      } catch {
        /* Original order remains available if inference fails. */
      }
    }
    const ranked = items
      .map((item, index) => {
        const title = norm(item.title)
        const match =
          needle && title === needle
            ? "同名"
            : needle && item.alias && norm(item.alias) === needle
              ? "别名匹配"
              : needle && title.includes(needle)
                ? "标题匹配"
                : needle && norm(item.text).includes(needle)
                  ? "正文提及"
                  : null
        const weight =
          match === "同名" || match === "别名匹配"
            ? 0.22
            : match === "标题匹配"
              ? 0.08
              : match === "正文提及"
                ? 0.025
                : 0
        return { index, match, score: (scores[index] ?? 0) + weight }
      })
      .sort((a, b) => b.score - a.score || a.index - b.index)
    return { semantic: scores.length > 0, order: ranked.map(({ index, match }) => ({ index, match })) }
  }
  return { plan, rank }
}
