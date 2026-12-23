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
