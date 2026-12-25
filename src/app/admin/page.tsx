import { ShieldAlert } from "lucide-react"
import { AuthCard } from "@/components/auth-card"
import { Dashboard } from "@/components/dashboard"
import { LoginPage } from "@/components/login-page"
import { NoAccessPage } from "@/components/no-access-page"
import type { SiteNotice } from "@/components/site-notices"
import { env } from "@/env"
import {
  canManageTokens,
  canReadBio,
  canReadUrls,
  canWriteBio,
  canWriteUrls,
  getSession,
  getSessionRoles,
  isAnonymousLocalAdminAllowed,
  isLocalSignInEnabled,
  isOIDCConfigured,
  isSessionSecretConfigured,
} from "@/lib/auth"
import { localAccount } from "@/lib/local-account"
import { PROJECT } from "@/lib/project"
import { isPlainHttp, siteHostname } from "@/lib/site"
import { isLocalHost } from "@/lib/site-url"

/**
 * Auth state depends on runtime environment variables and cookies; never
 * prerender `/admin` during builds where `SKIP_ENV_VALIDATION=true`.
 */
export const dynamic = "force-dynamic"

const docs = (path: string) => `${PROJECT.repository}/blob/main/docs/${path}`

/** What the admin still has to set, in the settings of the server. */
function siteNotices(): SiteNotice[] {
  const notices: SiteNotice[] = []
  if (!env.PRIVACY_CONTROLLER)
    notices.push({
      id: "privacy",
      text: "The page /privacy does not say yet who is responsible for the data of your visitors.",
      href: docs("configuration.md#privacy-page"),
    })
  if (isPlainHttp() && !isLocalHost(siteHostname()))
    notices.push({
      id: "http",
      text: "This site uses plain HTTP, so passwords can be read on the network. Use it only on a network you trust.",
      href: docs("self-hosting.md#https"),
    })
  return notices
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: Promise<{ error?: string; section?: string }>
}) {
  const source = env.SOURCE_URL ?? PROJECT.repository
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
        source={source}
      />
    )
  }

  // Fail closed in production (and any non-bypass run) without a way to sign in.
  const provider = isOIDCConfigured()
  const password = isLocalSignInEnabled()
  if (!provider && !password) {
    return (
      <AuthCard
        titleIcon={<ShieldAlert className="size-5 shrink-0 text-destructive" />}
        description={
          isSessionSecretConfigured()
            ? "No way to sign in is configured. Set OIDC_URL and OIDC_CLIENT_ID for an OpenID Connect provider, or LOCAL_SIGN_IN=true for a password, then restart the server."
            : "SESSION_SECRET is missing, or is still an example. Set it to a random value and restart the server. This command makes one:"
        }
      >
        {!isSessionSecretConfigured() && (
          <code className="block rounded-md bg-muted/60 p-2 text-center font-mono text-xs">
            openssl rand -base64 48
          </code>
        )}
      </AuthCard>
    )
  }

  const [session, resolvedParams] = await Promise.all([
    getSession(),
    searchParams,
  ])

  if (!session.isLoggedIn || !session.userInfo) {
    const account = password ? await localAccount.getState() : null
    if (account === "setup") await localAccount.announceSetup()
    if (account === "unavailable" && !provider)
      return (
        <AuthCard
          titleIcon={
            <ShieldAlert className="size-5 shrink-0 text-destructive" />
          }
          description="The database is not ready. The log of the server says why; the tables are created when it starts, or by “pnpm db:migrate”."
        >
          {null}
        </AuthCard>
      )
    return (
      <LoginPage
        error={resolvedParams?.error}
        provider={provider}
        local={account === "unavailable" ? null : account}
      />
    )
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
      ownPassword={session.local !== undefined}
      source={source}
      notices={canManageTokens(roles) ? siteNotices() : []}
      authEnabled
    />
  )
}
