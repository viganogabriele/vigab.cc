import { ImageDown, Loader2 } from "lucide-react"
import Image from "next/image"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { BioPagePutInput } from "@/lib/bio-contract"
import { parseEmbed } from "@/lib/bio-embeds"
import {
  BIO_BENTO_SIZES,
  BIO_OBJECTS,
  type BioBlockLook,
  isAllowedImageUrl,
} from "@/lib/validations"
import { resolveBioLook, resolveBioTheme } from "../bio-presentation"
import { CardObject } from "../card-object"
import { fetchCover } from "./api"
import { CornerArt, lookOptions } from "./design-panel"
import {
  BlockGlyph,
  Choice,
  ColorField,
  Field,
  IconField,
  ImageField,
  More,
  SwitchField,
} from "./fields"
import { MiniPage } from "./mini-page"
import { type Block, pictureSource, withLook } from "./model"

const sizeNames: Record<Block["bento_size"], string> = {
  "1x1": "Small",
  "2x1": "Wide",
  "1x2": "Tall",
  "2x2": "Large",
  "4x1": "Full",
}

const objectNames: Record<BioBlockLook["object"], string> = {
  auto: "Flat",
  screen: "Screen",
  phone: "Phone",
  cube: "Cube",
  record: "Record",
}

function SizeArt({ size }: { size: string }) {
  const [columns, rows] = size.split("x").map(Number)
  return (
    <span aria-hidden="true" className="grid grid-cols-4 gap-0.5">
      {Array.from({ length: 8 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed drawing
          key={i}
          className={
            i % 4 < columns && Math.floor(i / 4) < rows
              ? "size-1.5 rounded-[2px] bg-foreground"
              : "size-1.5 rounded-[2px] bg-foreground/20"
          }
        />
      ))}
    </span>
  )
}

type Props = {
  block: Block
  page: BioPagePutInput
  /** Where the short link of the card leads. */
  destination?: string
  update: (change: Partial<Block>, tag?: string) => void
}

/** One thing in 3D, still, with what this card would show on it. */
function ObjectArt({
  object,
  block,
  page,
}: Pick<Props, "block" | "page"> & { object: BioBlockLook["object"] }) {
  const picture =
    block.image_url && isAllowedImageUrl(block.image_url)
      ? block.image_url
      : null
  const glyph = <BlockGlyph name={block.icon_key ?? "link"} />
  return (
    <span
      aria-hidden="true"
      className="grid h-16 w-full"
      style={resolveBioLook(page, "dark").vars}
    >
      {object === "auto" ? (
        <span className="relative grid h-10 w-14 place-self-center overflow-hidden rounded-md bg-(--bio-accent) text-(--bio-on-accent)">
          {picture ? (
            <Image
              src={picture}
              alt=""
              fill
              sizes="56px"
              className="object-cover"
            />
          ) : (
            <span className="place-self-center">{glyph}</span>
          )}
        </span>
      ) : (
        <CardObject shape={object} picture={picture} playable={false}>
          {glyph}
        </CardObject>
      )}
    </span>
  )
}

/** The picture of a card, and the thing in 3D that shows it. */
export function CardPicture({
  block,
  page,
  destination,
  update,
  onCover,
}: Props & { onCover: (url: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const source = pictureSource(block, destination)

  const take = async () => {
    if (!source || busy) return
    setBusy(true)
    setError("")
    try {
      onCover(await fetchCover(source))
    } catch (e) {
      setError(e instanceof Error ? e.message : "No picture found.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <Choice<BioBlockLook["object"]>
        label="Show it as"
        value={block.look?.object ?? "auto"}
        options={(["auto", ...BIO_OBJECTS] as const).map((object) => ({
          value: object,
          label: objectNames[object],
          art: <ObjectArt object={object} block={block} page={page} />,
        }))}
        onChange={(object) => {
          update({ look: withLook(block, { object }) })
          // A video or a song always has a cover: no need to ask for it.
          if (
            object !== "auto" &&
            !block.image_url &&
            parseEmbed(block.direct_url)
          )
            void take()
        }}
      />
      <ImageField
        label="Picture"
        value={block.image_url}
        maxSize={1280}
        onChange={(image_url) =>
          update({ image_url, ...(!image_url && { image_alt: null }) })
        }
      />
      <div className="space-y-1.5">
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={!source || busy}
          aria-busy={busy}
          onClick={() => void take()}
        >
          {busy ? <Loader2 className="animate-spin" /> : <ImageDown />} Take it
          from the link
        </Button>
        <p
          role={error ? "alert" : undefined}
          className={
            error ? "text-xs text-destructive" : "text-xs text-muted-foreground"
          }
        >
          {error ||
            "The cover of a video or song, or the preview of a site. A copy is kept here."}
        </p>
      </div>
      {block.image_url && (block.look?.object ?? "auto") === "auto" && (
        <Field label="Picture description">
          {(id) => (
            <Input
              id={id}
              maxLength={140}
              placeholder="Leave empty if it is only decoration"
              value={block.image_alt ?? ""}
              onChange={(e) =>
                update({ image_alt: e.target.value || null }, "image_alt")
              }
            />
          )}
        </Field>
      )}
    </div>
  )
}

/** Which cards can show a picture that is not their whole content. */
export const canHavePicture = (type: Block["block_type"]) =>
  type === "link" || type === "embed"

/** Everything that makes one card different from the others. */
export function CardLook({
  block,
  page,
  update,
}: Pick<Props, "block" | "page" | "update">) {
  const type = block.block_type
  const cards = block.look?.cards ?? "auto"
  const corners = block.look?.corners ?? "auto"
  return (
    <div className="space-y-5">
      {page.layout_mode === "bento" && (
        <Choice
          label="Size"
          value={block.bento_size}
          options={BIO_BENTO_SIZES.map((value) => ({
            value,
            label: sizeNames[value],
            art: <SizeArt size={value} />,
          }))}
          onChange={(bento_size) => update({ bento_size })}
        />
      )}
      <Choice<BioBlockLook["cards"]>
        label="Style of this card"
        columns={5}
        value={cards}
        options={[["auto", "Page"] as const, ...lookOptions.cards].map(
          ([value, label]) => ({
            value,
            label,
            art: (
              <MiniPage
                exact
                page={page}
                blocks={[
                  {
                    ...block,
                    bento_size: "2x1",
                    look: withLook(block, { cards: value, object: "auto" }),
                    // Without the art of players, which would cover the style.
                    ...(canHavePicture(type) && {
                      block_type: "link",
                      image_url: null,
                      url_id: null,
                      direct_url: "https://example.invalid",
                      icon_key: block.icon_key ?? "link",
                    }),
                  },
                ]}
                only="cards"
                height={54}
              />
            ),
          })
        )}
        onChange={(value) =>
          update({ look: withLook(block, { cards: value }) })
        }
      />
      <Choice<BioBlockLook["corners"]>
        label="Corners"
        value={corners}
        options={[
          { value: "auto", label: "Page" },
          ...lookOptions.corners.map(([value, label]) => ({
            value,
            label,
            art: <CornerArt value={value} />,
          })),
        ]}
        onChange={(value) =>
          update({ look: withLook(block, { corners: value }) })
        }
      />
      {type !== "image" && (
        <ColorField
          label="Card color"
          value={block.color}
          fallback={
            resolveBioTheme(page.theme_preset, page.accent_color).accent
          }
          resetLabel="Use the theme color"
          onChange={(color) => update({ color }, "color")}
        />
      )}
      <SwitchField
        label="Featured"
        hint={
          type === "image"
            ? "Adds a star."
            : "Adds a star and makes the card stand out."
        }
        checked={block.is_featured}
        onChange={(is_featured) => update({ is_featured })}
      />
      <IconPart block={block} update={update} />
    </div>
  )
}

export function IconPart({ block, update }: Pick<Props, "block" | "update">) {
  return (
    <More
      title="Icon"
      summary={block.icon_key ? <BlockGlyph name={block.icon_key} /> : "None"}
    >
      <IconField
        value={block.icon_key}
        onChange={(icon_key) => update({ icon_key })}
      />
    </More>
  )
}
