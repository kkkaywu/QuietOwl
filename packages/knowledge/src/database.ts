import { mkdir, readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import pg from "pg"
import lockfile from "proper-lockfile"

export interface Sql {
  rows<T extends object>(text: string, args?: unknown[]): Promise<T[]>
}
export interface Database extends Sql {
  engine: "PostgreSQL" | "PGlite"
  transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T>
  close(): Promise<void>
}

export async function connect(options: { url?: string; directory?: string } = {}): Promise<Database> {
  const ddl = await readFile(new URL("./schema.sql", import.meta.url), "utf8")
  if (options.url) {
    const pool = new pg.Pool({ connectionString: options.url, max: 6, connectionTimeoutMillis: 8000 })
    // The pool discards lost idle clients. A LAN interruption should not stop the server.
    pool.on("error", () => console.warn("PostgreSQL 空闲连接已断开，将在下次访问时重新连接"))
    const bind = (client: pg.PoolClient | pg.Pool): Sql => ({
      async rows<T extends object>(text: string, args?: unknown[]) {
        return (await client.query<T>(text, args)).rows
      },
    })
    try {
      await pool.query(ddl)
    } catch (err) {
      await pool.end()
      throw err
    }
    return {
      engine: "PostgreSQL",
      ...bind(pool),
      async transaction(fn) {
        const client = await pool.connect()
        try {
          await client.query("BEGIN")
          const result = await fn(bind(client))
          await client.query("COMMIT")
          return result
        } catch (err) {
          await client.query("ROLLBACK")
          throw err
        } finally {
          client.release()
        }
      },
      close: () => pool.end(),
    }
  }

  const directory = options.directory ? resolve(options.directory) : undefined
  if (directory) await mkdir(directory, { recursive: true, mode: 0o700 })
  const release = directory ? await lockfile.lock(directory, { stale: 60000 }) : async () => {}
  const embedded = new PGlite(directory)
  try {
    await embedded.exec(ddl)
    return {
      engine: "PGlite",
      async rows<T extends object>(text: string, args?: unknown[]) {
        return (await embedded.query<T>(text, args)).rows
      },
      transaction: (fn) =>
        embedded.transaction((tx) =>
          fn({
            async rows<T extends object>(text: string, args?: unknown[]) {
              return (await tx.query<T>(text, args)).rows
            },
          }),
        ),
      async close() {
        try {
          await embedded.close()
        } finally {
          await release()
        }
      },
    }
  } catch (err) {
    await release()
    throw err
  }
}
