import { useEffect, useRef, type ReactNode } from "react"
import {
  X,
  ArrowRight,
  Inbox,
  Radio,
  Target,
  Archive,
  BookOpen,
  Languages,
  PanelLeft,
  CheckCircle2,
  TriangleAlert,
  CirclePlus,
  AtSign,
} from "lucide-react"
import type { Command, Reply, State, ResearchOverview } from "@quietowl/application"
import type { Goal, Change, Space } from "@quietowl/ontology"
import type { ReadingTarget, PortraitPage } from "./reading.ts"

export const sections = {
  briefs: { name: "情报简报", icon: Inbox },
  discover: { name: "添加关注", icon: CirclePlus },
  goals: { name: "目标与对象", icon: Target },
  sources: { name: "查询与监控", icon: Radio },
  archive: { name: "暂缓与归档", icon: Archive },
}
export type Page = keyof typeof sections
export type Dialog =
  | { type: "goal"; goal?: Goal }
  | { type: "record"; event?: Change }
  | { type: "settings" }
  | { type: "help" }
export type Controller = {
  state: State & {
    localModel?: boolean
    xAvailable?: boolean
    rssHubBase?: string
    research?: ResearchOverview
  }
  refresh: () => Promise<void>
  labels: ReadonlyMap<string, string>
  targets: ReadingTarget[]
  inspect: (id: string, view?: PortraitPage | "manage") => void
  findX: (handle?: string, entityId?: string) => void
  busy: boolean
  save: (c: Command) => Promise<Reply>
  notify: (s: string) => void
  open: (d: Dialog | null) => void
  navigate: (page: Page, targetId?: string) => void
  switchSpace: (space: Space, discover?: boolean) => void
  focus: (id: string, goalId?: string, archived?: boolean) => void
}

export async function request<T>(
  space: Space,
  path: string,
  command?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch("/api/" + space + "/" + path, {
    method: command ? "POST" : "GET",
    headers: { "X-QuietOwl": "local", "Content-Type": "application/json" },
    body: command ? JSON.stringify(command) : undefined,
    signal,
  })
  const data = await res.json()
  if (!res.ok) throw Object.assign(Error(data.message ?? "无法读取数据"), { expired: data.expired })
  return data as T
}

export function format(iso: string, mode: "short" | "time" | "date" | "full" = "short") {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  const time = pad(d.getHours()) + ":" + pad(d.getMinutes())
  const day = d.getMonth() + 1 + " 月 " + d.getDate() + " 日"
  if (mode === "time") return time
  if (mode === "date") return day
  return (mode === "full" ? d.getFullYear() + " 年 " : "") + day + " " + time
}
export const issue = (err: unknown) => (err instanceof Error ? err.message : "操作失败")
export function Modal({
  title,
  close,
  children,
  busy = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="modalHead">
        <h2>{title}</h2>
        <button className="icon" aria-label="关闭" disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function End({ label, app, message }: { label: string; app: Controller; message: string }) {
  return (
    <div className="formFoot">
      {message && (
        <span role="alert">
          <TriangleAlert />
          {message}
        </span>
      )}
      <button type="button" className="secondary" onClick={() => app.open(null)} disabled={app.busy}>
        取消
      </button>
      <button className="primary" disabled={app.busy}>
        {app.busy ? "保存中…" : label}
      </button>
    </div>
  )
}
export function Empty({
  title,
  detail,
  action,
  onClick,
}: {
  title: string
  detail: string
  action?: string
  onClick?: () => void
}) {
  return (
    <div className="empty">
      <div className="emptyArt">
        <img alt="" src="/favicon.svg" />
      </div>
      <h2>{title}</h2>
      <p>{detail}</p>
      {action && (
        <button className="primary" onClick={onClick}>
          {action}
          <ArrowRight />
        </button>
      )}
    </div>
  )
}
export function Help({ app }: { app: Controller }) {
  return (
    <Modal title="从一条变化开始" close={() => app.open(null)}>
      <div className="guide">
        <section>
          <BookOpen />
          <div>
            <h3>先试试示例空间</h3>
            <p>
              示例时间固定在 6 月 29 日 10:00。在 Flow 停用公告里切换观察视角。试着把简报时间从 14 点改到 11
              点，看看剩余工时和提醒会怎么变。
            </p>
          </div>
        </section>
        <section>
          <PanelLeft />
          <div>
            <h3>同时关注几件事</h3>
            <p>
              在「我的关注」里点名字，桌面上会同时显示动态和画像。点「管理关注」添加来源、暂停或恢复跟踪。每个顶部标签分别保留搜索、筛选和阅读位置。关闭标签不影响监控。
            </p>
          </div>
        </section>
        <section>
          <Inbox />
          <div>
            <h3>先扫读，再看影响</h3>
            <p>
              点时间线上的名字看画像，点正文看影响与来源。两者在右栏各占一个标签，可以来回对照。拖动分隔线调整宽度，按
              Esc 收起。手机上点「返回列表」继续浏览。切到「分栏」可按优先级阅读。
            </p>
          </div>
        </section>
        <section>
          <BookOpen />
          <div>
            <h3>自动调研关注的人</h3>
            <p>
              在人物画像里开启调研，先核对公开姓名和机构或产品线索。在「材料与出处」确认同名资料或排除错误来源。查看「画像变化」可对照当时的原文。调研和动态订阅分别暂停。
            </p>
          </div>
        </section>
        <section>
          <Languages />
          <div>
            <h3>用习惯的语言阅读</h3>
            <p>
              在「阅读与提醒设置」选择阅读语言。点击「译为…」可用支持的浏览器翻译当前片段。译文不会改变证据和提醒。点「待细读」查看仅做了初步分类或有来源修订的材料，在「新发现」核对其他对象的提及。
            </p>
          </div>
        </section>
        <section>
          <Target />
          <div>
            <h3>从「添加关注」开始</h3>
            <p>
              输入人名、机构、产品或话题。核对检索词和平台，再点「查找来源」。勾选「持续跟踪」并确认后才会自动检查。也可以先保存，稍后从「管理关注」补充。
            </p>
          </div>
        </section>
        <section>
          <AtSign />
          <div>
            <h3>关注 X 上的人</h3>
            <p>
              打开「
              <a href="/?add=x" target="_blank" rel="noopener noreferrer">
                添加 X 账号
              </a>
              」，输入用户名或粘贴主页链接，点「查找订阅源」。核对 RSSHub
              返回的帖子，勾选「持续跟踪」并确认添加。只知道姓名时可从 Wikidata
              查找候选。仅保存主页不会收帖。
            </p>
          </div>
        </section>
        <section>
          <Radio />
          <div>
            <h3>挑选来源并确认</h3>
            <p>
              核对同名账号和原文。勾选「持续跟踪」收集将来的变化，勾选文章收录当前材料。确认时可以修改拟好的目标或加入已有目标。服务停止后，定时读取会暂停。
            </p>
          </div>
        </section>
        <section>
          <CheckCircle2 />
          <div>
            <h3>修正判断</h3>
            <p>
              “我知道了”仅归档当前目标下的这个阶段。在“暂缓与归档”中可以撤销。更正原文或补充证据时会保留旧版。
            </p>
          </div>
        </section>
        <section>
          <PanelLeft />
          <div>
            <h3>本地存储</h3>
            <p>
              本地 AI
              可辅助判断对象类型和排列候选材料。未安装模型时使用规则。影响说明来自对象关系与时间规则。不会调用外部
              AI 或发送系统通知。
              <a href="/THIRD_PARTY.md" target="_blank" rel="noreferrer">
                第三方组件许可
              </a>
            </p>
          </div>
        </section>
      </div>
    </Modal>
  )
}
