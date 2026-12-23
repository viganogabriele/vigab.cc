import { describe, expect, it } from "vitest"
import {
  bioTarget,
  entranceDelays,
  followTrail,
  goesBack,
  moveKind,
} from "./page-moves"

const here = "https://vigab.cc/"

describe("bioTarget", () => {
  it("knows the bio pages of this site", () => {
    expect(bioTarget("https://vigab.cc/p/projects", here)?.pathname).toBe(
      "/p/projects"
    )
    expect(bioTarget("/", `${here}p/projects`)?.pathname).toBe("/")
    expect(bioTarget("?lang=it", `${here}p/cv`)?.search).toBe("?lang=it")
  })

  it("leaves everything else to the browser", () => {
    for (const href of [
      "https://example.com/p/projects",
      "/github?src=bio",
      "/projects",
      "/admin",
      "/p/projects/preview.png",
      "/contact.vcf",
      "/p/projects#work",
      "mailto:a@example.com",
      "/",
    ])
      expect(bioTarget(href, here), href).toBeNull()
  })
})

describe("the way back", () => {
  it("leads to the main page and to the page before", () => {
    expect(goesBack(["/"], "/p/projects")).toBe(false)
    expect(goesBack(["/p/projects"], "/")).toBe(true)
    // By a link or by the button of the browser, it is the same way.
    expect(goesBack(["/p/play", "/p/ember"], "/p/play")).toBe(true)
    expect(goesBack(["/p/play", "/p/ember"], "/p/forest")).toBe(false)
  })

  it("shortens the trail", () => {
    expect(followTrail([], "/")).toEqual(["/"])
    expect(followTrail(["/"], "/")).toEqual(["/"])
    expect(followTrail(["/"], "/p/a")).toEqual(["/", "/p/a"])
    expect(followTrail(["/", "/p/a"], "/")).toEqual(["/"])
  })
})

it("never makes the last card wait for long", () => {
  expect(entranceDelays(3, 100)).toEqual([100, 145, 190])
  expect(entranceDelays(40, 100).at(-1)).toBeLessThan(420)
  expect(entranceDelays(0, 100)).toEqual([])
})

describe("moveKind", () => {
  const usual = {
    still: false,
    chosen: "auto",
    same: false,
    card: true,
  } as const

  it("chooses by itself until the owner of the page does", () => {
    expect(moveKind(usual)).toBe("open")
    expect(moveKind({ ...usual, card: false })).toBe("drift")
    expect(moveKind({ ...usual, same: true })).toBe("same")
    expect(moveKind({ ...usual, chosen: "cube", same: true })).toBe("cube")
  })

  it("only fades for who wants less motion", () => {
    expect(moveKind({ ...usual, still: true, chosen: "cube" })).toBe("fade")
  })
})
