import { arrayMove } from "@dnd-kit/sortable"
import type { BioBlockApiResponse } from "@/lib/bio-contract"
import { bioPageSchema } from "@/lib/validations"

export function pageBody(page: unknown, decorative: boolean) {
  const body = bioPageSchema.strip().parse(page)
  if (body.avatar_url && !decorative && !body.avatar_alt.trim())
    throw Error("Describe the avatar or mark it decorative.")
  if (decorative) body.avatar_alt = ""
  return body
}
export function normalize(block: BioBlockApiResponse) {
  return {
    ...block,
    url_id: "url_id" in block ? block.url_id : null,
    short_code: "short_code" in block ? block.short_code : null,
    opaque: "hasShortLink" in block,
  }
}
export const emptyBlock = {
  id: 0,
  block_type: "link",
  title: "",
  subtitle: null,
  content: null,
  bento_size: "2x1",
  is_active: true,
  is_featured: false,
  starts_at: null,
  ends_at: null,
  icon_key: null,
  url_id: null,
  direct_url: null,
  short_code: null,
  opaque: false,
  position: 0,
} as const
export type Block = {
  -readonly [K in keyof typeof emptyBlock]: ReturnType<typeof normalize>[K]
}
export function blockBody(b: Block) {
  const {
    title,
    subtitle,
    content,
    bento_size,
    is_active,
    is_featured,
    icon_key,
    block_type,
    url_id,
    direct_url,
  } = b
  return {
    title,
    subtitle,
    content,
    bento_size,
    is_active,
    is_featured,
    icon_key,
    block_type,
    ...(b.opaque ? {} : { url_id, direct_url }),
  }
}
export function linkedIds(blocks: Pick<Block, "url_id">[]) {
  return [...new Set(blocks.flatMap((b) => (b.url_id ? [b.url_id] : [])))].sort(
    (a, b) => a - b
  )
}
export function reorder(blocks: Block[], from: number, to: number) {
  if (from < 0 || to < 0 || from >= blocks.length || to >= blocks.length)
    return blocks
  return arrayMove(blocks, from, to).map((b, position) => ({ ...b, position }))
}
