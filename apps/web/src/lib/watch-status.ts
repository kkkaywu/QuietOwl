import type { Watch } from "@quietowl/observation"

const labels = {
  saved: "仅保存",
  paused: "已暂停",
  partial: "部分读取失败",
  failed: "读取失败",
  first: "等待首次检查",
  due: "等待检查",
  current: "跟踪中",
}

// Paused sources keep their history, but do not affect current health.
export function watchStatus(watches: Watch[], now: string) {
  const active = watches.filter((w) => w.active)
  const failures = active.filter((w) => w.lastError).length
  const status = (kind: keyof typeof labels) => ({
    kind,
    label: labels[kind],
    running: active.length > 0,
    failures,
  })
  if (!active.length) return status(watches.length ? "paused" : "saved")
  if (failures) return status(failures < active.length ? "partial" : "failed")
  if (active.every((w) => !w.lastAt)) return status("first")
  if (active.every((w) => w.nextAt <= now)) return status("due")
  return status("current")
}
