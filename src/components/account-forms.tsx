"use client"

import { LogIn, UserPlus } from "lucide-react"
import {
  type ComponentProps,
  type FormEvent,
  startTransition,
  useActionState,
  useEffect,
  useId,
  useSyncExternalStore,
} from "react"
import { toast } from "sonner"
import {
  type AccountFormState,
  changePassword,
  createAccount,
  signIn,
} from "@/lib/account-actions"
import { Button } from "./ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { Input } from "./ui/input"
import { Label } from "./ui/label"

const START: AccountFormState = { error: null }
const never = () => () => {}

/**
 * Not the `action` of a form: React would empty the fields after a mistake,
 * and the server does not answer to forms sent before the scripts have run. So
 * the button waits for them, and `post` keeps passwords out of the address.
 */
function useAccountForm(
  action: (
    before: AccountFormState,
    form: FormData
  ) => Promise<AccountFormState>
) {
  const [state, send, pending] = useActionState(action, START)
  const ready = useSyncExternalStore(
    never,
    () => true,
    () => false
  )
  const form = {
    method: "post",
    className: "flex flex-col gap-3",
    onSubmit: (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      startTransition(() => send(data))
    },
  }
  return { state, form, disabled: pending || !ready }
}
/** The same as `MIN_ACCOUNT_PASSWORD`, whose file is only for the server. */
const NEW_PASSWORD = { minLength: 12, maxLength: 128 }

function Field({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & ComponentProps<typeof Input>) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        required
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...input}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  )
}

const Problem = ({ children }: { children: string | null }) => (
  <p role="alert" className="min-h-5 text-center text-sm text-destructive">
    {children}
  </p>
)

const USERNAME = {
  label: "Username",
  name: "username",
  autoComplete: "username",
  autoCapitalize: "none",
  spellCheck: false,
  maxLength: 60,
}

export function SignInForm() {
  const { state, form, disabled } = useAccountForm(signIn)
  return (
    <form {...form}>
      <Field {...USERNAME} autoFocus />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
      />
      <Problem>{state.error}</Problem>
      <Button type="submit" size="lg" disabled={disabled}>
        <LogIn />
        Sign in
      </Button>
    </form>
  )
}

export function SetupForm() {
  const { state, form, disabled } = useAccountForm(createAccount)
  return (
    <form {...form}>
      <Field
        label="Setup code"
        name="code"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="XXXX-XXXX-XXXX-XXXX"
        className="font-mono uppercase"
        hint="It is in the log of the server, for example with “docker compose logs app”."
        autoFocus
      />
      <Field {...USERNAME} />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint={`At least ${NEW_PASSWORD.minLength} characters.`}
        {...NEW_PASSWORD}
      />
      <Field
        label="Repeat the password"
        name="repeat"
        type="password"
        autoComplete="new-password"
        {...NEW_PASSWORD}
      />
      <Problem>{state.error}</Problem>
      <Button type="submit" size="lg" disabled={disabled}>
        <UserPlus />
        Create the account
      </Button>
    </form>
  )
}

export function PasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>
            Every other browser that is signed in will have to sign in again.
          </DialogDescription>
        </DialogHeader>
        <PasswordForm done={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function PasswordForm({ done }: { done: () => void }) {
  const { state, form, disabled } = useAccountForm(changePassword)
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each answer
  useEffect(() => {
    if (!state.done) return
    toast.success("Password changed")
    done()
  }, [state])
  return (
    <form {...form}>
      <Field
        label="Current password"
        name="current"
        type="password"
        autoComplete="current-password"
      />
      <Field
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint={`At least ${NEW_PASSWORD.minLength} characters.`}
        {...NEW_PASSWORD}
      />
      <Field
        label="Repeat the new password"
        name="repeat"
        type="password"
        autoComplete="new-password"
        {...NEW_PASSWORD}
      />
      <Problem>{state.error}</Problem>
      <Button type="submit" disabled={disabled}>
        Change password
      </Button>
    </form>
  )
}
