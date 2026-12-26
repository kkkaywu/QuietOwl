# QuietOwl 中的 pstack

本仓库通过 Codex 的本地插件市场注册 `pstack@quietowl`。插件源码保存在 `plugins/pstack/`。请在受信任的 QuietOwl 工作区使用。首次加载需要等待插件市场刷新。若当前对话仍显示旧的技能目录，请重新打开项目并新建对话。

## 启用和关闭

`.agents/plugins/marketplace.json` 将 QuietOwl 市场指向本目录。打开仓库根目录的 `.codex/config.toml` 即可查看开关。

```toml
[plugins."pstack@quietowl"]
enabled = true
```

将 `true` 改成 `false` 后重新打开项目，可以停用市场插件。根目录的 [AGENTS.md](../../AGENTS.md) 仍然是项目指令。单次任务可以明确要求跳过 pstack 或限定本地处理。关闭 ZCode 外发请使用下文的独立开关。无需运行 `codex plugin add` 或修改个人设置。

Codex 会在 `$CODEX_HOME/plugins/cache/quietowl/pstack/` 下缓存副本。停用后缓存可以保留。请只修改仓库中的源码。移动或更新后，等待市场刷新并在新会话中确认技能只出现一次。[官方说明](https://developers.openai.com/plugins/build/plugins#enable-or-disable-a-plugin-for-a-repo)介绍了项目级启用和缓存机制。

## 查看插件状态

在 Codex CLI 0.179.0 中，直接运行 `codex plugin list` 可能看不到仓库自动发现的市场。在 QuietOwl 根目录或子目录运行下面的命令，可临时指定市场路径。它不会保存用户设置。

```sh
codex -c "marketplaces.quietowl={source_type='local',source='$(git rev-parse --show-toplevel)'}" \
  plugin list --marketplace quietowl --available --json
```

找到 `pluginId` 为 `pstack@quietowl` 的条目。首次刷新前，它可能位于 `available` 列表。刷新后，`installed: true` 表示缓存已就绪，`enabled: true` 表示项目启用了插件。停用后仍可看到已缓存的条目。

## 可以直接试的任务

```text
$pstack:poteto-help 文档治理和回归测试分别该用哪个技能？
$pstack:technical-writing 审查中英文 README 和 docs/cli.md，离线核对 demo 与 replay，列出差异，先不改文件。
$pstack:poteto-mode 追踪 import-reach 重复导入同一批次的行为，用临时数据库证明结论。
$pstack:tdd 为同一批次重试补一个离线回归测试，保留现有的 capture/v1 约定。
```

[主流程](skills/poteto-mode/SKILL.md)和 `$pstack:setup-pstack` 均允许隐式调用。根目录的项目指令要求 Codex 默认走主流程，其余技能按需读取。日常任务可以直接描述需求。此约定由读取项目指令的助手执行，未注册后台任务、Git 钩子或合并检查。

## ZCode 交叉审计

选择规则见[审计协议](docs/harness/review.md)。普通问答、文案、样式和局部修复不外发。核心功能和高影响修复在实现后审一次。重要产品决策、架构、本体、技术选型先独立设计再质询。重大重构在设计前和实现后各审一次。每项任务只由主流程发起，子技能沿用同一个审计编号。

### 在当前仓库启用

新克隆默认关闭外部审计。先确认允许把经过匿名处理的简短描述交给本机已登录的 ZCode。其供应商可能收费或保存会话。下列命令在仓库根目录执行，要求 Python 3.9+ 和 Git。

```sh
mkdir -p .pstack-local
printf '%s\n' on > .pstack-local/zcode.enabled
python3 -B plugins/pstack/scripts/review.py plan architecture
```

- `plan` 只核对授权与 CLI 位置，不联系模型。`ready` 表示可以尝试调用，登录与服务可用性仍须实际运行确认。
- 开关仅接受 Git 忽略且未跟踪的本地文件。将内容改为 `off` 即可关闭。环境变量 `PSTACK_ZCODE=on` 或 `PSTACK_ZCODE=off` 可覆盖该文件。请勿把授权设为仓库共享默认值。
- 默认查找 PATH 上的 `zcode`，也支持 macOS 上安装在应用程序目录的 ZCode.app。可用 `PSTACK_ZCODE_BIN` 指向可信的绝对可执行路径或 `.cjs` 入口。后者需要 Node.js。适配器在临时目录处理应用内脚本与配置的路径差异，不改动应用安装目录。

### 核对一次审计

需要检查结果时运行 `python3 -B plugins/pstack/scripts/review.py status ID`。把 `ID` 换成首轮返回的编号。`pending` 表示还需执行 `followup ID`，`complete` 表示所有预期轮次都返回了正文。两轮使用同一会话和不同轮次。审计完成不代表改动已经通过验证。具体调用方式和失败处理见[审计协议](docs/harness/review.md)。

每轮默认超时 600 秒，可通过 `--timeout` 指定 1 到 1800 秒。命令只接受标准输入中的简报，最多 12,000 字节。运行前移除姓名、凭据、真实订阅、内部路径等内容。不要传整份 diff、代码仓库、会话或日志。常见敏感格式会被拒绝，仍需人工或主助手复核。CLI 接受的参数可能出现在本机进程列表中。

审计回执保存在被 Git 忽略的 `.pstack-local/reviews/`，记录轮次、时间、会话标识、本轮请求标识、输入输出哈希值以及可用的用量信息。每轮都会核对回复中的请求标识，防止把旧回复误当成新结果。回执不保存简报正文、回复正文或原始报错。ZCode 有自己的会话存储和访问权限。回执用于本地核对，无法替代受信任的 CI 证明。

在仓库根目录运行 `python3 -B -m unittest discover -s tests -p 'test_pstack_review.py'` 可用临时目录和模拟 CLI 验证分流、授权和失败行为。测试不访问真实账号或模型。

## 适配范围

- [Codex 适配说明](docs/harness/codex.md)列出验证、评审和授权边界。[实现角色](agents/poteto-agent.md)和[注释审查角色](agents/comment-sicko.md)以任务说明随插件加载。用户授权委派时，主流程把对应说明交给可用的 Codex 代理。项目没有单独注册常驻角色。
- [文档审查](skills/technical-writing/SKILL.md)核对命令、示例、双语说明和记录字段。运行[离线检查](scripts/verify_quietowl.py)时，在仓库根目录执行 `python3 -B plugins/pstack/scripts/verify_quietowl.py`。脚本使用临时数据。
- 基本工作流不增加 QuietOwl 的运行依赖。`watch-pr` 需要 Bun 和本地依赖。在确认安装后，仅在仓库中的脚本目录使用 `PSTACK_INSTALL_DEPS=1`。没有 Bun 时可用 `gh` 查看 PR 状态。`statechart` 需要兼容的 Node、Bun 或 Deno 和对应的 TLC 或 Lean 工具链。跨模型评审和外部服务以当前环境实际能力为准。

## 来源和更新

基于 [cursor/plugins 中的 pstack 0.15.51](https://github.com/cursor/plugins/tree/559923e0c8236ab1ca43d0ccf56a634248053548/pstack)，提交 `559923e0c8236ab1ca43d0ccf56a634248053548`，作者 Lauren Tan，沿用 [MIT 许可](LICENSE)。包含[上游清单](.cursor-plugin/plugin.json)声明的 60 个技能、22 份工作流程、2 个角色和配套资源。[Benny 示例包](automations/benny/README.md)也随附在仓库内，供查阅上游资料。其 3 份指令以 `SKILL.md.example` 存放，避免进入技能扫描。没有创建、注册或启用任何自动化。

[上游说明](README.upstream.md)和 [guide](docs/guide/) 保留供参考，其中的安装命令和其他客户端设置不适用于本项目。更新时对照固定提交，保留本地 Codex 清单、调用策略、角色、脚本和工作流适配，重新核对清单和项目内外的技能发现结果。
