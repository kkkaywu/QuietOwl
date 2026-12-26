import { ArrowUpRight } from "lucide-react"
import { xProfileUrl, type Watch } from "@quietowl/observation"
import { format } from "./ui.tsx"
import "./watch-activity.css"

export function readLabel(w: Watch) {
  return w.lastAt && !w.cursor && !w.lastError ? "订阅预览" : "上次检查"
}

export function WatchActivity({
  watch: w,
  context = "detail",
}: {
  watch: Watch
  context?: "feed" | "overview" | "detail"
}) {
  const rssHub = w.query.provider === "rsshub"
  const overview = context === "overview"
  const counts = []
  if (!overview && w.lastCount != null) counts.push("读取 " + w.lastCount + " 条")
  if (w.lastChangedCount != null) counts.push("新增或修订 " + w.lastChangedCount + " 条")
  if (overview && !counts.length && !w.lastChangeAt && !rssHub) return null
  return (
    <div className={"watchActivity " + context}>
      <div className="watchRead">
        {context === "feed" && rssHub && (
          <strong>
            RSSHub @{w.query.target}
            {!w.active && "（已暂停）"}
          </strong>
        )}
        {!overview && <span>{w.lastAt ? readLabel(w) + " " + format(w.lastAt) : "尚未读取"}</span>}
        {!overview && w.lastError && <span className="watchError">读取失败</span>}
        {counts.length > 0 && <span>{counts.join(" · ")}</span>}
        {w.lastChangeAt && <span>最近自动收录或修订 {format(w.lastChangeAt)}</span>}
      </div>
      {rssHub && (
        <div className="watchCoverage">
          <span>RSSHub 主要收录近期原帖，可能遗漏回复和转发。</span>
          <a href={xProfileUrl(w.query.target) + "/with_replies"} target="_blank" rel="noopener noreferrer">
            在 X 查看回复
            <ArrowUpRight />
          </a>
        </div>
      )}
    </div>
  )
}
