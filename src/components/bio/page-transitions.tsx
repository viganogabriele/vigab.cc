"use client"

import { useRouter } from "next/navigation"
import { useEffect, useLayoutEffect } from "react"
import { bioTarget, MAX_READY_PAGES, moveDirection } from "./page-moves"

/**
 * How long the old page may stay frozen while the new one arrives. Past this it
 * simply appears, without the animation.
 */
const PATIENCE_MS = 250

// Each page mounts its own copy of the component, so what one leaves for the
// next lives here.
let arrived: (() => void) | null = null
/** A link was followed inside the site: the server has not counted the view. */
let uncounted = false
/** The event we send again ourselves, once the old page has been captured. */
let replayed: Event | null = null
let latest = 0
/** The page on screen: the address changes before the page does. */
let shown = ""
/**
 * How far each page was scrolled when it was left. The browser puts the scroll
 * back at once, which is too early while the old page is still there.
 */
const scrolls = new Map<string, number>()
let restoreScroll = false

const address = () => location.pathname + location.search

const mayMove = () =>
  "startViewTransition" in document &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches &&
  document.querySelector<HTMLElement>("main[data-bio-theme]")?.dataset
    .motion === "true"

/** Run `change`, which renders another page, as one animation. */
function move(direction: "forward" | "back", change: () => void) {
  const root = document.documentElement
  const id = ++latest
  root.dataset.bioMove = direction
  scrolls.set(shown, window.scrollY)
  const transition = document.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          if (arrived === done) arrived = null
          resolve()
        }
        const timer = setTimeout(done, PATIENCE_MS)
        arrived = done
        change()
      })
  )
  // A second move skips this one, which rejects `ready`.
  transition.ready.catch(() => {})
  transition.finished
    .catch(() => {})
    .then(() => {
      if (id === latest) delete root.dataset.bioMove
    })
}

/**
 * Next.js renders the page of the history as soon as it hears of it. Hold the
 * event back until the browser has captured the page being left.
 */
function onPopState(event: PopStateEvent) {
  if (
    event === replayed ||
    !event.state?.__NA ||
    !bioTarget(location.href, `${location.origin}/admin`) ||
    // Safari already animates the swipe that goes back.
    (event as { hasUAVisualTransition?: boolean }).hasUAVisualTransition ||
    !mayMove()
  )
    return
  event.stopImmediatePropagation()
  const { state } = event
  move(moveDirection(location.pathname), () => {
    replayed = new PopStateEvent("popstate", { state })
    restoreScroll = true
    window.dispatchEvent(replayed)
  })
}

let listening = false
/**
 * The window calls its listeners in the order they came, so ours must be there
 * before the one of the router, whose effects run after those of the first page.
 * It stays for good: added again after a move, it would come second.
 */
function listenToHistory() {
  if (listening) return
  listening = true
  window.addEventListener("popstate", onPopState)
}

/**
 * The new page is there, but not drawn yet. This and the other functions that
 * change what is shared stay out of the component: React Compiler takes such
 * variables for constants, and may read them after they changed.
 */
function arrive() {
  shown = address()
  const restore = restoreScroll
  restoreScroll = false
  if (!arrived) return
  if (restore)
    window.scrollTo({ top: scrolls.get(shown) ?? 0, behavior: "instant" })
  // The move is the entrance: the cards must not come in a second time.
  const main = document.querySelector("main[data-bio-theme]")
  for (const animation of main?.getAnimations({ subtree: true }) ?? [])
    if (animation.effect?.getTiming().fill === "backwards") animation.finish()
  arrived()
}

function countView(pageId: number) {
  if (!uncounted) return
  uncounted = false
  navigator.sendBeacon(`/bio-views/${pageId}`)
}

/**
 * Opens the other bio pages without loading the site again: they are fetched
 * ahead of time and follow each other in one short animation.
 */
export function PageTransitions({ pageId }: { pageId: number }) {
  const router = useRouter()

  useLayoutEffect(arrive, [])

  useEffect(() => countView(pageId), [pageId])

  useEffect(() => {
    const targetOf = (event: Event) => {
      const link =
        event.target instanceof Element && event.target.closest("a[href]")
      if (!(link instanceof HTMLAnchorElement) || link.target) return null
      return bioTarget(link.href, location.href)
    }
    // Next.js keeps a page for 5 minutes and fetches it only when it is missing.
    const prepare = (url: URL) => router.prefetch(url.pathname + url.search)

    const onIntent = (event: Event) => {
      const url = targetOf(event)
      if (url) prepare(url)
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
      const url = targetOf(event)
      if (!url) return
      event.preventDefault()
      const open = () => {
        uncounted = true
        router.push(url.pathname + url.search)
      }
      if (mayMove()) move(moveDirection(url.pathname), open)
      else open()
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
    listenToHistory()
    return () => {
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
