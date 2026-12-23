import type { BioPageSummary } from "@/lib/bio-contract"

export type SubPage = BioPageSummary & { slug: string }
export type PageFolder = { name: string; pages: SubPage[] }
type Folders = { loose: SubPage[]; folders: PageFolder[] }

/**
 * The pages under the main one, as folders: one for each project, in `order`
 * and then by name, and apart those without a project. `search` looks at
 * address, name and project, and leaves out folders where nothing is found.
 */
export function toFolders(
  pages: BioPageSummary[],
  order: string[] = [],
  search = ""
): Folders {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const loose: SubPage[] = []
  const folders = new Map<string, SubPage[]>(order.map((name) => [name, []]))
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
  const place = (name: string) => {
    const index = order.indexOf(name)
    return index < 0 ? order.length : index
  }
  return {
    loose,
    folders: [...folders]
      .map(([name, pages]): PageFolder => ({ name, pages }))
      .filter(({ pages }) => !words.length || pages.length)
      .sort(
        (a, b) => place(a.name) - place(b.name) || a.name.localeCompare(b.name)
      ),
  }
}

/** Puts a page in a project before another one of it, or last with `null`. */
export function movePage(
  pages: BioPageSummary[],
  slug: string,
  project: string | null,
  before: string | null
): BioPageSummary[] {
  const page = pages.find((p) => p.slug === slug)
  if (!page) return pages
  const others = pages.filter((p) => p !== page)
  const index = others.findIndex((p) => p.slug === before)
  return others.toSpliced(
    before === null || index < 0 ? others.length : index,
    0,
    {
      ...page,
      project,
    }
  )
}

/* Dragging in the list. Slugs hold neither of these characters. */

export const MAIN = "/"
export const NEW_FOLDER = "+"
export const folderId = (name: string) => `:${name}`
export const folderOf = (id: string) => (id[0] === ":" ? id.slice(1) : null)

/** Where the list shows that something would go. */
export type Mark = { id: string; side: "top" | "bottom" | "in" }
export type Drop =
  | { type: "page"; project: string | null; before: string | null }
  | { type: "folder"; before: string | null }
  | { type: "new" }

/** What dropping `id` at a mark does; null when nothing would change. */
export function dropAt(
  { loose, folders }: Folders,
  id: string,
  mark: Mark
): Drop | null {
  const target = folderOf(mark.id)
  const dragged = folderOf(id)
  if (dragged !== null) {
    const names = folders.map(({ name }) => name)
    const from = names.indexOf(dragged)
    const to =
      mark.side === "bottom" ? names.length : names.indexOf(target ?? "")
    if (to < 0 || to === from || to === from + 1) return null
    return { type: "folder", before: names[to] ?? null }
  }
  if (mark.id === NEW_FOLDER) return { type: "new" }

  const group =
    mark.id === MAIN
      ? { name: null, pages: loose }
      : target !== null
        ? folders.find(({ name }) => name === target)
        : [{ name: null, pages: loose }, ...folders].find(({ pages }) =>
            pages.some(({ slug }) => slug === mark.id)
          )
  if (!group) return null
  const slugs = group.pages.map(({ slug }) => slug)
  const from = slugs.indexOf(id)
  // A folder and the main page take it at the top, where it is seen.
  const row = slugs.indexOf(mark.id)
  const to = row < 0 ? 0 : row + (mark.side === "bottom" ? 1 : 0)
  if (from >= 0 && (to === from || to === from + 1 || target !== null))
    return null
  return { type: "page", project: group.name, before: slugs[to] ?? null }
}
