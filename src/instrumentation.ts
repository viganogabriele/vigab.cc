// Next.js does not call this during `next build`.
export async function register() {
  // Kept as one plain condition, so that the bundle for the edge has none of it.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.VERCEL) return
    // Next keeps cached data on disk but its invalidations only in memory: a
    // restarted server would serve links as they were before their last edit.
    try {
      const { rmSync } = await import("node:fs")
      rmSync(".next/cache/fetch-cache", { recursive: true, force: true })
    } catch (error) {
      console.error("Could not clear the data cache of the last run:", error)
    }

    if (process.env.SKIP_ENV_VALIDATION) return
    try {
      const { checkSettings } = await import("@/lib/startup")
      checkSettings()
    } catch (error) {
      // Settings that are not valid: the message says which ones.
      console.error(
        `\nThis server cannot start. ${error instanceof Error ? error.message : error}\n`
      )
      process.exit(1)
    }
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
      const { isLocalSignInEnabled } = await import("@/lib/auth")
      const { localAccount } = await import("@/lib/local-account")
      if (isLocalSignInEnabled())
        await localAccount.announceSetup().catch(() => {
          console.error("The setup code will be printed when /admin is opened.")
        })
      const { startDailyPurge } = await import("@/lib/analytics-service")
      startDailyPurge()
      const { startWebhookTimer } = await import("@/lib/webhook-service")
      startWebhookTimer()
      const { startDailyJobs } = await import("@/lib/daily-jobs")
      startDailyJobs()
    } catch (error) {
      console.error("Startup tasks failed:", error)
    }
  }
}
