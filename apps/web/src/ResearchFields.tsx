import "./research.css"
type Words = { name: string; context: string }

export function ResearchFields({
  engine,
  value,
  change,
}: {
  engine: string
  value: Words
  change: (next: Partial<Words>) => void
}) {
  return (
    <div className="researchFields">
      <label>
        公开姓名
        <input
          required
          maxLength={100}
          value={value.name}
          onChange={(e) => change({ name: e.target.value })}
          placeholder="尽量填写完整姓名"
        />
      </label>
      <label>
        公开线索 <span>选填</span>
        <input
          maxLength={80}
          value={value.context}
          onChange={(e) => change({ context: e.target.value })}
          placeholder="机构或产品名，便于区分同名人物"
        />
      </label>
      <p>
        将用公开姓名和线索检索 {engine}，用姓名查询 Apple
        播客目录，并读取发布者的公开网页或订阅。请勿填写私人信息。
      </p>
      <p>每轮最多 4 次检索、8 份原文。默认不用生成模型，调研与收帖分开运行。</p>
    </div>
  )
}
