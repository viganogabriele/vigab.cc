// Next.js does not call this during `next build`.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && !process.env.VERCEL) {
    // Next keeps cached data on disk but its invalidations only in memory: a
    // restarted server would serve links as they were before their last edit.
    try {
      const { rmSync } = await import("node:fs")
      rmSync(".next/cache/fetch-cache", { recursive: true, force: true })
    } catch (error) {
      console.error("Could not clear the data cache of the last run:", error)
    }
  }

  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    !process.env.VERCEL &&
    !process.env.SKIP_ENV_VALIDATION
  ) {
    try {
      const db = await import("@/lib/db")
      await db.initializeDatabaseWithRetry().catch((error) => {
        // Still start: redirects of existing links work on an initialized
        // schema. The error is logged, and the retries go on.
        console.error(
          "DATABASE NOT INITIALIZED: starting anyway, but the schema may be outdated and features may fail. Retrying in the background.",
          error
        )
        db.retryDatabaseInitialization()
      })
      const { startDailyPurge } = await import("@/lib/analytics-service")
      startDailyPurge()
      const { startWebhookTimer } = await import("@/lib/webhook-service")
      startWebhookTimer()
    } catch (error) {
      console.error("Startup tasks failed:", error)
    }
  }
}
