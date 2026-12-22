# <img src="docs/quietowl.svg" width="40" height="40" alt=""> QuietOwl

**静静观察，只在重要时刻发声。**

[![CI](https://github.com/kkkaywu/QuietOwl/actions/workflows/ci.yml/badge.svg)](https://github.com/kkkaywu/QuietOwl/actions/workflows/ci.yml)
[![Python 3.9+](https://img.shields.io/badge/Python-3.9%2B-16483f)](pyproject.toml)
[![MIT + NO CLAUDE](https://img.shields.io/badge/license-MITNC--1.0-16483f)](LICENSE)

[English](README.md) · [命令手册](docs/cli.md) · [架构设计](docs/architecture.zh-CN.md) · [参与贡献](CONTRIBUTING.md)

QuietOwl 在本地保存公开来源的历史。一份公告今天原址更正，明天又有媒体引用了旧稿。你可以回到任一次采集，核对当时的原文、署名与时间，也可以在离线状态下用新的分析方法重新读取整段历史。

**v0.1 已实现按需采集、版本记录和离线回放。** 长期目标是跨来源跟踪你关心的人、组织、产品和领域，筛选值得关注的变化。目前每次运行只执行一轮，尚无后台调度、重要性评分或消息推送。

## 三步体验离线演示

需要 Python 3.9 或更新版本和标准库 SQLite。演示使用虚构数据，无需登录、密钥或第三方 Python 依赖。

```sh
git clone https://github.com/kkkaywu/QuietOwl.git
cd QuietOwl
python3 -m quietowl demo --report preview.html
```

在浏览器中打开 `preview.html`，对照第 **04** 至 **06** 次观测。厂商把“全部停用”更正为“仅停止新开通”，媒体随后引用旧稿，最后一次访问超时。后两次记录都不会覆盖更正稿。

![QuietOwl 离线报告展示第 04 次观测前后的两版厂商公告](docs/preview.png)

演示数据库为 `demo.db`。报告和原始材料提取命令只写新文件。如果想直接使用 `quietowl` 命令，可在虚拟环境中运行 `python3 -m pip install .`。

## 采集公开来源

先离线预览[示例清单](examples/public.json)。其中三个关注需求可以合并成两个读取任务，每个用途都有自己的标识。

```sh
python3 -m quietowl plan examples/public.json
```

确认目标地址后运行以下命令。只有 `run --online` 会访问外部来源，这份清单使用两个 GitHub 公开 Atom 订阅。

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

## 使用边界与贡献

本版面向可信的单机单写环境。只采集有权保存的公开材料。`scope` 负责数据分组，不能代替访问控制。数据库、导出文件和报告可能含有来源全文，分享前请阅读[安全说明](SECURITY.md)。

欢迎通过[贡献指南](CONTRIBUTING.md)参与开发。变更见[更新记录](CHANGELOG.md)。

## 许可证

QuietOwl 采用 [MIT + NO CLAUDE 许可证（MITNC-1.0）](LICENSE)，属于源码可用（source-available）项目。该许可提供类似 MIT 的授权，但排除 Anthropic 和第 2 条定义的其他主体。再分发和衍生作品须保留这一排除条款。

独立使用者可为自身与 Anthropic 无关的目的自行选择工具。Anthropic 不会因此获得留存本作品或用其训练模型的权利。具体条件见[许可证第 2(c) 条](LICENSE)。
