// Reading is a preference, never a constraint on collection or evidence.
// Language, optional script and optional region are kept for engine selection.
export function canonicalLanguage(input: string) {
  const tag = input.trim()
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?$/.test(tag)) return null
  try {
    const locale = new Intl.Locale(tag)
    if (!locale.language || ["und", "zxx", "mul", "mis"].includes(locale.language)) return null
    return locale.baseName
  } catch {
    return null
  }
}

export function readingTarget(preference: string, browserLanguages: readonly string[]) {
  if (preference === "original") return null
  if (preference !== "auto") return canonicalLanguage(preference)
  for (const language of browserLanguages) {
    try {
      const tag = canonicalLanguage(new Intl.Locale(language).baseName)
      if (tag) return tag
    } catch {
      /* Try the next browser locale. */
    }
  }
  return null
}
