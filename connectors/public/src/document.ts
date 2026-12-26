import { load } from "cheerio"
import { clipText, excerptLimit } from "@quietowl/observation"

export const clean = (text: string) =>
  text
    .toWellFormed()
    .replace(/[\s\u0000]+/g, " ")
    .trim()
export const compact = (text: string, max: number) => clipText(clean(text), max)

const blockTags = new Set("p br li div h1 h2 h3 h4 h5 h6 blockquote tr td pre section".split(" "))
export function extract(html: string) {
  if (!html) return { text: "", legacy: "" }
  const $ = load(html)
  $("noscript,script,style,iframe,svg,nav,footer,form").remove()
  const primary = $("article,main").first()
  const root = primary.text() ? primary : $("body")
  // One traversal for both projections. Inserting separators into a large
  // DOM one sibling at a time makes long, flat documents quadratic.
  const contents = root.contents().toArray()
  const stack: Array<(typeof contents)[number] | null> = contents.reverse()
  const paragraphs: string[] = [],
    legacy: string[] = []
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      paragraphs.push(" ")
      continue
    }
    if (node.type === "text") {
      paragraphs.push(node.data)
      legacy.push(node.data)
    } else if ("children" in node) {
      const block = "name" in node && blockTags.has(node.name)
      if (block) paragraphs.push(" ")
      if (block) stack.push(null)
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!)
    }
  }
  return {
    text: clean(paragraphs.join("")),
    legacy: compact(compact(legacy.join(""), excerptLimit), excerptLimit),
  }
}
