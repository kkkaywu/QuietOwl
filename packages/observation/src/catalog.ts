// Discovery and manual reads share this registry. Only keyword readers can run with a name alone.
type ReaderInput = "keyword" | "repository" | "account" | "feed" | "page" | "xAccount"
type Capability = {
  name: string
  input: ReaderInput
  description: string
  placeholder: string
  directory?: boolean
}

export const catalog = {
  news: {
    name: "Google 新闻",
    input: "keyword",
    description: "媒体对人物、机构和行业的报道",
    placeholder: "搜索新闻，例如 人形机器人",
  },
  wikidata: {
    name: "Wikidata",
    input: "keyword",
    description: "核对同名对象、英文名称和资料页",
    placeholder: "输入对象名称",
    directory: true,
  },
  accounts: {
    name: "GitHub 账号",
    input: "keyword",
    description: "查找个人和组织的公开账号",
    placeholder: "显示名称或用户名",
    directory: true,
  },
  github: {
    name: "GitHub 仓库",
    input: "keyword",
    description: "检索相关项目，可以继续查版本",
    placeholder: "搜索公开仓库，例如 local first",
  },
  hn: {
    name: "Hacker News",
    input: "keyword",
    description: "社区讨论和项目发布，英文词通常更有效",
    placeholder: "搜索关键词，例如 PostgreSQL",
  },
  papers: {
    name: "arXiv 论文",
    input: "keyword",
    description: "公开预印本，适合研究者和技术领域",
    placeholder: "作者名或研究方向，建议用英文",
  },
  x: {
    name: "X 账号",
    input: "xAccount",
    description: "用 RSSHub 查找订阅、保存主页，或用 X 官方 API 读取帖子",
    placeholder: "@用户名 或 https://x.com/用户名",
  },
  rsshub: {
    name: "X · RSSHub",
    input: "xAccount",
    description: "从用户名或主页链接生成 X 账号订阅，读取近期公开帖子",
    placeholder: "@用户名 或 https://x.com/用户名",
  },
  activity: {
    name: "GitHub 公开动态",
    input: "account",
    description: "跟踪指定账号的公开活动",
    placeholder: "GitHub 用户名，例如 torvalds",
  },
  releases: {
    name: "GitHub 版本",
    input: "repository",
    description: "跟踪指定仓库的版本发布",
    placeholder: "仓库路径，例如 nodejs/node",
  },
  feed: {
    name: "RSS / Atom",
    input: "feed",
    description: "从博客、播客或机构订阅收集新内容",
    placeholder: "https://example.com/feed.xml",
  },
  page: {
    name: "网页正文",
    input: "page",
    description: "比较网页正文的变化，查找页面声明的订阅源",
    placeholder: "https://example.com/news",
  },
} as const satisfies Record<string, Capability>
export type Provider = keyof typeof catalog
export const providerIds = Object.keys(catalog) as [Provider, ...Provider[]]
export const providers = Object.fromEntries(providerIds.map((id) => [id, catalog[id].name])) as Record<
  Provider,
  string
>
export function isDirectory(id: Provider) {
  return "directory" in catalog[id]
}
export const queryProviders = Object.fromEntries(
  providerIds
    .filter((id) => !isDirectory(id) && catalog[id].input !== "xAccount")
    .map((id) => [id, catalog[id].name]),
)
export const repositoryPattern = /^[\w-]+\/(?!\.\.?$)[\w.-]+$/
export const accountPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/
