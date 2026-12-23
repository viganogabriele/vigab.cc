import { ShieldAlert } from "lucide-react"
import { AuthCard } from "@/components/auth-card"
import { Dashboard } from "@/components/dashboard"
import { LoginPage } from "@/components/login-page"
import { NoAccessPage } from "@/components/no-access-page"
import {
  canManageTokens,
  canReadBio,
  canReadUrls,
  canWriteBio,
  canWriteUrls,
  getSession,
  getSessionRoles,
  isAnonymousLocalAdminAllowed,
  isOIDCConfigured,
} from "@/lib/auth"

/**
 * Auth state depends on runtime environment variables and cookies; never
 * prerender `/admin` during builds where `SKIP_ENV_VALIDATION=true`.
 */
export const dynamic = "force-dynamic"

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: Promise<{ error?: string; section?: string }>
}) {
  if (isAnonymousLocalAdminAllowed()) {
    return (
      <Dashboard
        start={(await searchParams)?.section}
        userRole="admin"
        readUrls
        writeUrls
        readBio
        writeBio
        manageTokens
        authEnabled={false}
      />
    )
  }

  // Fail closed in production (and any non-bypass run) when OIDC is missing.
  if (!isOIDCConfigured()) {
    return (
      <AuthCard
        titleIcon={<ShieldAlert className="size-5 shrink-0 text-destructive" />}
        description="Authentication is not configured for this deployment. Set OIDC_URL, OIDC_CLIENT_ID, and SESSION_SECRET to enable dashboard access."
      >
        <p className="text-center text-xs text-muted-foreground">
          For local development only, set{" "}
          <code className="font-mono">ALLOW_ANONYMOUS_LOCAL_ADMIN=true</code>{" "}
          with <code className="font-mono">NODE_ENV=development</code>.
        </p>
      </AuthCard>
    )
  }

  const [session, resolvedParams] = await Promise.all([
    getSession(),
    searchParams,
  ])

  if (!session.isLoggedIn || !session.userInfo) {
    return <LoginPage error={resolvedParams?.error} />
  }

  const roles = getSessionRoles(session)
  if (!canReadUrls(roles) && !canReadBio(roles)) {
    return <NoAccessPage user={session.userInfo} role={roles[0] ?? null} />
  }

  return (
    <Dashboard
      start={resolvedParams?.section}
      user={session.userInfo}
      userRole={session.role ?? "viewer"}
      readUrls={canReadUrls(roles)}
      readBio={canReadBio(roles)}
      writeBio={canWriteBio(roles)}
      writeUrls={canWriteUrls(roles)}
      manageTokens={canManageTokens(roles)}
      authEnabled
    />
  )
}
