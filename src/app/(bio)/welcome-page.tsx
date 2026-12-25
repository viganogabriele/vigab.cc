import { LayoutDashboard } from "lucide-react"
import { AuthCard } from "@/components/auth-card"
import { Button } from "@/components/ui/button"
import { getPool } from "@/lib/db"

let used = false

/**
 * Whether nobody has made anything yet. An answer of "no" is for good, so a
 * site without a bio page does not ask again on every visit.
 */
export async function isNewSite(): Promise<boolean> {
  if (used) return false
  const { rows } = await getPool().query<{ used: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM urls) OR EXISTS (SELECT 1 FROM bio_pages) AS used"
  )
  used = rows[0].used
  return !used
}

/** At the address of a site that was just installed, instead of a 404. */
export function WelcomePage() {
  return (
    <AuthCard description="This site is installed and running. Open the dashboard to make the first short link. This page disappears after that, and a bio page can take its place.">
      <Button asChild size="lg" className="w-full">
        <a href="/admin">
          <LayoutDashboard />
          Open the dashboard
        </a>
      </Button>
    </AuthCard>
  )
}
