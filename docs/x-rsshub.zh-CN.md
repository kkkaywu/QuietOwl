# QuietOwl 如何通过公共 RSSHub 读取 X 动态

[English](x-rsshub.md) · [添加 X 账号和配置实例](workspace.zh-CN.md#rsshub-实例与订阅范围) · [应用架构](architecture.zh-CN.md)

点「持续跟踪」后，**QuietOwl 负责定时检查，RSSHub 负责把 X 的近期动态转换成订阅内容**。公共实例是别人运行的 RSSHub 服务，多个读者可以访问同一条订阅地址。你无需在 X 上关注该账号，也无需为这条订阅配置 X 官方 API。

一次成功的检查只说明 QuietOwl 读到了一份可核对的订阅。能看到哪些帖子，取决于 X 当时提供的内容、实例的配置和缓存。

![一次检查的时序图。QuietOwl 向公共实例请求用户时间线。缓存命中时实例直接使用已有结果，否则尝试读取 X 的访客时间线。实例返回 RSS，QuietOwl 核对作者、去重并保存变化。](x-rsshub.svg)

## 一个用户名如何变成订阅

以下示例使用虚构账号 `@Owl_Demo`。输入用户名、主页或单条帖子链接，QuietOwl 都在本机提取 `owl_demo`。分享参数和帖子编号不会跟随查询发送。粘贴 `/with_replies` 页面也只会提取用户名。

| 时机 | QuietOwl 做什么 |
| --- | --- |
| 输入或仅保存主页 | 在本机处理账号信息。仅保存主页不会启动采集。 |
| 点「查找订阅源」 | 本机服务收到预览请求，向界面标明的实例发送 `GET /twitter/user/owl_demo`。仓库默认实例是 `https://rsshub.app`。 |
| 确认添加 | 收录勾选的帖子。勾选「持续跟踪」才会创建监控。监控保存对象、间隔和查询 `{"provider":"rsshub","target":"owl_demo"}`。 |
| 监控到期或点「立即检查」 | 服务端用当前实例再读同一条路由。关闭浏览器后，只要 QuietOwl 服务仍在运行，定时检查就会继续。 |

`twitter` 是 RSSHub 沿用的路由名称。服务器统一配置实例地址，切换实例后已有监控随之切换。QuietOwl 不会在失败后轮询其他公共实例，也不会自动切换到收费的 X 读取器。

这是定时拉取。后台任务在服务启动时和此后每 30 秒检查一次到期列表。账号若设为每 60 分钟检查，正常运行时大约每小时请求一次订阅。点「立即检查」会提前拉取，下一次按这次检查的时间重新排期。RSSHub 的缓存有自己的有效期，QuietOwl 无法要求公共实例在同一时刻刷新。

## RSSHub 到哪里找帖子

以下按 [RSSHub 的用户时间线路由](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/user.ts)说明。源码版本为 [`8a827c67`](https://github.com/DIYgod/RSSHub/commit/8a827c677642229c4e55e056fe7c3f12ce90ad29)，不同实例可以部署其他版本。

1. **查缓存。** 启用[路由缓存](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/middleware/cache.ts)的实例可以复用已有结果。多个读者在短时间内请求同一路由，可能收到相同的帖子。缓存有效期由实例配置。
2. **取访客可见的内容。** 需要重新生成结果时，[访客读取器](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/api/logged-out-api/api.ts)先尝试从公开主页提取页面携带的时间线数据。页面缺少时间线时，它还可以请求 X 提供给未登录访客的 GraphQL 数据。部分中间结果也有缓存。
3. **按实例能力处理缺失数据。** 访客读取失败或帖子列表为空时，[有相应配置的实例](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/api/index.ts)可以尝试自己的其他读取方式。只看订阅内容，通常无法判断公共实例实际走了哪条路径。
4. **生成订阅。** 实例把账号资料和帖子整理成频道与条目，通过[输出模板](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/middleware/template.tsx)生成 RSS 等格式。QuietOwl 读取 RSS 或 Atom XML，不逐条打开 X 原文。

访客通常只能看到最近几条原帖。[访客接口的说明](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/api/logged-out-api/guest.ts)提到约 5 条，置顶帖是否出现取决于读取路径。QuietOwl 每次最多解析前 12 个条目。如果上游只给 5 条，解析上限再高也读不到第 6 条。缩短间隔无法补回来源未提供的回复。发帖太快时，较早的帖子还可能在两次检查之间移出可见范围。

## 一条帖子如何进入简报

下面是一条简化的 RSS 响应。真实响应还可能有发布时间、媒体、摘要和其他字段。

```xml
<rss version="2.0">
	<channel>
		<title>Twitter @夜间观测</title>
		<link>https://x.com/owl_demo</link>
		<item>
			<title>夜间观测 105</title>
			<link>https://x.com/owl_demo/status/105</link>
			<description>新增一处观测点。</description>
		</item>
	</channel>
</rss>
```

| RSS 字段 | QuietOwl 如何使用 |
| --- | --- |
| `channel/link` 和 `channel/title` | 用主页链接核对账号。从符合格式的标题提取预览显示名 `accountName`。 |
| `item/link` | 得到规范化的原帖地址 `url` 和字符串标识 `key = "105"`。不依赖实例自定的 `guid`。 |
| `item/title`、`content:encoded`、`description` | 保留标题。优先取正文，缺少正文时使用摘要。预览只显示短摘录。 |
| `item/pubDate` | 保存为 `published`。本例未提供，值为 `null`。另由本机记录读取时间 `observedAt`。 |

- **核对身份。** QuietOwl 检查频道的主页链接和每条帖子的作者路径。指向其他作者的有效帖子会被过滤。主页不符、缺少可核对的帖子或帖子 ID 重复时，本次读取失败。显示名只用于展示，用户名易主仍需重新核对。
- **识别同一条帖子。** 上面的原文链接给出帖子 ID `105`。同一观察对象下，QuietOwl 按来源类型和帖子 ID 查找既有动态。多个目标可以共用一份动态，各自判断相关性。通过另一种来源接入的同一内容仍可能形成独立记录。
- **比较内容。** QuietOwl 清理标记后，根据标题、正文和摘要计算内容指纹。相同内容再次出现不会产生新版本。相同 ID 的内容变了，系统保留原版本并记录修订。仅发布时间变化不会产生修订。订阅里少了一条帖子也不能证明作者已删除它。
- **保留选择。** 初次预览最多在服务端内存停留 30 分钟。确认监控时，未勾选的旧帖只留下标识摘要和内容指纹。只要内容不变，它们再次出现也会被跳过。

## 为什么读到 5 条，简报却没有变化

假设每小时检查一次。首轮 5 条里，读者选了 4 条，跳过最早的 `101`。下面用同一账号的连续几次检查说明差别。数字为示例，失败时的横线表示没有可用的读取结果。

| 时间 | 本轮看到什么 | 读取 | 新增或修订 | 已收录动态总数 |
| --- | --- | ---: | ---: | ---: |
| 09:00 | 首次预览并确认，选中 `102` 到 `105` | 5 | — | 4 |
| 10:00 | 缓存仍是原来的 5 条，其中 1 条已跳过 | 5 | 0 | 4 |
| 11:00 | 作者只发了回复 `106`，访客时间线没带回它 | 5 | 0 | 4 |
| 12:00 | 新原帖 `107` 出现，`101` 移出窗口 | 5 | 1 | 5 |
| 13:00 | `105` 的正文从「一处」改为「两处」 | 5 | 1 | 5 |
| 14:00 | 实例返回 HTTP 503 | — | — | 5 |

此时「上次检查」是 14:00，「最近自动收录或修订」仍是 13:00。发布时间来自帖子，收录时间来自本机。频道的 `lastBuildDate` 表示订阅的构建时间，无法证明作者刚刚发了帖子。

「读取」统计核对通过、尚未排除初次跳过项的帖子。「新增或修订」只统计本次监控给该对象写入新版本的动态。读取失败保留上次成功的进度。原始 XML 条目数、读取数、变化数和当前筛选下的简报数可以各不相同。

监控每轮重新读取近期列表。数据库用 `qo_watch` 记录计划与上次成功的采集编号，`qo_capture` 保存每轮读取结果或错误，`qo_event` 和 `qo_revision` 保存动态及其版本。上次成功的采集编号只在本机使用，无法让 RSSHub 从断点补齐漏帖。

## 谁能看到什么，费用由谁产生

| 位置 | 可见信息与权限 |
| --- | --- |
| 公共 RSSHub 实例 | 能看到请求的账号、访问时间和请求出口 IP。QuietOwl 不把关注目标、个人笔记、X 登录信息或官方 API 令牌附在订阅请求里。 |
| RSSHub 实例访问控制 | 自建实例可要求访问码。`QUIETOWL_RSSHUB_ACCESS_KEY` 用来访问该实例，不会赋予它读取 X 回复的权限。 |
| 实例读取 X | [回复选项](https://github.com/DIYgod/RSSHub/blob/8a827c677642229c4e55e056fe7c3f12ce90ad29/lib/routes/twitter/namespace.ts)默认关闭。显式请求回复需要实例具备相应授权。QuietOwl 当前的 RSSHub 读取器只请求普通用户时间线。换成自建实例本身不会打开回复。 |
| QuietOwl 直接读取 X | 这是单独的 `provider: "x"`。需要配置服务端令牌并确认付费读取。[X 官方 API 按使用量计费](https://docs.x.com/x-api/getting-started/pricing)。 |

使用免费公共实例时，这条 RSSHub 监控不会消耗你的 X API 额度。运营者可以限流、关闭路由或另行收费。自托管产生的运行费用由部署者承担。「在 X 查看回复」只打开 X 的网页，不会把回复写入简报。

## 对应实现

- [用户名和路由](../packages/observation/src/x.ts)、[实例配置](../apps/server/src/rsshub-config.ts)和[固定实例请求](../connectors/public/src/rsshub.ts)
- [XML 解析与读取器分流](../connectors/public/src/index.ts)、[预览和确认](../packages/application/src/discovery.ts)、[内嵌任务调度](../apps/server/src/main.ts)
- [监控和收录](../packages/application/src/collect.ts)、[内容指纹](../packages/knowledge/src/evidence.ts)、[监控统计](../packages/knowledge/src/watches.ts)
- [RSSHub 离线测试](../tests/ts/rsshub.test.ts)与[浏览器监控测试](../tests/browser/rooms.spec.ts)
