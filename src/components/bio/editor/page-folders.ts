import type { BioPageSummary } from "@/lib/bio-contract"

export type SubPage = BioPageSummary & { slug: string }
export type PageFolder = { name: string; pages: SubPage[] }

/**
 * The pages under the main one, as folders: one for each project, by name, and
 * apart those without a project. `search` looks at address, name and project.
 */
export function toFolders(pages: BioPageSummary[], search = "") {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const loose: SubPage[] = []
  const folders = new Map<string, SubPage[]>()
  for (const page of pages) {
    if (page.slug === null) continue
    const text =
      `/${page.slug} ${page.display_name} ${page.project ?? ""}`.toLowerCase()
    if (!words.every((word) => text.includes(word))) continue
    const found = { ...page, slug: page.slug }
    if (!page.project) loose.push(found)
    else
      folders.set(page.project, [...(folders.get(page.project) ?? []), found])
  }
  return {
    loose,
    folders: [...folders]
      .map(([name, pages]): PageFolder => ({ name, pages }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}
