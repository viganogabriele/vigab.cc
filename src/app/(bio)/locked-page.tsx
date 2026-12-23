"use client"

import { Lock } from "lucide-react"
import { useActionState } from "react"
import { type UnlockState, unlockPage } from "./unlock"

const words = {
  it: {
    title: "Pagina protetta",
    label: "Password",
    open: "Apri",
    wrong: "Password sbagliata.",
    limited: "Troppi tentativi. Riprova tra 15 minuti.",
  },
  en: {
    title: "Protected page",
    label: "Password",
    open: "Open",
    wrong: "Wrong password.",
    limited: "Too many attempts. Try again in 15 minutes.",
  },
}

/** Asks for the password without saying whose page it is. */
export function LockedPage({
  slug,
  italian,
}: {
  slug: string | null
  italian: boolean
}) {
  const [state, submit, pending] = useActionState<UnlockState, FormData>(
    unlockPage.bind(null, slug),
    null
  )
  const t = words[italian ? "it" : "en"]
  return (
    <main
      lang={italian ? "it" : "en"}
      className="grid min-h-svh place-items-center bg-neutral-950 p-6 text-neutral-50"
    >
      <form action={submit} className="grid w-full max-w-xs gap-4">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-white/10">
          <Lock className="size-6" />
        </span>
        <h1 className="text-center text-xl font-semibold">{t.title}</h1>
        <input
          type="password"
          name="password"
          required
          maxLength={128}
          autoComplete="current-password"
          aria-label={t.label}
          placeholder={t.label}
          className="h-12 rounded-xl border border-white/20 bg-white/5 px-4 text-base outline-none focus-visible:border-white/60"
        />
        <p role="alert" className="h-5 text-center text-sm text-red-300">
          {state && t[state]}
        </p>
        <button
          type="submit"
          disabled={pending}
          className="h-12 rounded-xl bg-white font-semibold text-neutral-950 disabled:opacity-60"
        >
          {t.open}
        </button>
      </form>
    </main>
  )
}
