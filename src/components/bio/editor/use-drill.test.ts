import { describe, expect, it } from "vitest"
import { drillTo } from "./use-drill"

describe("the panels of the editor", () => {
  const to = (path: string[], key: string) => drillTo(path, key, "profile")

  it("go one level down from the list and from the profile", () => {
    expect(to([], "a")).toEqual(["a"])
    expect(to(["profile"], "icon")).toEqual(["profile", "icon"])
  })

  it("swap one card for another without stacking them", () => {
    expect(to(["a"], "b")).toEqual(["b"])
    expect(to(["profile", "icon"], "other")).toEqual(["profile", "other"])
    expect(to(["a"], "a")).toEqual(["a"])
  })

  it("go back up to where they came from", () => {
    expect(to(["profile", "icon"], "profile")).toEqual(["profile"])
  })
})
