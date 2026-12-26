import { defaults, type Entity, type GoalInput, type ChangeInput } from "@quietowl/ontology"
import { initialize, recordChange, saveEntity, saveGoal, type Database } from "@quietowl/knowledge"

const sampleClock = () => new Date(2026, 5, 29, 10).toISOString()
const subjects: Entity[] = [
  { id: "flow", name: "Flow API", kind: "product" },
  { id: "studio", name: "Lumen Studio", kind: "product" },
  { id: "researcher", name: "沈清和", kind: "person" },
  { id: "lab", name: "北辰实验室", kind: "organization" },
  { id: "agents", name: "编程智能体", kind: "topic" },
  { id: "framework", name: "Feather", kind: "project" },
]
const goals: GoalInput[] = [
  {
    name: "QuietOwl 上线",
    objective: "首版上线前，确保采集任务不中断，控制日常维护成本。",
    active: true,
    considerations: [
      { id: "continuity", kind: "constraint", text: "线上任务需要连续运行" },
      { id: "migration", kind: "decision", text: "是否切换到新的接口版本" },
    ],
    bindings: [
      { entityId: "flow", role: "depends", scope: "v1", hours: 10 },
      { entityId: "studio", role: "depends", scope: "Pro", hours: 0 },
      { entityId: "framework", role: "evaluates", scope: "", hours: 0 },
    ],
  },
  {
    name: "技术研究",
    objective: "追踪编程智能体与模型服务的变化，检验自动化是否适合现有工作流。",
    active: true,
    considerations: [{ id: "review", kind: "hypothesis", text: "低风险改动可以在自动测试后直接合并" }],
    bindings: [
      { entityId: "flow", role: "follows", scope: "", hours: 0 },
      { entityId: "researcher", role: "tests", scope: "", hours: 0 },
      { entityId: "lab", role: "follows", scope: "", hours: 0 },
      { entityId: "agents", role: "follows", scope: "", hours: 0 },
    ],
  },
  {
    name: "个人实验",
    objective: "用新版本和本地工具验证个人开发流程。",
    active: true,
    considerations: [],
    bindings: [
      { entityId: "flow", role: "depends", scope: "v2", hours: 4 },
      { entityId: "framework", role: "follows", scope: "", hours: 0 },
    ],
  },
]

type Example = Omit<ChangeInput, "url" | "deadline" | "scope" | "certainty"> &
  Partial<Pick<ChangeInput, "deadline" | "scope" | "certainty">>
const entries: Example[] = [
  {
    entityId: "flow",
    kind: "sunset",
    title: "Flow 将在明日停用 v1 接口",
    source: "Flow 开发者公告",
    summary: "v1 请求将在 6 月 30 日 13:00 停止响应。已有密钥可直接切换到 v2，旧版任务不会自动迁移。",
    excerpt: "6 月 30 日 13:00 起，Flow API v1 将停止处理所有请求。请在此之前切换到 v2，并复核原有任务。",
    scope: "v1",
    deadline: new Date(2026, 5, 30, 13).toISOString(),
  },
  {
    entityId: "studio",
    kind: "price",
    title: "Lumen Studio 宣布调整月付价格",
    source: "开发者周刊",
    summary: "报道提到月付价格将从 80 元调整为 100 元，暂未明确是否包含现有 Pro 订阅。",
    excerpt: "下个计费周期将采用新的月付价格，具体适用方案有待正式通知。",
    certainty: "reported",
  },
  {
    entityId: "researcher",
    kind: "position",
    title: "沈清和为自动合并代码补充了前提",
    source: "沈清和的技术博客",
    summary: "她支持对有完整回归测试的低风险补丁自动合并，仍建议人工检查权限变更。两种情境应分别比较。",
    excerpt: "我愿意自动合并通过回归测试的低风险补丁。涉及权限边界的改动，我仍会逐条审阅。",
  },
  {
    entityId: "framework",
    kind: "release",
    title: "Feather 发布离线回放工具",
    source: "Feather 更新日志",
    summary: "新版本可以在本地重放采集历史，并对比两次读取的文本差异。",
    excerpt: "新增离线回放和逐段比较，支持导出变更记录。",
  },
  {
    entityId: "lab",
    kind: "finding",
    title: "北辰实验室开放长任务评测样本",
    source: "北辰实验室",
    summary: "研究团队公开了跨文件修改和连续执行的评测任务，包含失败与重试记录。",
    excerpt: "本批样本覆盖代码检索、修改与失败恢复，附有执行轨迹。",
  },
  {
    entityId: "agents",
    kind: "finding",
    title: "三种编程智能体的上下文管理实验",
    source: "工具观察",
    summary: "实验对比了长会话中的检索、摘要和上下文保留策略，尚未覆盖大型工程。",
    excerpt: "三组任务使用相同的测试集，完整结果与运行日志一并提供。",
    certainty: "reported",
  },
  {
    entityId: "lab",
    kind: "update",
    title: "北辰实验室更新研究栏目导航",
    source: "北辰实验室",
    summary: "新目录按研究主题归档论文与实验记录，已有链接仍可访问。",
    excerpt: "原有研究文章和永久链接保持不变。",
  },
]

export async function bootstrap(db: Database) {
  await db.transaction(async (tx) => {
    await initialize(tx, "personal", defaults)
    if (!(await initialize(tx, "sample", { ...defaults, interruptions: true }, sampleClock()))) return
    for (const item of subjects) await saveEntity(tx, "sample", item)
    for (const goal of goals) await saveGoal(tx, "sample", goal)
    for (const [i, item] of entries.entries()) {
      const data: ChangeInput = { certainty: "confirmed", scope: "", deadline: null, url: "", ...item }
      const time = new Date(
        +new Date(sampleClock()) - [12, 35, 62, 94, 152, 227, 304][i]! * 60000,
      ).toISOString()
      if (i === 0) {
        const old = await recordChange(
          tx,
          "sample",
          {
            ...data,
            title: "Flow 计划停用 v1 接口",
            deadline: null,
            summary: "停用窗口待定，建议提前安排迁移。",
            excerpt: "我们将逐步停用 v1，具体日期另行公布。",
          },
          new Date(2026, 5, 27, 9).toISOString(),
          { kind: "manual" },
        )
        await recordChange(tx, "sample", data, time, { kind: "manual", ref: { id: old.id, revision: 1 } })
      } else await recordChange(tx, "sample", data, time, { kind: "manual" })
    }
  })
}
