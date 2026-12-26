import { defineConfig } from "vite"
import tailwindcss from "@tailwindcss/vite"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { existsSync } from "node:fs"
import { appendFile, readFile } from "node:fs/promises"
import { resolve } from "node:path"

// Vite collects JS licenses. The local font, styles and generated controls also ship in the build.
const require = createRequire(import.meta.url)
const extraNotices = ["@fontsource-variable/inter", "tailwindcss", "tw-animate-css", "shadcn"]
async function stylesAndFonts() {
  const notices = await Promise.all(
    extraNotices.map(async (pkg) => {
      const file = (require.resolve.paths(pkg) ?? [])
        .map((dir) => resolve(dir, pkg, pkg === "shadcn" ? "LICENSE.md" : "LICENSE"))
        .find((path) => existsSync(path))
      if (!file) throw Error("Missing license for " + pkg)
      return "\n\n## " + pkg + "\n\n" + (await readFile(file, "utf8"))
    }),
  )
  return notices.join("")
}

export default defineConfig({
  plugins: [
    tailwindcss(),
    {
      name: "quietowl:asset-notices",
      apply: "build",
      async writeBundle({ dir }) {
        if (dir) await appendFile(resolve(dir, "THIRD_PARTY.md"), await stylesAndFonts())
      },
    },
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: {
    license: { fileName: "THIRD_PARTY.md" },
    target: "es2022",
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: "controls", test: /node_modules\/@base-ui\// },
          ],
        },
      },
      onwarn(warning, warn) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes("use client")) return
        warn(warning)
      },
    },
  },
})
