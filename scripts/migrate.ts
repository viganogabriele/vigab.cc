import { getPool, initializeDatabaseWithRetry } from "../src/lib/db"

async function migrate() {
  try {
    await initializeDatabaseWithRetry()
  } finally {
    await getPool().end()
  }
}

migrate().catch((error) => {
  console.error("Migration failed", error)
  process.exitCode = 1
})
