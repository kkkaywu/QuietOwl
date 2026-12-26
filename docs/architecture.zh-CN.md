# QuietOwl 架构

[快速开始](../README.zh-CN.md) · [English](architecture.md)

QuietOwl 是一个 Monorepo。个人情报应用采用 TypeScript 模块化单体，Node.js 进程同时运行本机 HTTP 服务和内嵌 Worker。独立的 Python 工具保留原有采集、SQLite 存档和离线回放能力。日常运行应用无需启动 Python。

## 本地应用

[npm 工作区](../package.json)按职责组织。浏览器通过本机 API 读取和修改当前空间，服务端校验每条命令，数据库只在服务端打开。

```text
apps/web ── HTTP ──► apps/server (HTTP + Worker)
                          ├──► 本机 ONNX 推理（可选）
                          ├──► connectors/public ──► packages/observation
                          └──► packages/application
                                 ├──► packages/observation
                                 ├──► packages/ontology
                                 ├──► packages/knowledge ──► PostgreSQL
                                 ├──► packages/intelligence
                                 └──► packages/attention ──► packages/intelligence
```

| 组件 | 职责 |
| --- | --- |
| [web](../apps/web) | React、Vite、Tailwind、shadcn/ui Base Rhea、Base UI 和 Lucide 组成中文工作区。组件在本项目内维护。 |
| [server](../apps/server) 和 [application](../packages/application) | 前者组装 HTTP、Worker 和读取器。后者协调查询、监控、收录、反馈与演示空间。 |
| [observation](../packages/observation) 和 [public](../connectors/public) | 定义查询、观测、采集结果与监控。公开来源读取器接收同一个查询，独立于个人目标。 |
| [ontology](../packages/ontology) | 定义对象、目标、关系、问题与判断的类型和约束。实体身份由空间和 ID 决定，同名对象可共存。 |
| [knowledge](../packages/knowledge) | 用关系表和 JSONB 保留渠道、轨迹、证据版本、标注、反馈及检查进度。PGlite 和外部 PostgreSQL 使用同一份 [SQL](../packages/knowledge/src/schema.sql)。 |
| [intelligence](../packages/intelligence) 和 [attention](../packages/attention) | 前者判断某条证据对指定关系的适用范围和可能后果。后者结合工时、时限、证据强度和已处理状态决定展示位置。 |

### 个人对话

[对话服务](../apps/server/src/chat.ts)管理 SQL 历史，通过 NDJSON 推送增量。每轮创建独立的[内置 Pi 助手](../apps/server/src/pi.ts)，通过进程内 MCP 连接调用[只读工具](../apps/server/src/chat-data.ts)。外部 ACP 助手经私有套接字使用同一组工具。服务端先确定本轮授权范围，再执行查询。只有工具返回的事件版本才能生成可点击的引用。

[模型配置](../apps/server/src/model-settings.ts)由服务端管理。浏览器发送用户授权对应的配置版本。配置过期或模型变化会阻止历史重放。每轮 Pi 对话最多请求模型八次、调用工具十六次，三分钟后超时。停止时同时取消助手和供应商请求，忽略迟到的更新并记录停止状态。对话费用独立于后台调研额度。

### 观察空间与数据空间

「我的空间」和「示例空间」决定读取哪组数据。个人侧栏的「我的关注」来自启用目标中角色为 `follows` 的关系，按对象 ID 去重。点对象只看与该对象关联的动态，继续按原目标保留独立判断和反馈。单独打开目标可以查看多个对象。示例空间沿用目标视角。标签交互借鉴 [Codex 按项目组织独立会话](https://openai.com/index/introducing-the-codex-app/) 的方式。

[阅读状态](../apps/web/src/reading.ts)按列表类型及对象或目标 ID 在当前页面内保存。对象标签和目标标签使用不同的键。切换时从最新数据恢复筛选、选中项和滚动位置。关闭标签只释放临时状态，监控由服务端独立调度。站点不会把搜索词和预览写入浏览器的长期偏好。

[时间线](../apps/web/src/Timeline.tsx)参考了 [AIHOT 的日期分组和摘要布局](https://github.com/KKKKhazix/AIHOT/blob/3a1e048e88151cbbd7e7d8b06d95df5b7f8fe3d3/docs/assets/shots-light.png)。时间取自材料的 `observedAt`。侧栏的「建议先看」沿用关注目标下的优先级和核实状态。两种阅读方式使用同一份简报。

[右栏](../apps/web/src/Inspector.tsx)的标签属于当前阅读空间。对象画像与关注设置分别按类型和对象 ID 定位。消息按事件 ID 定位，归档还区分目标。画像中的本地依据按事件 ID 和修订号回看。消息反馈仍按目标、目标版本和消息版本校验。

[画像资料](../packages/application/src/portrait.ts)是可选的本机阅读辅助。仅个人空间首次请求一页对象历史并指定 `portrait=1` 时，[服务端](../apps/server/src/portrait.ts)才按对象 ID 读取资料，检查对象类型、可选账号归属和出处引用。缺失或无效的资料不影响正常历史。示例空间、后续分页、采集、判断和监控都不使用这些资料。

### 人物调研

[调研任务](../packages/application/src/research/worker.ts)与动态监控共用服务进程，各自有独立的进度和调度。个人空间的有效直接关注是前提。确认关注可以在同一事务里按人物 ID 建立一条任务，提交后才执行外部读取。触发更正核查时只记录时间，检索词来自用户核准的公开姓名和线索。

[公开连接器](../connectors/public/src/research.ts)读取检索线索和原站正文。节目通过订阅地址和单集 GUID 定位。手工资料需要另行开启网址复核，手工归纳不会成为调研证据。[原文核对](../packages/application/src/research/evidence.ts)区分主持人、节目说明和带明确发言标记的原文。资料版本记录正文、定位和归属，画像版本记录有效摘录集合的变化。原文上下文只能从当前人物检索范围内未排除的对应版本读取。

[存储层](../packages/knowledge/src/research.ts)在发起请求前预占每月额度，任务使用十分钟租约。每次外部请求和最终写入前都复核资格与租约。暂停会使旧租约失效，已经发出的请求仍可能完成。调研不创建永久信源，不修改动态游标、目标判断或反馈。详见[调研操作指南](workspace.zh-CN.md#人物自动调研)。


### 从关注意图到可验证的来源

「添加关注」把观察对象、关注目标和实际来源分开处理。一个目标可以关注多个人，同一个人也可以在多个目标下有不同角色。来源是一次观察所使用的渠道。命中搜索结果并不能建立作者或账号归属关系。

1. `POST /api/personal/plan` 在本机解析输入。规则提取名称和明确的类型提示，保留具体意图或拟定目标。[本机推理](../apps/server/src/embeddings.ts)是可选依赖，用多语言向量对照类型样例。[识别与排序](../packages/intelligence/src/discovery.ts)可以退回可编辑的规则建议。输入时不访问外部站点。
2. 前端根据[能力表](../packages/observation/src/catalog.ts)列出平台。按名称查找、按账号或地址读取、仅核对身份的目录使用同一份声明。用户可以逐项关闭查询。读取器接收平台、公开目标和可选的读取进度。Wikidata 的[网站](https://www.wikidata.org/wiki/Property:P856)、[订阅](https://www.wikidata.org/wiki/Property:P1019)、[X 用户名](https://www.wikidata.org/wiki/Property:P2002)、[GitHub 账号](https://www.wikidata.org/wiki/Property:P2037)及页面声明的订阅均为候选。需要点选后才访问。
3. `POST /api/personal/preview` 独立返回每次查询的结果。服务端按名称匹配和可选的语义相似度排序，保留原始索引。为了减少中英文分布差异，排序时从向量中投影掉中英文通用短语的两个背景方向，再分别比较标题和摘要。候选排序不会改变提醒等级。预览最多保留 160 份，每份最多 30 分钟，总序列化大小上限为 32 MiB，超出时提前清理最早的预览。浏览器只得到短摘录和预览 ID。
4. 用户提交 `follow` 后，[应用层](../packages/application/src/discovery.ts)在同一事务里核对预览、同名选择与目标版本，写入对象、绑定、选中材料和监控。任一步失败会回退。已有目标下的原关系保持不变。监控只存储初始跳过项的标识和内容指纹，下一轮忽略未改变的跳过项，有修订时恢复收录。过期预览必须重查，旧选择不会套到新结果上。

### 保存 X 主页和启用跟踪

[公共 RSSHub 数据流](x-rsshub.zh-CN.md)用一次检查说明实例缓存、X 访客访问、XML 解析与本地版本记录之间的关系。

公开主页保存在 `qo_profile`，在同一空间内以平台和用户名定位，关联到已经确认的观察对象。仅保存主页时，平台用户 ID 为空，没有采集任务。按姓名找 X 账号只查询 Wikidata。输入主页或帖子链接时，仅在本机提取规范化的用户名。

同一个 X 主页可通过两个独立的读取器采集。默认的 [RSSHub 读取器](../connectors/public/src/rsshub.ts)保存 `{ provider: "rsshub", target: "xdevelopers" }`，由服务端把用户名映射为固定实例的 `/twitter/user/xdevelopers`。实例和可选的路径访问码不进入查询。预览和定时采集共用同一个读取器，并复用 RSS / Atom 解析、预览确认、去重和修订流程。读取器核对主页，按作者过滤帖子，使用帖子 ID 作为稳定条目标识。缺少可核对的帖子时报告失败。RSSHub 不能保证用户名未易主，也不会写入平台用户 ID 或触发付费回退。

付费预览要求显式设置 `allowPaidXRead`。[X 读取器](../connectors/public/src/x.ts)先[解析用户名](https://docs.x.com/x-api/users/get-user-by-username)，再按平台用户 ID 请求[公开时间线](https://docs.x.com/x-api/users/get-posts)。仅服务端接触凭据。保存所选帖子或定时监控后，主页记录会关联此次核对的 ID。定时监控还要求 `allowPaidXWatch`。已有用户名关联到不同对象或平台 ID 时，整次确认回退。

X 官方 API 监控用 `qo_watch.reader_progress` 保存用户 ID 和最新帖子 ID，均保留十进制字符串。后续读取按原用户 ID 和 `since_id` 请求，避免改名后跟踪到新占用者。单次最多 10 条，不额外翻页。失败、租约过期和写入回退都不会推进读取位置。合并并发读取时同时比较平台、目标和读取位置。

### 从查询到简报

1. 主动查询和监控共用同一个读取器。「查询与监控」里的单次查询会留下采集记录，用户选中后才进入简报，不推进监控。保存监控时，渠道也是一个可关联的对象。监控把该渠道与本次关注的对象连接起来。关于某人的材料需要另行核实署名。
2. Worker 在启动时及之后每 30 秒领取到期任务。每轮最多 10 条，以数据库租约保护并发，网络读取在事务外执行。同轮相同查询共享一次读取，各监控分别记录结果。暂停会撤销租约。读取失败保留上次成功的位置。采集窗口只有首页，不能据此推断某项内容被删除。
3. 同一对象下，平台与稳定条目标识决定材料归属。网页与订阅还区分读取地址。重复读取相同内容不会产生新修订。旧预览晚于新结果收录时不能覆盖新版本。人工更正保留原材料与修订历史。跨对象、跨平台的同一新闻可能仍有多个条目。
4. 每个目标提供一个观察视角。版本和方案采用规范化后的精确匹配。目标未限定范围时可接受所有材料，有限定但证据缺失则待核实。人工关联可以支持、挑战或补充某个要点。材料修订或要点内容变化后，原关联提示复核。
5. 简报合并同一条动态的多个视角，保留每个视角的独立判断。提醒看的是等待代价。工作日期和时间按服务所在系统的本地时区计算，个人空间默认关闭优先提醒。反馈按目标和材料版本存储，保留操作当时的判断。改动目标后重新评估，知晓也只在同一处理阶段生效。

目前采用可检查的规则，未接入自动实体合并、跨平台事件归并、性格推断或自动本体演化。个人空间和示例空间共享数据库，各自保留本空间记录。首版每次加载都计算启用目标的全部影响，适合个人规模。详见[上手指南](workspace.zh-CN.md)。

### 来源修订与多语言阅读

[来源材料](../packages/knowledge/src/evidence.ts)按数据空间及规范化标题、实收正文、来源摘要计算内容指纹。多次采集可共享一份正文。采集时间、发布地址、发布者和对象归属仍由各次记录表达。普通 RSS 和 Atom 最多解析 64 条。内容指纹在截取展示摘录前生成，时间戳变化本身不会更新事实版本。旧记录按可证明的范围升级，无法恢复过去未保存的文字。

[提及匹配](../packages/knowledge/src/mentions.ts)在来源版本入库时运行。仅在活跃目标的其他名称中查找明确命中。候选按原文位置展示，同名需人工确认。收录复用采集记录，决策单独保存。人工证据、目标反馈和阅读语言各自有独立的作用范围。

阅读偏好由数据空间保存，默认跟随浏览器。前端按页面解析一个目标，[本机翻译](../apps/web/src/lib/reading-language.ts)仅在点击后运行。译文不进入事件表和提醒判断。对照[内容处理决策记录](content-processing.zh-CN.md)查看采集、分析、语言和预算的分工及尚未实现的部分。

## Python 工作区和依赖方向

[uv 工作区](../pyproject.toml)管理三个可单独构建的 Python 包。每个包有自己的依赖声明、源码和测试。箭头从使用方指向它依赖的组件。

```text
apps/cli ──────────────► connectors/agent-reach
    │                              │
    └─────► packages/acquisition ◄──┘
                      │
                      ▼
        contracts/capture/v1.schema.json
```

| 组件 | 对外接口与职责 |
| --- | --- |
| [命令行应用](../apps/cli) | 组装连接器、处理用户输入，根据回放记录生成 HTML 报告。 |
| [采集库](../packages/acquisition) | `quietowl.acquisition` 负责读取规划、响应存档和证据回放。单独安装即可读取 RSS、Atom、静态网页和 JSON 列表。 |
| [Agent Reach 连接器](../connectors/agent-reach) | `quietowl.agent_reach` 校验已有的 v1 结果，将平台操作映射为不同材料类型。连接器不发起平台请求。 |
| [采集数据契约](../contracts/capture) | JSON Schema 描述单条观测记录。其他应用可以直接读 JSON Lines，无需导入 Python 包或查询 SQLite。 |

自定义读取方式时，给 `run(..., acquire=...)` 传入返回 `Response` 的函数。处理外部格式时，给 `record(..., reader=...)` 和 `parse(..., reader=...)` 传入返回 `Batch` 的解析函数。两条路径共用校验、版本比较和回放逻辑。CLI 负责选择和组装连接器。

根目录的 `quietowl/` 让刚克隆的项目可以直接运行。开发时，工作区以可编辑方式安装各个包。根包 `QuietOwl` 只声明对 `quietowl-cli` 的依赖。每个 Python 文件和命令入口只归一个成员所有。[离线安装](../CONTRIBUTING.md#offline-installation-and-upgrades)使用四个 wheel。

## 信源是对象在一次观测中的角色

一位研究者在机构博客发表文章。关注研究者时，这个博客是信源。关注博客自身的栏目变化时，它又是观察对象。同一篇文章还可能与某个产品或行业有关。这些关系变化时，读取网址的方式可以保持不变。

上层观测规则可以给每个读取需求分配独立标识。采集库合并对同一页面的读取，在 `request_ids` 中保留各个需求的标识。后续分析可以将署名与某个人物关联，引用这次观测作为证据。如果人物识别有误，可以修正关联并重新分析，原始记录保持不变。仅凭网页署名无法确定人物身份。

以下部分描述独立 Python CLI 的回放契约。TypeScript 应用直接调用自己的公开来源读取器，不经由 Agent Reach 导入流程。两套存储目前独立，采集结果格式也不同。

## 从关注需求到采集记录

| 阶段 | 职责 |
| --- | --- |
| [规划](../packages/acquisition/src/quietowl/acquisition/plan.py) | 同一轮中，按类型 `kind`、规范化目标 `target`、范围 `scope` 和语言 `language` 合并请求，保留全部请求标识，取最短采集间隔。 |
| [读取](../packages/acquisition/src/quietowl/acquisition/transport.py) | `run --online` 通过 HTTPS 读取订阅、静态网页和 JSON 列表。另一个入口 `import-reach` 从标准输入接收外部工具已经取得的结果。 |
| [解析](../packages/acquisition/src/quietowl/acquisition/readers/) | 提取来源字段、条目位置和缺失情况。列表条目与正文可以指向同一网址。 |
| [记录](../packages/acquisition/src/quietowl/acquisition/ledger.py) | 每次尝试、留存的原始字节、条目关联和进度变更在同一事务中提交。网络请求在事务外执行。 |
| 回放 | 按指定范围导出 JSON Lines。下游可以对比修订、排查漏项，或提出正文补采请求。 |

每次调用只执行一轮。使用 `--due` 时，间隔从上次尝试开始计算，包括失败的尝试。未到期的任务不会产生观测记录。同一任务复用 `--batch` 时会返回该批次的原结果，包括失败记录。要重新访问来源，请使用新批次。数据库对任务与批次的组合施加唯一约束，防止重复提交。如果请求已发出但尚未提交记录，进程此时意外退出，重试仍可能再次访问来源。

## 读取和解析的边界

采集库按任务合并 HTTP 请求，解析器的选择不影响读取次数。重试时先查询已提交的结果，写入事务内再次检查，避免并发提交产生重复记录。一份原文可以支持多种解析。`reparse(db, scope, seq, reader=...)` 使用已留存的字节、字符集和媒体类型返回一个 `Batch`。遇到 304 时，沿 `base_seq` 找到原响应。重解析不联网，也不新增观测、改写版本或推进检查点。

外部连接器使用 `catalog` 这样的协议名和自定义操作 ID。只有 `feed`、`page`、`json` 走内置 HTTPS 读取。连接器显式提供解析函数，可用 `Batch.source_variant` 指定哪些操作的结果可比。默认情况下，不同操作独立比较。列表始终按原始目标区分。Agent Reach 连接器负责将频道、动作和后端转换为原有比较标识。

## 怎样判断内容变化

数据库保存六类记录。

| 表 | 记录内容 |
| --- | --- |
| `task` | 规范化的操作与范围 |
| `attempt` | 单次观测的批次、时间、请求标识、结果和解析器版本 |
| `payload` | 留存的原始字节，同一范围内按指纹去重 |
| `revision` | 同一可比条目的一组独特解析字段 |
| `sighting` | 将一次观测与具体版本关联，记录原文位置、附加属性和变化类型 |
| `checkpoint` | 最近完整处理的响应及其 HTTP 验证标记 |

只有 **`(scope, locator, facet, language, variant)`** 相同的条目才进行版本比较。定位符 `locator` 优先使用网址，缺失时使用来源内的原生 ID。材料类型 `facet` 区分列表、正文、元数据、字幕和转写。`variant` 将不同来源的列表分开，也区分直接读取的网页与外部工具提取的内容。两个订阅给同一网址起了不同的标题，不能据此判定原文发生了修改。

[具名解析器](../packages/acquisition/README.md#external-readers-and-offline-parsing)把名称和实现版本写进 `provider`。默认按版本区分比较范围。显式提供 `profile`，可以让兼容版本沿用同一条历史，也能让全文和摘要分开比较。整批失败时不写入条目和修订。部分成功时保留可用条目，在 `gaps` 说明缺失原因。

同一页面依次返回 **A → A → B → A** 时，共有四次观测、两个不同版本。变化类型依次为首次出现 `new`、未变 `unchanged`、修订 `changed`、旧版重现 `reappeared`。标题、署名、正文和来源时间参与版本指纹计算，条目位置和本次观测的附加属性不参与。网页脚本发生变化时，原始字节可能不同，解析后的正文仍可复用原版本。

## 读取 `capture/v1`

在刚克隆的仓库根目录运行以下命令。示例全程离线。

```sh
python3 -m quietowl demo --db demo.db
python3 -m quietowl replay --db demo.db --scope demo | python3 examples/changes.py
```

虚构案例中，Example Audio 更正了 Flow v1 的公告，明确 7 月 1 日仅停止新用户开通。第 4 次观测记录了这次更正。随后媒体引用旧版，最后一次访问又超时。两次观测都会保留，厂商的更正稿也仍然可查。

`replay` 输出的每一行都包含格式标识 `format: "capture/v1"`、本库序号 `seq`、任务参数 `spec`、请求标识 `request_ids`、UTC 观测时间 `observed`、结果 `status` 和零到多个条目 `items`。每个条目的 `rev` 标识版本，`first_seq` 指向该版本的首次观测，`ref` 标明条目在响应中的位置。可用 `raw` 按范围和序号提取留存的原始字节。

| 状态 | 含义 | 进度处理 |
| --- | --- | --- |
| `ok` | 已解析本次返回的内容 | 更新 |
| `empty` | 响应有效，本次返回范围内没有条目 | 更新 |
| `not_modified` | HTTP 304 匹配先前响应，`base_seq` 指向该响应 | 保留原基线，刷新验证标记 |
| `partial` | 材料不全，检查 `gaps` 和已取得的条目 | 保留 |
| `error` | 读取或处理失败，检查 `problem` | 保留 |

空结果和访问失败都无法证明来源已删除条目。判断材料是否完整前，请先检查 `coverage`。

- **顺序。** 回放遵循数据库提交顺序。每个下游程序按数据库和范围保存上次处理完的 `seq`，通过 `--after` 从该序号之后继续。序号可能不连续。增量比较需要保留前一版本。
- **时间。** `--until` 包含指定时刻的观测。来源提供的发布时间 `published` 和修改时间 `updated` 均可能缺失。仅凭这两个字段无法确认现实中某项变更何时生效。
- **数据边界。** 仅使用操作人员认可的可信公开来源。`scope` 用于逻辑分组，不提供访问控制。导出文件和报告包含来源材料的副本，应妥善保管。

[补采示例](../examples/backfill.py) 将回放中的列表条目与预先批准的页面清单比对，只对缺少正文的目标提出首次读取建议。程序不会自动访问材料中的链接。

## 相关项目

- AIHOT 的[信源用途](https://github.com/KKKKhazix/AIHOT/blob/d1b852b85114c5ded6ddd472eeba29aeeb84ad56/packages/backend/src/sources/uses.ts)和[采集流程](https://github.com/KKKKhazix/AIHOT/blob/d1b852b85114c5ded6ddd472eeba29aeeb84ad56/packages/backend/src/sources/collect.ts#L425-L541)为共享读取和条件请求提供了设计参考。QuietOwl 独立实现这两项功能，不依赖 AIHOT 的发布流程。
- QuietOwl 接收 [Agent Reach v1 结果](https://github.com/Panniantong/Agent-Reach/blob/39c27da82d407033b2d2fdc1b8aaa8e968281efa/agent_reach/runtime/result.py#L85-L144)。平台登录和[后端选择](https://github.com/Panniantong/Agent-Reach/blob/39c27da82d407033b2d2fdc1b8aaa8e968281efa/agent_reach/runtime/dispatch.py#L230-L274)由外部工具负责。导入发生在外部请求完成后，无法再合并已经发出的调用。
