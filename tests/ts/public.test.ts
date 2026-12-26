import { test } from "node:test"
import assert from "node:assert/strict"
import { destination, parse, attachDirectoryDetails } from "@quietowl/public"
import { isPublic } from "../../connectors/public/src/transport.ts"

test("public source policy restricts addresses and credentials", () => {
  for (const ip of [
    "127.0.0.1",
    "169.254.169.254",
    "100.64.1.1",
    "10.2.3.4",
    "192.168.0.2",
    "::1",
    "fe80::2",
    "::ffff:127.0.0.1",
    "fd00::22",
    "0.0.0.0",
  ])
    assert.equal(isPublic(ip), false, ip)
  assert.equal(isPublic("8.8.4.4"), true)
  for (const target of ["http://site.example", "https://x:y@site.example/a", "https://site.example:444/a"])
    assert.throws(() => destination({ provider: "feed", target }))
  assert.equal(destination({ provider: "github", target: "a & b" }).searchParams.get("q"), "a & b")
  assert.equal(destination({ provider: "hn", target: "foo" }).searchParams.get("tags"), "story")
})
test("feeds keep their own item identifiers, sanitize excerpts and drop unsupported links", () => {
  const spec = { provider: "feed" as const, target: "https://publisher.example/feed.xml" }
  const feed = parse(
    spec,
    '<feed><title>Lab</title><entry><id>abc</id><title>News</title><link href="/story"/><summary>&lt;i&gt;Text&lt;/i&gt;</summary></entry></feed>',
  )
  assert.equal(feed.items[0]?.key, "abc")
  assert.equal(feed.items[0]?.text, "Text")
  assert.equal(feed.items[0]?.url, "https://publisher.example/story")
  const rss = parse(
    spec,
    "<rss><channel><title>Blog</title><item><title>Title</title><link>javascript:test</link></item></channel></rss>",
  )
  assert.equal(rss.items[0]?.url, "")
  assert.throws(() => parse(spec, "<!DOCTYPE foo><feed></feed>"))
  assert.throws(() => parse(spec, "<html>oops</html>"))
  const page = parse(
    { ...spec, provider: "page" },
    "<title>Change</title><nav>Menu</nav><main>Body<script>no()</script></main>",
  )
  assert.equal(page.items[0]?.text, "Body")
})
test("GitHub and HN use independent stable keys", () => {
  const spec = { target: "org/repo" }
  assert.equal(
    parse(
      { ...spec, provider: "releases" },
      JSON.stringify([{ id: 7, tag_name: "v1", html_url: "https://site.example" }]),
    ).items[0]?.title,
    "v1",
  )
  assert.equal(
    parse(
      { ...spec, provider: "github" },
      JSON.stringify({ items: [{ id: 10, full_name: "a/b", html_url: "https://site.example" }] }),
    ).items[0]?.key,
    "10",
  )
  assert.equal(
    parse({ ...spec, provider: "hn" }, JSON.stringify({ hits: [{ objectID: "88", title: "A" }] })).items[0]
      ?.url,
    "https://news.ycombinator.com/item?id=88",
  )
})

test("directory entries and websites yield candidate links without fetching or assuming identity", () => {
  const account = parse(
    { provider: "accounts", target: "demo" },
    JSON.stringify({
      items: [{ id: 7, login: "demo", type: "Organization", html_url: "https://github.com/demo" }],
    }),
  ).items[0]!
  assert.equal(account.text, "组织账号")
  assert.deepEqual(account.related, [{ provider: "activity", target: "demo" }])
  assert.throws(() => destination({ provider: "activity", target: "demo/other" }))
  assert.throws(() => destination({ provider: "releases", target: "demo/.." }))
  const event = parse(
    account.related![0]!,
    JSON.stringify([{ id: "1", type: "PushEvent", repo: { name: "demo/tool" }, actor: { login: "demo" } }]),
  ).items[0]!
  assert.match(event.title, /推送了代码/)
  assert.deepEqual(event.related, [{ provider: "releases", target: "demo/tool" }])
  const repo = parse(
    { provider: "github", target: "demo" },
    JSON.stringify({
      items: [
        {
          id: 5,
          full_name: "demo/tool",
          html_url: "https://github.com/demo/tool",
          homepage: "https://example.org/",
        },
      ],
    }),
  ).items[0]!
  assert.deepEqual(repo.related, [
    { provider: "releases", target: "demo/tool" },
    { provider: "page", target: "https://example.org/" },
  ])
  const page = parse(
    repo.related![1]!,
    '<link rel="alternate" type="application/atom+xml" href="/atom.xml"><link rel="alternate" type="application/rss+xml" href="https://example.org/rss?api_key=bad"><main>demo</main>',
  )
  assert.deepEqual(page.items[0]?.related, [{ provider: "feed", target: "https://example.org/atom.xml" }])
  const directory = parse(
    { provider: "wikidata", target: "演示" },
    JSON.stringify({ search: [{ id: "Q123", label: "演示", description: "示例" }] }),
  )
  const claim = (value: string, rank = "normal") => ({
    rank,
    mainsnak: { snaktype: "value", datavalue: { value } },
  })
  attachDirectoryDetails(
    directory.items,
    JSON.stringify({
      entities: {
        Q123: {
          labels: { en: { value: "Example" } },
          claims: {
            P856: [
              claim("https://old.example.org/", "deprecated"),
              { ...claim("https://past.example.org/"), qualifiers: { P582: [] } },
              claim("https://example.org/"),
            ],
            P1019: [claim("https://example.org/?token=secret"), claim("https://example.org/atom.xml")],
            P2002: [claim("old_name", "deprecated"), claim("not/valid"), claim("Owl_Demo")],
            P2037: [claim("not/valid"), claim("demo")],
          },
        },
      },
    }),
  )
  assert.equal(directory.items[0]?.alias, "Example")
  assert.deepEqual(directory.items[0]?.related, [
    { provider: "page", target: "https://example.org/" },
    { provider: "feed", target: "https://example.org/atom.xml" },
    { provider: "x", target: "owl_demo" },
    { provider: "activity", target: "demo" },
  ])
})

test("news identifies its publisher, arXiv keeps versions together and errors stay visible", () => {
  const news = { provider: "news" as const, target: "机器人" }
  assert.equal(destination(news).searchParams.get("hl"), "zh-CN")
  assert.equal(destination({ ...news, target: "robotics" }).searchParams.get("q"), "robotics")
  const item = parse(
    news,
    "<rss><channel><item><guid>n1</guid><title>报导</title><source>示例周报</source><description>untrusted</description><link>https://example.org/</link></item></channel></rss>",
  ).items[0]!
  assert.equal(item.source, "示例周报")
  assert.equal(item.text, "")
  const query = { provider: "papers" as const, target: "humanoid robot" }
  assert.equal(destination(query).searchParams.get("search_query"), 'all:"humanoid robot"')
  const entry = parse(
    query,
    '<feed><entry><id>http://arxiv.org/abs/1234.5678v2</id><title>Research</title><summary>Result</summary><link href="https://arxiv.org/abs/1234.5678v2" rel="alternate"/></entry></feed>',
  ).items[0]!
  assert.equal(entry.key, "http://arxiv.org/abs/1234.5678")
  assert.equal(entry.text, "Result")
  assert.throws(() => parse(query, "<feed><entry><title>Error</title></entry></feed>"), /arXiv/)
  assert.throws(
    () => parse({ provider: "wikidata", target: "demo" }, JSON.stringify({ error: { code: "overload" } })),
    /Wikidata/,
  )
})
