import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { bootstrap, portraitNotes } from "@quietowl/application"
import { connect, saveEntity, saveXProfile } from "@quietowl/knowledge"
import { readPortrait } from "../../apps/server/src/portrait.ts"

const example = portraitNotes.parse(
  JSON.parse(
    await readFile(new URL("../browser/fixtures/portraits/essay-lin.json", import.meta.url), "utf8"),
  ),
)

test("portrait claims require known sources with unambiguous IDs and public HTTPS links", () => {
  const source = example.sources[0]!
  for (const url of ["http://example.org", "https://u:p@example.org", "javascript:alert(1)"]) {
    assert.equal(
      portraitNotes.safeParse({ ...example, sources: [{ ...source, url }, ...example.sources.slice(1)] })
        .success,
      false,
    )
  }
  const invalid = [
    { sources: [...example.sources, source] },
    { intro: { ...example.intro, refs: [] } },
    { intro: { ...example.intro, refs: ["missing"] } },
    { relationships: [{ ...example.relationships[0], refs: ["missing"] }] },
    { topics: [{ ...example.topics[0], points: [{ ...example.topics[0]!.points[0], ref: "missing" }] }] },
    { topics: [...example.topics, example.topics[0]] },
  ]
  for (const patch of invalid)
    assert.equal(portraitNotes.safeParse({ ...example, ...patch }).success, false)
})

test("portrait notes stay bound to the person and account, and damaged files cannot replace history", async (t) => {
  const db = await connect()
  const root = await mkdtemp(join(tmpdir(), "quietowl-notes-"))
  const directory = pathToFileURL(root + "/")
  t.after(async () => {
    await db.close()
    await rm(root, { recursive: true, force: true })
  })
  await bootstrap(db)
  const id = example.entityId
  const notes = { ...example, account: "lin_1" }
  const read = (key = id) => readPortrait(db, directory, key)
  const put = (key: string, value: unknown) => writeFile(join(root, key + ".json"), JSON.stringify(value))
  const unavailable = { notesUnavailable: true }
  await db.transaction(async (tx) => {
    await saveEntity(tx, "personal", { id, kind: "person", name: "林澈" })
    await saveEntity(tx, "personal", { id: "namesake", kind: "person", name: "林澈" })
    await saveEntity(tx, "personal", { id: "org", kind: "organization", name: "海岬工作室" })
    await saveXProfile(tx, "personal", id, "lin_1")
    await saveXProfile(tx, "personal", "namesake", "lin_2")
  })
  assert.deepEqual(await read(), {})
  await put(id, notes)
  assert.deepEqual(await read(), { notes })
  assert.deepEqual(await read("../" + id), {})
  await put("namesake", notes)
  assert.deepEqual(await read("namesake"), unavailable)
  await put("namesake", { ...notes, entityId: "namesake" })
  assert.deepEqual(await read("namesake"), unavailable)
  await put("org", { ...example, entityId: "org" })
  assert.deepEqual(await read("org"), unavailable)
  const file = join(root, id + ".json")
  await writeFile(file, "{")
  assert.deepEqual(await read(), unavailable)
  await writeFile(file, JSON.stringify(example) + " ".repeat(128 * 1024))
  assert.deepEqual(await read(), unavailable)
  await rm(file)
  await put("outside", notes)
  await symlink(join(root, "outside.json"), file)
  assert.deepEqual(await read(), unavailable)
  await rm(join(root, "outside.json"))
  assert.deepEqual(await read(), unavailable)
})
