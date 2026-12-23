"use client"

import { type ReactNode, use, useLayoutEffect } from "react"
import { holdPage, land, type PageLook } from "./page-move"

/** Resolves when the browser has read the whole page. Null when it already had. */
const arrived =
  typeof document === "undefined" || document.readyState !== "loading"
    ? null
    : new Promise<void>((resolve) => {
        document.addEventListener(
          "DOMContentLoaded",
          // One turn later, React has read what came with the end of the page.
          () => setTimeout(resolve),
          { once: true }
        )
      })

/**
 * Makes React wait for all the data of a page before it takes over its HTML.
 * The data of a long page comes in pieces. When the only child of an element
 * is in a piece that is still missing, React loses its place in the HTML
 * (error 418), throws the page away and draws it again.
 *
 * A page opened from another one waits here too, until the browser has captured
 * the page it replaces (`page-move.ts`).
 */
export function WhenArrived({
  look,
  children,
}: {
  look: PageLook
  children: ReactNode
}) {
  // What `holdPage()` answers changes without any of the props changing.
  "use no memo"
  if (arrived) use(arrived)
  const held = holdPage(look)
  if (held) use(held)
  // Every time the server sends a page, also when this one stays mounted:
  // another language, `?src=`.
  useLayoutEffect(() => land(look), [look])
  return children
}
