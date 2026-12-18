import { ensureDatabaseInitialized, getPool } from "../src/lib/db"

async function migrate() {
  try {
    await ensureDatabaseInitialized()
  } finally {
    await getPool().end()
  }
}

migrate().catch((error) => {
  console.error("Migration failed", error)
  process.exitCode = 1
})
