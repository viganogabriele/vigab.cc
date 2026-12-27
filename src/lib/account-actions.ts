"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { z } from "zod"
import { analyticsService } from "./analytics-service"
import {
  getAuthContext,
  getSession,
  isLocalSignInEnabled,
  startLocalSession,
} from "./auth"
import {
  type AccountFailure,
  type AccountResult,
  localAccount,
  MAX_ACCOUNT_PASSWORD,
  MIN_ACCOUNT_PASSWORD,
} from "./local-account"
import { extractIp } from "./request-ip"

export type AccountFormState = { error: string | null; done?: boolean }

const LIMITED = "Too many attempts. Try again in 15 minutes."
const OFF = "Signing in with a password is turned off on this site."

const typed = z.string().max(200)
const newPassword = z
  .string()
  .min(
    MIN_ACCOUNT_PASSWORD,
    `The password needs at least ${MIN_ACCOUNT_PASSWORD} characters.`
  )
  .max(MAX_ACCOUNT_PASSWORD, "The password is too long.")
const username = z
  .string()
  .trim()
  .min(1, "Choose a username.")
  .max(60, "The username is too long.")

const setupSchema = z
  .object({ code: typed, username, password: newPassword, repeat: typed })
  .refine(({ password, repeat }) => password === repeat, {
    message: "The two passwords are different.",
  })
const signInSchema = z.object({ username: typed, password: typed })
const changeSchema = z
  .object({ current: typed, password: newPassword, repeat: typed })
  .refine(({ password, repeat }) => password === repeat, {
    message: "The two passwords are different.",
  })

/** A daily hash of the address, so that no table ever holds an address. */
const visitor = async () =>
  analyticsService.hashVisitor("local-sign-in", extractIp(await headers()))

const explain = (reason: AccountFailure, wrong: string) =>
  ({
    wrong,
    limited: LIMITED,
    taken: "The account exists already. Reload the page to sign in.",
  })[reason]

/** Null when it worked, and then the browser has its session. */
async function open(result: AccountResult, wrong: string) {
  if (!result.ok) return explain(result.reason, wrong)
  await startLocalSession(await getSession(), result)
  return null
}

/** Create the admin account, with the code printed in the log. */
export async function createAccount(
  _before: AccountFormState,
  form: FormData
): Promise<AccountFormState> {
  if (!isLocalSignInEnabled()) return { error: OFF }
  const input = setupSchema.safeParse(Object.fromEntries(form))
  if (!input.success) return { error: input.error.issues[0].message }
  const { repeat: _, ...account } = input.data
  const error = await open(
    await localAccount.create({ ...account, visitor: await visitor() }),
    "This is not the setup code in the log of the server."
  )
  if (error) return { error }
  redirect("/admin")
}

export async function signIn(
  _before: AccountFormState,
  form: FormData
): Promise<AccountFormState> {
  if (!isLocalSignInEnabled()) return { error: OFF }
  const input = signInSchema.safeParse(Object.fromEntries(form))
  const wrong = "Wrong username or password."
  if (!input.success) return { error: wrong }
  const error = await open(
    await localAccount.signIn({ ...input.data, visitor: await visitor() }),
    wrong
  )
  if (error) return { error }
  redirect("/admin")
}

export async function changePassword(
  _before: AccountFormState,
  form: FormData
): Promise<AccountFormState> {
  const context = await getAuthContext()
  const session = isLocalSignInEnabled() ? await getSession() : null
  if (!context.authenticated || !session?.isLoggedIn || !session.local)
    return { error: "Sign in with the password first." }
  const input = changeSchema.safeParse(Object.fromEntries(form))
  if (!input.success) return { error: input.error.issues[0].message }
  const { current, password } = input.data
  const error = await open(
    await localAccount.changePassword({
      username: session.userInfo?.name ?? "",
      current,
      password,
      visitor: await visitor(),
    }),
    "The current password is wrong."
  )
  return { error, done: error === null }
}
