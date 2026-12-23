import { KeyRound, LogIn } from "lucide-react"
import { AuthCard } from "@/components/auth-card"
import { KeepNewLink } from "@/components/keep-new-link"
import { Button } from "@/components/ui/button"

export function LoginPage({ error }: { error?: string }) {
  return (
    <AuthCard description="Sign in with Pocket ID to manage your short URLs">
      <div className="flex flex-col gap-3">
        <KeepNewLink />
        {error && (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-center text-xs text-destructive"
          >
            {error === "invalid_state"
              ? "Your sign-in session expired. Please try again."
              : "Authentication failed or access was denied by the identity provider."}
          </p>
        )}
        <Button asChild size="lg" className="w-full" aria-label="Sign in">
          <a href="/auth/login">
            <KeyRound />
            <span>Sign in</span>
            <LogIn className="ml-auto opacity-70" />
          </a>
        </Button>
      </div>
    </AuthCard>
  )
}
