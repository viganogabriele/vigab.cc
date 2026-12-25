import { LogOut, ShieldAlert } from "lucide-react"
import { AuthCard } from "@/components/auth-card"
import { Button } from "@/components/ui/button"
import type { Role } from "@/lib/auth"

export function NoAccessPage({
  user,
  role,
}: {
  user: { name: string; email: string }
  role?: Role | null
}) {
  const identity = user.email || user.name || "Your account"
  return (
    <AuthCard
      titleIcon={<ShieldAlert className="size-5 shrink-0 text-destructive" />}
      description={
        role === "bio" ? (
          <>
            {identity} only has access to Bio Pages (`bio` role) and cannot
            access URL shortener management.
          </>
        ) : (
          <>
            {identity} does not have permission to access this dashboard. Ask an
            administrator to grant your group access, then sign in again.
          </>
        )
      }
    >
      <form method="post" action="/auth/logout">
        <Button type="submit" variant="outline" size="lg" className="w-full">
          <LogOut />
          <span>Log out</span>
        </Button>
      </form>
    </AuthCard>
  )
}
