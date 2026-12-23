import { describe, expect, it } from "vitest"
import type { BioPageSummary } from "@/lib/bio-contract"
import { dropAt, folderId, MAIN, movePage, toFolders } from "./page-folders"

const page = (
  slug: string | null,
  project: string | null = null,
  display_name = "Name"
) => ({ slug, project, display_name }) as BioPageSummary

const names = (search?: string, order?: string[]) => {
  const { loose, folders } = toFolders(
    [
      page(null, "Mine"),
      page("anna", "others", "Anna Rossi"),
      page("cv"),
      page("meet", "Mine"),
      page("marco", "others"),
    ],
    order,
    search
  )
  return [
    loose.map((p) => p.slug),
    ...folders.map((f) => [f.name, ...f.pages.map((p) => p.slug)]),
  ]
}

describe("toFolders", () => {
  it("makes a folder of each project and leaves the main page out", () => {
    expect(names()).toEqual([
      ["cv"],
      ["Mine", "meet"],
      ["others", "anna", "marco"],
    ])
  })

  it("searches address, name and project", () => {
    expect(names("/me")).toEqual([[], ["Mine", "meet"]])
    expect(names("others ROSSI")).toEqual([[], ["others", "anna"]])
    expect(names("nothing")).toEqual([[]])
  })

  it("follows the order given, also for empty folders", () => {
    expect(names("", ["others", "New"])).toEqual([
      ["cv"],
      ["others", "anna", "marco"],
      ["New"],
      ["Mine", "meet"],
    ])
    expect(names("anna", ["New", "others"])).toEqual([[], ["others", "anna"]])
  })
})

describe("dragging", () => {
  const pages = [
    page("a"),
    page("b"),
    page("c", "One"),
    page("d", "One"),
    page("e", "Two"),
  ]
  const folders = toFolders(pages, ["One", "Two", "Empty"])
  const at = (id: string, on: string, side: "top" | "bottom" | "in") =>
    dropAt(folders, id, { id: on, side })

  it("puts a page beside another one", () => {
    const to = (project: string | null, before: string | null) => ({
      type: "page",
      project,
      before,
    })
    expect(at("a", "d", "top")).toEqual(to("One", "d"))
    expect(at("a", "d", "bottom")).toEqual(to("One", null))
    expect(at("d", "c", "top")).toEqual(to("One", "c"))
    expect(at("c", MAIN, "bottom")).toEqual(to(null, "a"))
    expect(at("a", folderId("One"), "in")).toEqual(to("One", "c"))
    expect(at("a", folderId("Empty"), "in")).toEqual(to("Empty", null))
  })

  it("does nothing where the page or the folder already is", () => {
    expect(at("a", "b", "top")).toBeNull()
    expect(at("b", "a", "bottom")).toBeNull()
    expect(at("a", MAIN, "bottom")).toBeNull()
    expect(at("d", folderId("One"), "in")).toBeNull()
    expect(at(folderId("One"), folderId("Two"), "top")).toBeNull()
    expect(at(folderId("Empty"), folderId("Empty"), "bottom")).toBeNull()
  })

  it("puts folders in order", () => {
    expect(at(folderId("Empty"), folderId("One"), "top")).toEqual({
      type: "folder",
      before: "One",
    })
    expect(at(folderId("One"), folderId("Empty"), "bottom")).toEqual({
      type: "folder",
      before: null,
    })
  })

  it("shows the move before it is saved", () => {
    const slugs = (...args: Parameters<typeof movePage>) =>
      toFolders(movePage(...args)).folders[0].pages.map((p) => p.slug)
    expect(slugs(pages, "a", "One", "d")).toEqual(["c", "a", "d"])
    expect(slugs(pages, "c", "One", null)).toEqual(["d", "c"])
  })
})
