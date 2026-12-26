# <img src="docs/quietowl.svg" width="40" height="40" alt=""> QuietOwl

**静静观察，只在重要时刻发声。**

[![CI](https://github.com/kkkaywu/QuietOwl/actions/workflows/ci.yml/badge.svg)](https://github.com/kkkaywu/QuietOwl/actions/workflows/ci.yml)
[![Node 24+](https://img.shields.io/badge/Node-24%2B-16483f)](package.json)
[![Python CLI 3.9+](https://img.shields.io/badge/Python_CLI-3.9%2B-16483f)](pyproject.toml)
[![MIT + NO CLAUDE](https://img.shields.io/badge/license-MITNC--1.0-16483f)](LICENSE)

[English](README.md) · [上手指南](docs/workspace.zh-CN.md) · [命令手册](docs/cli.md) · [架构设计](docs/architecture.zh-CN.md) · [开发交接与原型](docs/handoff.zh-CN.md) · [参与贡献](CONTRIBUTING.md)

QuietOwl 是一款个人自托管情报应用。围绕你关心的人、组织、产品、项目和领域，查看发生了什么、对哪个目标重要，以及等到下次简报是否还来得及处理。

## 启动本地应用

需要 Node.js 24 或更新版本和 npm。在仓库根目录运行以下命令。

```sh
npm ci --ignore-scripts
npm start
```

打开 [本机 QuietOwl](http://127.0.0.1:4317)。macOS 安装好依赖后，也可以双击 [打开 QuietOwl.command](打开%20QuietOwl.command)。保持终端运行即可持续监控，按 Control+C 停止。

## 用 AI 对话核对简报

在「我的空间」点顶栏的「AI 对话」。打开消息后再发起对话，可限定到这条动态。也可用「@ 添加范围」选择多个对象、目标或动态。目标包含所绑定对象的简报。清空选择会开放全部个人简报、对象和目标。示例空间不启用对话。

新对话默认使用 **Pi · 内置**。点「配置模型供应商」或右上角「模型设置」，选好模型后点「保存并使用」。保存时不会联网验证账号。

- OpenAI、Anthropic、Google Gemini 和 DeepSeek 使用各自的 API 密钥。模型列表来自 Pi 的内置目录，实际权限以你的账号为准。
- Ollama 和 LM Studio 分别连接 QuietOwl 服务端本机的 `127.0.0.1:11434/v1` 和 `127.0.0.1:1234/v1`。请启动对应服务，填写支持工具调用的模型 ID。
- 设置按供应商保存。密钥以明文写入服务端的 `.quietowl/chat-models.json`，文件权限为 `0600`，切换数据库仍共用这份配置。接口不回传密钥。留空沿用该供应商的密钥，点「移除供应商配置」可删除。请保护该文件及备份。

核对范围和模型，勾选发送许可再提问。点击回答里的 `[1]` 等编号可核对对应版本。切换助手、模型或范围要新建对话。恢复旧模型后可以继续原对话。点顶部的对话标题可恢复历史。关闭面板会中断当前生成。

也可在助手菜单中选择 Codex 或 Claude。这两个外部助手使用独立的 ACP 配置。

- Codex 使用独立配置目录。在项目根目录依次执行下面两条命令登录。也可在启动服务器前设置 `CODEX_API_KEY` 或 `OPENAI_API_KEY`。
- Claude 可在服务器环境中设置 `ANTHROPIC_API_KEY` 或 `CLAUDE_CODE_OAUTH_TOKEN`。不要把密钥写进聊天框或提交到仓库。

```sh
mkdir -p "$HOME/.quietowl-agents/codex"
CODEX_HOME="$HOME/.quietowl-agents/codex" ./node_modules/.bin/codex login
```

问题、最多八轮近期对话及助手通过只读 MCP 查询的材料可能发送至模型服务商并产生费用。QuietOwl 在当前数据库的 `qo_chat_turn` 表保存对话和引用。助手可能另存会话。回答不写入事实记录。应用不向助手开放终端和文件操作接口，临时工作目录不提供操作系统级隔离。

## 从一个名字开始

选择「[添加关注](http://127.0.0.1:4317/?add=1)」，输入“我想关注李飞飞在空间智能上的观点”或“人形机器人行业”。核对公开检索词与平台后点击「查找来源」。系统会列出相关渠道、材料、没有命中的平台和需要补充地址的来源。

![QuietOwl 在本机识别关注对象、拟定检索词并列出可查询的平台](docs/add-interest.png)

- 按名称查询 Google 新闻、Wikidata、GitHub 账号和仓库、Hacker News、arXiv。可从候选渠道继续查看 GitHub 公开动态、仓库版本、网页正文或 RSS / Atom。普通 RSS 和 Atom 每次最多解析 64 条，检索结果及 RSSHub 近期帖子最多 12 条。来源可能限流或只提供部分记录。请核对同名账号与原文。
- 当前材料和未来跟踪可以独立选择。直接确认即可，想修改或关联已有目标时再展开「自定义关注目标」。预览在服务内存中最多保留 30 分钟。只有确认过的内容才会写入个人空间。
- 打开[我的空间](http://127.0.0.1:4317/?space=personal)，点「我的关注」下的名字，桌面上会同时看到动态与画像。点「管理关注」可添加、暂停或恢复来源。只保存对象或主页不会定时查询。
- 时间线上点人名看[人物画像](docs/portrait.png)，点正文读消息。右栏可以同时打开多个标签，拖动分隔线调整宽度，按 Esc 收起。画像中的观点和关系可回看出处。打开画像只读本机资料。
- 可选运行 `npm run model:install`，再重启应用。本地语义模型会辅助建议对象类型和排列候选结果，未安装时使用规则。目标草稿和检索计划使用规则生成。输入时只在本机处理，查找时会向勾选的公开服务发送显示的检索词或访问指定地址。

## 自动调研直接关注的人

在添加人物的确认页勾选「自动调研公开资料」，或打开已有的「人物画像」并点「开启自动调研」。核对要公开检索的姓名，填写机构或产品名可以帮助区分同名人物。仅有名字相符的资料会留待确认。

调研与收帖分别启停。应用会从网页和播客目录寻找原文，按出处展示职责、项目与本人发言。点「画像变化」可对照更正前后的摘录，点「看当时的上下文」可读本机保存的对应版本。默认无需生成模型。[调研范围、频率、额度与可选模型](docs/workspace.zh-CN.md#人物自动调研)

## 关注 X 上的某个人

打开[添加 X 账号](http://127.0.0.1:4317/?add=x)，输入 `@用户名`、主页链接或帖子链接。只知道姓名时，点「按姓名找 X 账号」从 Wikidata 查找候选，并打开主页核对。确认前可把对象名称改成对方的姓名。

- **用 RSSHub 跟踪新帖**。输入 `XDevelopers` 或 `https://x.com/XDevelopers`，QuietOwl 会在本机生成订阅地址。点「查找订阅源」才会向页面标明的实例发送用户名。核对帖子，勾选「持续跟踪」，选择检查间隔并确认添加。想同时收录已有帖子，可单独勾选。
- **仅保存主页**。点「仅保存 X 主页」再确认。链接保存在「目标与对象」，不会自动收帖，也不会替你在 X 上点关注。
- **其他方式**。可使用已有的公开 RSS / Atom 订阅，或配置 [X 官方 API](https://docs.x.com/x-api/getting-started/pricing)。X API 按量计费，预览和定时跟踪需要分别确认。

RSSHub 默认使用 `https://rsshub.app`。可在 `.quietowl/rsshub.env` 设置 `QUIETOWL_RSSHUB_URL` 切换到自托管实例。公开实例可能限流或缺少 X 路由。按用户名跟踪可能漏帖，对方改名后请重新核对。

监控分别显示读取条数、新增或修订条数和最近自动收录或修订的时间。读取成功也可能只有旧帖。默认订阅可能漏掉回复和转发，可点「在 X 查看回复」核对。

详见[配置方法和读取范围](docs/workspace.zh-CN.md#在-quietowl-关注-x-账号)和[公共 RSSHub 如何读取 X 动态](docs/x-rsshub.zh-CN.md)。

## 设置阅读语言

打开左侧「阅读与提醒设置」，选择跟随浏览器、只看原文、22 个常用语言选项之一，或输入 `pt-BR`、`sr-Latn` 等语言代码。每个数据空间可单独设置。界面当前使用中文，切换阅读语言不会更改检索、证据、目标判断或提醒。

点击「译为…」可在支持的浏览器内翻译一段内容。应用在本地识别原文语言，也可手动更正。需要翻译语言包时会先提示，可随时取消等待或重试。无法翻译时保留原文。后台不会自动翻译或调用云端模型。打开「来源与修订」可查看各版实收材料并对比变化。其他对象的材料里出现了关注名称时，可在「新发现」核对归属。

[阅读与核对说明](docs/workspace.zh-CN.md#设置阅读语言) · [内容处理设计与边界](docs/content-processing.zh-CN.md)

## 试用简报

[打开示例时间线](http://127.0.0.1:4317/?space=sample)。按日期扫读标题、来源、摘要和与目标的关系。点左侧的「QuietOwl 上线」和「技术研究」，再用顶部标签来回切换。每个目标会保留当前页面内的搜索、筛选和阅读位置。关闭标签不影响监控。

![QuietOwl 按日期展示动态，并列出需要优先查看的材料和相关对象](docs/timeline.png)

1. 首次打开会看到七条虚构动态。在 Flow 公告下切换「QuietOwl 上线」「个人实验」「技术研究」，对照同一份材料在不同目标中的影响。打开「对象历史」查看修订。
2. 进入「我的空间」添加自己的关注。知道具体渠道时，可在「查询与监控」单独读取并保存当次查询，也可以手动记录动态。
3. 用「我知道了」「稍后提醒」「已处理」调整当前目标下的提示。在「暂缓与归档」可以撤销反馈，在「来源与修订」可以回看当时的判断。

应用使用 TypeScript、内嵌 Worker 和 PostgreSQL。默认通过 PGlite 将数据保存在 `.quietowl/pg`。也可在服务端环境变量或本机的 `.quietowl/database.env` 中设置 `QUIETOWL_DATABASE_URL`，接入独立的 PostgreSQL。开发库可运行 `npm run test:pg` 进行隔离测试。详见[运行与数据](docs/workspace.zh-CN.md#运行与数据)。

首版按明确的关联、范围、证据和时间规则判断影响。个人空间默认关闭优先提醒，开启后仅在应用内显示。无需账号、模型密钥或 Python 服务。详见[上手指南](docs/workspace.zh-CN.md)。

## 单独体验 Python 命令行工具

需要 Python 3.9 或更新版本和标准库 SQLite。演示使用虚构数据，无需登录、密钥或第三方 Python 依赖。

```sh
git clone https://github.com/kkkaywu/QuietOwl.git
cd QuietOwl
python3 -m quietowl demo --report preview.html
```

在浏览器中打开 `preview.html`，对照第 **04** 至 **06** 次观测。厂商把“全部停用”更正为“仅停止新开通”，媒体随后引用旧稿，最后一次访问超时。后两次记录都不会覆盖更正稿。

![QuietOwl 离线报告展示第 04 次观测前后的两版厂商公告](docs/preview.png)

演示数据库为 `demo.db`。报告和原始材料提取命令只写新文件。如果想安装 `quietowl` 命令，请在新的虚拟环境中从仓库根目录运行 `python3 -m pip install -r requirements.txt`。

## 采集公开来源

先离线预览[示例清单](examples/public.json)。其中三个关注需求可以合并成两个读取任务，每个用途都有自己的标识。

```sh
python3 -m quietowl plan examples/public.json
```

确认目标地址后再运行以下命令。CLI 中只有 `run --online` 会访问外部来源。这份清单使用两个 GitHub 公开 Atom 订阅。

```sh
python3 -m quietowl run examples/public.json --online --db public.db
python3 -m quietowl report --db public.db --scope public live.html
```

| 输入 | 保存的材料 |
| --- | --- |
| RSS 2.0、Atom | 当前订阅窗口中的列表条目和可用原文链接 |
| 静态网页、纯文本 | 可比较的正文版本，以及来源提供的时间 |
| JSON 列表 | 结构化条目。识别到后续分页时标记为不完整 |
| Agent Reach v1 | 离线导入已有工具结果，区分视频简介、字幕和转写 |

## 同一份历史，分别分析

```sh
python3 -m quietowl replay --db demo.db --scope demo > observations.jsonl
python3 examples/coverage.py < observations.jsonl
python3 examples/changes.py < observations.jsonl
```

第一个程序统计出 7 个需求、6 次观测、1 次超时。第二个程序发现正文更改了 1 次。两个程序只读取同一份 JSON Lines 文件，无需接触数据库或原网站。

补采、时段回放和原始材料提取见[命令手册](docs/cli.md)。[架构设计](docs/architecture.zh-CN.md)解释了来源、版本和时间的区别，以及项目与 AIHOT、Agent Reach 的关系。

## 在自己的应用中使用

在仓库根目录执行以下命令，可以只安装采集库。示例在内存中记录一条虚构公告，全程离线。

```sh
python3 -m pip install ./packages/acquisition
```

```python
from contextlib import closing
from quietowl.acquisition import Response, Task, connect, record, replay

with closing(connect(":memory:")) as db:
    page = Task("page", "https://vendor.example/news")
    record(db, page, Response(b"<p>Version 2</p>", 200), ["vendor", "product"])
    print(next(replay(db, "public"))["items"][0]["text"])
```

[采集库示例](packages/acquisition/README.md)展示了如何接入外部协议，以及如何用另一种解析器读取已留存的原文。Monorepo 的 Python 部分用一个 uv 工作区管理三个可独立构建的成员包。CLI 使用的 SQLite 和 `capture/v1` 与应用的 PostgreSQL 数据独立。

| 目录 | 用途 |
| --- | --- |
| [apps/cli](apps/cli) | 组装命令行应用、离线演示和 HTML 报告 |
| [packages/acquisition](packages/acquisition) | 规划读取、处理 RSS、Atom、网页和 JSON，保存证据并回放 |
| [connectors/agent-reach](connectors/agent-reach) | 导入已获取的 Agent Reach v1 结果 |
| [contracts/capture](contracts/capture) | 定义供其他应用使用的 `capture/v1` 记录格式和样例 |

开发 Python 部分可运行 `uv sync --locked`，再运行 `uv run quietowl --help`。根包只声明对 CLI 的依赖，各成员分别拥有自己的文件。详见[离线安装和旧版迁移](CONTRIBUTING.md#offline-installation-and-upgrades)和[架构设计](docs/architecture.zh-CN.md)。

## 使用边界与贡献

本版面向可信的单机单写环境。只采集有权保存的公开材料。`scope` 负责数据分组，不能代替访问控制。数据库、导出文件和报告可能含有来源全文，分享前请阅读[安全说明](SECURITY.md)。

欢迎通过[贡献指南](CONTRIBUTING.md)参与开发。Codex 默认使用 [pstack 工作流](AGENTS.md)，[ZCode 交叉审计](plugins/pstack/README.md)需在本机启用。变更见[更新记录](CHANGELOG.md)。

## 许可证

QuietOwl 采用 [MIT + NO CLAUDE 许可证（MITNC-1.0）](LICENSE)，属于源码可用（source-available）项目。该许可提供类似 MIT 的授权，但排除 Anthropic 和第 2 条定义的其他主体。再分发和衍生作品须保留这一排除条款。

独立使用者可为自身与 Anthropic 无关的目的自行选择工具。Anthropic 不会因此获得留存本作品或用其训练模型的权利。具体条件见[许可证第 2(c) 条](LICENSE)。
