import { useState } from "react"
import { Pause, Play } from "lucide-react"
import type { Watch } from "@quietowl/observation"
import { issue, type Controller } from "./ui.tsx"

export function WatchToggle({ app, watch }: { app: Controller; watch: Watch }) {
  const [error, setError] = useState("")
  const paid = !watch.active && watch.query.provider === "x"
  async function toggle() {
    setError("")
    try {
      await app.save({
        action: "toggle",
        id: watch.id,
        active: !watch.active,
        allowPaidXWatch: paid ? true : undefined,
      })
      app.notify(watch.active ? "监控已暂停" : "已恢复监控")
    } catch (err) {
      setError(issue(err))
    }
  }
  return (
    <>
      <button
        type="button"
        className="secondary"
        disabled={app.busy || (paid && !app.state.xAvailable)}
        onClick={toggle}
      >
        {watch.active ? <Pause /> : <Play />}
        {watch.active ? "暂停" : paid ? "恢复（按量计费）" : "恢复"}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  )
}
