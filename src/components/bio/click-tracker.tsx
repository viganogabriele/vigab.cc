"use client"

import { useEffect, useLayoutEffect } from "react"
import { applyPace, watchPace } from "./pace"
import { awaitPictures } from "./pictures-arrive"
import { restCards } from "./rest"

/**
 * What the public page does by itself: counts clicks on its blocks, without
 * identifying anyone, shows which pictures are still on their way, starts
 * the effects of the looks that need them, stops what moves out of sight, and
 * makes the page lighter where the device cannot keep up.
 */
export function ClickTracker() {
  // Before the first paint of a page opened from another one.
  useLayoutEffect(() => {
    const page = document.querySelector<HTMLElement>("main[data-bio-theme]")
    if (!page) return
    applyPace(page)
    return awaitPictures(page)
  }, [])
  useEffect(() => {
    const count = (event: MouseEvent) => {
      // auxclick also fires for the right button, which opens nothing.
      if (event.button > 1 || !(event.target instanceof Element)) return
      const block = event.target.closest<HTMLElement>(
        "a[data-block-id], button[data-block-id]"
      )
      // The beacon survives the page being closed by the click itself.
      if (block) navigator.sendBeacon(`/bio-clicks/${block.dataset.blockId}`)
    }
    // Only the pages with something that leans download what makes it lean.
    const page = document.querySelector<HTMLElement>(
      '[data-bio-theme]:is([data-depth="tilt"], :has([data-object]))'
    )
    let stop: (() => void) | undefined
    let gone = false
    if (page?.dataset.motion === "true")
      import("./tilt").then(({ startTilt }) => {
        if (!gone) stop = startTilt(page)
      })
    const main = document.querySelector<HTMLElement>("main[data-bio-theme]")
    const unwatch =
      main &&
      watchPace(main, () => {
        gone = true
        stop?.()
      })
    const wake = main?.dataset.motion === "true" ? restCards(main) : undefined
    document.addEventListener("click", count)
    document.addEventListener("auxclick", count)
    return () => {
      gone = true
      stop?.()
      unwatch?.()
      wake?.()
      document.removeEventListener("click", count)
      document.removeEventListener("auxclick", count)
    }
  }, [])
  return null
}
