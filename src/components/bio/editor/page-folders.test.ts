import { describe, expect, it } from "vitest"
import type { BioPageSummary } from "@/lib/bio-contract"
import { toFolders } from "./page-folders"

const page = (
  slug: string | null,
  project: string | null = null,
  display_name = "Name"
) => ({ slug, project, display_name }) as BioPageSummary

const names = (search?: string) => {
  const { loose, folders } = toFolders(
    [
      page(null, "Mine"),
      page("anna", "others", "Anna Rossi"),
      page("cv"),
      page("meet", "Mine"),
      page("marco", "others"),
    ],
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
})
