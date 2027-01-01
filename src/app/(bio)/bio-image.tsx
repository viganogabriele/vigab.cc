import { readFile } from "node:fs/promises"
import path from "node:path"
import { unstable_cache } from "next/cache"
import { ImageResponse } from "next/og"
import sharp from "sharp"
import { pagePhoto, resolveBioLook } from "@/components/bio/bio-presentation"
import { env } from "@/env"
import { MAX_IMAGE_PIXELS } from "@/lib/bio-assets"
import { BIO_CACHE_TAG, getBioPageCached } from "@/lib/bio-cache"
import { localizeBio, pickLanguage } from "@/lib/bio-language"
import { bioPath, PREVIEW_SIZE, previewVersion } from "@/lib/bio-seo"
import { bioService } from "@/lib/bio-service"
import type { BioPage } from "@/lib/schemas"
import { ImageScene, imageBackground, WORDS_END } from "./bio-image-art"

const SIDE_PADDING = 80
const PHOTO = 300
const RADIUS = { circle: PHOTO / 2, squircle: 76, square: 0 }

const fontCache = new Map<string, Promise<Buffer>>()
const font = (file: string) => {
  let cached = fontCache.get(file)
  if (!cached) {
    cached = readFile(path.join(process.cwd(), "src/assets", file)).catch(
      (error) => {
        fontCache.delete(file)
        throw error
      }
    )
    fontCache.set(file, cached)
  }
  return cached
}

/**
 * The photo as a data URI, or `null` when there is none to draw. Throws when it
 * could not be read this time but may be there on the next one.
 */
async function photo(url: string | null) {
  const name = url?.match(/^\/bio-assets\/([\w-]+\.(png|jpg|webp))$/)?.[1]
  if (!name) return null
  const data = name.startsWith("u-")
    ? await bioService.getAsset(name)
    : await readFile(path.join(process.cwd(), "public/bio-assets", name)).catch(
        (error) => {
          if (error.code === "ENOENT") return null
          throw error
        }
      )
  if (!data) return null
  try {
    // The renderer cannot decode WebP, so convert it.
    const png = await sharp(data, { limitInputPixels: MAX_IMAGE_PIXELS })
      .resize(PHOTO * 2, PHOTO * 2, { fit: "cover" })
      .png()
      .toBuffer()
    return `data:image/png;base64,${png.toString("base64")}`
  } catch {
    // Broken or too large: the same file never becomes readable.
    return null
  }
}

const clamp = (lines: number) =>
  ({
    display: "block",
    flexShrink: 0,
    lineClamp: lines,
    wordBreak: "break-word",
  }) as const

/** Link preview of a bio page; `null` is the main one. */
export async function bioImage(slug: string | null, request: Request) {
  const params = new URL(request.url).searchParams
  const data = await getBioPageCached(slug)
  if (!data) return new Response("Not found", { status: 404 })
  // Only the languages of the page get here, so made-up ones share a drawing.
  const lang = pickLanguage(data.page, null, params.get("lang"))
  const drawing = await drawCached(localizeBio(data, lang).page, lang)
  return new Response(new Uint8Array(Buffer.from(drawing.png, "base64")), {
    headers: {
      "Content-Type": "image/png",
      // Only the address of exactly this drawing never changes. Any other one,
      // like a bare /preview.png, must follow edits and going offline.
      "Cache-Control":
        drawing.version && params.get("v") === drawing.version
          ? "public, immutable, no-transform, max-age=31536000"
          : "public, no-transform, max-age=0, s-maxage=300",
    },
  })
}

const photoFailed = new Error("The photo of a bio preview could not be read")

interface Drawing {
  png: string
  /** `null` when the photo is missing, so the image can still change. */
  version: string | null
}

/**
 * The PNG in base64, because the Data Cache only holds JSON. It is far below
 * the 2 MB an entry can have: flat colors and one small photo.
 */
async function drawCached(page: BioPage, lang: string): Promise<Drawing> {
  let withoutPhoto = ""
  try {
    return await unstable_cache(
      async () => {
        const { png, complete } = await draw(page)
        if (complete) return { png, version: previewVersion(page) }
        // A preview without the photo is better than none, but do not keep it.
        withoutPhoto = png
        throw photoFailed
      },
      ["bio-preview", previewVersion(page), page.slug ?? "", lang],
      { tags: [BIO_CACHE_TAG], revalidate: 3600 }
    )()
  } catch (error) {
    if (error === photoFailed) return { png: withoutPhoto, version: null }
    throw error
  }
}

async function draw(page: BioPage) {
  const look = resolveBioLook({
    ...page,
    // One image serves everybody, so it cannot follow the device.
    style: {
      ...page.style,
      scheme: page.style.scheme === "auto" ? "theme" : page.style.scheme,
    },
  })
  const colors = look.vars as Record<string, string>
  const background = look.attributes["data-background"]
  // A custom background derives its secondary color with color-mix(), which the
  // renderer does not understand.
  const muted = page.style.base_color
    ? colors["--bio-text"]
    : colors["--bio-muted"]
  const [image, regular, bold] = await Promise.all([
    photo(pagePhoto(page).url).catch(() => undefined),
    font("noto-sans-Regular.woff"),
    font("noto-sans-Bold.woff"),
  ])
  const { length } = page.display_name

  // Every text has a line limit, so the tallest case still fits: chats show
  // this small, and anything that overflows would be drawn over the rest.
  const drawing = new ImageResponse(
    <div
      style={{
        display: "flex",
        alignItems: "center",
        width: "100%",
        height: "100%",
        padding: `0 ${SIDE_PADDING}px`,
        backgroundColor: colors["--bio-background"],
        ...imageBackground(
          background,
          colors["--bio-accent"],
          colors["--bio-text"]
        ),
        color: colors["--bio-text"],
        borderBottom: `20px solid ${colors["--bio-accent"]}`,
        fontFamily: "Noto Sans",
      }}
    >
      <ImageScene
        background={background}
        accent={colors["--bio-accent"]}
        base={colors["--bio-background"]}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          ...(background === "ring"
            ? { maxWidth: WORDS_END - SIDE_PADDING }
            : {}),
          minWidth: 0,
        }}
      >
        <div
          style={{
            ...clamp(2),
            fontSize: length > 32 ? 56 : length > 18 ? 68 : 84,
            fontWeight: 700,
            lineHeight: 1.15,
            letterSpacing: "-0.02em",
          }}
        >
          {page.display_name}
        </div>
        {page.bio && (
          <div
            style={{
              ...clamp(5),
              fontSize: 32,
              lineHeight: 1.4,
              marginTop: 24,
              color: muted,
            }}
          >
            {page.bio.replace(/\s+/g, " ")}
          </div>
        )}
        <div
          style={{
            ...clamp(1),
            fontSize: 32,
            fontWeight: 700,
            marginTop: 32,
            color: colors["--bio-accent"],
          }}
        >
          {env.DOMAIN + (page.slug ? bioPath(page.slug) : "")}
        </div>
      </div>
      {image && (
        // biome-ignore lint/performance/noImgElement: rendered to a PNG
        <img
          src={image}
          alt=""
          width={PHOTO}
          height={PHOTO}
          style={{
            flexShrink: 0,
            marginLeft: 64,
            borderRadius: RADIUS[page.style.avatar_shape],
          }}
        />
      )}
    </div>,
    {
      ...PREVIEW_SIZE,
      fonts: [
        { name: "Noto Sans", data: regular, weight: 400 },
        { name: "Noto Sans", data: bold, weight: 700 },
      ],
    }
  )
  return {
    png: Buffer.from(await drawing.arrayBuffer()).toString("base64"),
    complete: image !== undefined,
  }
}
