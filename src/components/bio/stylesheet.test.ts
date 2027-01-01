import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const css = readFileSync(
  new URL("./bio-page-view.module.css", import.meta.url),
  "utf8"
)

it("gives every animation its own name", () => {
  // The last one of two replaces the other everywhere, without a warning.
  const names = [...css.matchAll(/@keyframes ([\w-]+)/g)].map(
    ([, name]) => name
  )
  expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([])
})

it("keeps 2x2 list and carousel bento cards spanning two rows after the panel reset", () => {
  const panelReset = css.indexOf("grid-row: auto;")
  const spanRule = css.indexOf(
    '.card:is([data-kind="list"], [data-kind="carousel"])[data-size="2x2"]'
  )
  expect(panelReset).toBeGreaterThan(-1)
  expect(spanRule).toBeGreaterThan(panelReset)
  expect(css.slice(spanRule, spanRule + 220)).toContain("grid-row: span 2;")
})

it("places the hero QR button at the top, above the bottom mask fade", () => {
  const heroBtn = css.match(/\.hero\s+\.photoButton\s*>\s*span\s*\{([^}]+)\}/)
  expect(heroBtn?.[1]).toMatch(/inset:\s*16px\s+16px\s+auto\s+auto/)
})
