import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import pg from "pg"
import { databaseOptions } from "../../apps/server/src/database-config.ts"

const suites = {
  store: "QUIETOWL_TEST_DATABASE_URL",
  discovery: "QUIETOWL_DISCOVERY_TEST_DATABASE_URL",
  x: "QUIETOWL_X_TEST_DATABASE_URL",
  rsshub: "QUIETOWL_RSSHUB_TEST_DATABASE_URL",
  evidence: "QUIETOWL_EVIDENCE_TEST_DATABASE_URL",
  research: "QUIETOWL_RESEARCH_TEST_DATABASE_URL",
}

// Each suite needs an empty namespace, even when a suite closes and reopens its pool.
// Check the actual session before allowing schema initialization or any fixture writes.
async function verifyScope(connectionString: string, schema: string) {
  const probe = new pg.Client({ connectionString, connectionTimeoutMillis: 8000 })
  await probe.connect()
  try {
    const {
      rows: [scope],
    } = await probe.query<{ isolated: boolean }>(
      "SELECT current_schemas(false) = ARRAY[$1::name] AS isolated",
      [schema],
    )
    if (!scope?.isolated) throw new Error("Cannot guarantee an isolated PostgreSQL test schema")
  } finally {
    await probe.end()
  }
}

async function run() {
  const target = await databaseOptions()
  if (!("url" in target))
    throw new Error("PostgreSQL tests require QUIETOWL_DATABASE_URL or .quietowl/database.env")
  const client = new pg.Client({ connectionString: target.url, connectionTimeoutMillis: 8000 })
  const schemas: string[] = []
  const env = { ...process.env }
  delete env.QUIETOWL_DATABASE_URL
  await client.connect()
  try {
    for (const [suite, variable] of Object.entries(suites)) {
      const schema = "qo_test_" + suite + "_" + randomUUID().replaceAll("-", "")
      await client.query("CREATE SCHEMA " + pg.escapeIdentifier(schema))
      schemas.push(schema)
      const url = new URL(target.url)
      const opts = url.searchParams.get("options")
      url.searchParams.set("options", (opts ? opts + " " : "") + "-csearch_path=" + schema)
      env[variable] = url.href
      await verifyScope(url.href, schema)
    }
    const files = Object.keys(suites).map((suite) => "tests/ts/" + suite + ".test.ts")
    const tests = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...files], {
      stdio: "inherit",
      env,
    })
    if (tests.error) throw tests.error
    process.exitCode = tests.status ?? 1
  } finally {
    try {
      // Only schemas successfully created by this invocation are eligible for cleanup.
      for (const schema of schemas)
        await client.query("DROP SCHEMA " + pg.escapeIdentifier(schema) + " CASCADE")
    } finally {
      await client.end()
    }
  }
}

await run()
