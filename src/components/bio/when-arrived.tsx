"use client"

import { type ReactNode, use } from "react"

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
 */
export function WhenArrived({ children }: { children: ReactNode }) {
  if (arrived) use(arrived)
  return children
}
