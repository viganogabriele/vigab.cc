import { getImageProps } from "next/image"
import { preload } from "react-dom"
import { parseEmbed } from "@/lib/bio-embeds"
import type { BioBlock, BioPage } from "@/lib/schemas"
import { isAllowedImageUrl } from "@/lib/validations"
import { cardVariants } from "./bio-presentation"

/** How wide each kind of picture is drawn, for the `sizes` of its image. */
export const PICTURE_SIZES = {
  cover: "(min-width: 640px) 640px, 100vw",
  object: "(min-width: 640px) 420px, 60vw",
  thumbnail: "96px",
  /** The prints behind the first one of a stack. */
  print: "320px",
  /** The pictures of a 3D carousel. */
  ring: "(min-width: 640px) 300px, 200px",
}

type Block = Pick<
  BioBlock,
  "block_type" | "bento_size" | "direct_url" | "image_url" | "look"
>

/** Where the picture of a card goes, if it has one. */
export function cardPicture(block: Block, layout: BioPage["layout_mode"]) {
  const pictured =
    block.block_type === "link" ||
    (block.block_type === "embed" && !!parseEmbed(block.direct_url))
  const picture =
    pictured && block.image_url && isAllowedImageUrl(block.image_url)
      ? block.image_url
      : null
  // A thin strip has room for an icon and a line of words.
  const thin = block.bento_size.endsWith("x0")
  const wanted = block.look?.object ?? "auto"
  const object = !thin && wanted !== "auto" && pictured ? wanted : null
  // A picture fills a card of the grid. A row of the list has room for a small
  // one, where the icon would be.
  const isImage =
    block.block_type === "image" ||
    (!!picture && !object && !thin && layout === "bento")
  const thumbnail = !object && !isImage ? picture : null
  return { picture, object, thin, isImage, thumbnail }
}

/** The first screen or so: the rest loads while scrolling, as always. */
const MAX_PRELOADED = 8

/** Of a page that is being loaded: they compete with its styles and scripts. */
const MAX_FIRST = 3

/**
 * Asks the browser for the pictures of a page before it is shown. The ones of a
 * page load are asked for before the styles say where they go, but only for
 * cards that are the same on every screen: the server does not know which one
 * this is.
 */
export function preloadPictures(
  layout: BioPage["layout_mode"],
  blocks: readonly Block[],
  pageLoad = false
) {
  const wanted = new Map<string, { src: string; sizes: string }>()
  const cards = blocks
    .map((block) => cardVariants(block))
    .filter((variants) => !pageLoad || !variants[0]?.screens)
  for (const { block } of cards.flat()) {
    const { picture, object, isImage } = cardPicture(block, layout)
    const src =
      picture ??
      (isImage && block.image_url && isAllowedImageUrl(block.image_url)
        ? block.image_url
        : null)
    if (!src) continue
    const sizes =
      PICTURE_SIZES[object ? "object" : isImage ? "cover" : "thumbnail"]
    wanted.set(`${src} ${sizes}`, { src, sizes })
    if (object !== "stack") continue
    for (const print of [block.look?.second, block.look?.third])
      if (print)
        wanted.set(`${print} ${PICTURE_SIZES.print}`, {
          src: print,
          sizes: PICTURE_SIZES.print,
        })
  }
  for (const { src, sizes } of [...wanted.values()].slice(
    0,
    pageLoad ? MAX_FIRST : MAX_PRELOADED
  )) {
    const { props } = getImageProps({ src, sizes, alt: "", fill: true })
    preload(props.src, {
      as: "image",
      imageSrcSet: props.srcSet,
      imageSizes: props.sizes,
      fetchPriority: "low",
    })
  }
}
