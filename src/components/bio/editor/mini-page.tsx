import type { CSSProperties } from "react"
import type { BioPagePutInput } from "@/lib/bio-contract"
import { cn } from "@/lib/utils"
import { BioPageView } from "../bio-page-view"
import { type Block, newBlock } from "./model"
import { previewBlock } from "./preview"

const SCALE = 0.32
const samples = ["Portfolio", "Photos", "Contact"].map((title) =>
  newBlock({ title, icon_key: "link", direct_url: "https://example.invalid" })
)

/** The real page, tiny: every choice shows what it does to this very page. */
export function MiniPage({
  page,
  blocks,
  only,
  height = 150,
}: {
  page: BioPagePutInput
  blocks: Block[]
  only?: "header" | "cards"
  height?: number
}) {
  const own = blocks.filter(
    (b) => b.is_active && b.title && ["link", "copy"].includes(b.block_type)
  )
  const cards = [...own, ...samples].slice(0, 3).map((b, index) =>
    previewBlock(
      {
        ...b,
        is_featured: false,
        color: null,
        bento_size: index ? "1x1" : "2x1",
      },
      index
    )
  )
  return (
    <span
      aria-hidden="true"
      inert
      className="relative block w-full overflow-hidden rounded-md"
      style={{ height }}
    >
      <span
        className={cn(
          "absolute top-0 left-0 grid origin-top-left text-left text-base",
          only === "cards" && "[&_header]:hidden!"
        )}
        style={
          {
            width: `${100 / SCALE}%`,
            height: height / SCALE,
            transform: `scale(${SCALE})`,
            // Thin patterns would vanish at this size.
            "--bio-line": 2.5,
            "--bio-viewport": `${height / SCALE}px`,
          } as CSSProperties
        }
      >
        <BioPageView
          page={{
            ...page,
            vcard: null,
            style: {
              ...page.style,
              motion: false,
              share: false,
              scheme: "theme",
            },
          }}
          blocks={only === "header" ? [] : cards}
          still
        />
      </span>
    </span>
  )
}
