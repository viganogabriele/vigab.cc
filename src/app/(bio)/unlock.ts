"use server"

import { cookies, headers } from "next/headers"
import { analyticsService } from "@/lib/analytics-service"
import { getPublicBioCached } from "@/lib/bio-cache"
import { bioService } from "@/lib/bio-service"
import { extractIp } from "@/lib/request-ip"
import { isPlainHttp } from "@/lib/site"
import { pageLockCookie } from "./lock-cookie"

export type UnlockState = "wrong" | "limited" | null

/** Check the password of a page; the right one opens it in this browser. */
export async function unlockPage(
  slug: string | null,
  _before: UnlockState,
  form: FormData
): Promise<UnlockState> {
  const password = form.get("password")
  if (typeof password !== "string" || !password || password.length > 128)
    return "wrong"
  const page = await getPublicBioCached(typeof slug === "string" ? slug : null)
  if (!page?.lock) return null
  const { id } = page.page
  const result = await bioService.checkPassword(
    id,
    password,
    analyticsService.hashVisitor(
      `bio-password:${id}`,
      extractIp(await headers())
    )
  )
  if (result !== "ok")
    return result
    // Setting a cookie renders the page again, now with its content.
  ;(await cookies()).set(pageLockCookie(id), page.lock, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && !isPlainHttp(),
    sameSite: "lax",
    path: "/",
  })
  return null
}
