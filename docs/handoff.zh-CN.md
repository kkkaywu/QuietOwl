# QuietOwl 开发交接

下一步是评审「研究」作为一级业务对象的交互。当前 Web 已支持统一对话、模型设置、人物公开资料调研。侧栏中的独立课题、课题证据库和课题笔记仍处于原型阶段。

## 在新主机启动

准备 Git、Node.js 24+ 和 npm。使用 Python CLI 或运行项目校验还需要 Python 3.9+ 和 SQLite。已有干净的 main 工作副本可先执行 `git pull --ff-only`，跳过克隆步骤。

```sh
git clone https://github.com/kkkaywu/QuietOwl.git
cd QuietOwl
npm ci --ignore-scripts
npm run check
npm start
```

访问 [本地 Web](http://127.0.0.1:4317)。在「我的空间 → AI 对话 → 模型设置」重新配置供应商。保存操作不验证账号。需要验证模型时，先用虚构材料限定范围，再确认发送许可和可能产生的费用。

Git 只迁移代码、文档和原型。新主机默认使用新的本地数据库。原有关注、简报、对话、模型文件和登录状态不会随仓库迁移。要保留历史，请保留旧主机数据，按原存储类型单独备份和恢复，并核对历史后再清理旧机。不要提交 `.quietowl/`、数据库、环境文件或助手凭据。服务端的 `.quietowl/chat-models.json` 含明文密钥。外部助手登录和本地模型端口见 [AI 对话说明](../README.zh-CN.md#用-ai-对话核对简报)。

## 对照两版原型

克隆后用浏览器直接打开下列 HTML。两版使用演示数据，刷新后修改可能丢失。图标可能需要联网加载。请勿输入真实密钥。

1. [统一 Chat 与供应商设置](prototypes/quietowl-workspace.html) 用于回顾对话入口、范围、助手与模型切换。实际行为以当前 Web 为准。
2. [研究工作台](prototypes/quietowl-research.html) 是下一轮评审重点。保留现有单侧栏、简报卡片、详情与配色。对话放在具体课题内，避免常驻聊天栏占用阅读空间。

| 从哪里开始 | 尝试的操作 | 要确认的结果 |
| --- | --- | --- |
| 研究 | 打开课题，切换概览、证据、研究对话，追问并存为笔记 | 能回看来源，笔记与阶段结论分开 |
| 林知夏 | 深入研究，编辑问题，勾选近期动态，创建并打开研究 | 关联人物，只带入选中的材料 |
| 情报简报 | 打开动态，深入研究，新建或加入已有研究 | 保留来源版本，重复加入不增加证据，新证据提示复核旧结论 |

## 从代码接手

| 已有能力 | 入口 |
| --- | --- |
| 对话、范围、引用和设置 | [Chat.tsx](../apps/web/src/Chat.tsx)、[chat.css](../apps/web/src/chat.css)、[HTTP 路由](../apps/server/src/http.ts) |
| 默认 Pi 和模型供应商 | [pi.ts](../apps/server/src/pi.ts)、[model-settings.ts](../apps/server/src/model-settings.ts) |
| 可选 Codex / Claude ACP、只读 MCP 与对话记录 | [服务端对话](../apps/server/src/chat.ts)、[数据读取](../apps/server/src/chat-data.ts)、[应用层](../packages/application/src/chat.ts) |
| 人物画像中的公开资料自动调研 | [Research.tsx](../apps/web/src/Research.tsx)、[调研控制](../packages/application/src/research/control.ts)、[后台任务](../packages/application/src/research/worker.ts) |

人物调研按公开姓名和线索检索资料，独立课题则围绕用户的问题组织多个人物和多条动态。开发前先明确二者如何关联，避免直接复用人物调研任务的生命周期。

## 建议的开发顺序，待评审

1. **P0** 确认课题、对象、证据版本和笔记的关系及访问边界。先实现列表、详情、从人物创建、从动态创建或追加。验证刷新后可恢复、版本可追溯、重复追加幂等。
2. **P1** 复用 Pi、统一对话和只读 MCP。限制读取范围，空课题不能意外扩大到全部简报。支持引用回查、手动保存笔记、暂停跟踪与复核提示。新增材料不得自动改写已确认的结论。
3. 评审时决定是否保留全局对话入口、跟踪触发条件和阶段结论的确认方式。先确认这些选择，再调整 Web 导航或数据库。

## 回归检查

从仓库根目录执行。浏览器测试使用独立服务和虚构数据，首次运行需要可用的 Chrome 或 Playwright Chromium。

```sh
npm run check
npm test
npm run build
npm run test:ui -- chat.spec.ts
python3 -B plugins/pstack/scripts/verify_quietowl.py
```

继续开发前阅读 [AGENTS.md](../AGENTS.md) 和 [贡献指南](../CONTRIBUTING.md)。用 [对话测试](../tests/browser/chat.spec.ts) 检查现有行为，给课题流程补充独立用例。原型交互不能替代真实存储、权限和模型调用测试。
