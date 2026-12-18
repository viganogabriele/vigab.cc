export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    !process.env.VERCEL &&
    !process.env.SKIP_ENV_VALIDATION
  ) {
    try {
      const { initializeDatabaseWithRetry } = await import("@/lib/db")
      await initializeDatabaseWithRetry()
    } catch (error) {
      // Still start: redirects of existing links work on an initialized
      // schema, and the error is surfaced instead of silently ignored.
      console.error("Database initialization failed after retries:", error)
    }
  }
}
