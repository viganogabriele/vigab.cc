import { getPool } from "@/lib/db"

export const dynamic = "force-dynamic"

/**
 * For Docker, load balancers and monitors: 200 when the server answers and the
 * tables are there. The reason of a failure is only in the log.
 */
export async function GET() {
  const ok = await getPool()
    .query("SELECT 1 FROM urls LIMIT 1")
    .then(
      () => true,
      (error) => {
        console.error(
          "Health check failed:",
          error instanceof Error ? error.message : error
        )
        return false
      }
    )
  return Response.json(
    { status: ok ? "ok" : "unavailable" },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  )
}
