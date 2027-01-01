import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8")

// The browser of every visitor would contact that host, on every page. The
// privacy page promises otherwise; load fonts with next/font instead.
it("imports no stylesheet from another host", () => {
  expect(css).toContain('@import "tailwindcss"')
  expect(css).not.toMatch(/@import\s+(?:url\(\s*)?["']?\s*(?:https?:)?\/\//i)
})

// In portrait and hero headers the name overlaps the photo; keeping
// `bio-profile` above `bio-photo` and unclipped avoids a two-phase flash when
// leaving a page with a different portrait size.
it("keeps bio-profile above bio-photo and unclipped during same-scene moves", () => {
  expect(css).toMatch(
    /html\[data-bio-move="same"\][^{]*::view-transition-group\(bio-profile\)\s*\{[^}]*z-index:\s*1/
  )
  expect(css).toMatch(
    /::view-transition-old\(bio-profile\),\s*html\[data-bio-move="same"\]::view-transition-new\(bio-profile\)\s*\{[^}]*inline-size:\s*auto;[^}]*block-size:\s*auto;/
  )
  expect(css).toContain(
    'html[data-bio-move="same"][data-bio-profile-old="start"]::view-transition-old(bio-profile)'
  )
  expect(css).toContain(
    'html[data-bio-move="same"][data-bio-profile-new="start"]::view-transition-new(bio-profile)'
  )
})
