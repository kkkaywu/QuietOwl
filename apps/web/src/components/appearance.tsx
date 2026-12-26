import { useEffect, useState } from "react"
import { Menu } from "@base-ui/react/menu"
import { Check, LaptopMinimal, Moon, Sun } from "lucide-react"
import { Button } from "./ui/button.tsx"

const themes = [
  { key: "light", label: "浅色", Icon: Sun },
  { key: "dark", label: "深色", Icon: Moon },
  { key: "system", label: "跟随系统", Icon: LaptopMinimal },
]
const darkPreference = matchMedia("(prefers-color-scheme: dark)")
function apply(mode: string) {
  document.documentElement.classList.toggle(
    "dark",
    mode === "dark" || (mode === "system" && darkPreference.matches),
  )
}
const initial = localStorage.getItem("quietowl-theme") ?? "light"
apply(initial)

export function Appearance() {
  const [mode, setMode] = useState(() => localStorage.getItem("quietowl-theme") ?? "light")
  const Current = themes.find((t) => t.key === mode)?.Icon ?? Sun
  useEffect(() => {
    const sync = () => apply(mode)
    sync()
    darkPreference.addEventListener("change", sync)
    return () => darkPreference.removeEventListener("change", sync)
  }, [mode])
  return (
    <Menu.Root>
      <Menu.Trigger render={<Button variant="ghost" size="icon" aria-label="切换外观" title="切换外观" />}>
        <Current />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={6} className="z-50">
          <Menu.Popup className="min-w-40 rounded-xl border bg-popover p-1.5 text-sm shadow-lg">
            {themes.map(({ key, label, Icon }) => (
              <Menu.Item
                key={key}
                onClick={() => {
                  setMode(key)
                  localStorage.setItem("quietowl-theme", key)
                }}
                className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 outline-none data-highlighted:bg-muted"
              >
                <Icon />
                {label}
                {key === mode && <Check className="ml-auto" />}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
