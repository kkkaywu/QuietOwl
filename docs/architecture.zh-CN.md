# QuietOwl 架构

[快速开始](../README.zh-CN.md) · [English](architecture.md)

QuietOwl 记录每次访问的时间和来源返回的材料。研究问题改变时，可以用已有历史重新分析，无需再次访问来源。当前版本在本机运行，由一个进程写入 SQLite。

## 从关注需求到采集记录

一位研究者可能同时在个人博客和机构网站发声。一份机构公告也可能与公司、产品和整个行业有关。上层应用决定关注哪些来源，向 QuietOwl 提交具体请求。识别人物与组织、归并事件、评估重要性和发送提醒都由上层应用负责。

| 阶段 | 职责 |
| --- | --- |
| [规划](../quietowl/plan.py) | 同一轮中，按类型 `kind`、规范化目标 `target`、范围 `scope` 和语言 `language` 合并请求，保留全部请求标识，取最短采集间隔。 |
| 读取 | `run --online` 通过 HTTPS 读取订阅、静态网页和 JSON 列表。另一个入口 `import-reach` 从标准输入接收外部工具已经取得的结果。 |
| [解析](../quietowl/adapters.py) | 提取来源字段、条目位置和缺失情况。列表条目与正文可以指向同一网址。 |
| [记录](../quietowl/ledger.py) | 每次尝试、留存的原始字节、条目关联和进度变更在同一事务中提交。网络请求在事务外执行。 |
| 回放 | 按指定范围导出 JSON Lines。下游可以对比修订、排查漏项，或提出正文补采请求。 |

每次调用只执行一轮。使用 `--due` 时，间隔从上次尝试开始计算，包括失败的尝试。未到期的任务不会产生观测记录。同一任务复用 `--batch` 时会返回该批次的原结果，包括失败记录。要重新访问来源，请使用新批次。数据库对任务与批次的组合施加唯一约束，防止重复提交。如果请求已发出但尚未提交记录，进程此时意外退出，重试仍可能再次访问来源。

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
