import { cookies } from "next/headers"
import { getPublicBioCached } from "@/lib/bio-cache"
import { pageLockCookie } from "./lock-cookie"

/** Whether this browser gave the password that the page has now. */
export async function hasOpened(pageId: number, lock: string) {
  return (await cookies()).get(pageLockCookie(pageId))?.value === lock
}

/** A page this visitor can read: without a password, or with it given. */
export async function getOpenedBio(slug: string | null) {
  const bio = await getPublicBioCached(slug)
  return bio && (!bio.lock || (await hasOpened(bio.page.id, bio.lock)))
    ? bio
    : null
}
