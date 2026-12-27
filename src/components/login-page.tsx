import { KeyRound, LogIn } from "lucide-react"
import { SetupForm, SignInForm } from "@/components/account-forms"
import { AuthCard } from "@/components/auth-card"
import { KeepNewLink } from "@/components/keep-new-link"
import { Button } from "@/components/ui/button"

const ERRORS: Record<string, string> = {
  invalid_state: "Your sign-in session expired. Please try again.",
}

/** `local` is the form of the account with a password, when it is in use. */
export function LoginPage({
  error,
  provider,
  local,
}: {
  error?: string
  provider: boolean
  local: "ready" | "setup" | null
}) {
  return (
    <AuthCard
      description={
        local === "setup"
          ? "Welcome. Create the account that manages this site."
          : "Sign in to manage your short links"
      }
    >
      <div className="flex flex-col gap-3">
        <KeepNewLink />
        {error && (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-center text-xs text-destructive"
          >
            {Object.hasOwn(ERRORS, error)
              ? ERRORS[error]
              : "Authentication failed or access was denied by the identity provider."}
          </p>
        )}
        {local === "ready" && <SignInForm />}
        {local === "setup" && <SetupForm />}
        {provider && (
          <Button
            asChild
            size="lg"
            variant={local ? "outline" : "default"}
            className="w-full"
          >
            <a href="/auth/login">
              <KeyRound />
              <span>
                {local ? "Sign in with your identity provider" : "Sign in"}
              </span>
              <LogIn className="ml-auto opacity-70" />
            </a>
          </Button>
        )}
      </div>
    </AuthCard>
  )
}
