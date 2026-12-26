import { ArrowUpRight } from "lucide-react"
import { catalog, xProfileUrl } from "@quietowl/observation"
import type { Controller } from "./ui.tsx"
import { watchStatus } from "./lib/watch-status.ts"

export function XProfiles({ app, entityId }: { app: Controller; entityId: string }) {
  const profiles = app.state.xProfiles.filter((p) => p.entityId === entityId)
  if (!profiles.length) return null
  return (
    <section className="savedX" aria-label="X 主页">
      {profiles.map(({ handle }) => {
        const watches = app.state.watches.filter(
          (w) =>
            w.entityId === entityId &&
            catalog[w.query.provider].input === "xAccount" &&
            w.query.target === handle,
        )
        const saved = !watches.length
        return (
          <div className="line" key={handle}>
            <a className="xLink" href={xProfileUrl(handle)} target="_blank" rel="noopener noreferrer">
              X · @{handle}
              <ArrowUpRight />
            </a>
            <div className="xStatus">
              <span className="note">
                {watches.length === 1 && watches[0]?.query.provider === "rsshub" && "RSSHub · "}
                {saved ? "已保存主页" : watchStatus(watches, app.state.now).label}
              </span>
              <button
                className="link"
                onClick={() => {
                  app.open(null)
                  if (saved) app.findX(handle, entityId)
                  else app.navigate("sources")
                }}
              >
                {saved ? "设置 X 跟踪" : "管理监控"}
              </button>
            </div>
          </div>
        )
      })}
    </section>
  )
}
