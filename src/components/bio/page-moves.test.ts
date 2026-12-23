import { describe, expect, it } from "vitest"
import { bioTarget, moveDirection } from "./page-moves"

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

it("goes back towards the main page", () => {
  expect(moveDirection("/p/projects")).toBe("forward")
  expect(moveDirection("/")).toBe("back")
})
