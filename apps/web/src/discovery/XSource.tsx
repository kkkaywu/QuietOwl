import { useState } from "react"
import { ArrowUpRight, Rss, AtSign } from "lucide-react"
import {
  xHandle,
  xProfileUrl,
  querySchema,
  rssHubXUrl,
  defaultRssHub,
  type Query,
} from "@quietowl/observation"
import type { SearchRow } from "./Discover.tsx"
import type { Lead } from "./Overview.tsx"

export function XMatches({
  directory,
  active,
  leads,
  choose,
  retry,
}: {
  directory?: SearchRow
  active?: string
  leads: Lead[]
  choose: (query: Query) => void
  retry: () => void
}) {
  if (directory?.loading)
    return (
      <div role="status" className="xIdentity">
        正在从 Wikidata 查找候选账号…
      </div>
    )
  if (directory?.result?.status === "error")
    return (
      <div className="xIdentity">
        <p role="alert">Wikidata 查询失败，{directory.result.error}</p>
        <button className="link" onClick={retry}>
          重新查找资料
        </button>
      </div>
    )
  if (!leads.length)
    return (
      <p className="xIdentity">
        公开资料里没有找到 X 用户名。可以换个名字再试，也可以在 X 上搜索本人，复制主页链接到下方。
      </p>
    )
  return (
    <section className="xMatches" aria-label="候选 X 账号">
      <h4>Wikidata 中的候选账号 · {leads.length}</h4>
      <p>可能存在同名或过期记录。请打开主页核对，再选择希望关联的账号。</p>
      {leads.map((lead) => (
        <article key={lead.query.target}>
          <div>
            <a
              className="xLink"
              href={xProfileUrl(lead.query.target)}
              target="_blank"
              rel="noopener noreferrer"
            >
              @{lead.query.target}
              <ArrowUpRight />
            </a>
            <p>
              {lead.title} {lead.text && "· " + lead.text}
            </p>
            <a className="xLink" href={lead.url} target="_blank" rel="noopener noreferrer">
              查看资料出处
              <ArrowUpRight />
            </a>
          </div>
          <button
            className="secondary"
            onClick={() => choose(lead.query)}
            aria-label={"选择账号 @" + lead.query.target}
            disabled={active === lead.query.target}
          >
            {active === lead.query.target ? "当前账号" : "选择账号"}
          </button>
        </article>
      ))}
    </section>
  )
}

export function Pricing() {
  return (
    <a
      className="xLink"
      href="https://docs.x.com/x-api/getting-started/pricing"
      target="_blank"
      rel="noopener noreferrer"
    >
      查看 X API 费用
      <ArrowUpRight />
    </a>
  )
}

export function XSource({
  row,
  available,
  rssHubBase = defaultRssHub,
  hubRow,
  go,
  preview,
  profiles,
  onProfile,
}: {
  row?: SearchRow
  available: boolean
  rssHubBase?: string
  hubRow?: SearchRow
  go: (q: Query, retry?: boolean) => void
  preview: (handle: string) => void
  profiles: string[]
  onProfile: (handle: string, checked: boolean) => void
}) {
  const [input, setInput] = useState("")
  const [url, setUrl] = useState("")
  const [error, fail] = useState("")
  const handle = row?.query.target
  const chosen = !!row && (row.watch || row.indices.length > 0)
  const result = row?.result
  const loaded = result?.status === "ok"
  const hub = row?.query.provider === "rsshub"
  const lookup = (
    <form
      className="retryLine"
      onSubmit={(e) => {
        e.preventDefault()
        const target = xHandle(input)
        if (!target) return
        go({ provider: "x", target })
        setInput("")
      }}
    >
      <input
        maxLength={240}
        placeholder="@用户名 或 https://x.com/用户名"
        aria-label="要核对的 X 账号"
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <button className="secondary" disabled={!xHandle(input)}>
        <AtSign />
        核对账号
      </button>
    </form>
  )
  if (!handle)
    return (
      <div className="xSource">
        {lookup}
        <p className="hint">先输入用户名或粘贴主页链接。核对这一步只在本机解析账号。</p>
      </div>
    )
  return (
    <div className="xSource">
      <div className="xIdentity">
        <div className="line">
          <a className="xLink" target="_blank" rel="noopener noreferrer" href={xProfileUrl(handle)}>
            {loaded && result.accountName && result.accountName + " · "}@{handle}
            <ArrowUpRight />
          </a>
          <label>
            <input
              type="checkbox"
              disabled={chosen}
              checked={profiles.includes(handle)}
              onChange={(e) => onProfile(handle, e.target.checked)}
            />
            保存主页
          </label>
        </div>
        {hub ? (
          <div className="hubResult">
            <strong>
              <Rss />
              {loaded ? "已找到 RSSHub 订阅 · " + result.items.length + " 条帖子" : "RSSHub 订阅"}
            </strong>
            <code>{rssHubXUrl(handle, rssHubBase)}</code>
            {loaded && <p>按用户名跟踪。若对方改名，请重新核对。仅保存主页不会自动收帖。</p>}
            {result?.status === "error" && (
              <details>
                <summary>如何更换 RSSHub 实例</summary>
                <p>
                  在 QuietOwl 项目下的 <code>.quietowl/rsshub.env</code> 中设置{" "}
                  <code>QUIETOWL_RSSHUB_URL</code>，重启服务后重新查找。只填写实例根地址，例如{" "}
                  <code>http://127.0.0.1:1200</code>。此设置也适用于已有的 RSSHub 监控。
                </p>
              </details>
            )}
          </div>
        ) : (
          <>
            <p>
              仅保存主页不会自动收帖。用 RSSHub 预览时，只向 {new URL(rssHubBase).host} 发送 @{handle}。
            </p>
            <button
              type="button"
              className="secondary hubLookup"
              onClick={() => go({ provider: "rsshub", target: handle }, hubRow?.result?.status === "error")}
            >
              <Rss />
              {hubRow?.result?.status === "ok" ? "查看 RSSHub 订阅" : "查找订阅源"}
            </button>
          </>
        )}
      </div>
      {hub && !row.loading && (
        <button className="link hubAlternative" onClick={() => go({ provider: "x", target: handle })}>
          使用已有 RSS 或 X 官方 API
        </button>
      )}
      {!hub && !loaded && (
        <>
          <div className="xApi">
            <h4>通过 X 官方 API 读取帖子</h4>
            {available ? (
              <>
                <p>
                  将通过 X 官方 API 核对账号，读取最多 10
                  条公开帖子和回复，排除纯转发。预览和后续跟踪均按量计费。
                </p>
                <div className="line">
                  <button className="secondary" onClick={() => preview(handle)} disabled={row?.loading}>
                    {result?.status === "error" ? "重新预览" : "预览公开帖子"}（按量计费）
                  </button>
                  <Pricing />
                </div>
              </>
            ) : (
              <>
                <p>尚未配置 X 官方 API。你仍可使用 RSSHub 或已有的公开订阅。</p>
                <details>
                  <summary>如何开启 X API 自动收帖</summary>
                  <ol>
                    <li>
                      在{" "}
                      <a
                        className="xLink"
                        href="https://console.x.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        X 开发者控制台
                        <ArrowUpRight />
                      </a>{" "}
                      创建应用，获取 Bearer Token 并确认可用额度。
                      <Pricing />
                    </li>
                    <li>
                      在运行 QuietOwl 的机器上设置环境变量 <code>QUIETOWL_X_BEARER_TOKEN</code>
                      ，然后重启服务。请勿把密钥填入网页。
                    </li>
                    <li>回到此处预览帖子，勾选持续跟踪，再确认费用和检查间隔。</li>
                  </ol>
                </details>
              </>
            )}
          </div>
          <details className="xAlternative">
            <summary>
              <Rss />
              使用已有的 RSS / Atom 订阅
            </summary>
            <p>
              如果你有权使用该账号的公开订阅源，粘贴其 HTTPS 地址。预览后勾选「持续跟踪这个来源」。不调用 X
              API。
            </p>
            <form
              className="retryLine"
              onSubmit={(e) => {
                e.preventDefault()
                const feed = querySchema.safeParse({ provider: "feed", target: url })
                if (!feed.success) {
                  fail("请填写无凭据的公开 HTTPS 订阅地址。")
                  return
                }
                fail("")
                go(feed.data)
              }}
            >
              <input
                aria-label="已有的公开订阅地址"
                placeholder="https://example.com/feed.xml"
                maxLength={1024}
                value={url}
                onChange={(e) => {
                  fail("")
                  setUrl(e.target.value)
                }}
              />
              <button className="secondary" disabled={!url.trim()}>
                预览订阅
              </button>
            </form>
            {error && <p role="alert">{error}</p>}
          </details>
        </>
      )}
      <details className="xAnother">
        <summary>核对其他 X 账号</summary>
        {lookup}
      </details>
    </div>
  )
}
