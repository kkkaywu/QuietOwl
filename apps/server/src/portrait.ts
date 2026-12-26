import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { portraitNotes } from "@quietowl/application"
import { requireEntity, xProfiles, type Database } from "@quietowl/knowledge"

async function readNotes(path: URL) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 128 * 1024) return
    const parsed = portraitNotes.safeParse(JSON.parse(await file.readFile("utf8")))
    if (parsed.success) return parsed.data
  } finally {
    await file.close()
  }
}

// Never look up a file by display name, handle, or user-supplied relative path.
export async function readPortrait(db: Database, directory: URL, id: string) {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return {}
  try {
    const notes = await readNotes(new URL(id + ".json", directory))
    if (!notes || notes.entityId !== id) return { notesUnavailable: true }
    const valid = await db.transaction(async (tx) => {
      const person = await requireEntity(tx, "personal", id)
      if (person.kind !== "person") return false
      return (
        !notes.account ||
        (await xProfiles(tx, "personal")).some((p) => p.entityId === id && p.handle === notes.account)
      )
    })
    return valid ? { notes } : { notesUnavailable: true }
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? {} : { notesUnavailable: true }
  }
}
