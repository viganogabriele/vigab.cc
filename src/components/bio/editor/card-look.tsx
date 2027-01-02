import { ImageDown, Loader2, Monitor, Smartphone, Tablet } from "lucide-react"
import Image from "next/image"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Segmented } from "@/components/ui/segmented"
import type { BioPagePutInput } from "@/lib/bio-contract"
import { cn } from "@/lib/utils"
import {
  BIO_BENTO_SIZES,
  BIO_EFFECTS,
  BIO_OBJECTS,
  BIO_QR_SIZES,
  type BioBlockLook,
  type BioPhoneLook,
  isAllowedImageUrl,
} from "@/lib/validations"
import {
  type BioScreen,
  resolveBioLook,
  resolveBioTheme,
  showsOn,
} from "../bio-presentation"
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
import {
  type Block,
  phoneLook,
  pictureSource,
  tabletLook,
  withLook,
  withPresence,
  withScreen,
} from "./model"

export const sizeNames: Record<Block["bento_size"], string> = {
  "1x1": "Small",
  "2x1": "Wide",
  "1x2": "Tall",
  "2x2": "Large",
  "4x1": "Full",
  "2x0": "Thin",
  "4x0": "Thin full",
}

const objectNames: Record<BioBlockLook["object"], string> = {
  auto: "Flat",
  screen: "Screen",
  phone: "Phone",
  laptop: "Laptop",
  cube: "Cube",
  record: "Record",
  book: "Book",
  coin: "Coin",
  stack: "Prints",
  document: "Document",
  globe: "Globe",
  monitor: "Monitor",
  tv: "Old TV",
  pass: "Badge",
  card: "Card",
  gem: "Gem",
  cassette: "Cassette",
}

const effectNames: Record<BioBlockLook["effect"], string> = {
  auto: "Still",
  float: "Float",
  pulse: "Pulse",
  wiggle: "Wiggle",
  shine: "Shine",
  swing: "Swing",
  jelly: "Jelly",
  turn: "Turn",
}

/** The place a card takes in the grid; "x0" is half a row. */
function SizeArt({ size }: { size: string }) {
  const [columns, rows] = size.split("x").map(Number)
  return (
    <span aria-hidden="true" className="grid h-3.5 grid-cols-4 gap-0.5">
      {Array.from({ length: 8 }, (_, i) => {
        const on = i % 4 < columns && Math.floor(i / 4) < (rows || 1)
        if (!rows && i >= 4) return null
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed drawing
            key={i}
            className={cn(
              "w-1.5 rounded-[2px]",
              rows ? "h-1.5" : "h-[3px]",
              on ? "bg-foreground" : "bg-foreground/20"
            )}
          />
        )
      })}
    </span>
  )
}

const screenHints: Record<BioScreen, string> = {
  desktop: "For every screen, unless you choose otherwise under the others.",
  tablet:
    "Only for tablets. What you leave as “Desktop” follows large screens.",
  phone: "Only for phones. What you leave as “Desktop” follows large screens.",
}

/** What tablets or phones do differently; nothing for large screens. */
const lookOn = (block: Block, screen: BioScreen) =>
  screen === "desktop"
    ? null
    : screen === "phone"
      ? phoneLook(block)
      : tabletLook(block)

/** Which screens the look being changed is for. */
function ScreenSwitch({
  screen,
  setScreen,
}: {
  screen: BioScreen
  setScreen: (screen: BioScreen) => void
}) {
  return (
    <div className="space-y-1.5">
      <Segmented
        label="Which screens to change"
        className="w-full"
        value={screen}
        options={[
          { value: "phone", label: "Phone", icon: <Smartphone /> },
          {
            value: "tablet",
            label: "Tablet",
            icon: <Tablet className="rotate-90" />,
          },
          { value: "desktop", label: "Desktop", icon: <Monitor /> },
        ]}
        onChange={setScreen}
      />
      <p className="text-xs text-muted-foreground">{screenHints[screen]}</p>
    </div>
  )
}

type Props = {
  block: Block
  page: BioPagePutInput
  /** Where the short link of the card leads. */
  destination?: string
  update: (change: Partial<Block>, tag?: string) => void
}

type ScreenProps = {
  screen: BioScreen
  setScreen: (screen: BioScreen) => void
}

/** A list has one width, so only the height of a card can be chosen. */
const listHeight = (size: BioPhoneLook["size"]) =>
  size === "auto" ? size : size.endsWith("x0") ? "2x0" : "2x1"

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
  screen,
  setScreen,
}: Props & ScreenProps & { onCover: (url: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const source = pictureSource(block, destination)
  const own = lookOn(block, screen)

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
      <ScreenSwitch screen={screen} setScreen={setScreen} />
      {screen === "desktop" || !own ? (
        <Choice<BioBlockLook["object"]>
          label="Show it as"
          value={block.look?.object ?? "auto"}
          columns={5}
          options={(["auto", ...BIO_OBJECTS] as const).map((object) => ({
            value: object,
            label: objectNames[object],
            art: <ObjectArt object={object} block={block} page={page} />,
          }))}
          onChange={(object) => update({ look: withLook(block, { object }) })}
        />
      ) : (
        <Choice<BioPhoneLook["object"]>
          label={`Show it on ${screen}s as`}
          value={own.object}
          columns={5}
          options={(["auto", "none", ...BIO_OBJECTS] as const).map(
            (object) => ({
              value: object,
              label:
                object === "auto"
                  ? "Desktop"
                  : objectNames[object === "none" ? "auto" : object],
              art: (
                <ObjectArt
                  object={
                    object === "auto"
                      ? (block.look?.object ?? "auto")
                      : object === "none"
                        ? "auto"
                        : object
                  }
                  block={block}
                  page={page}
                />
              ),
            })
          )}
          onChange={(object) =>
            update({ look: withScreen(block, screen, { object }) })
          }
        />
      )}
      {screen === "phone" ? (
        <ImageField
          label="Phone picture"
          maxSize={1600}
          value={block.look?.phone_image ?? null}
          onChange={(url) =>
            update({ look: withLook(block, { phone_image: url ?? undefined }) })
          }
        />
      ) : (
        [block.look, block.look?.phone, block.look?.tablet].some(
          (part) => part?.object === "stack"
        ) &&
        (["second", "third"] as const).map((key) => (
          <ImageField
            key={key}
            label={key === "second" ? "Second picture" : "Third picture"}
            value={block.look?.[key] ?? null}
            maxSize={1600}
            onChange={(url) =>
              update({ look: withLook(block, { [key]: url ?? undefined }) })
            }
          />
        ))
      )}
      {(block.look?.object ?? "auto") !== "auto" && (
        <SwitchField
          label="In the middle of wide cards"
          hint="Larger, with the words beside it. For cards with short words."
          checked={!!block.look?.centered}
          onChange={(on) =>
            update({ look: withLook(block, { centered: on || undefined }) })
          }
        />
      )}
      {block.bento_size.endsWith("x0") && (
        <p className="text-xs text-muted-foreground">
          Thin cards have no room for things in 3D.
        </p>
      )}
      <ImageField
        label="Picture"
        value={block.image_url}
        maxSize={1280}
        onChange={(image_url) =>
          image_url
            ? onCover(image_url)
            : update({ image_url: null, image_alt: null })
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
  screen,
  setScreen,
}: Pick<Props, "block" | "page" | "update"> & ScreenProps) {
  const type = block.block_type
  const own = lookOn(block, screen)
  const cards = own?.cards ?? block.look?.cards ?? "auto"
  const corners = own?.corners ?? block.look?.corners ?? "auto"
  const set = (change: Partial<Pick<BioPhoneLook, "cards" | "corners">>) =>
    update({
      look:
        screen === "desktop"
          ? withLook(block, change)
          : withScreen(block, screen, change),
    })
  const setSize = (size: BioPhoneLook["size"]) => {
    if (screen !== "desktop")
      update({ look: withScreen(block, screen, { size }) })
    else if (size !== "auto") update({ bento_size: size })
  }
  const isQr = type === "qr"
  const sizes: readonly Block["bento_size"][] = isQr
    ? BIO_QR_SIZES
    : BIO_BENTO_SIZES
  // "auto" is the page on large screens, and those screens on the others.
  const inherited = own ? "Desktop" : "Page"

  return (
    <div className="space-y-5">
      <ScreenSwitch screen={screen} setScreen={setScreen} />
      <SwitchField
        label={`Show on ${screen === "desktop" ? "large screen" : screen}s`}
        checked={showsOn(block.look, screen)}
        onChange={(on) => update({ look: withPresence(block, screen, on) })}
      />
      {page.layout_mode === "bento" ? (
        <Choice<BioPhoneLook["size"]>
          label="Size"
          columns={4}
          value={own?.size ?? block.bento_size}
          options={[
            ...(own ? [{ value: "auto" as const, label: "Desktop" }] : []),
            ...sizes.map((value) => ({
              value,
              label: sizeNames[value],
              art: <SizeArt size={value} />,
            })),
          ]}
          onChange={setSize}
        />
      ) : isQr ? null : (
        <Choice<BioPhoneLook["size"]>
          label="Height"
          value={listHeight(own?.size ?? block.bento_size)}
          options={[
            ...(own ? [{ value: "auto" as const, label: "Desktop" }] : []),
            { value: "2x1", label: "Regular" },
            { value: "2x0", label: "Thin" },
          ]}
          onChange={setSize}
        />
      )}
      <Choice<BioBlockLook["cards"]>
        label="Style of this card"
        columns={6}
        value={cards}
        options={[["auto", inherited] as const, ...lookOptions.cards].map(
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
                    look: withLook(block, {
                      cards: value,
                      object: "auto",
                      effect: "auto",
                      show: "all",
                      phone: null,
                      tablet: null,
                    }),
                    // A code would cover it too.
                    ...(isQr && {
                      block_type: "text",
                      title: block.title || "QR code",
                    }),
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
                height={46}
              />
            ),
          })
        )}
        onChange={(value) => set({ cards: value })}
      />
      <Choice<BioBlockLook["corners"]>
        label="Corners"
        value={corners}
        options={[
          { value: "auto", label: inherited },
          ...lookOptions.corners.map(([value, label]) => ({
            value,
            label,
            art: <CornerArt value={value} />,
          })),
        ]}
        onChange={(value) => set({ corners: value })}
      />
      {!own && (
        <>
          <Choice<BioBlockLook["effect"]>
            label="Movement"
            value={block.look?.effect ?? "auto"}
            options={(["auto", ...BIO_EFFECTS] as const).map((value) => ({
              value,
              label: effectNames[value],
            }))}
            onChange={(effect) => update({ look: withLook(block, { effect }) })}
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
          {!isQr && <IconPart block={block} update={update} />}
        </>
      )}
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
