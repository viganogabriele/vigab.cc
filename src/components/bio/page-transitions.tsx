"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useEffect } from "react"
import { beginMove } from "./page-move"
import { bioTarget, MAX_READY_PAGES, VIEW_MARKS } from "./page-moves"

/** The last address whose view was counted. The server counts page loads. */
let counted: string | null = null

/** Links, Back and Forward: all of them loaded, and counted, a page before. */
function countView(pageId: number, here: string, byServer: boolean) {
  const first = counted === null
  if (counted === here) return
  counted = here
  // A page behind a password arrives after the one that asked for it.
  if (first && byServer) return
  // The names in the address say where the visit came from (`?src=cv`).
  const asked = new URLSearchParams(here.split("?")[1])
  const marks = new URLSearchParams()
  for (const name of VIEW_MARKS) {
    const mark = asked.get(name)
    if (mark) marks.set(name, mark)
  }
  navigator.sendBeacon(`/bio-views/${pageId}?${marks}`)
}

/**
 * Opens the other bio pages without loading the site again: they are fetched
 * ahead of time and follow each other in one animation (`page-move.ts`).
 */
export function PageTransitions({
  pageId,
  byServer,
}: {
  pageId: number
  /** Whether the server counted this view, because it was a page load. */
  byServer: boolean
}) {
  const router = useRouter()
  const path = usePathname()
  const query = useSearchParams().toString()
  // Some moves keep the page mounted: another language, `?src=`, `/links`.
  const here = query ? `${path}?${query}` : path

  useEffect(() => countView(pageId, here, byServer), [pageId, here, byServer])

  useEffect(() => {
    const targetOf = (event: Event) => {
      const link =
        event.target instanceof Element && event.target.closest("a[href]")
      if (!(link instanceof HTMLAnchorElement) || link.target) return null
      const url = bioTarget(link.href, location.href)
      return url && { url, link }
    }
    // Next.js keeps a page for 5 minutes and fetches it only when it is missing.
    const prepare = (url: URL) => router.prefetch(url.pathname + url.search)

    const onIntent = (event: Event) => {
      const target = targetOf(event)
      if (target) prepare(target.url)
    }
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const target = targetOf(event)
      if (!target) return
      event.preventDefault()
      beginMove(target.url, { link: target.link })
      router.push(target.url.pathname + target.url.search)
    }
    const prepareAll = () => {
      const { connection } = navigator as {
        connection?: { saveData?: boolean }
      }
      if (connection?.saveData) return
      const ready = new Set<string>()
      for (const link of document.querySelectorAll<HTMLAnchorElement>(
        "main[data-bio-theme] a[href]"
      )) {
        const url = bioTarget(link.href, location.href)
        if (!url || ready.has(url.href)) continue
        ready.add(url.href)
        prepare(url)
        if (ready.size === MAX_READY_PAGES) break
      }
    }
    // After the pictures of this page, which matter more.
    let timer: ReturnType<typeof setTimeout> | undefined
    const whenLoaded = () => {
      timer = setTimeout(prepareAll, 100)
    }
    if (document.readyState === "complete") whenLoaded()
    else window.addEventListener("load", whenLoaded, { once: true })

    document.addEventListener("pointerover", onIntent, { passive: true })
    document.addEventListener("touchstart", onIntent, { passive: true })
    document.addEventListener("focusin", onIntent)
    document.addEventListener("click", onClick)
    // The browser would scroll the page being left, which is still there.
    history.scrollRestoration = "manual"
    const letBrowserScroll = () => {
      history.scrollRestoration = "auto"
    }
    window.addEventListener("pagehide", letBrowserScroll)
    return () => {
      letBrowserScroll()
      window.removeEventListener("pagehide", letBrowserScroll)
      clearTimeout(timer)
      window.removeEventListener("load", whenLoaded)
      document.removeEventListener("pointerover", onIntent)
      document.removeEventListener("touchstart", onIntent)
      document.removeEventListener("focusin", onIntent)
      document.removeEventListener("click", onClick)
    }
  }, [router])
  return null
}
