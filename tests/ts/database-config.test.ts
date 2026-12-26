import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { databaseOptions } from "../../apps/server/src/database-config.ts"

test("server uses the project-local database setting and keeps explicit overrides", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "quietowl-config-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, "database.env")
  const embedded = await databaseOptions({}, file)
  assert.ok("directory" in embedded)
  assert.match(embedded.directory, /[\\/]\.quietowl[\\/]pg$/)
  const url = "postgresql://developer@localhost:5432/quietowl_dev?application_name=QuietOwl"
  await writeFile(file, "QUIETOWL_DATABASE_URL=" + url + "\nQUIETOWL_UNRELATED_TEST_KEY=do_not_load\n")
  const prior = process.env.QUIETOWL_UNRELATED_TEST_KEY
  assert.deepEqual(await databaseOptions({}, file), { url })
  assert.equal(process.env.QUIETOWL_UNRELATED_TEST_KEY, prior)
  assert.deepEqual(await databaseOptions({ QUIETOWL_DATA_DIR: root }, file), { directory: root })
  const override = "postgres://localhost/custom"
  assert.deepEqual(
    await databaseOptions({ QUIETOWL_DATABASE_URL: override, QUIETOWL_DATA_DIR: root }, file),
    { url: override },
  )
})

test("broken connection files fail without exposing the input or switching to the embedded store", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "quietowl-config-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, "database.env")
  for (const invalid of [
    "",
    "postgres://localhost/",
    "https://localhost/db",
    "postgresql://unprintable@[/db",
  ]) {
    await writeFile(file, "QUIETOWL_DATABASE_URL=" + invalid)
    await assert.rejects(databaseOptions({}, file), (error: Error) => {
      assert.match(error.message, /QUIETOWL_DATABASE_URL/)
      assert.doesNotMatch(error.message, /unprintable/)
      return true
    })
  }
})
